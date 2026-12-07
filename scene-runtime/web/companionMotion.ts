import * as THREE from 'three';

export type ChatMood = 'idle' | 'listen' | 'think' | 'talk';

export interface SceneCompanion {
  root: THREE.Object3D;
  greet(): void;
  poke(point: THREE.Vector3): string;
  setChat(mood: ChatMood): void;
  goTo(point: THREE.Vector3): boolean;
  traveling(): boolean;
  update(time: number): void;
  dispose(): void;
}

export function companionHitSurface(model: THREE.Object3D): THREE.Object3D {
  const proxy = model.getObjectByName('CompanionHitMesh');
  if (!proxy) return model;
  proxy.visible = false;
  return proxy;
}

export function createCompanionMotion(root: THREE.Object3D, clips: readonly THREE.AnimationClip[], loops: ReadonlySet<string>) {
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map<string, THREE.AnimationAction>();
  const weights = new Map<THREE.AnimationAction, number>();
  let current: THREE.AnimationAction | undefined;
  let transition: { from: Map<THREE.AnimationAction, number>; elapsed: number; duration: number } | undefined;
  for (const clip of clips) {
    const action = mixer.clipAction(clip);
    if (!loops.has(clip.name)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions.set(clip.name, action);
  }

  return {
    duration: (name: string) => actions.get(name)?.getClip().duration,
    play(name: string, fade: number, restart = false): boolean {
      const next = actions.get(name);
      if (!next || (next === current && loops.has(name) && !restart)) return false;
      if (current && next !== current && fade > 0) {
        // A second touch can arrive mid-fade. Keep the entire on-screen blend as the starting pose.
        const weight = weights.get(next) ?? 0;
        if (!weight || restart || !loops.has(name)) next.reset();
        next.setEffectiveWeight(weight).play();
        weights.set(next, weight);
        transition = { from: new Map(weights), elapsed: 0, duration: fade };
      } else if (next === current && fade > 0) {
        next.reset().setEffectiveWeight(weights.get(next) ?? 1).play();
      } else {
        for (const action of weights.keys()) if (action !== next) action.stop();
        weights.clear();
        next.reset().setEffectiveWeight(1).play();
        weights.set(next, 1);
        transition = undefined;
      }
      current = next;
      return true;
    },
    update(dt: number) {
      if (transition) {
        transition.elapsed += dt;
        const progress = Math.min(transition.elapsed / transition.duration, 1);
        const blend = progress * progress * (3 - 2 * progress);
        for (const [action, from] of transition.from) {
          const weight = THREE.MathUtils.lerp(from, action === current ? 1 : 0, blend);
          if (progress === 1 && action !== current) {
            action.stop();
            weights.delete(action);
          } else {
            action.setEffectiveWeight(weight);
            weights.set(action, weight);
          }
        }
        if (progress === 1) transition = undefined;
      }
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}
