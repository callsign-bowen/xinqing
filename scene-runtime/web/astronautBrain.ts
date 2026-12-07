/**
 * 月面宇航员的“小脑袋”：决定他现在在做什么，并在 Blender 做好的动作之间平滑切换。
 * 动作来自 public/models/lunar-astronaut-actions.glb（tools/blender/astronaut_actions.py 生成）。
 *
 * 状态：
 *   待机   Idle 循环，每 10～20 秒随机来一个小动作（看地球、看表、伸懒腰、拍头盔、踢月尘）
 *   聊天   你在打字 → Listen；等回复 → Think；回复出来 → Talk 一会儿，再回待机
 *   遨游   不聊天时每 20～40 秒：蹬地起跳 → 漂浮着沿弧线飘到营地附近另一个点 → 落地缓冲
 *   被戳   点头回应；连戳时低位挥手。漂浮时也可以回应，保持原飞行路线
 *   赶路   点地面上的某个位置，他立刻飘过去（比闲逛快），到了就把那里当成新的“家”，聊天时也待在那儿
 */
import * as THREE from 'three';

import { createCompanionMotion, type ChatMood, type SceneCompanion } from './companionMotion';
import { createCompanionTouch } from './companionTouch';
import { createIndexedGroundSampler, placeAlongRoute } from './sceneNavigation';

export interface AstronautBrain extends SceneCompanion {
  activity(): { clip: string; elapsed: number; mood: ChatMood };
  setExploring(active: boolean, resumeAt?: THREE.Vector3): void;
  updateExploration(dt: number, moving: boolean): void;
  groundHeight(x: number, z: number): number | undefined;
}

const FIDGETS = ['Idle_LookEarth', 'Idle_CheckWrist', 'Idle_Stretch', 'Idle_PatHelmet', 'Idle_KickDust'];
const LOOPS = new Set(['Idle', 'Listen', 'Think', 'Talk', 'Float_Loop', 'Poke_WaveLow', 'Poke_FloatWaveLow']);
const FLOAT_SPEED = .55;      // 米/秒（自己闲逛）
const RUSH_SPEED = 1.1;       // 米/秒（你点了地面让他赶过去）
const FLOAT_HEIGHT = .75;     // 弧线最高处离地
const TURN_SPEED = 3.2;       // 转身的快慢

type Phase =
  | { kind: 'ground' }
  | { kind: 'oneshot'; name: string; until: number }
  | { kind: 'takeoff'; until: number; from: THREE.Vector3; to: THREE.Vector3; speed: number }
  | { kind: 'travel'; start: number; duration: number; from: THREE.Vector3; to: THREE.Vector3; height: number }
  | { kind: 'land'; until: number };

