export const REPEAT_TOUCH_INTERVAL = .7;

/** A burst starts immediately, then switches once and lets each repeat cycle finish. */
export function createCompanionTouch(duration: (clip: string) => number | undefined, clock = () => performance.now() / 1000) {
  let lastTap = -Infinity;
  let repeatClip = '';
  let gesture: { name: string; left: number; start: boolean; repeating: boolean } | undefined;

  return {
    tap(single: string, repeat: string): string {
      const now = clock();
      const rapid = now - lastTap <= REPEAT_TOUCH_INTERVAL;
      lastTap = now;
      // Keep the first tap's direction when the cursor lands on a different limb.
      if (gesture?.repeating) return gesture.name;
      if (!rapid || !repeatClip) repeatClip = repeat;
      const name = rapid ? repeatClip : single;
      const left = duration(name);
      if (!left) return '';
      gesture = { name, left, start: true, repeating: rapid };
      return name;
    },
    current: () => gesture,
    update(dt: number): void {
      if (!gesture) return;
      gesture.start = false;
      gesture.left -= dt;
      if (gesture.left > 1e-6) return;
      const cycle = duration(gesture.name);
      if (gesture.repeating && cycle && clock() - lastTap <= REPEAT_TOUCH_INTERVAL) {
        gesture.left += cycle;
      } else {
        gesture = undefined;
      }
    },
    clear(): void {
      gesture = undefined;
      repeatClip = '';
      lastTap = -Infinity;
    },
  };
}
