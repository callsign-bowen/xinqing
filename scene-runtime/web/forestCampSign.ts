import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const campSignPosition = { x: 2.75, z: -1.75 };

export function createForestCampSign(floor: number, camera: THREE.Camera) {
  const root = new THREE.Group();
  root.position.set(campSignPosition.x, floor, campSignPosition.z);
  root.rotation.y = .19;
  const batches = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
  function material(color: string, roughness = .86) {
    const value = new THREE.MeshStandardMaterial({ color, roughness });
    batches.set(value, []);
    return value;
  }
  const timber = material('#775030');
  const board = material('#aa7444');
  const iron = material('#36382c');
  const amber = material('#ffcb70', .44);
  amber.emissive.set('#ffac49');
  amber.emissiveIntensity = .45;

  function piece(mat: THREE.MeshStandardMaterial, geometry: THREE.BufferGeometry, x: number, y: number, z: number, tilt = 0) {
    geometry.rotateZ(tilt).translate(x, y, z);
    batches.get(mat)!.push(geometry);
  }
  function box(mat: THREE.MeshStandardMaterial, width: number, height: number, depth: number, x: number, y: number, z: number, tilt = 0) {
    piece(mat, new THREE.BoxGeometry(width, height, depth), x, y, z, tilt);
  }
  box(timber, .16, 2, .17, -.52, 1, 0, -.026);
  box(timber, .16, 2, .17, .52, 1, 0, .023);
  box(timber, 1.42, .13, .28, 0, 1.97, 0, -.022);
  box(board, 1.17, .285, .13, 0, 1.78, .025, -.022);
  box(timber, 1.08, .025, .015, 0, 1.675, .096, -.022);
  box(iron, .045, .13, .045, 0, 1.57, .095);
  piece(iron, new THREE.CylinderGeometry(.06, .141, .095, 8), 0, 1.48, .095);
  piece(amber, new THREE.CylinderGeometry(.094, .11, .23, 8), 0, 1.32, .095);
  piece(iron, new THREE.CylinderGeometry(.12, .09, .063, 8), 0, 1.185, .095);
  for (const x of [-.089, .089]) box(iron, .02, .24, .035, x, 1.32, .147);
  for (const x of [-.46, .46]) piece(iron, new THREE.SphereGeometry(.032, 8, 5), x, 1.78 - x * .022, .095);
  const meshes = Array.from(batches, ([mat, geometries]) => {
    const mesh = new THREE.Mesh(mergeGeometries(geometries), mat);
    mesh.receiveShadow = mat !== amber;
    root.add(mesh);
    geometries.forEach(geometry => geometry.dispose());
    return mesh;
  });
  root.updateMatrixWorld(true);
  const projected = new THREE.Vector3();
  let previous = '';
  return {
    root,
    pick(ray: THREE.Raycaster) { return ray.intersectObjects(meshes, false).length > 0; },
    setLit(value: boolean) { amber.emissiveIntensity = value ? 2.4 : .45; },
    publish(send: (point: { visible: boolean; x: number; y: number }) => void, show: boolean) {
      projected.set(0, 1.79, .1).applyMatrix4(root.matrixWorld).project(camera);
      const visible = show && Math.abs(projected.x) < .97 && Math.abs(projected.y) < .97 && Math.abs(projected.z) < 1;
      const x = Math.round((projected.x + 1) * 500) / 1000;
      const y = Math.round((1 - projected.y) * 500) / 1000;
      const signature = visible ? `${x}:${y}` : '';
      if (previous !== signature) { previous = signature; send({ visible, x, y }); }
    },
    dispose() {
      root.removeFromParent();
      for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
    },
  };
}
