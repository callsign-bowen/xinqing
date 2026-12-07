import * as THREE from 'three';
import type { LunarFootprintMarker } from '../../web/kernel/api';

export type LunarOverviewMode = 'surface' | 'base' | 'hub';
export type OverviewPoint = { x: number; y: number };
export type LunarFootprintProjection = OverviewPoint & { id: number };

export function createLunarBaseOverview(base: THREE.Object3D, layout: THREE.Object3D, aspect: number, map: {
  camp: THREE.Object3D;
  ground: readonly THREE.Object3D[];
  features: readonly THREE.Object3D[];
  heightAt?(x: number, z: number): number | undefined;
}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0b1727');
  const camera = new THREE.PerspectiveCamera(46, aspect, .1, 230);
  function cloneBase() {
    const copy = base.clone();
    copy.getObjectByName('View through open airlock')?.removeFromParent();
    for (const name of ['AirlockDoorLeft', 'AirlockDoorRight']) {
      const door = copy.getObjectByName(name);
      if (door) door.position.x = 0;
    }
    return copy;
  }
  const exterior = cloneBase();
  exterior.position.set(0, .78, 0);
  exterior.rotation.set(0, 0, 0);
  exterior.scale.setScalar(1);
  const cutaway = layout.clone();
  const hidden: THREE.Object3D[] = [];
  cutaway.traverse(object => {
    if (/^(lunar.ridge|canopy|ceiling.collar)/i.test(object.name)) hidden.push(object);
  });
  hidden.forEach(object => object.removeFromParent());
  cutaway.position.y = .06;
  const surface = new THREE.Group();
  surface.name = 'Lunar terrain overview';
  const terrain = new THREE.Group();
  const bounds = new THREE.Box3();
  const featureTransform = new THREE.Matrix4();
  const skyMaterial = /earth|star|galaxy|sky/i;
  map.camp.updateWorldMatrix(true, true);
  function copyCampGeometry(original: THREE.Object3D): void {
    if (!(original instanceof THREE.Mesh)) return;
    const materials = Array.isArray(original.material) ? original.material : [original.material];
    if (materials.some(material => skyMaterial.test(material.name))) return;
    const copy = original.clone(false);
    featureTransform.copy(original.matrixWorld).decompose(copy.position, copy.quaternion, copy.scale);
    if (copy instanceof THREE.InstancedMesh && original instanceof THREE.InstancedMesh) {
      copy.instanceMatrix = original.instanceMatrix;
      copy.instanceColor = original.instanceColor;
    }
    terrain.add(copy);
  }
  map.camp.traverse(copyCampGeometry);
  for (const ground of map.ground) bounds.expandByObject(ground);
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-50, -1, -50), new THREE.Vector3(50, 2, 50));
  const stageBase = cloneBase();
  surface.add(terrain, stageBase);
  const features = new Map<THREE.Object3D, THREE.Object3D>();
  function addFeature(root: THREE.Object3D) {
    if (features.has(root)) return;
    root.updateWorldMatrix(true, true);
    const copy = root.clone();
    root.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
    features.set(root, copy);
    surface.add(copy);
  }
  map.features.forEach(addFeature);
  scene.add(exterior, cutaway, surface);
  const grid = new THREE.GridHelper(52, 52, '#3c627c', '#21394f');
  grid.position.y = -.12;
  scene.add(grid);
  const sky = new THREE.HemisphereLight('#e4f2ff', '#91a8ba', 1.82);
  const sun = new THREE.DirectionalLight('#eef4ff', 2.95);
  sun.position.set(-8, 16, 8);
  const rim = new THREE.DirectionalLight('#75b6f7', .6);
  rim.position.set(9, 5, -10);
  scene.add(sky, sun, rim);

  const campAnchor = new THREE.Vector3(-.9, 1.62, .55);
  const baseAnchor = base.localToWorld(new THREE.Vector3(0, 5.15, 0));
  const initialFocus = campAnchor.clone().lerp(baseAnchor, .48);
  initialFocus.y = 0;
  const worldSize = bounds.getSize(new THREE.Vector3());
  const fullExtent = Math.max(44, Math.hypot(worldSize.x, worldSize.z) * .56);
  const initialSurfaceExtent = Math.min(fullExtent, 44);
  const views = {
    surface: { focus: initialFocus.clone(), yaw: -.12, elevation: 1.01, extent: initialSurfaceExtent },
    base: { focus: new THREE.Vector3(0, 1.65, 0), yaw: -.58, elevation: .70, extent: 10.7 },
    hub: { focus: new THREE.Vector3(0, .35, 0), yaw: -.58, elevation: .70, extent: 11.2 },
  };
  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const before = new THREE.Vector3(), after = new THREE.Vector3(), projected = new THREE.Vector3();
  const footprintFloor = new WeakMap<LunarFootprintMarker, number>();
  const center = { x: 0, y: 0 };
  let mode: LunarOverviewMode = 'base';
  function update() {
    const { focus, yaw, elevation, extent } = views[mode];
    const radius = extent / (Math.tan(THREE.MathUtils.degToRad(camera.fov * .5)) * Math.min(1, camera.aspect));
    if (mode === 'surface') {
      focus.y = map.heightAt?.(focus.x, focus.z) ?? 0;
      plane.constant = -focus.y;
    }
    camera.near = mode === 'surface' ? Math.max(.08, radius / 1800) : .10;
    camera.far = mode === 'surface' ? radius + fullExtent * 2.65 + 80 : 230;
    camera.updateProjectionMatrix();
    const x = focus.x + radius * Math.sin(yaw) * Math.cos(elevation);
    const z = focus.z + radius * Math.cos(yaw) * Math.cos(elevation);
    const floor = mode === 'surface' ? (map.heightAt?.(x, z) ?? -Infinity) + 1.5 : -Infinity;
    camera.position.set(x, Math.max(floor, focus.y + radius * Math.sin(elevation)), z);
    camera.lookAt(focus);
    camera.updateMatrixWorld(true);
  }

  function onPlane(point: OverviewPoint, target: THREE.Vector3) {
    ray.setFromCamera(mouse.set(point.x, point.y), camera);
    return ray.ray.intersectPlane(plane, target);
  }

  function panToMatch(from: THREE.Vector3, to: THREE.Vector3) {
    const focus = views.surface.focus;
    focus.x = THREE.MathUtils.clamp(focus.x + from.x - to.x, bounds.min.x, bounds.max.x);
    focus.z = THREE.MathUtils.clamp(focus.z + from.z - to.z, bounds.min.z, bounds.max.z);
    update();
  }

  function setMode(next: LunarOverviewMode) {
    mode = next;
    exterior.visible = mode === 'base';
    cutaway.visible = mode === 'hub';
    surface.visible = mode === 'surface';
    grid.visible = mode !== 'surface';
    update();
  }
  setMode('base');

  return {
    scene, camera, setMode, addFeature,
    get isSurface() { return mode === 'surface'; },
    rotate(horizontal: number, vertical: number) {
      const view = views[mode];
      view.yaw += horizontal;
      view.elevation = THREE.MathUtils.clamp(view.elevation + vertical,
        mode === 'surface' ? .36 : -Math.PI / 2 + .015, Math.PI / 2 - .015);
      update();
    },
    pan(x: number, y: number) {
      if (mode === 'surface' && onPlane(center, before) && onPlane({ x, y }, after)) {
        panToMatch(before, after);
      }
    },
    zoom(delta: number, from: OverviewPoint = center, to: OverviewPoint = from) {
      const view = views[mode];
      const pinned = mode === 'surface' && onPlane(from, before);
      view.extent = THREE.MathUtils.clamp(view.extent * Math.exp(delta),
        mode === 'surface' ? 4.4 : 4.1, mode === 'surface' ? fullExtent : 19.6);
      update();
      if (pinned && onPlane(to, after)) panToMatch(pinned, after);
    },
    resetSurface() {
      Object.assign(views.surface, { yaw: -.12, elevation: 1.01, extent: initialSurfaceExtent });
      views.surface.focus.copy(initialFocus);
      update();
    },
    landmarks(width: number, height: number) {
      return [campAnchor, baseAnchor].map(anchor => {
        projected.copy(anchor).project(camera);
        return Math.abs(projected.x) < .91 && Math.abs(projected.y) < .91 && Math.abs(projected.z) < 1
          ? { x: Math.round((projected.x + 1) * width * .5), y: Math.round((1 - projected.y) * height * .5) }
          : null;
      });
    },
    footprints(markers: readonly LunarFootprintMarker[], width: number, height: number) {
      const visible: LunarFootprintProjection[] = [];
      if (mode === 'base') return visible;
      for (const marker of markers) {
        if (marker.area === 'surface') {
          if (mode !== 'surface') continue;
          const floor = footprintFloor.get(marker) ?? map.heightAt?.(marker.x, marker.z) ?? (marker.y - 1.65);
          footprintFloor.set(marker, floor);
          projected.set(marker.x, floor, marker.z);
        } else {
          projected.set(marker.x, .08, marker.z);
          if (mode === 'surface') {
            base.localToWorld(projected);
            projected.y = baseAnchor.y;
          }
        }
        projected.project(camera);
        if (Math.abs(projected.x) >= 1 || Math.abs(projected.y) >= 1 || Math.abs(projected.z) >= 1) continue;
        visible.push({ id: marker.id,
          x: Math.round((projected.x + 1) * width * .5),
          y: Math.round((1 - projected.y) * height * .5) });
      }
      return visible;
    },
    resize(nextAspect: number) {
      camera.aspect = nextAspect;
      update();
    },
    dispose() {
      grid.geometry.dispose();
      grid.material.dispose();
    },
  };
}
