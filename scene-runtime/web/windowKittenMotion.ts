import * as THREE from 'three';
import { createCompanionMotion, type ChatMood } from './companionMotion';
import { createCompanionTouch } from './companionTouch';

const moods = { idle: 'Rest', listen: 'Listen', think: 'Think' } as const;
const loops = new Set<string>([...Object.values(moods), 'Walk', 'Touch_Play_L', 'Touch_Play_R']);

export function createWindowKittenMotion(root: THREE.Object3D, clips: THREE.AnimationClip[], reduced: boolean) {
  const motion = createCompanionMotion(root, clips, loops);
  const touch = createCompanionTouch(motion.duration);
  const local = new THREE.Vector3();
  let mood: keyof typeof moods = 'idle';
  let current = '';
  let replyLeft = 0;
  let gesture: { clip: string; left: number; start: boolean } | undefined;

  function play(clip: string, restart: boolean): void {
    if (!motion.play(clip, current && !reduced ? .21 : 0, restart)) return;
    current = clip;
    if (reduced) motion.update((motion.duration(clip) ?? 0) * (loops.has(clip) ? .22 : .46));
    else motion.update(0);
  }

  function perform(clip: string): void {
    const left = motion.duration(clip);
    if (!left) return;
    touch.clear();
    gesture = { clip, left, start: true };
  }

  play('Rest', true);
  return {
    greet: () => perform('Greet'),
    touch(point: THREE.Vector3): string {
      root.worldToLocal(local.copy(point));
      const side = local.x >= 0 ? 'L' : 'R';
      gesture = undefined;
      return touch.tap(`Touch_Quick_${side}`, `Touch_Play_${side}`);
    },
    setChat(next: ChatMood): void {
      if (next === 'talk') { mood = 'idle'; replyLeft = motion.duration('Reply') ?? 0; }
      else { mood = next; if (next !== 'idle') replyLeft = 0; }
    },
    update(dt: number, reduceMotion: boolean, traveling = false): string {
      const preferenceChanged = reduceMotion !== reduced;
      reduced = reduceMotion;
      const walking = traveling && !reduced;
      if (traveling && touch.current()) touch.clear();
      const response = touch.current();
      const clip = walking ? 'Walk' : response?.name ?? gesture?.clip ?? (replyLeft > 0 ? 'Reply' : moods[mood]);
      const restart = !walking && Boolean(response?.start || gesture?.start);
      if (clip !== current || preferenceChanged || restart) {
        if (preferenceChanged) current = '';
        play(clip, preferenceChanged || restart);
      }
      if (!reduced) motion.update(dt);
      touch.update(dt);
      if (gesture) {
        gesture.start = false;
        gesture.left -= dt;
        if (gesture.left <= 0) gesture = undefined;
      }
      if (replyLeft > 0) replyLeft -= dt;
      return current;
    },
    hasTransientMotion: () => Boolean(gesture || touch.current()) || replyLeft > 0 || !loops.has(current) || current.startsWith('Touch_Play_'),
    dispose: motion.dispose,
  };
}