export function createAstronautBrain(options: {
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
  /** 地面（用来量落点高度） */
  ground: readonly THREE.Object3D[];
  /** 相机位置：聊天和被戳时转身面向你 */
  camera: THREE.Vector3;
  /** 营地附近可以飘过去的落点（x, z），第一个是“家” */
  spots: Array<[number, number]>;
}): AstronautBrain {
  const { root } = options;
  const motion = createCompanionMotion(root, options.clips, LOOPS);
  const touch = createCompanionTouch(motion.duration);
  const clipLength = (name: string) => motion.duration(name) ?? 1;
  const sampleGround = createIndexedGroundSampler(options.ground, 1400, .012);
  const groundY = (x: number, z: number) => sampleGround(x, z) ?? .012;
  const spots = options.spots.map(([x, z]) => new THREE.Vector3(x, groundY(x, z), z));
  const home = spots[0].clone();
  let userUntil = -Infinity; // 你指挥过以后，这段时间里他不自己乱跑

  let activityClip = 'Idle', activityStart = 0;
  let phase: Phase = { kind: 'ground' };
  let mood: ChatMood = 'idle';
  let moodSince = 0;
  let talkUntil = 0;
  let nextFidget = 6 + Math.random() * 6;
  let nextWander = 18 + Math.random() * 12;
  let lastTime = 0;
  let yaw = root.rotation.y;
  let targetYaw = yaw;
  let exploring = false;
  const local = new THREE.Vector3();

  function play(name: string, fade = .35, restart = false) {
    if (!motion.play(name, fade, restart)) return;
    activityClip = name; activityStart = lastTime;
  }

  /** 地面上的“底色”动作：聊天状态优先，其次待机。 */
  function baseClip(time: number): string {
    if (mood === 'talk' && time > talkUntil) { mood = 'idle'; moodSince = time; }
    return mood === 'listen' ? 'Listen' : mood === 'think' ? 'Think' : mood === 'talk' ? 'Talk' : 'Idle';
  }

  function faceCamera() {
    targetYaw = Math.atan2(options.camera.x - root.position.x, options.camera.z - root.position.z);
  }

  /** 弧线高度：近的地方小跳，远的地方飘得高一些 */
  function arcHeight(from: THREE.Vector3, to: THREE.Vector3) {
    return THREE.MathUtils.clamp(from.distanceTo(to) * .28, .3, FLOAT_HEIGHT);
  }

  function travelFor(from: THREE.Vector3, to: THREE.Vector3, speed: number) {
    return Math.max(1.1, from.distanceTo(to) / speed);
  }

  function startTravel(time: number, to: THREE.Vector3, speed = FLOAT_SPEED) {
    touch.clear();
    phase = { kind: 'takeoff', until: time + (speed > FLOAT_SPEED ? .45 : .62), from: root.position.clone(), to: to.clone(), speed };
    play('Float_JumpOff', .25);
    targetYaw = Math.atan2(to.x - root.position.x, to.z - root.position.z);
  }

  function atHome() { return root.position.distanceTo(home) < .3; }

  function oneshot(time: number, name: string, fade = .2) {
    touch.clear();
    phase = { kind: 'oneshot', name, until: time + clipLength(name) - .15 };
    play(name, fade);
  }

  function wrapAngle(a: number) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function update(time: number) {
    const dt = Math.max(0, Math.min(time - lastTime, .1));
    lastTime = time;
    if (exploring) return;
    const response = touch.current();

    switch (phase.kind) {
      case 'ground': {
        const base = baseClip(time);
        if (response) {
          if (response.start || activityClip !== response.name) play(response.name, .16, response.start);
          break;
        }
        if (mood !== 'idle') {
          // 聊天时：不在家就先飘回来，在家就面向你
          if (!atHome()) { startTravel(time, home); break; }
          faceCamera();
          play(base);
          nextFidget = time + 8 + Math.random() * 8;
          nextWander = time + 25 + Math.random() * 15;
          break;
        }
        play(base);
        if (time > nextWander && time - moodSince > 12 && time > userUntil) {
          const choices = spots.filter(spot => spot.distanceTo(root.position) > .5);
          // 离家时更愿意飘回家
          const to = !atHome() && Math.random() < .6 ? home : choices[Math.floor(Math.random() * choices.length)];
          nextWander = time + 20 + Math.random() * 20;
          if (to) startTravel(time, to);
        } else if (time > nextFidget) {
          nextFidget = time + 10 + Math.random() * 10;
          oneshot(time, FIDGETS[Math.floor(Math.random() * FIDGETS.length)], .45);
        }
        break;
      }
      case 'oneshot':
        if (time >= phase.until) {
          phase = { kind: 'ground' };
          play(baseClip(time), .4);
        }
        break;
      case 'takeoff':
        if (time >= phase.until) {
          const distance = phase.from.distanceTo(phase.to);
          phase = { kind: 'travel', start: time, duration: Math.max(1.1, distance / phase.speed), from: phase.from, to: phase.to, height: arcHeight(phase.from, phase.to) };
          play('Float_Loop', .35);
        }
        break;
      case 'travel': {
        const s = Math.min(1, (time - phase.start) / phase.duration);
        placeAlongRoute(root.position, phase.from, phase.to, s);
        if (s < 1) {
          const ground = sampleGround(root.position.x, root.position.z);
          root.position.y = Math.max(root.position.y, ground ?? root.position.y)
            + Math.sin(Math.PI * s) * (phase.height + .08 * Math.sin(time * 1.7));
        }
        if (s >= 1) {
          touch.clear();
          phase = { kind: 'land', until: time + clipLength('Float_Land') - .1 };
          play('Float_Land', .2);
        } else if (response) {
          if (response.start || activityClip !== response.name) play(response.name, .16, response.start);
        } else {
          play('Float_Loop', .21);
        }
        break;
      }
      case 'land':
        if (time >= phase.until) {
          phase = { kind: 'ground' };
          // 聊天中、或者是你叫他过来的：落地后转身面向你
          if (mood !== 'idle' || time < userUntil) faceCamera(); else targetYaw = yaw + (Math.random() - .5) * .6;
          play(baseClip(time), .4);
        }
        break;
    }

    yaw += wrapAngle(targetYaw - yaw) * Math.min(1, dt * TURN_SPEED);
    root.rotation.set(0, yaw, 0);
    motion.update(dt);
    touch.update(dt);
  }

  function poke(point: THREE.Vector3): string {
    if (phase.kind === 'takeoff' || phase.kind === 'land') return '';
    const floating = phase.kind === 'travel';
    const name = floating ? touch.tap('Poke_FloatNod', 'Poke_FloatWaveLow') : touch.tap('Poke_Nod', 'Poke_WaveLow');
    if (!floating && name) {
      phase = { kind: 'ground' };
      if (name === 'Poke_Nod') {
        faceCamera();
        targetYaw += THREE.MathUtils.clamp(root.worldToLocal(local.copy(point)).x * .35, -.16, .16);
      }
      nextFidget = lastTime + 10 + Math.random() * 8;
    }
    return name;
  }

  function goTo(point: THREE.Vector3): boolean {
    const time = lastTime;
    const to = point.clone();
    to.y += .012;
    const flat = Math.hypot(to.x - root.position.x, to.z - root.position.z);
    home.copy(to);
    userUntil = time + 90;
    nextWander = time + 90;
    if (phase.kind === 'travel' || phase.kind === 'takeoff') {
      touch.clear();
      // 半路改主意：从空中当前位置直接改飞新目标
      const from = root.position.clone();
      phase = { kind: 'travel', start: time, duration: travelFor(from, to, RUSH_SPEED), from, to, height: Math.max(.15, arcHeight(from, to) * .6) };
      play('Float_Loop', .3);
      targetYaw = Math.atan2(to.x - from.x, to.z - from.z);
      return true;
    }
    if (flat < .35) { faceCamera(); return false; }
    startTravel(time, to, RUSH_SPEED);
    return true;
  }

  play('Idle', 0);
  return {
    root,
    goTo,
    groundHeight: sampleGround,
    setExploring(active, resumeAt) {
      exploring = active;
      touch.clear();
      phase = { kind: 'ground' };
      if (active) {
        play('Idle', 0);
        motion.update(0);
      } else {
        home.copy(resumeAt ?? spots[0]);
        root.position.copy(home);
        if (resumeAt) targetYaw = root.rotation.y;
        else faceCamera();
        yaw = targetYaw;
        root.rotation.set(0, yaw, 0);
        userUntil = lastTime + 12;
        nextWander = lastTime + 20;
        nextFidget = lastTime + 8;
        play(baseClip(lastTime), 0);
        motion.update(0);
      }
    },
    updateExploration(dt, moving) {
      play(moving ? 'Float_Loop' : 'Idle', .24);
      motion.update(dt);
    },
    traveling: () => phase.kind === 'takeoff' || phase.kind === 'travel' || phase.kind === 'land',
    activity: () => ({ clip: activityClip, elapsed: lastTime - activityStart, mood }),
    update,
    greet() {
      if (phase.kind === 'ground' || phase.kind === 'oneshot') { faceCamera(); oneshot(lastTime, 'Wave', .25); }
    },
    poke,
    setChat(next) {
      if (next === mood && next !== 'talk') return;
      if (next === 'idle' && mood === 'talk' && lastTime < talkUntil) return; // 话还没说完
      mood = next; moodSince = lastTime;
      if (next === 'talk') talkUntil = lastTime + 6;
      if (phase.kind === 'ground' && !touch.current() && next !== 'idle' && atHome()) { faceCamera(); play(baseClip(lastTime), .4); }
    },
    dispose: motion.dispose,
  };
}
