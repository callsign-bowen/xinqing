import * as THREE from 'three';

const followDistance = 3.45;
const eyeHeight = 1.57;
const guideAimHeight = .93;
export const lunarLongHopDistance = 8;

/** Use the astronaut's low-gravity movement for long moves or to clear obstacles. */
export function lunarHopPath(
  from: THREE.Vector3,
  target: THREE.Vector3,
  heightAt: (x: number, z: number) => number | undefined,
  obstacles: readonly THREE.Box3[],
  longHop = false,
): THREE.Vector3[] | undefined {
  function obstacleTop(x: number, z: number): number {
    let top = -Infinity;
    for (const { min, max } of obstacles) {
      if (x > min.x - .22 && x < max.x + .22 && z > min.z - .22 && z < max.z + .22) {
        top = Math.max(top, max.y);
      }
    }
    return top;
  }

  function landingAt(x: number, z: number, y: number | undefined) {
    return y !== undefined && obstacleTop(x, z) < y + .18 ? new THREE.Vector3(x, y, z) : undefined;
  }

  let landing = landingAt(target.x, target.z, heightAt(target.x, target.z) ?? target.y + .012);
  // A terrain ray can pass under a rock or prop. Use the closest clear ground in that case.
  for (let radius = .32; !landing && radius <= 16; radius += .32) {
    const steps = Math.max(8, Math.ceil(Math.PI * 2 * radius / .48));
    for (let i = 0; i < steps; i++) {
      const angle = i * Math.PI * 2 / steps;
      const x = target.x + Math.sin(angle) * radius;
      const z = target.z + Math.cos(angle) * radius;
      landing = landingAt(x, z, heightAt(x, z));
      if (landing) break;
    }
  }
  if (!landing) return undefined;

  const length = Math.hypot(landing.x - from.x, landing.z - from.z);
  const lift = longHop ? THREE.MathUtils.clamp(length * .1, .8, 1.65) : .24;
  const steps = Math.max(2, Math.ceil(length / .32));
  const path = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const point = from.clone().lerp(landing, t);
    const ground = heightAt(point.x, point.z) ?? point.y;
    point.y = Math.max(point.y, ground + lift * Math.sin(Math.PI * t), obstacleTop(point.x, point.z) + .33);
    return point;
  });
  // Raise the approach and descent around ridges instead of snapping to each sample's height.
  const climb = Math.max(.14, length / steps * .86);
  for (let i = 1; i <= steps; i++) path[i].y = Math.max(path[i].y, path[i - 1].y - climb);
  for (let i = steps - 1; i >= 0; i--) path[i].y = Math.max(path[i].y, path[i + 1].y - climb);
  if (path[0].distanceToSquared(from) < .000001) path.shift();
  if (path.at(-1)!.distanceToSquared(landing) > .000001) path.push(landing);
  else path[path.length - 1] = landing;
  return path;
}

export function createLunarCameraApproach(
  camera: THREE.PerspectiveCamera,
  heightAt: (x: number, z: number) => number | undefined,
  rocks: readonly THREE.Box3[],
  props: readonly THREE.Box3[],
) {
  const origin = new THREE.Vector3();
  const originRotation = new THREE.Quaternion();
  const focus = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const destination = new THREE.Vector3();
  const destinationRotation = new THREE.Quaternion();
  const view = new THREE.Matrix4();
  const hit = new THREE.Vector3();
  const ray = new THREE.Ray();
  const obstacles = [rocks, props];
  let elapsed = 0;
  let duration = 0;

  function findDestination(guide: THREE.Object3D) {
    const bearing = guide.rotation.y - Math.PI;
    focus.copy(guide.position);
    focus.y += guideAimHeight;
    desired.set(focus.x + Math.sin(bearing) * followDistance, 0, focus.z + Math.cos(bearing) * followDistance);
    const ground = heightAt(desired.x, desired.z) ?? guide.position.y;
    desired.y = Math.max(ground, guide.position.y - .65) + eyeHeight;
    ray.origin.copy(focus);
    ray.direction.subVectors(desired, focus).normalize();
    let distance = desired.distanceTo(focus);
    for (const boxes of obstacles) {
      for (const box of boxes) {
        if (box.containsPoint(focus) || !ray.intersectBox(box, hit)) continue;
        distance = Math.min(distance, hit.distanceTo(focus) - .18);
      }
    }
    // Keep the sightline clear if a rise comes between the guide and the camera.
    for (let step = .65; step < distance; step += .45) {
      ray.at(step, hit);
      if ((heightAt(hit.x, hit.z) ?? -Infinity) + .22 < hit.y) continue;
      distance = step - .25;
    }
    ray.at(Math.max(.5, distance), destination);
  }

  return {
    start(guide: THREE.Object3D) {
      findDestination(guide);
      origin.copy(camera.position);
      originRotation.copy(camera.quaternion);
      elapsed = 0;
      duration = THREE.MathUtils.clamp(.85 + origin.distanceTo(destination) / 11, .85, 2.8);
    },
    update(guide: THREE.Object3D, dt: number): boolean {
      if (!duration) return false;
      elapsed += dt;
      const t = Math.min(1, elapsed / duration);
      const ease = t * t * (3 - 2 * t);
      findDestination(guide);
      camera.position.lerpVectors(origin, destination, ease);
      const ground = heightAt(camera.position.x, camera.position.z);
      if (ground !== undefined && t < 1) {
        // Lift over terrain during the approach while preserving both endpoint poses.
        camera.position.y += Math.max(0, ground + .85 - camera.position.y) * Math.min(1, t * 8, (1 - t) * 8);
      }
      destinationRotation.setFromRotationMatrix(view.lookAt(destination, focus, camera.up));
      camera.quaternion.slerpQuaternions(originRotation, destinationRotation, ease);
      if (t === 1) duration = 0;
      return true;
    },
    active: () => duration > 0,
    cancel() { duration = 0; },
  };
}

/** Low rubble can be stepped over. Larger basalt rocks need a route around them. */
export function lunarRockFootprints(camp: THREE.Object3D): THREE.Box3[] {
  const footprints: THREE.Box3[] = [];
  const instance = new THREE.Matrix4();
  const world = new THREE.Matrix4();
  const bounds = new THREE.Box3();
  const size = new THREE.Vector3();
  camp.updateMatrixWorld(true);
  camp.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (!materials.some(material => /fractured basalt rock/i.test(material.name))) return;
    object.geometry.computeBoundingBox();
    const local = object.geometry.boundingBox;
    if (!local) return;
    const instanced = object instanceof THREE.InstancedMesh;
    const count = instanced ? object.count : 1;
    for (let index = 0; index < count; index++) {
      world.copy(object.matrixWorld);
      if (instanced) {
        object.getMatrixAt(index, instance);
        world.multiply(instance);
      }
      bounds.copy(local).applyMatrix4(world).getSize(size);
      if (size.y >= .55 && Math.min(size.x, size.z) >= .38) footprints.push(bounds.clone());
    }
  });
  return footprints;
}
