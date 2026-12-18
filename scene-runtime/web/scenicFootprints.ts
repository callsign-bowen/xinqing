import * as THREE from 'three'
import { createLunarGroundMarkers } from './lunarGroundMarkers'
import type { LunarGroundFootprint } from '../../web/kernel/api'

export function createScenicFootprints(scene: THREE.Scene, host: HTMLElement, character: () => THREE.Object3D | undefined, wake: () => void) {
  const markers = createLunarGroundMarkers()
  scene.add(markers.ground)
  return {
    captureLunarFootprint(requestId: string) {
      const p = character()?.position
      const position = p ? { area: 'surface', x: p.x, y: p.y, z: p.z } : null
      host.dispatchEvent(new CustomEvent('ambient-footprint-position', { detail: { requestId, position } }))
    },
    setLunarGroundMarkers(values: LunarGroundFootprint[]) {
      markers.set(values, (_x, _z, marker) => marker.y)
      wake()
    },
    tap(ray: THREE.Raycaster, blockers: THREE.Object3D[]) {
      const id = markers.pick(ray, false, blockers)
      if (id === undefined) return false
      host.dispatchEvent(new CustomEvent('ambient-ground-footprint', { detail: id }))
      return true
    },
    dispose: markers.dispose,
  }
}
