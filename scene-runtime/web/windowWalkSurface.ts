import * as THREE from 'three';
import { clearOfBoxes, createCompanionTravel } from './companionTravel';
import { createGroundSampler, pickWalkTarget } from './sceneNavigation';

function footprint(left: number, back: number, right: number, front: number): THREE.Box3 {
  return new THREE.Box3(new THREE.Vector3(left, 0, back), new THREE.Vector3(right, 1, front));
}

export function createWindowWalkSurface(scene: THREE.Scene, room: THREE.Object3D, kitten: THREE.Object3D, camera: THREE.Camera) {
  const tiles: THREE.Object3D[] = [];
  room.traverse(object => {
    if (object instanceof THREE.Mesh && /oak plank tone|natural woven jute/i.test(object.userData.name ?? object.name)) tiles.push(object);
  });
  const sampleFloor = createGroundSampler(tiles, .21);
  // Small seams between floorboards can be stepped over.
  const heightAt = (x: number, z: number) => sampleFloor(x, z) ?? sampleFloor(x + .008, z)
    ?? sampleFloor(x - .008, z) ?? sampleFloor(x, z + .008) ?? sampleFloor(x, z - .008);
  // The source room merges furnishings by material. Keep their footprints independent of those meshes.
  const furniture = [
    footprint(-5.45, -2.11, -3.40, 1.89), // sofa
    footprint(-2.64, -1.41, -.75, .15),   // coffee table
    footprint(4.57, -2.46, 5.65, 1.17),  // TV cabinet
    footprint(3.94, -3.58, 4.83, -2.74), // planter
  ];
  const accepts = (x: number, z: number) => clearOfBoxes(furniture, x, z, .18);
  const floorOffset = kitten.position.y - (heightAt(kitten.position.x, kitten.position.z) ?? .055);
  const travel = createCompanionTravel(kitten, {
    scene, heightAt, accepts, floorOffset, speed: 1.24, markerRadius: .15, markerColor: '#b58058', faceOnArrival: () => camera.position,
  });
  return {
    travel, floorOffset,
    pick: (ray: THREE.Raycaster) => pickWalkTarget(ray, [room], {
      roots: tiles, minUp: .8, accepts: point => accepts(point.x, point.z),
    }),
  };
}
