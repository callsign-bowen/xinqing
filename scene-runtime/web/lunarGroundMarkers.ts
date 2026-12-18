import * as THREE from 'three'
import type { LunarGroundFootprint } from '../../web/kernel/api'

export function createLunarGroundMarkers() {
  const ground = new THREE.Group()
  const hub = new THREE.Group()
  ground.name = 'Footprint markers on the lunar surface'
  hub.name = 'Footprint markers in the hub'

  const pole = new THREE.CylinderGeometry(.012, .015, .75, 10).translate(0, .375, 0)
  const cloth = new THREE.PlaneGeometry(.37, .24, 10, 1).translate(.19, .601, 0)
  const fabric = cloth.attributes.position
  for (let i = 0; i < fabric.count; i++) {
    const x = fabric.getX(i)
    fabric.setZ(i, Math.sin(x * 24) * x * .16)
  }
  cloth.computeVertexNormals()
  const poleMaterial = new THREE.MeshStandardMaterial({ color: '#d9e7f0', metalness: .45, roughness: .38 })
  const clothMaterial = new THREE.MeshStandardMaterial({
    color: '#fc304c', emissive: '#bc0029', emissiveIntensity: .24, side: THREE.DoubleSide, roughness: .72,
  })

  const points = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI * (.5 + i / 5)
    const radius = i % 2 ? .122 : .27
    const x = radius * Math.cos(angle), y = radius * Math.sin(angle)
    if (i === 0) points.moveTo(x, y)
    else points.lineTo(x, y)
  }
  points.closePath()
  const star = new THREE.ExtrudeGeometry(points, {
    depth: .056, bevelEnabled: true, bevelSize: .017, bevelThickness: .018, bevelSegments: 2,
  }).translate(0, 0, -.028)
  const starFace = new THREE.MeshStandardMaterial({
    color: '#ffe39a', emissive: '#ffd05f', emissiveIntensity: .92, metalness: .32, roughness: .3,
  })
  const starEdge = new THREE.MeshStandardMaterial({
    color: '#ee980e', emissive: '#ff9709', emissiveIntensity: .58, metalness: .44, roughness: .29,
  })
  const glowSize = 48
  const pixels = new Uint8Array(glowSize * glowSize * 4)
  for (let y = 0; y < glowSize; y++) {
    for (let x = 0; x < glowSize; x++) {
      const offset = (y * glowSize + x) * 4
      const distance = Math.hypot(x + .5 - glowSize / 2, y + .5 - glowSize / 2) / (glowSize / 2)
      pixels.set([255, 255, 255, Math.round(120 * Math.max(0, 1 - distance) ** 2.2)], offset)
    }
  }
  const glow = new THREE.DataTexture(pixels, glowSize, glowSize)
  glow.magFilter = THREE.LinearFilter
  glow.needsUpdate = true
  const glowMaterial = new THREE.SpriteMaterial({
    map: glow, color: '#ffcf6b', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  })

  const hitGeometry = new THREE.SphereGeometry(.295, 10, 8)
  const hitMaterial = new THREE.MeshBasicMaterial()
  const groundTargets: THREE.Mesh[] = []
  const hubTargets: THREE.Mesh[] = []

  return {
    ground, hub,
    set(markers: LunarGroundFootprint[], heightAt: (x: number, z: number, marker: LunarGroundFootprint) => number | undefined) {
      ground.clear()
      hub.clear()
      groundTargets.length = hubTargets.length = 0
      for (const marker of markers) {
        const inside = marker.area === 'hub'
        const floor = inside ? .032 : (heightAt(marker.x, marker.z, marker) ?? marker.y - 1.65)
        const object = new THREE.Group()
        object.name = `Footprint ${marker.mine ? 'flag' : 'star'} ${marker.id}`
        object.position.set(marker.x, floor + .018, marker.z)

        const hit = new THREE.Mesh(hitGeometry, hitMaterial)
        hit.visible = false
        hit.userData.footprintId = marker.id
        if (marker.mine) {
          object.add(new THREE.Mesh(pole, poleMaterial), new THREE.Mesh(cloth, clothMaterial))
          hit.position.set(.15, .49, 0)
        } else {
          const light = new THREE.Sprite(glowMaterial)
          const shape = new THREE.Mesh(star, [starFace, starEdge])
          light.scale.setScalar(.90)
          light.position.y = shape.position.y = .26
          shape.rotation.x = -.70
          object.add(light, shape)
          hit.position.y = .26
        }
        object.add(hit)
        const location = inside ? hub : ground
        location.add(object)
        const targets = inside ? hubTargets : groundTargets
        targets.push(hit)
      }
    },
    pick(ray: THREE.Raycaster, inside: boolean, occluders: THREE.Object3D[]) {
      const targets = inside ? hubTargets : groundTargets
      if (!targets.length) return undefined
      const location = inside ? hub : ground
      location.updateMatrixWorld(true)
      const hit = ray.intersectObjects(targets, false)[0]
      if (!hit) return undefined
      const previousFar = ray.far
      ray.far = hit.distance - .005
      try {
        if (ray.intersectObjects(occluders, true).some(blocker => blocker.object.visible)) return undefined
        return hit.object.userData.footprintId as number
      } finally {
        ray.far = previousFar
      }
    },
    dispose() {
      ground.removeFromParent()
      hub.removeFromParent()
      for (const geometry of [pole, cloth, star, hitGeometry]) geometry.dispose()
      for (const material of [poleMaterial, clothMaterial, starFace, starEdge, glowMaterial, hitMaterial]) material.dispose()
      glow.dispose()
    },
  }
}

