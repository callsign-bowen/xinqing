import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ScreenProp } from './screenProps';

export const CRYSTAL_LAYOUT = { x: 3.25, z: -3.7 };

export function disposeCrystal(root: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
  });
  materials.forEach(material => material.dispose());
  root.removeFromParent();
}

export async function loadOceanCrystal(signal: AbortSignal, groundY: number, camera: THREE.Vector3) {
  const response = await fetch('/models/ocean-crystal.glb', { signal });
  if (!response.ok) throw new Error(`水晶球加载失败（${response.status}）`);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const { scene: root } = await new GLTFLoader().parseAsync(bytes, new URL('/models/', document.baseURI).href);
  try {
    signal.throwIfAborted();
    const globe = root.getObjectByName('Crystal_Globe');
    if (!(globe instanceof THREE.Mesh)) throw new Error('水晶球模型缺少球面');
    root.position.set(CRYSTAL_LAYOUT.x, groundY, CRYSTAL_LAYOUT.z);
    root.rotation.y = Math.atan2(camera.x - root.position.x, camera.z - root.position.z);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 1.02), new THREE.MeshBasicMaterial());
    screen.position.copy(globe.position);
    screen.position.z += .25;
    screen.visible = false;
    root.add(screen);
    root.updateMatrixWorld(true);
    const prop: ScreenProp = {
      id: 'ocean-crystal', label: '水晶球', hitTarget: globe, screen, frame: root, shape: 'circle', fill: .72,
    };
    return { root, prop };
  } catch (error) { disposeCrystal(root); throw error; }
}
