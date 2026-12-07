import { loadSceneTexture } from './sceneCanvas';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { refineRoomMaterials } from './bedroomMaterials';
import { addSceneDog, type SceneDog } from './sceneDog';
import { loadSignalTv, type SignalTv } from './lunarSignalTv';
import { loadLunarWorkbench, lunarWorkbenchPose, type LunarWorkbench } from './lunarWorkbench';
import { createScreenWatch } from './screenWatch';
import { createAstronautBrain, type AstronautBrain } from './astronautBrain';
import { clearOfBoxes, createCompanionTravel, type CompanionTravel } from './companionTravel';
import { createLunarCameraApproach, lunarHopPath, lunarLongHopDistance, lunarRockFootprints } from './lunarExploration';
import { createLunarAirlock } from './lunarAirlock';
import { addLunarHubRoomSigns, createLunarHubInteraction } from './lunarHubInteraction';
import { createLunarBaseOverview, type LunarOverviewMode, type OverviewPoint } from './lunarBaseOverview';
import { companionHitSurface, type ChatMood } from './companionMotion';
import { createGroundSampler, pickWalkTarget } from './sceneNavigation';
import { createAstronautFace } from './astronautFace';
import { createWindowKittenMotion } from './windowKittenMotion';
import { loadWindowTelevision } from './windowTelevision';
import { createWindowWalkSurface } from './windowWalkSurface';
import type { LunarFootprintMarker, LunarFootprintPosition, LunarGroundFootprint } from '../../web/kernel/api';
import { createLunarGroundMarkers } from './lunarGroundMarkers';

export interface WindowViewport {
  resume(): void;
  pause(): void;
  resetView(): void;
  reactToReply(): void;
  greet(): void;
  greetDog(): boolean;
  talkDog(): boolean;
  /** 结束物件特写，回到原来的视角 */
  leaveScreen?(): boolean;
  closeWorkbenchDiary?(): void;
  focusWorkbench?(item: 'calendar' | 'diary'): void;
  setRocketProjection?(active: boolean): void;
  setExploring?(active: boolean): void;
  approachGuide?(): void;
  enterLunarBase?(): void;
  exitLunarBase?(): void;
  setLunarOverview?(mode: LunarOverviewMode | null): void;
  zoomLunarOverview?(amount: number, from?: OverviewPoint, to?: OverviewPoint): void;
  captureLunarFootprint?(requestId: string): void;
  setLunarFootprintMarkers?(markers: LunarFootprintMarker[]): void;
  setLunarGroundMarkers?(markers: LunarGroundFootprint[]): void;
  /** 聊天进行到哪一步，场景里的伙伴据此做动作（由当前伙伴决定怎么响应） */
  setChatMood?(mood: ChatMood): void;
  setChatPriority?(value: boolean): void;
  dispose(): void;
}

export type AmbientSceneKind = 'window' | 'lunar' | 'forest' | 'ocean';
export type WindowCompanion = 'dog' | 'kitten';

const interactive = 'button,a,input,textarea,select,summary,[contenteditable="true"],[role="button"],.screen-theater,.screen-theater-bar,.ai-messages,.ai-input-area,.ai-header,.ai-action-row,.ambient-controls,.ambient-speech';
const frameInterval = 1000 / 30;

export interface SceneSurface extends EventTarget {
  clientWidth: number;
  clientHeight: number;
  dataset: Record<string, string | undefined>;
  style: Pick<CSSStyleDeclaration, 'touchAction' | 'cursor'>;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getBoundingClientRect(): Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;
  setPointerCapture(pointer: number): void;
  hasPointerCapture(pointer: number): boolean;
  releasePointerCapture(pointer: number): void;
  focus(options?: FocusOptions): void;
}

export interface WorkerLunarSurface {
  canvas: OffscreenCanvas;
  devicePixelRatio(): number;
  reducedMotion: Pick<MediaQueryList, 'matches'>;
}

type WaitForSceneWork = (signal: AbortSignal, optional?: boolean) => Promise<void>;

async function loadCompressedRoom(url: string, signal: AbortSignal, label: string, beforeDecode?: WaitForSceneWork) {
  const draco = new DRACOLoader().setDecoderPath('/draco/').setWorkerLimit(2);
  try {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`${label}加载失败（${response.status}）。`);
    const bytes = await response.arrayBuffer();
    await beforeDecode?.(signal);
    signal.throwIfAborted();
    return await new GLTFLoader().setDRACOLoader(draco).parseAsync(bytes, new URL('/models/', location.href).href);
  } finally { draco.dispose(); }
}

/** A seated, full 360-degree view of the Blender room, independent of the chat workflow. */
export async function createWindowViewport(host: HTMLElement, surface: HTMLElement, kind: AmbientSceneKind = 'window', cancellation?: AbortSignal, companion: WindowCompanion = 'kitten', waitForSceneWork?: WaitForSceneWork): Promise<WindowViewport> {
  if(kind==='ocean'){const {createOceanAmbientViewport}=await import('./oceanAmbientViewport');cancellation?.throwIfAborted();return createOceanAmbientViewport(host,surface,cancellation);}
  if(kind==='forest'){const {createFrameSceneViewport}=await import('./frameSceneViewport');cancellation?.throwIfAborted();return createFrameSceneViewport(host,surface,cancellation);}
  return createAmbientViewport(host, surface, kind, cancellation, companion, waitForSceneWork);
}

export function createWorkerLunarViewport(surface: SceneSurface, options: WorkerLunarSurface, signal: AbortSignal, waitForSceneWork: WaitForSceneWork): Promise<WindowViewport> {
  return createAmbientViewport(surface, surface, 'lunar', signal, 'kitten', waitForSceneWork, options);
}

