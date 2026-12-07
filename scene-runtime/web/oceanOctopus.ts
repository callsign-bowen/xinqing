import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCompanionMotion, type ChatMood } from './companionMotion';
import { createCompanionTouch } from './companionTouch';

export const OCTOPUS_LAYOUT = Object.freeze({ x: 0, z: -4.5, height: 2, groundClearance: .012 });
export const OCTOPUS_MODEL = '/models/ocean-octopus.glb';
const chatClips: Record<ChatMood, string> = { idle: 'Hover', listen: 'Listen', think: 'Think', talk: 'Reply' };
const loops = new Set(['Hover', 'Listen', 'Think', 'Swim',
  ...Array.from({ length: 8 }, (_, index) => `Touch_Play_${index}`)]);

function touchedArm(object: THREE.Object3D): string | undefined {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    const arm = /^Tentacle_([0-7])$/.exec(node.name);
    if (arm) return arm[1];
  }
}

function animateOctopus(root: THREE.Group, model: THREE.Object3D, clips: THREE.AnimationClip[]) {
  const motion = createCompanionMotion(model, clips, loops);
  const touch = createCompanionTouch(motion.duration);
  const local = new THREE.Vector3();
  let mood: ChatMood = 'idle';
  let replyLeft = 0;
  let gesture: { clip: string; left: number; starting: boolean } | undefined;
  let sampled = '';

  function perform(clip: string): void {
    const duration = motion.duration(clip);
    if (!duration) return;
    touch.clear();
    gesture = { clip, left: duration, starting: true };
  }

  return {
    root,
    greet: () => perform('Greet'),
    setChatMood(next: ChatMood) {
      mood = next === 'talk' ? 'idle' : next;
      if (next === 'talk') replyLeft = motion.duration('Reply') ?? 0;
      else if (next !== 'idle') replyLeft = 0;
    },
    touch(ray: THREE.Raycaster): boolean {
      model.updateWorldMatrix(true, true);
      const hit = ray.intersectObject(model, true)[0];
      if (!hit) return false;
      const arm = touchedArm(hit.object) ?? (model.worldToLocal(local.copy(hit.point)).x < 0 ? '0' : '7');
      gesture = undefined;
      touch.tap(`Touch_Arm_${arm}`, `Touch_Play_${arm}`);
      return true;
    },
    update(dt: number, animated: boolean, traveling = false): string {
      const swimming = traveling && animated;
      if (traveling && touch.current()) touch.clear();
      const response = touch.current();
      const clip = swimming ? 'Swim' : response?.name ?? gesture?.clip ?? (replyLeft > 0 ? 'Reply' : chatClips[mood]);
      const restart = !swimming && Boolean(response?.start || gesture?.starting);
      const starting = clip !== sampled || restart;
      if (animated) {
        if (starting) motion.play(clip, .16, restart);
        motion.update(dt);
      } else if (starting) {
        motion.play(clip, 0, restart);
        motion.update((motion.duration(clip) ?? 0) * .42);
      }
      sampled = clip;
      touch.update(dt);
      if (gesture) {
        gesture.starting = false;
        gesture.left -= dt;
        if (gesture.left <= 0) gesture = undefined;
      }
      if (replyLeft > 0) replyLeft -= dt;
      return clip;
    },
    hasTransientMotion: () => Boolean(gesture || touch.current()) || replyLeft > 0 || !loops.has(sampled) || sampled.startsWith('Touch_Play_'),
    dispose() { motion.dispose(); disposeOctopus(root); },
  };
}

export type OceanOctopus = ReturnType<typeof animateOctopus>;

/** Release only the supplied character's assets, never shared ocean paint textures. */
export function disposeOctopus(root: THREE.Object3D): void {
  const geometry = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    geometry.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
  });
  root.removeFromParent();
  geometry.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose());
}

/** glTF is Y-up; the supplied face points towards +Z, facing the entry camera. */
export function placeOctopus(model: THREE.Object3D, groundY: number): THREE.Group {
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) throw new Error('章鱼模型没有有效的尺寸');
  const scale = OCTOPUS_LAYOUT.height / size.y;
  const root = new THREE.Group(); root.name = 'Ocean octopus IP';
  // Center the supplied scene with a wrapper, retaining its original UVs and materials.
  const pivot = new THREE.Group(); pivot.scale.setScalar(scale);
  model.position.x -= center.x; model.position.y -= bounds.min.y; model.position.z -= center.z;
  pivot.add(model); root.add(pivot);
  root.position.set(OCTOPUS_LAYOUT.x, groundY + OCTOPUS_LAYOUT.groundClearance, OCTOPUS_LAYOUT.z);
  root.updateMatrixWorld(true);
  return root;
}

export async function loadOceanOctopus(signal: AbortSignal, groundY: number): Promise<OceanOctopus> {
  const response = await fetch(OCTOPUS_MODEL, { signal });
  if (!response.ok) throw new Error(`小章鱼载入失败（${response.status}）`);
  const bytes = await response.arrayBuffer(); signal.throwIfAborted();
  const gltf = await new GLTFLoader().parseAsync(bytes, new URL('/models/', document.baseURI).href);
  try {
    signal.throwIfAborted();
    if (!gltf.animations.some(clip => clip.name === 'Hover')) throw new Error('小章鱼模型没有待机动画');
    const root = placeOctopus(gltf.scene, groundY);
    gltf.scene.traverse(object => {
      if (object instanceof THREE.SkinnedMesh) {
        // SkinnedMesh caches its first raycast bounds. Leave room for curls and retreats.
        object.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .65, 0), 2.5);
      }
    });
    return animateOctopus(root, gltf.scene, gltf.animations);
  } catch (error) { disposeOctopus(gltf.scene); throw error; }
}

export function addOctopusShadow(root: THREE.Group, groundY: number): void {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d'); if (!ctx) return;
  const gradient = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(71,77,66,.19)'); gradient.addColorStop(1, 'rgba(71,77,66,0)');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 128, 128);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.9), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, toneMapped: false
  }));
  shadow.name = 'Octopus soft contact'; shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = groundY + .005 - root.position.y; shadow.renderOrder = 1;
  root.add(shadow);
}
