import * as THREE from 'three';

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

/** Index the X/Z footprint of static triangles for vertical ground probes. */
function indexGround(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(root);
  const columns = 64;
  const step = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z, 1) / columns;
  const column = (value: number, min: number) => Math.min(columns - 1, Math.max(0, Math.floor((value - min) / step)));
  const cells = new Map<number, THREE.Triangle[]>(), broad: THREE.Triangle[] = [];
  const layers = new THREE.Layers();
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh) || !layers.test(node.layers)) return;
    const geometry = node.geometry, positions = geometry.getAttribute('position');
    const vertices = Array.from({ length: positions.count }, (_, i) =>
      new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld));
    const indices = geometry.index;
    const vertex = (i: number) => vertices[indices ? indices.getX(i) : i];
    for (let i = 0; i < (indices?.count ?? vertices.length); i += 3) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
      const triangle = new THREE.Triangle(a, b, c);
      const left = column(Math.min(a.x,b.x,c.x), bounds.min.x), right = column(Math.max(a.x,b.x,c.x), bounds.min.x);
      const top = column(Math.min(a.z,b.z,c.z), bounds.min.z), bottom = column(Math.max(a.z,b.z,c.z), bounds.min.z);
      if ((right-left+1)*(bottom-top+1) > 64) { broad.push(triangle); continue; }
      for (let z = top; z <= bottom; z++) for (let x = left; x <= right; x++) {
        const key = z * columns + x;
        const cell = cells.get(key);
        if (cell) cell.push(triangle); else cells.set(key,[triangle]);
      }
    }
  });
  return (ray: THREE.Ray, hit: THREE.Vector3) => {
    const {x,z} = ray.origin;
    if (x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z) return -Infinity;
    const cell = cells.get(column(z,bounds.min.z)*columns+column(x,bounds.min.x));
    let height = -Infinity;
    for (const list of [cell,broad]) {
      if (list) for (const {a,b,c} of list) {
        if (ray.intersectTriangle(a,b,c,true,hit)) height = Math.max(height,hit.y);
      }
    }
    return height;
  };
}

export function createIndexedGroundSampler(roots: readonly THREE.Object3D[], probeHeight: number, offset = 0) {
  const indices = new WeakMap<THREE.Object3D, ReturnType<typeof indexGround>>();
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0,-1,0)), hit = new THREE.Vector3();
  return (x: number, z: number): number | undefined => {
    ray.origin.set(x,probeHeight,z);
    let height = -Infinity;
    for (const root of roots) {
      let sample = indices.get(root);
      if (!sample) { sample = indexGround(root); indices.set(root,sample); }
      height = Math.max(height,sample(ray,hit));
    }
    return height === -Infinity ? undefined : height + offset;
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
