import * as THREE from 'three'

// Bake tileable spectra once. The same detail is filtered down to its footprint
// on screen by the GPU, even at grazing angles just above the horizon.
function repeatMap(data: Uint8Array, size: number) {
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

export function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function noise(size: number, start: number, gain: number, random: () => number) {
  const result = new Float32Array(size * size)
  let strength = 1
  for (let cells = start; cells <= size / 2; cells *= 2) {
    const grid = new Float32Array(cells * cells)
    for (let i = 0; i < grid.length; i++) grid[i] = (random() - 0.5) * strength
    const step = size / cells
    const blend = new Float32Array(step)
    for (let i = 0; i < step; i++) {
      const t = i / step
      blend[i] = t * t * (3 - 2 * t)
    }
    for (let y = 0; y < size; y++) {
      const row = Math.floor(y / step)
      const nextRow = (row + 1) % cells
      const fy = blend[y % step]
      for (let x = 0; x < cells; x++) {
        const next = (x + 1) % cells
        const left = grid[row * cells + x] * (1 - fy) + grid[nextRow * cells + x] * fy
        const right = grid[row * cells + next] * (1 - fy) + grid[nextRow * cells + next] * fy
        const index = y * size + x * step
        for (let j = 0; j < step; j++) result[index + j] += left + (right - left) * blend[j]
      }
    }
    strength *= gain
  }
  return result
}

function byte(value: number) {
  return Math.min(255, Math.max(0, Math.round(127.5 + value * 255)))
}

export function buildWeatherMap() {
  const random = randomSource(3418)
  const size = 512
  const data = new Uint8Array(size * size * 4)
  const cloud = noise(size, 8, 0.61, random)
  const billow = noise(size, 16, 0.67, random)
  const warp = noise(size, 4, 0.63, random)
  const detail = noise(size, 32, 0.68, random)
  for (let i = 0; i < cloud.length; i++) {
    data[i * 4] = byte(cloud[i] * 0.73)
    data[i * 4 + 1] = byte(billow[i] * 0.72)
    data[i * 4 + 2] = byte(warp[i] * 0.72)
    data[i * 4 + 3] = byte(detail[i] * 0.71)
  }
  return repeatMap(data, size)
}

export function buildWaveMap() {
  const random = randomSource(22651)
  const size = 256
  const slopeX = new Float32Array(size * size)
  const slopeZ = new Float32Array(size * size)
  const sin = new Float32Array(size)
  for (let i = 0; i < size; i++) sin[i] = Math.sin(i * Math.PI * 2 / size)

  // Integer wave vectors close the tile exactly. Capillary ripples have a
  // wider spread than the longer, more directional wind waves.
  for (let i = 0; i < 130; i++) {
    const frequency = 7.5 * Math.pow(13, random())
    const angle = (random() - 0.5) * (2.25 + frequency * 0.014)
    const dx = Math.round(Math.sin(angle) * frequency)
    const dz = Math.round(Math.cos(angle) * frequency)
    const phase = Math.floor(random() * size)
    const amplitude = 0.025 / Math.pow(frequency / 5, 0.09)
    const xWeight = amplitude * dx / frequency
    const zWeight = amplitude * dz / frequency
    for (let y = 0; y < size; y++) {
      let p = phase + y * dz
      for (let x = 0; x < size; x++, p += dx) {
        const wave = sin[p & (size - 1)]
        const index = y * size + x
        slopeX[index] += wave * xWeight
        slopeZ[index] += wave * zWeight
      }
    }
  }
  const patches = noise(size, 8, 0.66, random)
  const froth = noise(size, 32, 0.7, random)
  const data = new Uint8Array(size * size * 4)
  for (let i = 0; i < patches.length; i++) {
    data[i * 4] = byte(slopeX[i])
    data[i * 4 + 1] = byte(slopeZ[i])
    data[i * 4 + 2] = byte(patches[i] * 0.68)
    data[i * 4 + 3] = byte(froth[i] * 0.68 + (random() - 0.5) * 0.25)
  }
  return repeatMap(data, size)
}
