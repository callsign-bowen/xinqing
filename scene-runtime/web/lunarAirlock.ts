import * as THREE from 'three';

type AirlockState = 'outside' | 'loading' | 'approach' | 'opening' | 'inside' | 'departing' | 'closing';
type ScenePose = { position: THREE.Vector3; quaternion: THREE.Quaternion };

const smooth = (value: number) => THREE.MathUtils.smoothstep(value, 0, 1);

export function createLunarAirlock(options: {
  base: THREE.Object3D;
  camera: THREE.PerspectiveCamera;
  signal: AbortSignal;
  loadHub(): Promise<THREE.Scene>;
  slideHubExit?(amount: number): void;
  readyToExit?(): boolean;
  publish(state: AirlockState, shade: number): void;
  onError(): void;
}) {
  const { base, camera } = options;
  const left = base.getObjectByName('AirlockDoorLeft');
  const right = base.getObjectByName('AirlockDoorRight');
  if (!left || !right) return undefined;
  const leftClosed = left.position.x, rightClosed = right.position.x;
  const sightline = new THREE.Vector3();
  const worldEye = new THREE.Vector3();
  const anchor = new THREE.Vector3(0, 1.18, 8.42);
  const matrix = new THREE.Matrix4();
  const inverse = new THREE.Matrix4();
  const localRay = new THREE.Ray();
  const doorway = new THREE.Plane(new THREE.Vector3(0, 0, 1), -8.36);
  const doorHit = new THREE.Vector3();
  const doorPose: ScenePose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const hubExitPose: ScenePose = { position: new THREE.Vector3(.18, 1.63, 7.19), quaternion: new THREE.Quaternion() };
  const nearDoor = new THREE.Vector3();
  let initial: ScenePose | undefined;
  let phase: AirlockState = 'outside';
  let hub: THREE.Scene | undefined;
  let elapsed = 0, approachDuration = 1, shade = 0;
  let published = '';

  function publish(nextShade = 0) {
    shade = nextShade;
    const signature = phase + Math.round(shade * 60);
    if (signature === published) return;
    published = signature;
    options.publish(phase, shade);
  }

  function slide(amount: number) {
    // Both panels travel in the plane of the door and disappear inside the fixed pockets.
    left!.position.x = leftClosed + .59 * amount;
    right!.position.x = rightClosed - .59 * amount;
  }

  function outsideEye(z: number, height: number) {
    return base.localToWorld(new THREE.Vector3(0, height, z));
  }

  const entry = {
    get inside() { return phase === 'inside' || phase === 'departing'; },
    get locked() { return phase !== 'outside' && phase !== 'inside'; },
    get room() { return entry.inside ? hub : undefined; },
    visibleLocation(): THREE.Vector3 | undefined {
      worldEye.copy(camera.position);
      if (phase !== 'outside' || base.worldToLocal(worldEye).z < anchor.z + .12) return undefined;
      return base.localToWorld(sightline.copy(anchor));
    },
    pick(ray: THREE.Raycaster): boolean {
      if (!entry.visibleLocation()) return false;
      localRay.copy(ray.ray).applyMatrix4(inverse.copy(base.matrixWorld).invert());
      const hit = localRay.intersectPlane(doorway, doorHit);
      return Boolean(hit && Math.abs(hit.x) <= .68 && hit.y >= .36 && hit.y <= 1.87);
    },
    async enter() {
      if (phase !== 'outside' || options.signal.aborted) return;
      phase = 'loading';
      publish();
      try {
        hub ??= await options.loadHub();
        options.signal.throwIfAborted();
        initial = { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
        doorPose.position.copy(outsideEye(11.15, 1.47));
        nearDoor.copy(outsideEye(8.33, 1.26));
        matrix.lookAt(doorPose.position, outsideEye(8.26, 1.15), camera.up);
        doorPose.quaternion.setFromRotationMatrix(matrix);
        approachDuration = THREE.MathUtils.clamp(.82 + initial.position.distanceTo(doorPose.position) / 17, .85, 2.45);
        elapsed = 0;
        phase = 'approach';
        publish();
      } catch {
        if (options.signal.aborted) return;
        phase = 'outside';
        publish();
        options.onError();
      }
    },
    exit() {
      if (phase !== 'inside') return;
      initial = { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
      matrix.lookAt(hubExitPose.position, new THREE.Vector3(0, 1.27, 9.54), camera.up);
      hubExitPose.quaternion.setFromRotationMatrix(matrix);
      elapsed = 0;
      phase = 'departing';
      publish();
    },
    update(dt: number): boolean {
      if (phase === 'outside' || phase === 'loading') return false;
      if (phase === 'inside' && shade === 0) return false;
      elapsed += dt;
      switch (phase) {
        case 'approach': {
          const t = Math.min(1, elapsed / approachDuration);
          const eased = smooth(t);
          camera.position.lerpVectors(initial!.position, doorPose.position, eased);
          camera.position.y += .95 * Math.sin(Math.PI * t);
          camera.quaternion.slerpQuaternions(initial!.quaternion, doorPose.quaternion, eased);
          if (t === 1) { phase = 'opening'; elapsed = 0; publish(); }
          break;
        }
        case 'opening':
          slide(smooth((elapsed - .12) / .86));
          camera.position.lerpVectors(doorPose.position, nearDoor, smooth((elapsed - 1.04) / .76));
          if (elapsed >= 1.8) {
            camera.position.set(0, 1.73, 6.08);
            camera.lookAt(0, 2.15, -1);
            elapsed = 0;
            phase = 'inside';
            publish(1);
          } else publish(smooth((elapsed - 1.59) / .21));
          break;
        case 'inside':
          publish(1 - smooth(elapsed / .40));
          break;
        case 'departing': {
          const approach = smooth(elapsed / .84);
          camera.position.lerpVectors(initial!.position, hubExitPose.position, approach);
          camera.quaternion.slerpQuaternions(initial!.quaternion, hubExitPose.quaternion, approach);
          options.slideHubExit?.(smooth((elapsed - .76) / .82));
          if (elapsed > 1.70 && options.readyToExit?.() === false) elapsed = 1.70;
          camera.position.z += 1.89 * smooth((elapsed - 1.70) / .56);
          if (elapsed >= 2.26) {
            camera.position.copy(doorPose.position);
            camera.quaternion.copy(doorPose.quaternion);
            slide(1);
            options.slideHubExit?.(0);
            elapsed = 0;
            phase = 'closing';
            publish(1);
          } else publish(smooth((elapsed - 2.04) / .22));
          break;
        }
        case 'closing':
          slide(1 - smooth((elapsed - .32) / .86));
          if (elapsed >= 1.18) { phase = 'outside'; publish(); }
          else publish(1 - smooth(elapsed / .30));
          break;
      }
      return true;
    },
  };
  return entry;
}
