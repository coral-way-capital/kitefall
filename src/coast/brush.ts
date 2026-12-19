import * as THREE from 'three'
import type { Spot } from '../catalog'
import { randomSource } from '../ocean/textures'
import { period, type Shore } from './land'

// Small foliage clusters on the skyline. Bake the overlapping crowns and
// their self-shading into a four-variant atlas shared by all the instances.
export function canopyMap() {
  const random = randomSource(3921)
  const size = 128
  const data = new Uint8Array(size * size * 4 * 4)
  for (let tile = 0; tile < 4; tile++) {
    function leaves(u: number, v: number, radius: number, light: number) {
      const bottom = Math.max(1, Math.floor(v - radius))
      const top = Math.min(size - 2, Math.ceil(v + radius))
      for (let y = bottom; y <= top; y++) {
        const span = Math.sqrt(Math.max(0, radius * radius - (y - v) ** 2))
        const right = Math.min(size - 2, Math.floor(u + span))
        for (let x = Math.max(1, Math.ceil(u - span)); x <= right; x++) {
          const i = (x + (tile + y * 4) * size) * 4
          const shade = light + 0.14 * (y - v) / radius + random() * 0.10
          data[i] = Math.max(0, Math.min(255, Math.floor(shade * 255)))
          data[i + 3] = 255
        }
      }
    }
    leaves(64, 44, 41, 0.19)
    for (let i = 0; i < 68; i++) {
      const angle = random() * 2 * Math.PI
      const span = Math.sqrt(random())
      const x = 64 + Math.cos(angle) * span * 44
      const y = 59 + Math.sin(angle) * span * 42 + 7 * Math.sin(angle * 3 + tile)
      const radius = 8 + random() * 10
      const light = 0.04 + 0.53 * (y / size) + 0.34 * random()
      leaves(x, y, radius, light - 0.12)
      for (let j = 0; j < 28; j++) {
        const a = random() * 2 * Math.PI
        const r = radius * Math.sqrt(random())
        const offset = Math.sin(a) * r
        leaves(x + Math.cos(a) * r, y + offset, 1 + random() * 4, light + offset * 0.012 - 0.10)
      }
    }
  }
  const texture = new THREE.DataTexture(data, size * 4, size)
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

export function brushGeometry(shore: Shore, spot: Spot) {
  const random = randomSource(2871)
  const geometry = new THREE.BufferGeometry()
  const origins: number[] = []
  const corners: number[] = []
  const light: number[] = []
  const index: number[] = []
  const trees = spot === 'lagoon' ? 5100 : spot === 'progreso' ? 3200 : 1800
  const scale = spot === 'lagoon' ? 1 : spot === 'cape' ? 0.50 : 0.69
  for (let i = 0; i < trees; i++) {
    const x = (random() - 0.5) * period
    const depth = (spot === 'lagoon' ? 37 : 52) + 276 * Math.pow(random(), 2.68)
    const z = shore.beachZ(x) - depth
    const y = shore.height(x, z)
    const patch = Math.sin(x * 0.036) + 0.60 * Math.sin(x * 0.087 + z * 0.052)
    if (patch < -0.67 && random() < 0.86) continue
    const height = (2.8 + 6.7 * random()) * scale * Math.min(1, (depth - 27) / 34)
    const width = height * (0.86 + random() * 0.96)
    const tile = Math.floor(random() * 4)
    const shade = 0.53 + random() * 0.6
    // A single indexed mesh also batches efficiently on software renderers.
    const start = light.length
    for (let j = 0; j < 4; j++) {
      const u = j === 1 || j === 2 ? 1 : 0
      const v = j >= 2 ? 1 : 0
      origins.push(x, y - height * 0.31, z)
      corners.push((u - 0.5) * width, v * height, (u + tile) / 4, v)
      light.push(shade)
    }
    index.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(origins, 3))
  geometry.setAttribute('corner', new THREE.Float32BufferAttribute(corners, 4))
  geometry.setAttribute('shade', new THREE.Float32BufferAttribute(light, 1))
  geometry.setIndex(index)
  return geometry
}
