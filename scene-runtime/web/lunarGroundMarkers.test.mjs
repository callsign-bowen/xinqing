import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { createLunarGroundMarkers } from './lunarGroundMarkers.ts'

test('footprints get one ground object per position, with the correct type and click target', t => {
  const scene = createLunarGroundMarkers()
  t.after(() => scene.dispose())
  const markers = [
    { id: 1, area: 'surface', x: -1, y: 2, z: 0, mine: true },
    { id: 2, area: 'surface', x: 1, y: 2, z: 0, mine: false },
    { id: 3, area: 'hub', x: 0, y: 1.6, z: 0, mine: false },
  ]
  for (let i = 0; i < 2; i++) scene.set(markers, () => .4)
  assert.deepEqual(scene.ground.children.map(child => child.name), ['Footprint flag 1', 'Footprint star 2'])
  assert.deepEqual(scene.hub.children.map(child => child.name), ['Footprint star 3'])
  assert.ok(scene.ground.children.every(child => Math.abs(child.position.y - .418) < 1e-6))

  const forward = new THREE.Vector3(0, 0, -1)
  const pick = new THREE.Raycaster(new THREE.Vector3(-.85, .9, 3), forward)
  assert.equal(scene.pick(pick, false, []), 1)
  pick.ray.origin.set(1, .68, 3)
  assert.equal(scene.pick(pick, false, []), 2)
  assert.equal(scene.pick(pick, true, []), undefined)
  pick.ray.origin.set(0, .31, 3)
  assert.equal(scene.pick(pick, true, []), 3)

  const wall = new THREE.Mesh(new THREE.BoxGeometry(1, 1, .2))
  wall.position.set(0, .31, 1)
  wall.updateMatrixWorld(true)
  assert.equal(scene.pick(pick, true, [wall]), undefined)
  wall.geometry.dispose()
  wall.material.dispose()
})
