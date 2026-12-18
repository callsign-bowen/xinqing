import * as THREE from 'three';
import type { ChatMood } from './companionMotion';

export const sceneInputSelector = 'button,a,input,textarea,select,summary,[contenteditable="true"],[role="button"],.ai-messages,.ai-input-area,.ai-header,.ai-action-row,.ambient-controls,.ambient-speech';
export const isSceneBackground = (target: EventTarget | null) => !(target instanceof Element) || !target.closest(sceneInputSelector);

interface EmbeddedOptions {
  camera: THREE.Camera;
  character(): THREE.Object3D | undefined;
  height: number;
  zoom?(ratio: number): void;
  rotate(dx: number, dy: number): void;
  captureFootprint?(id: string): void;
  setMarkers?(markers: import('../../web/kernel/api').LunarGroundFootprint[]): void;
  setFollowing?(enabled: boolean): void;
  reset(): void;
  greet(): void;
  touch?(ray: THREE.Raycaster): boolean;
  groundTap?(ray: THREE.Raycaster): void;
  screenHost?: HTMLElement;
  screenTap?(ray: THREE.Raycaster): boolean;
  leaveScreen?(): void;
  closeDiary?(): void;
  setCampfire?(lit: boolean): void;
  lightCampSign?(value: boolean): void;
  chat?(mood: ChatMood): void;
  active(value: boolean): void;
}

/** Only camera/character events cross the same-origin frame; chat stays in the main page. */
export function createEmbeddedSceneBridge(options: EmbeddedOptions) {
  const embedded = window.parent !== window && new URLSearchParams(location.search).get('ambient') === '1';
  const lifetime = new AbortController(), projected = new THREE.Vector3();
  let previousAnchor: { x: number; y: number; visible: boolean } | undefined;
  const send = (type: string, detail: Record<string, unknown> = {}) => {
    if (embedded) window.parent.postMessage({ type: `nuo-scene:${type}`, ...detail }, location.origin);
  };
  if (embedded && options.screenHost) {
    for (const type of ['screens', 'screen-enter', 'screen-watch', 'screen-rect', 'screen-leave', 'footprint-position', 'ground-footprint'] as const) {
      options.screenHost.addEventListener(`ambient-${type}`, event => send(type, { detail: (event as CustomEvent).detail }), { signal: lifetime.signal });
    }
  }
  if (embedded) window.addEventListener('message', event => {
    if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'nuo-scene:command') return;
    const data = event.data;
    if (data.command === 'active') options.active(data.value === true);
    if (data.command === 'footprint-capture') options.captureFootprint?.(data.id);
    if (data.command === 'footprint-markers') options.setMarkers?.(data.markers);
    if (data.command === 'follow') options.setFollowing?.(data.value === true);
    if (data.command === 'reset') options.reset();
    if (data.command === 'greet') options.greet();
    if (data.command === 'leave-screen') options.leaveScreen?.();
    if (data.command === 'close-diary') options.closeDiary?.();
    if (data.command === 'campfire-set' && typeof data.lit === 'boolean') options.setCampfire?.(data.lit);
    if (data.command === 'camp-sign-lit') options.lightCampSign?.(data.value === true);
    if (data.command === 'chat' && (data.value === 'idle' || data.value === 'listen' || data.value === 'think' || data.value === 'talk')) options.chat?.(data.value);
    if (data.command === 'zoom' && Number.isFinite(data.ratio) && data.ratio > 0) options.zoom?.(data.ratio);
    if (data.command === 'rotate' && Number.isFinite(data.dx) && Number.isFinite(data.dy)) options.rotate(THREE.MathUtils.clamp(data.dx,-1,1),THREE.MathUtils.clamp(data.dy,-1,1));
    if (data.command === 'tap' && Number.isFinite(data.x) && Number.isFinite(data.y) && Math.abs(data.x) <= 1 && Math.abs(data.y) <= 1) {
      const ray = new THREE.Raycaster(); options.camera.updateMatrixWorld(true);
      ray.setFromCamera(new THREE.Vector2(data.x, data.y), options.camera);
      if (options.screenTap?.(ray)) return;
      const character = options.character(); if (!character) return;
      character.updateMatrixWorld(true);
      if (options.touch) {
        if (options.touch(ray)) send('activate');
        else options.groundTap?.(ray);
      } else if (ray.intersectObject(character,true).length) { options.greet(); send('activate'); }
    }
  }, { signal: lifetime.signal });
  return {
    embedded,
    ready() { send('ready'); },
    openDiary() { send('open-diary'); },
    openCalendar() { send('open-calendar'); },
    openForestActivity(activity: 'chime' | 'compass') { send('forest-activity', { activity }); },
    campSignAnchor(point: { x: number; y: number; visible: boolean }) { send('camp-sign-anchor', point); },
    campfirePrompt(lit:boolean,x:number,y:number) { send('campfire-prompt',{lit,x,y}); },
    campSignTap() { send('camp-sign-toggle'); },
    dismissCampSign() { send('camp-sign-dismiss'); },
    workbenchFocus(value: boolean) { send('workbench-focus', { value }); },
    error() { send('error'); },
    anchor() {
      if (!embedded) return;
      const character = options.character(); if (!character) return;
      projected.set(0, options.height * .88, 0).applyMatrix4(character.matrixWorld).project(options.camera);
      const anchor = { x: (projected.x+1)/2, y: (1-projected.y)/2, visible: Math.abs(projected.x)<1 && Math.abs(projected.y)<1 && Math.abs(projected.z)<1 };
      if (previousAnchor && anchor.visible === previousAnchor.visible && Math.hypot(anchor.x-previousAnchor.x,anchor.y-previousAnchor.y)<.001) return;
      previousAnchor = anchor;
      send('anchor', anchor);
    },
    dispose() { lifetime.abort(); }
  };
}
