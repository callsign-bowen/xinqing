import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { screenFromModel } from './screenProps';

export const SHADOW_STAGE_POSITION = { x: -.95, z: -2.8 };

export function disposeShadowStage(root: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  root.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry.dispose();
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material);
  });
  materials.forEach(material => material.dispose());
  root.removeFromParent();
}

export async function loadShadowStage(signal: AbortSignal, floorY: number, cameraPosition: THREE.Vector3) {
  const response = await fetch('/models/forest-shadow-stage.glb', { signal });
  if (!response.ok) throw new Error(`皮影戏柜加载失败（${response.status}）`);
  const buffer = await response.arrayBuffer();
  signal.throwIfAborted();
  const { scene: root } = await new GLTFLoader().parseAsync(buffer, new URL('/models/', document.baseURI).href);
  try {
    signal.throwIfAborted();
    const left = root.getObjectByName('Curtain_Left');
    const right = root.getObjectByName('Curtain_Right');
    if (!left || !right) throw new Error('皮影戏柜缺少幕布');
    const prop = screenFromModel(root, { id: 'forest-shadow-stage', label: '皮影戏台', screenName: 'Shadow_Screen' });
    prop.style = 'shadow';
    prop.fill = .68;
    prop.reveal = progress => { left.scale.x = right.scale.x = 1 - .94*progress; };
    root.position.set(SHADOW_STAGE_POSITION.x, floorY, SHADOW_STAGE_POSITION.z);
    root.rotation.y = Math.atan2(cameraPosition.x - root.position.x, cameraPosition.z - root.position.z);
    root.traverse(node => { if (node instanceof THREE.Mesh) node.receiveShadow = true; });
    root.updateMatrixWorld(true);
    return { root, prop };
  } catch (error) { disposeShadowStage(root); throw error; }
}
