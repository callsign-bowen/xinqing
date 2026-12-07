import * as THREE from 'three';
import { pickScreen, screenRect, watchPose, type ScreenProp } from './screenProps';

interface CameraPose { position: THREE.Vector3; quaternion: THREE.Quaternion }
type CameraDestination = (fov: number, aspect: number) => CameraPose;
interface ScreenWatch {
  prop?: ScreenProp;
  destination: CameraDestination;
  onArrival?(): void;
  from: CameraPose;
  to: CameraPose;
  returnPose: CameraPose;
  start: number;
  leaving: boolean;
  arrived: boolean;
}

const flightMs = 1100;
const revealMs = 650;

/** Owns the camera while viewing a prop. The viewport continues to render it. */
export function createScreenWatch(host: Pick<HTMLElement, 'clientWidth' | 'clientHeight' | 'dispatchEvent'>, camera: THREE.PerspectiveCamera, reducedMotion: Pick<MediaQueryList, 'matches'>) {
  const props: ScreenProp[] = [];
  let watch: ScreenWatch | undefined;
  const snapshot = () => ({ position: camera.position.clone(), quaternion: camera.quaternion.clone() });
  const startTime = () => performance.now() - (reducedMotion.matches ? flightMs : 0);

  function begin(destination: CameraDestination, prop?: ScreenProp, onArrival?: () => void): boolean {
    if (watch) return false;
    const from = snapshot();
    watch = { prop, destination, onArrival, from, returnPose: from, to: destination(camera.fov, camera.aspect), start: startTime(), leaving: false, arrived: false };
    return true;
  }

  function emit(type: 'ambient-screen-watch' | 'ambient-screen-rect', prop: ScreenProp): void {
    const rect = screenRect(prop, camera, Math.max(1, host.clientWidth), Math.max(1, host.clientHeight));
    host.dispatchEvent(new CustomEvent(type, { detail: { id: prop.id, label: prop.label, rect, shape: prop.shape, style: prop.style } }));
  }

  return {
    get props(): readonly ScreenProp[] { return props; },
    get active(): boolean { return watch !== undefined; },
    get focusArrived(): boolean { return watch?.arrived === true && !watch.prop && !watch.leaving; },
    register(prop: ScreenProp): void {
      props.push(prop);
      host.dispatchEvent(new CustomEvent('ambient-screens', { detail: { labels: props.map(item => item.label) } }));
    },
    pick: (ray: THREE.Raycaster) => pickScreen(props, ray),
    focus: (destination: CameraDestination, onArrival?: () => void) => begin(destination, undefined, onArrival),
    refocus(destination: CameraDestination, onArrival?: () => void): boolean {
      if (!watch || watch.prop || watch.leaving) return false;
      watch = { ...watch, destination, onArrival, from: snapshot(), to: destination(camera.fov, camera.aspect), start: startTime(), arrived: false };
      return true;
    },
    open(prop: ScreenProp): boolean {
      if (!begin((fov, aspect) => watchPose(prop, fov, aspect), prop)) return false;
      prop.setWatching?.(true);
      host.dispatchEvent(new CustomEvent('ambient-screen-enter'));
      return true;
    },
    leave(): boolean {
      if (!watch || watch.leaving) return false;
      const { prop, returnPose } = watch;
      watch = { ...watch, from: snapshot(), to: returnPose, start: startTime(), leaving: true, arrived: false };
      if (prop) {
        prop.setWatching?.(false);
        prop.reveal?.(0);
        host.dispatchEvent(new CustomEvent('ambient-screen-leave', { detail: { id: prop.id } }));
      }
      return true;
    },
    resize(): void {
      if (!watch || watch.leaving) return;
      watch.to = watch.destination(camera.fov, camera.aspect);
      if (!watch.arrived) return;
      camera.position.copy(watch.to.position);
      camera.quaternion.copy(watch.to.quaternion);
      if (watch.prop) emit('ambient-screen-rect', watch.prop);
    },
    update(now: number): boolean {
      if (!watch || watch.arrived) return false;
      const t = THREE.MathUtils.clamp((now - watch.start) / flightMs, 0, 1);
      const k = t * t * (3 - 2 * t);
      camera.position.lerpVectors(watch.from.position, watch.to.position, k);
      camera.quaternion.slerpQuaternions(watch.from.quaternion, watch.to.quaternion, k);
      if (t < 1) return true;
      if (watch.leaving) watch = undefined;
      else {
        if (watch.prop?.reveal) {
          const progress = reducedMotion.matches ? 1 : THREE.MathUtils.clamp((now - watch.start - flightMs) / revealMs, 0, 1);
          watch.prop.reveal(progress * progress * (3 - 2 * progress));
          if (progress < 1) return true;
        }
        watch.arrived = true;
        if (watch.prop) emit('ambient-screen-watch', watch.prop);
        const onArrival = watch.onArrival;
        watch.onArrival = undefined;
        onArrival?.();
      }
      return true;
    },
    dispose(): void {
      if (watch?.prop && !watch.leaving) {
        watch.prop.setWatching?.(false);
        watch.prop.reveal?.(0);
        host.dispatchEvent(new CustomEvent('ambient-screen-leave', { detail: { id: watch.prop.id } }));
      }
      watch = undefined;
      props.length = 0;
    },
  };
}
