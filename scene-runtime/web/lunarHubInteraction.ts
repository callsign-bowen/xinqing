import * as THREE from 'three';
import { createCompanionTravel } from './companionTravel.ts';
import { createSceneCanvas } from './sceneCanvas.ts';

const hubRooms = [
  { name: '冥想空间', section: 'Habitat 01', bearing: -76 },
  { name: '太空旅行空间', section: 'Habitat 02', bearing: -35 },
  { name: '心理成长室', section: 'Laboratory', bearing: 35 },
  { name: '人格测试空间', section: 'Power module', bearing: 76 },
] as const;
export type LunarHubRoomName = typeof hubRooms[number]['name'];

const corridorAxles = [...hubRooms.map(room => room.bearing), 180].map(degrees => {
  const angle = THREE.MathUtils.degToRad(degrees);
  return { sin: Math.sin(angle), cos: Math.cos(angle) };
});
const consoleClearance = 2.18;
const floorHeight = .032;

export function addLunarHubRoomSigns(layout: THREE.Object3D): void {
  const geometry = new THREE.PlaneGeometry(2.38, .43);
  for (const room of hubRooms) {
    const canvas = createSceneCanvas(600, 108);
    const context = canvas.getContext('2d');
    if (!context) continue;
    context.fillStyle = '#101f33';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.lineWidth = 4;
    context.strokeStyle = '#6197b2';
    context.strokeRect(3, 3, 594, 102);
    context.fillStyle = '#83d9f5';
    context.fillRect(24, 33, 7, 42);
    context.fillRect(569, 33, 7, 42);
    context.fillStyle = '#eafaff';
    context.font = '600 66px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(room.name, 300, 57, 500);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const sign = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }));
    const bearing = THREE.MathUtils.degToRad(room.bearing);
    sign.name = room.name;
    sign.userData.hubRoomName = room.name;
    sign.position.set(Math.sin(bearing) * 6.13, 2.94, -Math.cos(bearing) * 6.13);
    sign.rotation.y = -bearing;
    layout.add(sign);
  }
}

/** Match the modeled floor plan, with clearance for the astronaut's suit. */
export function lunarHubWalkable(x: number, z: number): boolean {
  const distance = Math.hypot(x, z);
  if (distance < consoleClearance) return false;
  if (distance <= 5.82) return true;
  return corridorAxles.some(({ sin, cos }) => {
    const width = x * cos + z * sin;
    const depth = x * sin - z * cos;
    return Math.abs(width) <= .64 && depth >= 5.67 && depth <= 9.01;
  });
}

export function createLunarHubInteraction(room: THREE.Scene, layout: THREE.Object3D, astronaut: THREE.Object3D) {
  const travel = createCompanionTravel(astronaut, {
    scene: room, speed: 2.15, accepts: lunarHubWalkable, heightAt: () => floorHeight,
    markerRadius: .21, markerColor: '#9ce7ff',
  });
  const geometry: THREE.Mesh[] = [];
  const panels: Array<{ mesh: THREE.Mesh; x: number; direction: number }> = [];
  const lockedRooms = new Map<THREE.Object3D, LunarHubRoomName>();
  layout.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    if (/^(lunar.ridge|canopy.glass)/i.test(object.name)) return;
    geometry.push(object);
    // GLTFLoader replaces spaces and punctuation in object names.
    const name = object.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const room = hubRooms.find(entry => object.userData.hubRoomName === entry.name ||
      name.startsWith(entry.section.toLowerCase().replaceAll(' ', '')));
    if (room) lockedRooms.set(object, room.name);
    if (/^HubExit(Left|Right)/.test(object.name)) {
      panels.push({ mesh: object, x: object.position.x, direction: object.name.startsWith('HubExitLeft') ? -1 : 1 });
    }
  });
  const seam = new THREE.Plane(new THREE.Vector3(0, 0, 1), -9.53);
  const doorHit = new THREE.Vector3();
  return {
    travel,
    enter() {
      astronaut.position.set(.54, floorHeight, 6.75);
      astronaut.rotation.y = Math.PI;
      room.add(astronaut);
      travel.goTo(new THREE.Vector3(.95, floorHeight, 2.75));
    },
    slideExit(amount: number) {
      for (const panel of panels) panel.mesh.position.x = panel.x + panel.direction * .79 * amount;
    },
    pick(ray: THREE.Raycaster) {
      const hit = ray.intersectObjects(geometry, false)[0];
      const name = hit?.object.name ?? '';
      if (/^(central.console|hologram)/i.test(name)) return { type: 'console' } as const;
      if (/^HubExit/.test(name)) return { type: 'exit' } as const;
      const door = ray.ray.intersectPlane(seam, doorHit);
      if (door && cameraDoorHit(ray, door, hit?.distance)) return { type: 'exit' } as const;
      const room = hit && lockedRooms.get(hit.object);
      if (room && hit.point.y > .1) return { type: 'room', name: room } as const;
      if (hit && hit.point.y < .09 && lunarHubWalkable(hit.point.x, hit.point.z)) {
        return { type: 'ground', point: hit.point } as const;
      }
      return undefined;
    },
  };
}

function cameraDoorHit(ray: THREE.Raycaster, point: THREE.Vector3, firstHit?: number): boolean {
  return ray.ray.origin.z < 9.53 && Math.abs(point.x) < .77 && point.y > .03 && point.y < 2.32
    && ray.ray.origin.distanceTo(point) <= (firstHit ?? Infinity) + .09;
}
