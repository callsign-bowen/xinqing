import * as THREE from 'three';
import { Octree } from 'three/addons/math/Octree.js';

export interface WalkableSurface {
  /** Meshes that can receive destinations, including their descendants. */
  roots: readonly THREE.Object3D[];
  minUp?: number;
  accepts?(point: THREE.Vector3): boolean;
}

function isUnder(object: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (node === root) return true;
  }
  return false;
}

/** Pass the visible ground and any foreground objects that should block clicks. */
export function pickWalkTarget(ray: THREE.Raycaster, targets: THREE.Object3D[], surface: WalkableSurface): THREE.Vector3 | undefined {
  const hit = ray.intersectObjects(targets, true).find(({ object }) => {
    for (let node: THREE.Object3D | null = object; node; node = node.parent) {
      if (!node.visible) return false;
    }
    return true;
  });
  if (!hit?.face || !surface.roots.some(root => isUnder(hit.object, root))) return undefined;
  const world = hit.object.matrixWorld.clone();
  if (hit.object instanceof THREE.InstancedMesh && hit.instanceId !== undefined) {
    const instance = new THREE.Matrix4();
    hit.object.getMatrixAt(hit.instanceId, instance);
    world.multiply(instance);
  }
  const normal = hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(world));
  if (normal.y < (surface.minUp ?? .75) || surface.accepts?.(hit.point) === false) return undefined;
  return hit.point.clone();
}

/** Sample a floor or other movement surface from above, with a scene-specific probe height. */
export function createGroundSampler(roots: THREE.Object3D[], probeHeight: number, offset = 0) {
  const ray = new THREE.Raycaster();
  const origin = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);
  return (x: number, z: number): number | undefined => {
    ray.set(origin.set(x, probeHeight, z), down);
    const hit = ray.intersectObjects(roots, true)[0];
    return hit && hit.point.y + offset;
  };
}

/** Index static terrain once so long routes can sample it without scanning every triangle. */
export function createIndexedGroundSampler(roots: readonly THREE.Object3D[], probeHeight: number, offset = 0) {
  const trees = new WeakMap<THREE.Object3D, Octree>();
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  return (x: number, z: number): number | undefined => {
    ray.origin.set(x, probeHeight, z);
    let height: number | undefined;
    for (const root of roots) {
      let tree = trees.get(root);
      if (!tree) {
        tree = new Octree().fromGraphNode(root);
        trees.set(root, tree);
      }
      const hit = tree.rayIntersect(ray);
      if (hit && (height === undefined || hit.position.y > height)) height = hit.position.y;
    }
    return height === undefined ? undefined : height + offset;
  };
}

/** Interpolate a movement segment. Grounded scenes may sample floor height each frame. */
export function placeAlongRoute(
  position: THREE.Vector3,
  from: THREE.Vector3,
  to: THREE.Vector3,
  progress: number,
  heightAt?: (x: number, z: number) => number | undefined,
): void {
  const t = THREE.MathUtils.clamp(progress, 0, 1);
  position.lerpVectors(from, to, t * t * (3 - 2 * t));
  if (t > 0 && t < 1 && heightAt) position.y = heightAt(position.x, position.z) ?? position.y;
}