async function createAmbientViewport(host: SceneSurface, surface: SceneSurface, kind: 'window' | 'lunar', cancellation?: AbortSignal, companion: WindowCompanion = 'kitten', waitForSceneWork?: WaitForSceneWork, worker?: WorkerLunarSurface): Promise<WindowViewport> {
  const lunar = kind === 'lunar';
  const mobileLunar = lunar && (Boolean(worker) || matchMedia('(pointer: coarse), (max-width: 768px)').matches);
  const hidden = () => !worker && document.hidden;
  const requestFrame = globalThis.requestAnimationFrame?.bind(globalThis) ?? ((callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
  const cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis) ?? clearTimeout;
  const waitForMobileWork = mobileLunar ? waitForSceneWork : undefined;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(lunar ? '#030711' : '#cbdde6');
  if (!lunar) scene.fog = new THREE.Fog('#cbdde6', 90, 420);
  const camera = new THREE.PerspectiveCamera(54, 1, .08, lunar ? 1400 : 800);
  if (lunar) {
    camera.position.set(-.8, 1.65, 5.2);
    camera.lookAt(-1, .7, -25);
  } else if (companion === 'dog') {
    camera.position.set(1.6, 1.85, 4.3);
    camera.lookAt(0, 1.9, -4.3);
  } else {
    camera.position.set(1.1, 1.65, 3.0);
    camera.lookAt(0, .40, -4.3);
  }
  const startRotation = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  const campCamera = camera.position.clone();
  const rotation = new THREE.Euler(0, 0, 0, 'YXZ');
  const abort = new AbortController();
  const groundMarkers = lunar ? createLunarGroundMarkers() : undefined;
  if (groundMarkers) scene.add(groundMarkers.ground);
  const cancelledExternally = () => dispose();
  const oldTabindex = surface.getAttribute('tabindex');
  const oldLabel = surface.getAttribute('aria-label');
  const oldTouchAction = surface.style.touchAction;
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const instanceBatches = new Set<THREE.InstancedMesh>();
  let renderer: THREE.WebGLRenderer | undefined;
  let environment: THREE.WebGLRenderTarget | undefined;
  let resizeObserver: ResizeObserver | undefined;
  let model: THREE.Object3D | undefined;
  let dog: SceneDog | undefined;
  let companionObject: THREE.Object3D | undefined;
  let pressX=0,pressY=0,wasDrag=false;
  let targetFov = 54, dogFocus = false, returnYaw = 0, returnPitch = 0;
  let animateKitten: ((time: number) => void) | undefined;
  let kittenAnchor: THREE.Object3D | undefined;
  let animationTime = 0, animationTick = 0, greetRequested = true;
  let kittenMotion: ReturnType<typeof createWindowKittenMotion> | undefined;
  let kittenWalk: ReturnType<typeof createWindowWalkSurface> | undefined;
  let kittenShadow: THREE.Object3D | undefined;
  let astronautBrain: AstronautBrain | undefined;
  let exploration: { travel: CompanionTravel; approach: ReturnType<typeof createLunarCameraApproach> } | undefined;
  let rockFootprints: THREE.Box3[] | undefined;
  const lunarPropFootprints: THREE.Box3[] = [];
  let astronautHitTargets: THREE.Object3D[] | undefined;
  const projectedAnchor = new THREE.Vector3();
  let loaded = false, disposed = false, active = false, contextLost = false;
  let firstFrameDrawn = false;
  let startLunarDetails: (() => void) | undefined;
  let detailTimer: ReturnType<typeof setTimeout> | undefined;
  let chatMood: ChatMood = 'idle';
  let chatPriority = false;
  let frame = 0, lastFrame = -Infinity, dirty = true;
  let targetYaw = 0, targetPitch = 0, yaw = 0, pitch = 0;
  let pointer: number | undefined, pointerX = 0, pointerY = 0;
  const reducedMotion = worker?.reducedMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)');
  const screenWatch = createScreenWatch(host, camera, reducedMotion);
  const pickRay = new THREE.Raycaster();

  function rayFrom(event: PointerEvent): THREE.Raycaster {
    const rect = host.getBoundingClientRect();
    camera.updateMatrixWorld(true);
    pickRay.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), camera);
    return pickRay;
  }

  const lunarGround: THREE.Mesh[] = [];
  let lunarBaseBounds: THREE.Box3 | undefined;
  let baseEntry: ReturnType<typeof createLunarAirlock>;
  let lunarBase: THREE.Object3D | undefined;
  let hubRoom: THREE.Scene | undefined;
  let hubLayout: THREE.Object3D | undefined;
  let hubInteraction: ReturnType<typeof createLunarHubInteraction> | undefined;
  let baseOverview: ReturnType<typeof createLunarBaseOverview> | undefined;
  let overviewOpen = false;
  let previousMapLandmarks = '';
  let footprintMarkers: LunarFootprintMarker[] = [];
  let previousFootprintProjection = '';
  const lunarMapFeatures: THREE.Object3D[] = [];
  let airlockPreview: THREE.WebGLRenderTarget | undefined;
  let previousDoorAnchor = '';
  const projectedDoor = new THREE.Vector3();
  let workbench: LunarWorkbench | undefined;
  let workbenchBounds: THREE.Box3 | undefined;
  let workbenchFocused = false;
  let calendarFocused = false;
  let diaryFocused = false;
  let rocket: THREE.Object3D | undefined;
  let rocketBounds: THREE.Box3 | undefined;
  let rocketGlass: THREE.MeshStandardMaterial | undefined;
  const rocketWindow = new THREE.Vector3();
  const projectedWindow = new THREE.Vector3();
  const rocketLabelAnchor = new THREE.Vector3();
  let previousRocketAnchor = '';
  let previousWorkbenchAnchors = '';
  function lunarWalkTarget(ray: THREE.Raycaster): THREE.Vector3 | undefined {
    return pickWalkTarget(ray, scene.children, {
      roots: lunarGround,
      accepts(point) {
        const overFootprint = (box: THREE.Box3) => point.x > box.min.x && point.x < box.max.x && point.z > box.min.z && point.z < box.max.z;
        return !(workbenchBounds && overFootprint(workbenchBounds))
          && !(rocketBounds && overFootprint(rocketBounds))
          && !(lunarBaseBounds && overFootprint(lunarBaseBounds))
          && !screenWatch.props.some(prop => overFootprint(new THREE.Box3().setFromObject(prop.hitTarget).expandByScalar(.2)));
      },
    });
  }
  let showTargetMarker: ((point: THREE.Vector3) => void) | undefined;
  let hideTargetMarker: (() => void) | undefined;

  function setExploring(enabled: boolean): void {
    const brain = astronautBrain;
    if (!brain || disposed || enabled === Boolean(exploration) || (enabled && (!active || screenWatch.active))) return;
    const astronaut = brain.root;
    releasePointer();
    hideTargetMarker?.();
    if (enabled) {
      rockFootprints ??= model ? lunarRockFootprints(model) : [];
      const rocks = rockFootprints;
      const travel = createCompanionTravel(astronaut, {
        scene, speed: 4.2, heightAt: brain.groundHeight,
        accepts: (x, z) => clearOfBoxes(rocks, x, z, .17) && clearOfBoxes(lunarPropFootprints, x, z, .27),
        search: { detourCells: 22, maxNodes: 2600 },
        alternatePath: (from, to, longHop) => lunarHopPath(from, to, brain.groundHeight, [...rocks, ...lunarPropFootprints], longHop),
        markerRadius: .28, markerColor: '#8fe3ff',
      });
      brain.setExploring(true);
      astronaut.position.y = brain.groundHeight(astronaut.position.x, astronaut.position.z) ?? astronaut.position.y;
      exploration = { travel, approach: createLunarCameraApproach(camera, brain.groundHeight, rocks, lunarPropFootprints) };
    } else {
      exploration?.travel.dispose();
      exploration = undefined;
      camera.position.copy(campCamera);
      brain.setExploring(false);
      camera.quaternion.setFromEuler(startRotation);
      targetYaw = yaw = 0;
      targetPitch = pitch = 0;
    }
    host.dispatchEvent(new CustomEvent('ambient-exploration', { detail: enabled }));
    dirty = true; schedule();
  }

  function approachGuide(): void {
    if (!active || disposed || !exploration || !astronautBrain) return;
    releasePointer();
    exploration.approach.start(astronautBrain.root);
    dirty = true; schedule();
  }

  function syncSceneLook(): void {
    rotation.setFromQuaternion(camera.quaternion, 'YXZ');
    targetYaw = yaw = rotation.y - startRotation.y;
    targetPitch = pitch = rotation.x - startRotation.x;
  }

  function interruptApproach(): void {
    if (!exploration?.approach.active()) return;
    exploration.approach.cancel();
    syncSceneLook();
  }

  function enterLunarBase(): void {
    if (!active || disposed || screenWatch.active || !baseEntry || baseEntry.locked || baseEntry.inside) return;
    interruptApproach();
    releasePointer();
    host.dispatchEvent(new Event('ambient-rocket-dismiss'));
    void baseEntry.enter();
  }

  function exitLunarBase(): void {
    if (!baseEntry?.inside || baseEntry.locked || overviewOpen) return;
    releasePointer();
    hubInteraction?.travel.goTo(new THREE.Vector3(-.43, .032, 8.91));
    baseEntry.exit();
  }

  function setLunarOverview(mode: LunarOverviewMode | null): void {
    if (!active || disposed || !baseEntry?.inside || baseEntry.locked || !lunarBase || !hubLayout || !model) return;
    if (mode) {
      baseOverview ??= createLunarBaseOverview(lunarBase, hubLayout, camera.aspect, {
        camp: model, ground: lunarGround, features: lunarMapFeatures,
        heightAt: (x, z) => astronautBrain?.groundHeight(x, z),
      });
      baseOverview.setMode(mode);
    }
    overviewOpen = mode !== null;
    if (!overviewOpen && renderer) renderer.shadowMap.needsUpdate = true;
    releasePointer();
    host.dispatchEvent(new CustomEvent('ambient-base-overview', { detail: mode }));
    dirty = true; schedule();
  }

  function zoomLunarOverview(amount: number, from?: OverviewPoint, to?: OverviewPoint): void {
    if (!overviewOpen || !baseOverview || !Number.isFinite(amount)) return;
    releasePointer();
    baseOverview.zoom(amount, from, to);
    dirty = true; schedule();
  }

  function addLunarMapFeature(root: THREE.Object3D): void {
    lunarMapFeatures.push(root);
    baseOverview?.addFeature(root);
  }

  function publishMapLandmarks(): void {
    const points = overviewOpen && baseOverview?.isSurface ? baseOverview.landmarks(host.clientWidth, host.clientHeight) : null;
    const signature = points ? JSON.stringify(points) : '';
    if (signature === previousMapLandmarks) return;
    previousMapLandmarks = signature;
    host.dispatchEvent(new CustomEvent('ambient-map-landmarks', { detail: points }));
  }

  function captureLunarFootprint(requestId: string): void {
    const { x, y, z } = camera.position;
    const position: LunarFootprintPosition | null = lunar && active && !disposed && !overviewOpen
      && !baseEntry?.locked && !screenWatch.active
      ? { area: baseEntry?.inside ? 'hub' : 'surface', x, y, z } : null;
    host.dispatchEvent(new CustomEvent('ambient-footprint-position', { detail: { requestId, position } }));
  }

  function setLunarFootprintMarkers(markers: LunarFootprintMarker[]): void {
    footprintMarkers = markers;
    previousFootprintProjection = '';
    dirty = true; schedule();
  }

  function setLunarGroundMarkers(markers: LunarGroundFootprint[]): void {
    if (disposed || !groundMarkers) return;
    groundMarkers.set(markers, createGroundSampler(lunarGround, 40, .012));
    dirty = true; schedule();
  }

  function pickGroundFootprint(ray: THREE.Raycaster): number | undefined {
    if (overviewOpen || screenWatch.active || !groundMarkers) return undefined;
    const inside = !!baseEntry?.inside;
    const blockers = inside ? [hubLayout] : [model, lunarBase, astronautBrain?.root];
    return groundMarkers.pick(ray, inside, blockers.filter((object): object is THREE.Object3D => !!object));
  }

  function publishFootprintProjection(): void {
    if (!overviewOpen || !baseOverview) return;
    const points = baseOverview.footprints(footprintMarkers, host.clientWidth, host.clientHeight);
    const signature = JSON.stringify(points);
    if (signature === previousFootprintProjection) return;
    previousFootprintProjection = signature;
    host.dispatchEvent(new CustomEvent('ambient-footprint-projection', { detail: points }));
  }

  function useHubFloor(ray: THREE.Raycaster): void {
    const hit = hubInteraction?.pick(ray);
    if (hit?.type === 'exit') exitLunarBase();
    else if (hit?.type === 'console') setLunarOverview('surface');
    else if (hit?.type === 'room') host.dispatchEvent(new CustomEvent('ambient-hub-room-locked', { detail: hit.name }));
    else if (hit?.type === 'ground' && hubInteraction?.travel.goTo(hit.point)) {
      dirty = true; schedule();
    }
  }

  function publishDoorAnchor(): void {
    if (!baseEntry) return;
    const anchor = !screenWatch.active && baseEntry.visibleLocation();
    let point: OverviewPoint | null = null;
    if (anchor) {
      projectedDoor.copy(anchor).project(camera);
      if (Math.abs(projectedDoor.x) < .92 && Math.abs(projectedDoor.y) < .86 && Math.abs(projectedDoor.z) < 1) {
        point = { x: Math.round((projectedDoor.x + 1) * host.clientWidth / 2),
          y: Math.round((1 - projectedDoor.y) * host.clientHeight / 2) };
      }
    }
    const signature = point ? `${point.x}:${point.y}` : '';
    if (signature === previousDoorAnchor) return;
    previousDoorAnchor = signature;
    host.dispatchEvent(new CustomEvent('ambient-base-anchor', { detail: point }));
  }

  function moveExploration(ray: THREE.Raycaster): void {
    // In follow view the guide is in the foreground. Aim at the terrain behind it.
    const target = ray.intersectObjects(lunarGround, false)[0]?.point;
    const guide = astronautBrain?.root.position;
    if (!target || !guide || !exploration) {
      host.dispatchEvent(new Event('ambient-exploration-blocked'));
      return;
    }
    const distance = Math.hypot(target.x - guide.x, target.z - guide.z);
    if (distance < .15) return;
    const longHop = distance >= lunarLongHopDistance;
    if (!exploration.travel.goTo(target, longHop)) {
      host.dispatchEvent(new Event('ambient-exploration-blocked'));
      return;
    }
    interruptApproach();
    host.dispatchEvent(new Event('ambient-exploration-moving'));
    surface.style.cursor = '';
    dirty = true; schedule();
  }

  function leaveScreen(): boolean {
    if (overviewOpen) { setLunarOverview(null); return true; }
    if (baseEntry?.inside) { exitLunarBase(); return true; }
    if (baseEntry?.locked) return true;
    if (screenWatch.leave()) {
      if (workbenchFocused) {
        workbenchFocused = false;
        host.dispatchEvent(new CustomEvent('ambient-workbench-focus', { detail: false }));
        calendarFocused = false;
        diaryFocused = false;
        surface.focus({ preventScroll: true });
        workbench?.closeDiary();
      }
      dirty = true; schedule();
    }
    return screenWatch.active;
  }

  function closeWorkbenchDiary(): void {
    const desk = workbench;
    if (!desk || !diaryFocused) return;
    leaveScreen();
  }

  function turnWorkbenchCalendar(direction: 1 | -1): void {
    if (!screenWatch.focusArrived || diaryFocused || !workbench?.activate('calendar', reducedMotion.matches, direction)) return;
    dirty = true; schedule();
  }

  function openEmotionPage(): void {
    host.dispatchEvent(new Event('ambient-calendar-emotions'));
  }

  function publishRocketAnchor(): void {
    if (!rocketBounds) return;
    const point = rocketBounds.getCenter(rocketLabelAnchor);
    point.y = rocketBounds.min.y;
    point.project(camera);
    const visible = !exploration && !screenWatch.active && !baseEntry?.inside && !baseEntry?.locked
      && Math.abs(point.x) < .96 && Math.abs(point.y) < .96 && Math.abs(point.z) < 1;
    const x = visible ? Math.round((point.x + 1) * host.clientWidth / 2) : 0;
    const y = visible ? Math.round((1 - point.y) * host.clientHeight / 2) : 0;
    projectedWindow.copy(rocketWindow).project(camera);
    const windowX = Math.round((projectedWindow.x + 1) * host.clientWidth / 2);
    const windowY = Math.round((1 - projectedWindow.y) * host.clientHeight / 2);
    const signature = visible ? `${x}:${y}:${windowX}:${windowY}` : '';
    if (signature === previousRocketAnchor) return;
    previousRocketAnchor = signature;
    host.dispatchEvent(new CustomEvent('ambient-rocket-anchor', { detail: { visible, x, y, windowX, windowY } }));
  }

  function setRocketProjection(active: boolean): void {
    if (!rocketGlass) return;
    rocketGlass.emissiveIntensity = active ? 1.35 : 0;
    dirty = true; schedule();
  }

  function pickRocket(ray: THREE.Raycaster): boolean {
    if (!rocket) return false;
    const hit = ray.intersectObject(rocket, true)[0];
    if (!hit) return false;
    return ray.intersectObjects(scene.children, true).find(candidate => candidate.object.visible)?.object === hit.object;
  }

  function publishWorkbenchAnchors(): void {
    if (!workbench) return;
    const markers = [workbench.calendarAnchor, workbench.diaryAnchor].map(object => {
      object.getWorldPosition(projectedAnchor).project(camera);
      if (exploration || screenWatch.active || baseEntry?.inside || baseEntry?.locked
        || Math.abs(projectedAnchor.x) >= 1 || Math.abs(projectedAnchor.y) >= 1 || Math.abs(projectedAnchor.z) >= 1) return null;
      return { x: Math.round((projectedAnchor.x + 1) * host.clientWidth / 2), y: Math.round((1 - projectedAnchor.y) * host.clientHeight / 2) };
    });
    const signature = JSON.stringify(markers);
    if (signature === previousWorkbenchAnchors) return;
    previousWorkbenchAnchors = signature;
    host.dispatchEvent(new CustomEvent('ambient-workbench-anchors', { detail: markers }));
  }

  function focusWorkbench(item?: 'calendar' | 'diary'): void {
    const desk = workbench;
    if (!desk || desk.busy || exploration || baseEntry?.inside || baseEntry?.locked) return;
    const opened = item === 'diary'
      ? screenWatch.focus(desk.diaryPose, () => { desk.activate('diary', reducedMotion.matches); })
      : screenWatch.focus(item === 'calendar' ? desk.calendarPose : (fov, aspect) => lunarWorkbenchPose(desk.root, fov, aspect));
    if (!opened) return;
    diaryFocused = item === 'diary';
    calendarFocused = item === 'calendar';
    workbenchFocused = true;
    host.dispatchEvent(new CustomEvent('ambient-workbench-focus', { detail: true }));
    surface.style.cursor = '';
    dirty = true; schedule();
  }

  function collect(root: THREE.Object3D): void {
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line)) return;
      if (object instanceof THREE.InstancedMesh) instanceBatches.add(object);
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
      }
    });
  }

  function batchStaticMeshes(root: THREE.Object3D, label: string): void {
    root.updateMatrixWorld(true);
    const rootInverse = root.matrixWorld.clone().invert();
    const localMatrix = new THREE.Matrix4();
    const batches = new Map<string, THREE.Mesh[]>();
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh || object instanceof THREE.SkinnedMesh || Array.isArray(object.material) || object.children.length) return;
      const key = `${object.geometry.uuid}:${object.material.uuid}:${object.castShadow}:${object.receiveShadow}`;
      const batch = batches.get(key) || [];
      batch.push(object); batches.set(key, batch);
    });
    for (const objects of batches.values()) {
      if (objects.length < 4) continue;
      const first = objects[0];
      const instanced = new THREE.InstancedMesh(first.geometry, first.material, objects.length);
      instanced.name = `${label} | ${first.name}`;
      instanced.castShadow = first.castShadow;
      instanced.receiveShadow = first.receiveShadow;
      objects.forEach((object, index) => {
        localMatrix.multiplyMatrices(rootInverse, object.matrixWorld);
        instanced.setMatrixAt(index, localMatrix);
        object.removeFromParent();
      });
      instanced.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      instanced.instanceMatrix.needsUpdate = true;
      instanced.computeBoundingBox(); instanced.computeBoundingSphere();
      root.add(instanced); instanceBatches.add(instanced);
    }
  }

  function releasePointer(): void {
    if (pointer !== undefined) {
      try { if (surface.hasPointerCapture(pointer)) surface.releasePointerCapture(pointer); } catch { /* The browser may already have cancelled this pointer. */ }
      pointer = undefined;
    }
    delete surface.dataset.dragging;
  }

  function pause(): void {
    active = false;
    dog?.closeChat();
    lastFrame = -Infinity;
    animationTick = 0;
    cancelFrame(frame); frame = 0;
    releasePointer();
    surface.style.touchAction = oldTouchAction;
  }

  function disposeAssets(): void {
    instanceBatches.forEach(batch => batch.dispose()); instanceBatches.clear();
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(material => material.dispose());
    textures.forEach(texture => texture.dispose());
    geometries.clear(); materials.clear(); textures.clear();
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    cancellation?.removeEventListener('abort', cancelledExternally);
    pause(); abort.abort(); clearTimeout(loadTimeout); clearTimeout(detailTimer);
    startLunarDetails = undefined;
    resizeObserver?.disconnect();
    surface.removeEventListener('pointerdown', pointerDown as EventListener);
    surface.removeEventListener('pointermove', pointerMove as EventListener);
    surface.removeEventListener('pointerup', pointerEnd as EventListener);
    surface.removeEventListener('pointercancel', pointerEnd as EventListener);
    surface.removeEventListener('lostpointercapture', pointerEnd as EventListener);
    surface.removeEventListener('keydown', keyDown as EventListener);
    if (worker) host.removeEventListener('scene-resize', resize);
    else {
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', visibilityChanged);
    }
    renderer?.domElement.removeEventListener('webglcontextlost', loseContext);
    if (oldTabindex === null) surface.removeAttribute('tabindex'); else surface.setAttribute('tabindex', oldTabindex);
    if (oldLabel === null) surface.removeAttribute('aria-label'); else surface.setAttribute('aria-label', oldLabel);
    if (model) collect(model);
    dog?.dispose();
    screenWatch.dispose();
    airlockPreview?.dispose();
    hubInteraction?.travel.dispose();
    baseOverview?.dispose();
    groundMarkers?.dispose();
    exploration?.travel.dispose();
    astronautBrain?.dispose();
    kittenMotion?.dispose();
    kittenWalk?.travel.dispose();
    disposeAssets();
    scene.environment = null;
    environment?.dispose();
    scene.clear();
    renderer?.renderLists.dispose();
    renderer?.dispose();
    if (!worker) (renderer?.domElement as HTMLCanvasElement | undefined)?.remove();
  }

  function loseContext(event: Event): void {
    event.preventDefault(); contextLost = true;
    const wasLoaded = loaded;
    host.dataset.viewportState = 'error';
    dispose();
    // Reveal the static image underneath; errors after initialization cannot reject its resolved promise.
    if (wasLoaded) host.dispatchEvent(new CustomEvent('ambient-viewport-error', { detail: new Error('三维场景的图形连接已中断。') }));
  }

  function schedule(): void {
    if (active && !disposed && !hidden() && !frame) frame = requestFrame(render);
  }

  function render(now: number): void {
    frame = 0;
    if (!active || disposed || !renderer || hidden()) return;
    const interval = mobileLunar && pointer === undefined ? 1000 / (chatPriority && !exploration ? 10 : 20) : frameInterval;
    if (now - lastFrame < interval) { schedule(); return; }
    const elapsed = Number.isFinite(lastFrame) ? Math.max(0, (now - lastFrame) / 1000) : 0;
    const dt = Math.min(.1, elapsed);
    lastFrame = now;
    const speed = reducedMotion.matches ? 1 : .42;
    yaw += (targetYaw - yaw) * speed;
    pitch += (targetPitch - pitch) * speed;
    const rotating = Math.abs(targetYaw - yaw) + Math.abs(targetPitch - pitch) > .0001;
    if (!rotating) {
      yaw = targetYaw; pitch = targetPitch;
      // Rebase after full turns without changing the visible direction.
      const turns = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2;
      yaw -= turns; targetYaw -= turns;
    }
    const flying = screenWatch.update(now);
    if (!screenWatch.active && !exploration?.approach.active() && !baseEntry?.locked) {
      rotation.set(startRotation.x + pitch, startRotation.y + yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(rotation);
    }
    const zooming = Math.abs(camera.fov - targetFov) > .01;
    if (zooming) { camera.fov += (targetFov - camera.fov) * speed; camera.updateProjectionMatrix(); }
    dog?.update(dt);
    const workbenchAnimating = workbench?.update(now);
    const moving = rotating || zooming || flying || workbenchAnimating || Boolean(dog?.isActive());
    const animate = Boolean(animateKitten) && !reducedMotion.matches && !baseEntry?.inside && !baseEntry?.locked;
    const walk = kittenWalk?.travel;
    const traveled = !screenWatch.active && walk?.update(Math.min(.24, elapsed));
    if (traveled && companionObject && kittenShadow && kittenWalk) {
      kittenShadow.position.copy(companionObject.position);
      kittenShadow.position.y += .007 - kittenWalk.floorOffset;
    }
    if (traveled) dirty = true;
    let guideCameraMoving = false;
    if (baseEntry?.inside && hubInteraction && astronautBrain) {
      const indoorTravel = hubInteraction.travel;
      if (indoorTravel.update(Math.min(.24, elapsed))) {
        if (!mobileLunar && !overviewOpen) renderer.shadowMap.needsUpdate = true;
        dirty = true;
      }
      astronautBrain.updateExploration(reducedMotion.matches ? 0 : dt, indoorTravel.moving() && !reducedMotion.matches);
    }
    if (exploration && astronautBrain && !baseEntry?.inside && !baseEntry?.locked) {
      const { travel, approach } = exploration;
      const onRoute = travel.moving();
      if (travel.update(Math.min(.24, elapsed))) dirty = true;
      guideCameraMoving = approach.update(astronautBrain.root, dt);
      if (guideCameraMoving && !approach.active()) syncSceneLook();
      astronautBrain.updateExploration(reducedMotion.matches ? 0 : dt, onRoute && !reducedMotion.matches);
      if (guideCameraMoving) dirty = true;
    }
    const airlockMoving = baseEntry?.update(Math.min(.24, elapsed));
    if (airlockMoving) {
      if (!baseEntry?.locked) syncSceneLook();
      dirty = true;
    }
    const kittenAnimating = Boolean(kittenMotion && (!reducedMotion.matches || kittenMotion.hasTransientMotion()));
    if (kittenMotion) {
      const pose = kittenMotion.update(dt, reducedMotion.matches, !screenWatch.active && walk?.moving());
      if (host.dataset.kittenPose !== pose) { host.dataset.kittenPose = pose; dirty = true; }
      if (kittenAnimating) dirty = true;
    }
    if (animate) {
      if (animationTick) animationTime += Math.min((now - animationTick) / 1000, .1);
      animationTick = now;
      animateKitten!(animationTime);
      dirty = true;
    }
    if (dirty || moving) {
      try {
        if (overviewOpen && baseOverview) renderer.render(baseOverview.scene, baseOverview.camera);
        else renderer.render(baseEntry?.room ?? scene, camera);
        dirty = false;
        publishDoorAnchor();
        publishMapLandmarks();
        publishFootprintProjection();
        publishRocketAnchor();
        publishWorkbenchAnchors();
        if (lunar && !firstFrameDrawn) {
          firstFrameDrawn = true;
          host.dispatchEvent(new Event('ambient-first-frame'));
        }
        if (startLunarDetails && detailTimer === undefined) {
          detailTimer = setTimeout(() => {
            detailTimer = undefined;
            if (!active || hidden() || disposed) return;
            const start = startLunarDetails;
            startLunarDetails = undefined;
            start?.();
          }, 0);
        }
        if (kittenAnchor) {
          kittenAnchor.getWorldPosition(projectedAnchor).project(camera);
          host.dispatchEvent(new CustomEvent('ambient-kitten-anchor', { detail: {
            x: (projectedAnchor.x + 1) * host.clientWidth / 2,
            y: (1 - projectedAnchor.y) * host.clientHeight / 2,
            visible: !exploration && !baseEntry?.inside && !baseEntry?.locked && Math.abs(projectedAnchor.x) < 1 && Math.abs(projectedAnchor.y) < 1 && Math.abs(projectedAnchor.z) < 1,
          } }));
        }
      }
      catch {
        host.dataset.viewportState = 'error'; dispose();
        host.dispatchEvent(new CustomEvent('ambient-viewport-error', { detail: new Error('三维场景暂时无法显示。') }));
        return;
      }
    }
    // Animate only while the scene is open; reduced-motion users retain the static pose.
    if (moving || animate || kittenAnimating || guideCameraMoving || airlockMoving
      || (baseEntry?.inside && hubInteraction?.travel.active())
      || (!baseEntry?.inside && !baseEntry?.locked && exploration?.travel.active())
      || (!screenWatch.active && walk?.active())) { dirty = true; schedule(); }
  }

  function resize(): void {
    if (!renderer || disposed || !host.clientWidth || !host.clientHeight) return;
    const width = host.clientWidth, height = host.clientHeight;
    camera.aspect = width / height;
    baseOverview?.resize(camera.aspect);
    targetFov = baseEntry?.inside ? (width < height ? 77 : 68) : dogFocus ? 34 : width < height ? 70 : 54;
    if (!dogFocus) camera.fov = targetFov;
    camera.updateProjectionMatrix();
    const ratio = Math.min((worker ? worker.devicePixelRatio() : window.devicePixelRatio) || 1, mobileLunar ? 1.25 : 1.5);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    if (renderer.domElement.width !== Math.floor(width * ratio) || renderer.domElement.height !== Math.floor(height * ratio)) {
      renderer.setSize(width, height, false);
    }
    screenWatch.resize();
    dirty = true; schedule();
  }

  function allowedTarget(target: EventTarget | null): boolean {
    return Boolean(worker) || !(target instanceof Element) || !target.closest(interactive);
  }

  function pointerDown(event: PointerEvent): void {
    if (!active || disposed || pointer !== undefined || !event.isPrimary || event.button !== 0 || !allowedTarget(event.target)) return;
    if (baseEntry?.locked) return;
    if (screenWatch.active && (!screenWatch.focusArrived || diaryFocused)) return;
    pointer = event.pointerId; pointerX = pressX = event.clientX; pointerY = pressY = event.clientY;wasDrag=false;
    try { surface.setPointerCapture(pointer); } catch { /* Drag still works while the pointer remains over the surface. */ }
    surface.dataset.dragging = 'true';
    // Do not blur an active chat draft or dismiss its software keyboard just to move the view.
    if (worker || !(document.activeElement instanceof Element) || !document.activeElement.matches('input,textarea,[contenteditable="true"]')) surface.focus({ preventScroll: true });
  }

  function changeView(dx: number, dy: number): void {
    if (overviewOpen && baseOverview) {
      baseOverview.rotate(dx, -dy);
      dirty = true; schedule();
      return;
    }
    interruptApproach();
    targetYaw += dx;
    const pitchLimit = THREE.MathUtils.degToRad(82);
    targetPitch = THREE.MathUtils.clamp(targetPitch + dy, -pitchLimit - startRotation.x, pitchLimit - startRotation.x);
    dirty = true; schedule();
  }

  function pointerMove(event: PointerEvent): void {
    if (baseEntry?.locked) return;
    if (lunar && pointer === undefined && active && event.pointerType === 'mouse'
      && pickGroundFootprint(rayFrom(event)) !== undefined) { surface.style.cursor = 'pointer'; return; }
    if (baseEntry?.inside && pointer === undefined && active && event.pointerType === 'mouse') {
      const hit = overviewOpen ? undefined : hubInteraction?.pick(rayFrom(event));
      surface.style.cursor = hit?.type === 'exit' || hit?.type === 'console' || hit?.type === 'room' ? 'pointer' : '';
      return;
    }
    if (baseEntry && !baseEntry.inside && !screenWatch.active && pointer === undefined && active && event.pointerType === 'mouse') {
      if (baseEntry.pick(rayFrom(event))) { surface.style.cursor = 'pointer'; return; }
      if (exploration) surface.style.cursor = '';
    }
    if (screenWatch.focusArrived && pointer === undefined && active && event.pointerType === 'mouse') {
      surface.style.cursor = !diaryFocused && workbench && !workbench.busy && workbench.itemAt(workbench.pick(rayFrom(event))) ? 'pointer' : '';
      return;
    }
    if (pointer === undefined && active && !exploration && !screenWatch.active && (screenWatch.props.length || workbench || rocket) && event.pointerType === 'mouse') {
      const ray = rayFrom(event);
      surface.style.cursor = pickRocket(ray) || screenWatch.pick(ray) || (workbench && ray.intersectObject(workbench.root, true).length) ? 'pointer' : '';
      return;
    }
    if (event.pointerId !== pointer || !active) return;
    if(Math.hypot(event.clientX-pressX,event.clientY-pressY)>7)wasDrag=true;
    if (screenWatch.active) return;
    if ((exploration || baseEntry?.inside) && !wasDrag) return;
    // One screen-width swipe turns about 180 degrees on both phones and desktops.
    const sensitivity = Math.PI / Math.max(320, host.clientWidth);
    const dx = event.clientX - pointerX, dy = event.clientY - pointerY;
    if (overviewOpen && baseOverview?.isSurface) {
      baseOverview.pan(dx * 2 / Math.max(1, host.clientWidth), -dy * 2 / Math.max(1, host.clientHeight));
      dirty = true; schedule();
    } else changeView(dx * sensitivity, dy * sensitivity * .8);
    pointerX = event.clientX; pointerY = event.clientY;
    event.preventDefault();
  }

  function pointerEnd(event: PointerEvent): void {
    const clicked = event.type === 'pointerup' && event.pointerId === pointer && !wasDrag
      && Math.hypot(event.clientX - pressX, event.clientY - pressY) <= 7 && active
      && (!screenWatch.active || screenWatch.focusArrived);
    if (event.pointerId === pointer) releasePointer();
    const character = astronautBrain?.root ?? companionObject;
    if (!clicked || overviewOpen || baseEntry?.locked || (!screenWatch.props.length && !character && !workbench && !rocket && !baseEntry)) return;

    const ray = rayFrom(event);
    const footprint = pickGroundFootprint(ray);
    if (footprint !== undefined) {
      host.dispatchEvent(new CustomEvent('ambient-ground-footprint', { detail: footprint }));
      return;
    }
    if (baseEntry?.inside) { useHubFloor(ray); return; }
    if (!screenWatch.active && baseEntry?.pick(ray)) { enterLunarBase(); return; }
    if (exploration) { moveExploration(ray); return; }
    if (screenWatch.focusArrived) {
      const desk = workbench;
      if (!desk || diaryFocused || desk.busy) return;
      const item = desk.itemAt(desk.pick(ray));
      if (item === 'diary' && screenWatch.refocus(desk.diaryPose, () => { desk.activate('diary', reducedMotion.matches); })) {
        diaryFocused = true;
        surface.style.cursor = '';
        dirty = true; schedule();
      } else if (calendarFocused) {
        if (typeof item === 'number') turnWorkbenchCalendar(item);
        else if (item === 'emotions') openEmotionPage();
      } else if (item && screenWatch.refocus(desk.calendarPose)) {
        calendarFocused = true;
        dirty = true; schedule();
      }
      return;
    }
    if (pickRocket(ray)) {
      host.dispatchEvent(new Event('ambient-rocket-toggle'));
      return;
    }
    if (rocket) host.dispatchEvent(new Event('ambient-rocket-dismiss'));
    const desk = workbench;
    const deskHit = desk?.pick(ray);
    if (desk && deskHit && ray.intersectObjects(scene.children, true).find(hit => hit.object.visible)?.object === deskHit.object) {
      const item = desk.itemAt(deskHit);
      focusWorkbench(item === 'diary' ? 'diary' : item ? 'calendar' : undefined);
      return;
    }
    const prop = screenWatch.pick(ray);
    if (prop && screenWatch.open(prop)) {
      dog?.closeChat();
      surface.style.cursor = '';
      dirty = true; schedule();
      return;
    }

    character?.updateMatrixWorld(true);
    const hit = astronautHitTargets ? ray.intersectObjects(astronautHitTargets, true)[0]
      : character && ray.intersectObject(character, true)[0];
    if (hit) {
      if (astronautBrain) {
        const reaction = astronautBrain.poke(hit.point);
        host.dispatchEvent(new CustomEvent('ambient-character-poke', { detail: { reaction } }));
      } else {
        if (kittenMotion) { kittenWalk?.travel.stop(); kittenMotion.touch(hit.point); dirty = true; schedule(); }
        else greet();
        host.dispatchEvent(new CustomEvent('ambient-character-activate'));
      }
    } else if (astronautBrain) {
      const target = lunarWalkTarget(ray);
      if (target && astronautBrain.goTo(target)) {
        showTargetMarker?.(target);
        host.dispatchEvent(new CustomEvent('ambient-character-goto'));
        dirty = true; schedule();
      }
    } else if (kittenWalk) {
      const target = kittenWalk.pick(ray);
      if (target && kittenWalk.travel.goTo(target)) { dirty = true; schedule(); }
    }
  }

  function keyDown(event: KeyboardEvent): void {
    if (!active || disposed || event.altKey || event.ctrlKey || event.metaKey || !allowedTarget(event.target)) return;
    if (baseEntry?.locked) return;
    if (screenWatch.active) {
      if (event.key === 'Home') leaveScreen();
      else if (screenWatch.focusArrived && !diaryFocused && event.key === 'ArrowUp') turnWorkbenchCalendar(-1);
      else if (screenWatch.focusArrived && !diaryFocused && event.key === 'ArrowDown') turnWorkbenchCalendar(1);
      else if (screenWatch.focusArrived && calendarFocused && !workbench?.busy && event.key === 'Enter') openEmotionPage();
      else return;
      event.preventDefault();
      return;
    }
    switch (event.key) {
      case 'ArrowLeft': changeView(Math.PI / 9, 0); break;
      case 'ArrowRight': changeView(-Math.PI / 9, 0); break;
      case 'ArrowUp': changeView(0, Math.PI / 18); break;
      case 'ArrowDown': changeView(0, -Math.PI / 18); break;
      case 'Home': resetView(); break;
      case 'Enter':
        if (overviewOpen || (!exploration && !baseEntry)) return;
        camera.updateMatrixWorld(true);
        pickRay.setFromCamera(new THREE.Vector2(), camera);
        if (baseEntry?.inside) { useHubFloor(pickRay); break; }
        if (baseEntry?.pick(pickRay)) { enterLunarBase(); break; }
        if (!exploration) return;
        pickRay.setFromCamera(new THREE.Vector2(.48, -.48), camera);
        moveExploration(pickRay);
        break;
      default: return;
    }
    event.preventDefault();
  }

  function resetView(): void {
    if (disposed) return;
    if (overviewOpen) { setLunarOverview(null); return; }
    if (baseEntry?.inside) { exitLunarBase(); return; }
    if (baseEntry?.locked) return;
    if (exploration) { setExploring(false); return; }
    if (screenWatch.active) { leaveScreen(); return; }
    dog?.closeChat();
    releasePointer();
    targetFov = host.clientWidth < host.clientHeight ? 70 : 54;
    targetYaw = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2;
    targetPitch = 0;
    dirty = true; schedule();
  }

  function visibilityChanged(): void {
    if (hidden()) { cancelFrame(frame); frame = 0; animationTick = 0; releasePointer(); }
    else if (active) { dirty = true; lastFrame = -Infinity; schedule(); }
  }

  function resume(): void {
    if (disposed || contextLost || !loaded || active) return;
    const entering = !active;
    active = true; surface.style.touchAction = 'none';
    if (entering) dog?.greet();
    animationTick = 0; greetRequested = true;
    dirty = true; lastFrame = -Infinity; resize(); schedule();
  }

  function greet(): void { dog?.greet(); kittenMotion?.greet(); greetRequested = true; dirty = true; schedule(); }
  function setChatMood(mood: ChatMood): void {
    chatMood = mood;
    astronautBrain?.setChat(mood); kittenMotion?.setChat(mood); dirty = true; schedule();
  }
  function setChatPriority(value: boolean): void {
    if (!mobileLunar || chatPriority === value) return;
    chatPriority = value;
    schedule();
  }
  function reactToReply(): void { if (astronautBrain || kittenMotion) setChatMood('talk'); else greet(); }

  function focusDog(focused: boolean): void {
    if (focused && dog) {
      returnYaw = targetYaw; returnPitch = targetPitch; dogFocus = true;
      const target = dog.root.getWorldPosition(new THREE.Vector3()); target.y += .85 * .68;
      const look = camera.clone(); look.lookAt(target);
      const aim = new THREE.Euler().setFromQuaternion(look.quaternion, 'YXZ');
      targetYaw = aim.y - startRotation.y; targetPitch = aim.x - startRotation.x; targetFov = 34;
    } else {
      dogFocus = false; targetYaw = returnYaw; targetPitch = returnPitch;
      targetFov = host.clientWidth < host.clientHeight ? 70 : 54;
    }
    dirty = true; schedule();
  }

  const loadTimeout = waitForMobileWork ? undefined : setTimeout(() => abort.abort(), 45000);
  cancellation?.addEventListener('abort', cancelledExternally, { once: true });
  try {
    if (cancellation?.aborted) throw new Error('三维场景加载已停止。');
    await waitForMobileWork?.(abort.signal);
    host.dataset.viewportState = 'loading';
    renderer = new THREE.WebGLRenderer({ canvas: worker?.canvas, antialias: !mobileLunar, alpha: false, powerPreference: 'low-power' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = lunar ? 1 : .9;
    if (lunar && !mobileLunar) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = false;
    }
    renderer.domElement.addEventListener('webglcontextlost', loseContext);
    if (!worker) {
      const canvas = renderer.domElement as HTMLCanvasElement;
      canvas.className = 'ambient-window-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' });
      (host as HTMLElement).append(canvas);
    }
    if (oldTabindex === null) surface.setAttribute('tabindex', '0');
    if (oldLabel === null) surface.setAttribute('aria-label', `${lunar ? '月面观星' : '安静窗边'}三维场景，可在空白处拖动或按方向键360度环视，Home 键恢复视角`);

    function prepareEnvironment(target: THREE.WebGLRenderer, intensity: number): void {
      const roomEnvironment = new RoomEnvironment();
      const pmrem = new THREE.PMREMGenerator(target);
      try { environment = pmrem.fromScene(roomEnvironment, .04); scene.environment = environment.texture; }
      finally { roomEnvironment.dispose(); pmrem.dispose(); }
      scene.environmentIntensity = intensity;
    }
    if (!lunar) prepareEnvironment(renderer, .65);
    if (lunar) {
      const lunarRenderer = renderer;
      const campPath = mobileLunar ? '/models/lunar-camp-mobile.glb' : '/models/lunar-camp-web.glb';
      const gltf = await loadCompressedRoom(campPath, abort.signal, '月面场景', waitForMobileWork);
      model = gltf.scene;
      collect(model);
      await waitForMobileWork?.(abort.signal);
      if (disposed || abort.signal.aborted) throw new Error('三维场景加载已停止。');
      scene.add(new THREE.HemisphereLight('#adbee2', '#15151b', mobileLunar ? .55 : .24));
      const sunlight = new THREE.DirectionalLight('#dce6ff', 3.2);
      sunlight.position.set(-28, 45, 28);
      sunlight.castShadow = !mobileLunar;
      sunlight.shadow.mapSize.setScalar(1024);
      sunlight.shadow.camera.left = sunlight.shadow.camera.bottom = -24;
      sunlight.shadow.camera.right = sunlight.shadow.camera.top = 24;
      sunlight.shadow.camera.near = 1; sunlight.shadow.camera.far = 120;
      sunlight.shadow.normalBias = .035; sunlight.shadow.bias = -.00015;
      scene.add(sunlight, sunlight.target);
      const beacon = new THREE.PointLight('#ffbb6c', 9, 8, 2);
      beacon.position.set(-.72, .94, -1.42); scene.add(beacon);
      model.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
        const skyObject = objectMaterials.some(material => /earth|star|galaxy|sky/i.test(material.name));
        const terrain = objectMaterials.some(material => /regolith|terrain|moon dust/i.test(material.name));
        if (terrain) lunarGround.push(object);
        object.castShadow = !skyObject && !terrain;
        object.receiveShadow = !skyObject;
        for (const material of objectMaterials) {
          if (!(material instanceof THREE.MeshStandardMaterial)) continue;
          material.envMapIntensity = .22;
          if (material.map) material.map.anisotropy = Math.min(mobileLunar ? 4 : 8, renderer!.capabilities.getMaxAnisotropy());
          if (!mobileLunar && material.map && /regolith|fractured basalt rock/i.test(material.name)) {
            material.bumpMap = material.map;
            material.bumpScale = /regolith/i.test(material.name) ? .014 : .006;
            material.needsUpdate = true;
          }
        }
      });
      // Keep compatibility with older camp assets that still use individual rock nodes.
      batchStaticMeshes(model, 'Lunar rock field');
      scene.add(model);
      lunarRenderer.shadowMap.needsUpdate = true;
      let signalTv: SignalTv | undefined;
      async function loadAstronaut(): Promise<void> {
        const astronautPath = mobileLunar ? '/models/lunar-astronaut-mobile.glb' : '/models/lunar-astronaut-actions.glb';
        const response = await fetch(astronautPath, { signal: abort.signal, priority: 'low' });
        if (!response.ok) throw new Error('宇航员模型加载失败。');
        const astronautBytes = await response.arrayBuffer();
        await waitForMobileWork?.(abort.signal, true);
        if (disposed || abort.signal.aborted) throw new Error('三维场景加载已停止。');
        const astronautGltf = await new GLTFLoader().parseAsync(astronautBytes, new URL('/models/', location.href).href);
        const astronaut = astronautGltf.scene;
        const hitBody = companionHitSurface(astronaut);
        const faceMesh = astronaut.getObjectByName('Astronaut_Face');
        astronautHitTargets = hitBody !== astronaut && faceMesh ? [hitBody, faceMesh] : [hitBody];
        collect(astronaut);
        if (disposed || abort.signal.aborted) { disposeAssets(); return; }
        astronaut.name = 'Lunar astronaut companion';
        astronaut.scale.setScalar(1.6);
        astronaut.position.set(-1.6, 0, -.3);
        astronaut.traverse(object => {
          if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; }
        });
        scene.add(astronaut);
        kittenAnchor = new THREE.Object3D();
        kittenAnchor.position.set(0, .82, 0);
        astronaut.add(kittenAnchor);
        if (!astronautGltf.animations.some(clip => clip.name === 'Idle')) throw new Error('宇航员动作未能加载。');
        const brain = createAstronautBrain({
          root: astronaut,
          clips: astronautGltf.animations,
          ground: lunarGround,
          camera: camera.position,
          // 营地附近能飘过去的落点（x, z）：第一个是原来站的位置；都避开了座椅、灯、电视和接收锅
          spots: [[-1.6, -.3], [-.35, -1.85], [-2.15, -2.05], [-.75, .95], [-2.75, .55]],
        });
        astronautBrain = brain;
        astronaut.position.y = createGroundSampler(lunarGround, 40, .012)(-1.6, -.3) ?? .012;
        // 表情：脸上那层贴片换成实时画的五官，跟着动作变
        const face = createAstronautFace(astronaut, lunarRenderer.capabilities.getMaxAnisotropy());
        // 点地面时的目标光圈：他赶到以后慢慢淡掉
        const markerMaterial = new THREE.MeshBasicMaterial({ color: '#8fe3ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
        const marker = new THREE.Mesh(new THREE.RingGeometry(.14, .2, 40), markerMaterial);
        marker.rotation.x = -Math.PI / 2; marker.visible = false; marker.renderOrder = 2;
        marker.raycast = () => {}; // 光圈本身不挡点击
        const markerDot = new THREE.Mesh(new THREE.CircleGeometry(.05, 24), markerMaterial);
        markerDot.position.z = .001; markerDot.raycast = () => {}; marker.add(markerDot);
        scene.add(marker); collect(marker);
        hideTargetMarker = () => { marker.visible = false; };
        let markerSince = 0, markerArrived = -1;
        showTargetMarker = point => {
          marker.position.set(point.x, point.y + .02, point.z);
          marker.visible = true; markerSince = animationTime; markerArrived = -1;
        };
        const animateMarker = (time: number) => {
          if (!marker.visible) return;
          const pulse = 1 + .18 * Math.sin((time - markerSince) * 6);
          marker.scale.setScalar(pulse);
          if (markerArrived < 0 && !brain.traveling() && time - markerSince > .3) markerArrived = time;
          const fade = markerArrived < 0 ? 1 : Math.max(0, 1 - (time - markerArrived) / .8);
          markerMaterial.opacity = .85 * fade * Math.min(1, (time - markerSince) * 5);
          if (fade <= 0) marker.visible = false;
        };
        // 开发时方便在控制台里检查动作（正式构建里不存在）
        if (import.meta.env.DEV && !worker) Object.assign(window, { __lunarAstronaut: { brain, face, root: astronaut, clips: astronautGltf.animations } });
        animateKitten = time => {
          if (greetRequested && !exploration) { brain.greet(); greetRequested = false; }
          brain.update(time);
          face?.update(time, brain.activity());
          animateMarker(time);
          signalTv?.update(time);
          if (!mobileLunar) lunarRenderer.shadowMap.needsUpdate = true;
        };
        lunarRenderer.shadowMap.needsUpdate = true;
        setChatMood(chatMood);
        host.dispatchEvent(new Event('ambient-companion-ready'));
      }
      async function loadSky() {
        const skyPath = mobileLunar ? 'deep-sky-mobile.webp' : 'deep-sky-8k.jpg';
        await fetch(`/scenes/lunar/${skyPath}`, { signal: abort.signal, priority: 'low' }).then(async response => {
          if (!response.ok) return;
          const blob = await response.blob();
          await waitForMobileWork?.(abort.signal, true);
          abort.signal.throwIfAborted();
          const url = URL.createObjectURL(blob);
          try {
            const sky = await loadSceneTexture(url, abort.signal);
            if (disposed || abort.signal.aborted) { sky.dispose(); return; }
            textures.add(sky);
            sky.mapping = THREE.EquirectangularReflectionMapping;
            sky.colorSpace = THREE.SRGBColorSpace;
            scene.background = sky;
            // Match Blender's +Y forward sky bake to glTF's -Z forward view.
            scene.backgroundRotation.y = Math.PI / 2;
            if (hubRoom) {
              hubRoom.background = sky;
              hubRoom.backgroundRotation.copy(scene.backgroundRotation);
            }
            dirty = true; schedule();
          } finally { URL.revokeObjectURL(url); }
        }).catch(() => { /* The lunar ground and companion remain usable. */ });
      }
      async function loadHubRoom(): Promise<THREE.Scene> {
        const { scene: interior } = await loadCompressedRoom('/models/lunar-hub.glb', abort.signal, '中央枢纽');
        if (!disposed && !abort.signal.aborted) addLunarHubRoomSigns(interior);
        collect(interior);
        if (disposed || abort.signal.aborted) { disposeAssets(); abort.signal.throwIfAborted(); }
        const room = new THREE.Scene();
        if (groundMarkers) room.add(groundMarkers.hub);
        room.background = scene.background;
        room.backgroundRotation.copy(scene.backgroundRotation);
        room.environment = scene.environment;
        room.environmentIntensity = .38;
        room.add(interior, new THREE.HemisphereLight('#d9e9ff', '#8192a7', 1.28));
        const sun = new THREE.DirectionalLight('#f6f9ff', 2.25);
        sun.position.set(-5, 11, -4);
        sun.castShadow = !mobileLunar;
        sun.shadow.mapSize.setScalar(1024);
        Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: .3, far: 34 });
        sun.shadow.normalBias = .035;
        room.add(sun, sun.target);
        const fill = new THREE.DirectionalLight('#b5d5ff', .58);
        fill.position.set(4, 6, 7);
        room.add(fill);
        const consoleGlow = new THREE.PointLight('#55bfff', 8.5, 4.6);
        consoleGlow.position.set(0, 1.47, 0);
        room.add(consoleGlow);
        interior.traverse(object => {
          if (!(object instanceof THREE.Mesh)) return;
          const mats = Array.isArray(object.material) ? object.material : [object.material];
          const ridge = object.name.includes('Lunar ridge');
          object.castShadow = !mobileLunar && !ridge && !object.name.includes('Ceiling collar') &&
            mats.every(material => !material.transparent);
          object.receiveShadow = !ridge;
        });
        let earth: THREE.Mesh | undefined;
        gltf.scene.traverse(object => {
          if (earth || !(object instanceof THREE.Mesh)) return;
          const mats = Array.isArray(object.material) ? object.material : [object.material];
          if (mats.some(material => /earth/i.test(material.name))) earth = object;
        });
        if (earth) {
          const planet = earth.clone();
          planet.position.set(21, 22, -66);
          planet.scale.multiplyScalar(.76);
          planet.castShadow = planet.receiveShadow = false;
          room.add(planet);
        }
        hubLayout = interior;
        hubRoom = room;
        return room;
      }
      async function loadAirlockInterior(base: THREE.Object3D): Promise<THREE.Scene> {
        const room = hubRoom ?? await loadHubRoom();
        if (airlockPreview || disposed) return room;
        // The view beyond the open doorway comes from the same room the player enters.
        const previewCamera = new THREE.PerspectiveCamera(62, 1.14 / 1.40, .08, 1400);
        previewCamera.position.set(0, 1.65, 6.48);
        previewCamera.lookAt(0, 1.92, -.7);
        const preview = new THREE.WebGLRenderTarget(272, 334);
        const previous = lunarRenderer.getRenderTarget();
        try {
          lunarRenderer.setRenderTarget(preview);
          lunarRenderer.shadowMap.needsUpdate = true;
          lunarRenderer.render(room, previewCamera);
        } catch {
          preview.dispose();
          return room;
        } finally {
          lunarRenderer.setRenderTarget(previous);
          lunarRenderer.shadowMap.needsUpdate = true;
        }
        airlockPreview = preview;
        const view = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 1.40),
          new THREE.MeshBasicMaterial({ map: preview.texture }));
        view.name = 'View through open airlock';
        view.position.set(0, 1.10, 7.045);
        base.add(view);
        collect(view);
        return room;
      }
      async function loadBase() {
        try {
          const { scene: base } = await loadCompressedRoom(
            '/models/lunar-base.glb', abort.signal, '月球基地',
            waitForMobileWork && (signal => waitForMobileWork(signal, true)),
          );
          collect(base);
          if (disposed || abort.signal.aborted) { disposeAssets(); return; }
          // The observatory sits on a relatively level patch behind the camp.
          const x = -3.4, z = -29;
          const height = createGroundSampler(lunarGround, 40)(x, z) ?? 0;
          base.name = 'Lunar base';
          base.position.set(x, height + .16, z);
          base.rotation.y = -.25;
          base.scale.setScalar(.8);
          base.traverse(object => {
            if (!(object instanceof THREE.Mesh)) return;
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            object.castShadow = !mobileLunar && materials.every(material => !material.transparent);
            object.receiveShadow = true;
          });
          scene.add(base);
          lunarBase = base;
          lunarBaseBounds = new THREE.Box3().setFromObject(base);
          lunarPropFootprints.push(lunarBaseBounds);
          let wasInside = false;
          baseEntry = createLunarAirlock({
            base, camera, signal: abort.signal,
            async loadHub() {
              const [room] = await Promise.all([loadAirlockInterior(base), loadCompanion()]);
              if (!astronautBrain) throw new Error('宇航员尚未加载。');
              return room;
            },
            slideHubExit: amount => hubInteraction?.slideExit(amount),
            readyToExit: () => !hubInteraction?.travel.moving(),
            publish(phase, shade) {
              const inside = phase === 'inside' || phase === 'departing';
              if (inside !== wasInside) {
                wasInside = inside;
                const brain = astronautBrain;
                if (inside && brain && hubRoom && hubLayout) {
                  exploration?.travel.stop();
                  brain.setExploring(true);
                  hubInteraction = createLunarHubInteraction(hubRoom, hubLayout, brain.root);
                  hubInteraction.enter();
                } else if (!inside && brain) {
                  hubInteraction?.travel.dispose();
                  hubInteraction = undefined;
                  const threshold = base.localToWorld(new THREE.Vector3(.31, 0, 9.65));
                  threshold.y = brain.groundHeight(threshold.x, threshold.z) ?? base.position.y;
                  scene.add(brain.root);
                  brain.root.position.copy(threshold);
                  brain.root.rotation.y = base.rotation.y;
                  if (!exploration) brain.setExploring(false, threshold);
                }
                resize();
                lunarRenderer.shadowMap.needsUpdate = true;
              }
              host.dispatchEvent(new CustomEvent('ambient-base-state', { detail: { phase, shade } }));
              dirty = true; schedule();
            },
            onError: () => host.dispatchEvent(new Event('ambient-base-error')),
          });
          lunarRenderer.shadowMap.needsUpdate = true;
          dirty = true;
          schedule();
        } catch (error) {
          if (import.meta.env.DEV && !abort.signal.aborted) console.warn('月球基地加载失败。', error);
        }
      }
      function loadTv() {
        return loadSignalTv({ ground: gltf.scene, signal: abort.signal, collect, maxAnisotropy: lunarRenderer.capabilities.getMaxAnisotropy(), camera: campCamera })
          .then(result => {
            if (disposed || abort.signal.aborted) return;
            scene.add(result.root);
            addLunarMapFeature(result.root);
            for (const name of ['SignalDish', 'SignalTV']) {
              const prop = result.root.getObjectByName(name);
              if (prop) lunarPropFootprints.push(new THREE.Box3().setFromObject(prop));
            }
            if (reducedMotion.matches) result.settle(); else signalTv = result;
            screenWatch.register(result.prop);
            lunarRenderer.shadowMap.needsUpdate = true;
            dirty = true; schedule();
          })
          .catch(() => { /* 摆件缺失时月面场景照常显示 */ });
      }
      function loadWorkbench() {
        return loadLunarWorkbench({
          model: gltf.scene, ground: lunarGround, signal: abort.signal, maxAnisotropy: lunarRenderer.capabilities.getMaxAnisotropy(),
          onDiaryOpen: () => host.dispatchEvent(new CustomEvent('ambient-workbench-diary')),
        })
          .then(desk => {
            if (disposed) return;
            workbench = desk;
            collect(desk.root);
            scene.add(desk.root);
            addLunarMapFeature(desk.root);
            workbenchBounds = new THREE.Box3().setFromObject(desk.root).expandByScalar(.12);
            lunarPropFootprints.push(workbenchBounds);
            dirty = true;
            schedule();
          })
          .catch(() => { /* The lunar scene can still open if the diary artwork cannot load. */ });
      }
      async function loadRocket() {
        try {
          const response = await fetch('/models/lunar-rocket.glb', { signal: abort.signal, priority: 'low' });
          if (!response.ok) return;
          const bytes = await response.arrayBuffer();
          await waitForMobileWork?.(abort.signal, true);
          abort.signal.throwIfAborted();
          const { scene: asset } = await new GLTFLoader().parseAsync(bytes, new URL('/models/', location.href).href);
          collect(asset);
          if (disposed) { disposeAssets(); return; }
          const x = 2.00, z = 10.18;
          const y = createGroundSampler(lunarGround, 40, .012)(x, z) ?? .012;
          asset.name = 'Lunar profile rocket';
          asset.position.set(x, y, z);
          asset.rotation.y = Math.atan2(campCamera.x - x, campCamera.z - z);
          asset.traverse(object => {
            if (!(object instanceof THREE.Mesh)) return;
            object.castShadow = !mobileLunar; object.receiveShadow = true;
            const material = object.material;
            if (material instanceof THREE.MeshStandardMaterial && material.name === 'Blue porthole lens') {
              rocketGlass = material;
              rocketGlass.emissive.set('#72d5ff');
              rocketGlass.emissiveIntensity = 0;
              object.geometry.computeBoundingBox();
              object.geometry.boundingBox?.getCenter(rocketWindow);
              object.localToWorld(rocketWindow);
            }
          });
          scene.add(asset);
          addLunarMapFeature(asset);
          rocket = asset;
          rocketBounds = new THREE.Box3().setFromObject(asset);
          lunarPropFootprints.push(rocketBounds);
          if (!rocketGlass) rocketBounds.getCenter(rocketWindow);
          lunarRenderer.shadowMap.needsUpdate = true;
          dirty = true; schedule();
        } catch { /* The lunar scene remains usable when an optional prop fails to load. */ }
      }
      let companionLoad: Promise<void> | undefined;
      const loadCompanion = () => companionLoad ??= loadAstronaut().catch(() => {
        companionLoad = undefined;
        if (!disposed) host.dispatchEvent(new Event('ambient-companion-error'));
      });
      // Mobile models and textures take turns after the first frame.
      startLunarDetails = () => {
        const tasks = [loadRocket, loadCompanion, loadBase, loadSky, loadTv, loadWorkbench];
        if (!mobileLunar) {
          requestFrame(() => {
            if (!disposed && !abort.signal.aborted) {
              try { prepareEnvironment(lunarRenderer, .18); dirty = true; schedule(); }
              catch { /* The first-frame lighting remains available. */ }
            }
          });
        }
        if (!waitForMobileWork) { void Promise.all(tasks.map(load => load())); return; }
        void (async () => {
          for (const load of tasks) {
            await waitForMobileWork(abort.signal, true);
            await load();
          }
        })().catch(() => { /* Cancelled when the scene is disposed. */ });
      };
    } else {
    scene.add(new THREE.HemisphereLight('#e8f2ff', '#b79a75', 1.7));
    const daylight = new THREE.DirectionalLight('#fff2d9', 2.4);
    daylight.position.set(-6, 10, -12); scene.add(daylight);
    const interiorFill = new THREE.DirectionalLight('#ffe1ae', .5);
    interiorFill.position.set(4, 4, 5); scene.add(interiorFill);

    const gltf = await loadCompressedRoom('/models/quiet-window-web.glb', abort.signal, '窗边场景');
    model = gltf.scene;
    if (disposed || abort.signal.aborted) {
      collect(model);
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      textures.forEach(texture => texture.dispose());
      geometries.clear(); materials.clear(); textures.clear();
      throw new Error('三维场景加载已停止。');
    }
    refineRoomMaterials(model);
    model.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = false; object.receiveShadow = false;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!(material instanceof THREE.MeshStandardMaterial)) continue;
        material.envMapIntensity = .75;
        // Refraction and Blender's glass nodes are unnecessarily costly for this seated mobile view.
        if (/glass|glazing|pane/i.test(material.name)) {
          material.transparent = true; material.opacity = .09; material.depthWrite = false;
          material.roughness = .18; material.metalness = 0;
          if (material instanceof THREE.MeshPhysicalMaterial) material.transmission = 0;
        } else if (/water|lake/i.test(material.name)) {
          material.color.set('#6d969c'); material.roughness = .3; material.metalness = .18;
          material.envMapIntensity = 1;
        }
      }
    });
    // Shared Blender foliage arrives as repeated mesh nodes. Batch those nodes so
    // mobile GPUs draw a grove once per geometry/material rather than once per tree.
    batchStaticMeshes(model, 'Window grove');
    scene.add(model); collect(model);

    const rearResponse = await fetch('/models/quiet-window-rear.glb', { signal: abort.signal });
    if (!rearResponse.ok) throw new Error(`房间后景加载失败（${rearResponse.status}）。`);
    const rearBytes = await rearResponse.arrayBuffer();
    if (disposed || abort.signal.aborted) throw new Error('三维场景加载已停止。');
    const rearGltf = await new GLTFLoader().parseAsync(rearBytes, new URL('/models/', location.href).href);
    const rearRoom = rearGltf.scene;
    collect(rearRoom);
    if (disposed || abort.signal.aborted) throw new Error('三维场景加载已停止。');
    refineRoomMaterials(rearRoom);
    model.add(rearRoom);
    if (companion === 'kitten') {
      const room = model;
      void loadWindowTelevision(abort.signal, collect).then(({ root, prop }) => {
        if (disposed) return;
        room.add(root);
        root.updateWorldMatrix(true, true);
        screenWatch.register(prop);
        dirty = true;
        schedule();
      }).catch(() => { /* The room stays usable if the television cannot load. */ });
    }

    if (companion === 'dog') {
    try {
      const domHost = host as HTMLElement;
      const domSurface = surface as HTMLElement;
      const supportRay = new THREE.Raycaster(new THREE.Vector3(1.35, 1.3, -3.92), new THREE.Vector3(0, -1, 0));
      const seat = supportRay.intersectObject(model, true).find(hit => hit.point.y > .3 && hit.point.y < 1.15)?.point.y ?? .76;
      dog = await addSceneDog(scene, {
        position: [1.35, seat + .006, -3.92], height: .85, face: [1.6, 4.3], signal: abort.signal,
        castShadow: false, contactShadow: true, autoGreet: false,
        chat: { host: domHost.parentElement || domHost, camera, viewport: renderer.domElement, onOpen: () => focusDog(true), onClose: () => focusDog(false) },
        onWake: () => { dirty = true; schedule(); }
      });
      dog.bindInteraction(domSurface, camera, renderer.domElement);
      host.dataset.companionDog = 'ready';
    } catch (error) { if (!disposed) { console.warn('Window dog unavailable', error); host.dataset.companionDog = 'error'; } }
    } else {
    // Keep the companion separate from the room's material overrides and foliage batching.
    const kittenResponse = await fetch('/models/window-kitten-actions.glb', { signal: abort.signal });
    if (!kittenResponse.ok) throw new Error(`窗边小猫加载失败（${kittenResponse.status}）。`);
    const kittenBytes = await kittenResponse.arrayBuffer();
    if (disposed || abort.signal.aborted) throw new Error('三维场景加载已停止。');
    const kittenGltf = await new GLTFLoader().parseAsync(kittenBytes, new URL('/models/', location.href).href);
    const kitten = kittenGltf.scene;
    companionObject=kitten;
    collect(kitten);
    if (disposed || abort.signal.aborted) {
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      textures.forEach(texture => texture.dispose());
      throw new Error('三维场景加载已停止。');
    }
    kitten.name = 'Window kitten companion';
    if (!kittenGltf.animations.some(clip => clip.name === 'Rest')) throw new Error('小猫休息动画未能加载。');
    kittenMotion = createWindowKittenMotion(kitten, kittenGltf.animations, reducedMotion.matches);
    kitten.scale.setScalar(1.1);
    kitten.rotation.y = THREE.MathUtils.degToRad(18);
    kitten.position.set(.3, 0, -.15);
    kitten.updateMatrixWorld(true);
    kitten.position.y += .065 - new THREE.Box3().setFromObject(kitten).min.y;
    kitten.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      if (object instanceof THREE.SkinnedMesh) {
        object.frustumCulled = false;
        object.computeBoundingSphere();
        if (object.boundingSphere) object.boundingSphere.radius *= 1.4;
      }
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material instanceof THREE.MeshStandardMaterial) {
          material.roughness = .72;
          material.envMapIntensity = .45;
        }
      }
    });
    scene.add(kitten);
    kittenWalk = createWindowWalkSurface(scene, model, kitten, camera);
    kittenAnchor = new THREE.Object3D();
    kittenAnchor.position.set(0, .78, 0);
    kitten.add(kittenAnchor);
    kitten.updateMatrixWorld(true);
    // A soft contact shadow anchors the paws without adding a full-room shadow pass on mobile.
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = shadowCanvas.height = 128;
    const shadowContext = shadowCanvas.getContext('2d');
    if (shadowContext) {
      const gradient = shadowContext.createRadialGradient(64, 64, 8, 64, 64, 64);
      gradient.addColorStop(0, 'rgba(58,43,29,.28)');
      gradient.addColorStop(1, 'rgba(58,43,29,0)');
      shadowContext.fillStyle = gradient;
      shadowContext.fillRect(0, 0, 128, 128);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, .7), new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false,
      }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(.3, .067, -.15);
      scene.add(shadow); collect(shadow);
      kittenShadow = shadow;
    }
    }
    }
    if (worker) host.addEventListener('scene-resize', resize);
    else {
      resizeObserver = new ResizeObserver(resize); resizeObserver.observe(host as HTMLElement);
      window.addEventListener('resize', resize);
      document.addEventListener('visibilitychange', visibilityChanged);
      (reducedMotion as MediaQueryList).addEventListener('change', () => { dirty = true; schedule(); }, { signal: abort.signal });
    }
    surface.addEventListener('pointerdown', pointerDown as EventListener);
    surface.addEventListener('pointermove', pointerMove as EventListener, { passive: false });
    surface.addEventListener('pointerup', pointerEnd as EventListener);
    surface.addEventListener('pointercancel', pointerEnd as EventListener);
    surface.addEventListener('lostpointercapture', pointerEnd as EventListener);
    surface.addEventListener('keydown', keyDown as EventListener);
    loaded = true; host.dataset.viewportState = 'ready';
    resize();
    return { resume, pause, resetView, reactToReply, greet, leaveScreen, closeWorkbenchDiary, focusWorkbench, setRocketProjection, setExploring, approachGuide, enterLunarBase, exitLunarBase, setLunarOverview, zoomLunarOverview, captureLunarFootprint, setLunarFootprintMarkers, setLunarGroundMarkers, setChatMood, setChatPriority, greetDog: () => active && !disposed && !!dog?.greet(), talkDog: () => active && !disposed && !!dog?.talk(), dispose };
  } catch (error) {
    if (!disposed) host.dataset.viewportState = 'error';
    dispose();
    // A loader can finish after a scene switch disposed its viewport. Release any
    // assets that arrived after that disposal rather than retaining a stale room.
    disposeAssets();
    throw error;
  } finally { clearTimeout(loadTimeout); }
}
