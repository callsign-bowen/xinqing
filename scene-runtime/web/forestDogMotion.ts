import type { AnimationClip, Object3D } from 'three';
import { createCompanionMotion, type ChatMood } from './companionMotion';
import { createCompanionTouch } from './companionTouch';

const chatClips = { idle: 'Camp_Idle', listen: 'Listen', think: 'Think' } as const;
const loops = new Set<string>([...Object.values(chatClips), 'Camp_Walk', 'Touch_Play']);

export function createForestDogMotion(root: Object3D, clips: AnimationClip[], options: {
  reducedMotion: boolean; onWake?: () => void;
}) {
  const motion = createCompanionMotion(root, clips, loops);
  const touch = createCompanionTouch(motion.duration);
  let reduced = options.reducedMotion;
  let mood: keyof typeof chatClips = 'idle';
  let gesture: { name: string; remaining: number; start: boolean } | undefined;
  let replyLeft = 0;
  let active = '';

  function play(name: string, start = false): void {
    if (active === name && !start) return;
    if (!motion.play(name, active && !reduced ? .19 : 0, !active)) return;
    active = name;
    if (reduced) motion.update((motion.duration(name) ?? 0) * (loops.has(name) ? .22 : .45));
    else if (!start) motion.update(0);
  }

  function perform(name: string): boolean {
    const duration = motion.duration(name);
    if (!duration) return false;
    touch.clear();
    gesture = { name, remaining: duration, start: true };
    options.onWake?.();
    return true;
  }

  play(chatClips.idle);
  return {
    greet: () => perform('Camp_Greet'),
    touch(): void {
      gesture = undefined;
      touch.tap('Touch_Quick', 'Touch_Play');
      options.onWake?.();
    },
    setChatMood(next: ChatMood): void {
      if (next === 'talk') { mood = 'idle'; replyLeft = motion.duration('Reply') ?? 0; }
      else {
        mood = next;
        if (mood !== 'idle') replyLeft = 0;
      }
      options.onWake?.();
    },
    current: () => active,
    update(dt: number, traveling = false): void {
      const step = Number.isFinite(dt) ? Math.max(0, Math.min(.1, dt)) : 0;
      const walking = traveling && !reduced;
      if (traveling && touch.current()) touch.clear();
      const response = touch.current() ?? gesture;
      play(walking ? 'Camp_Walk' : response?.name ?? (replyLeft > 0 ? 'Reply' : chatClips[mood]), !walking && response?.start);
      if (!reduced) motion.update(step);
      touch.update(step);
      if (gesture) {
        gesture.start = false;
        gesture.remaining -= step;
        if (gesture.remaining <= 0) gesture = undefined;
      }
      if (replyLeft > 0) replyLeft -= step;
    },
    setReducedMotion(value: boolean): void {
      if (reduced === value) return;
      reduced = value;
      active = '';
      options.onWake?.();
    },
    isActive: () => !reduced || Boolean(gesture || touch.current()) || replyLeft > 0 || !loops.has(active) || active === 'Touch_Play',
    dispose: motion.dispose,
  };
}
