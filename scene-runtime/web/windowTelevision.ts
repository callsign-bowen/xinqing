import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { screenFromModel } from './screenProps';

export async function loadWindowTelevision(signal: AbortSignal, collect: (root: THREE.Object3D) => void) {
  const response = await fetch('/models/window-lcd.glb', { signal });
  if (!response.ok) throw new Error(`窗边电视加载失败（${response.status}）`);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const { scene: root } = await new GLTFLoader().parseAsync(bytes, new URL('/models/', document.baseURI).href);
  try {
    signal.throwIfAborted();
    const prop = screenFromModel(root, { id: 'window-lcd', label: '液晶电视', screenName: 'LCD_Screen' });
    root.name = 'Window wall-mounted LCD';
    // The cabinet spans z=-2.45 to 1.15. The wall's inner face is x=5.68.
    root.position.set(5.645, 2.45, -.65);
    root.rotation.y = -Math.PI / 2;
    prop.style = 'lcd';
    prop.fill = .78;
    collect(root);
    return { root, prop };
  } catch (error) {
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
    });
    throw error;
  }
}
