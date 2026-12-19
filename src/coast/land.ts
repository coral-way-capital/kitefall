import * as THREE from 'three'
import type { Spot } from '../catalog'

export const period = 3072
export const sectionCount = 8
const spacing = 6
const columns = period / spacing
const steps = columns / sectionCount
const shoreRows = [-5, 0, 2, 8, 16, 32, 44, 56, 69, 84, 102, 125, 152, 185, 230, 300, 400, 550, 740]

function smooth(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function hash(x: number, z: number) {
  let seed = Math.imul(x, 7937) ^ Math.imul(z, 198491317)
  seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d)
  seed = Math.imul(seed ^ (seed >>> 15), 0x846ca68b)
  return (seed ^ (seed >>> 16)) / 2147483648
}

// The coastline repeats only along the riding axis. Matching the value and
// slope at the wrap keeps an extended downwind session seamless.
function field(x: number, z: number, frequency: number) {
  const u = x * frequency / period
  const v = z * frequency / period
  const cell = Math.floor(u)
  const row = Math.floor(v)
  const left = ((cell % frequency) + frequency) % frequency
  const right = (left + 1) % frequency
  const fx = smooth(0, 1, u - cell)
  const fy = smooth(0, 1, v - row)
  const a = hash(left, row) * (1 - fx) + hash(right, row) * fx
  const b = hash(left, row + 1) * (1 - fx) + hash(right, row + 1) * fx
  return a + (b - a) * fy
}

function promontory(x: number) {
  const t = x * Math.PI * 2 / period
  const coast = Math.cos(4 * t - 1.03 + 0.6 * Math.sin(3 * t)) + 0.18 * Math.cos(7 * t)
  return smooth(0.39, 1.05, coast)
}

function terrain(x: number, depth: number, spot: Spot) {
  if (depth <= 16) return depth * 2.2 / 16
  if (depth <= 32) return 2.2
  if (spot === 'progreso') {
    const dunes = 2.2 + 1.3 * field(x, depth, 24) + 0.7 * field(x, depth, 72)
    return 2.2 + smooth(40, 98, depth) * dunes
  }
  const t = x * Math.PI * 2 / period
  const face = promontory(x + 0.34 * depth)
  const wide = field(x, depth + 457, 9)
  const hills = field(x + depth * 0.39, depth + 660, 23)
  const cuts = field(x - depth * 0.25, depth + 83, 59)
  const crags = field(x, depth, 172)
  const dunes = (4.4 + 2.3 * hills + 1.6 * cuts) * Math.exp(-(((depth - 62) / 56) ** 2))
  const cape = face * Math.exp(-(((depth - 106) / 74) ** 2))
  const spurs = field(x - depth * 0.28, 88 + depth * 0.05, 85)
  const bluff = cape * (34 + 11 * hills + 9 * cuts + 6 * crags + 15 * spurs)
  const upland = Math.max(2, 31 + 29 * wide + 13 * hills + 6 * cuts + 4 * crags + 7 * Math.sin(5 * t))
  const inland = upland * smooth(65, 255, depth)
  const relief = spot === 'lagoon' ? bluff + 1.26 * inland
    : spot === 'cape' ? 0.24 * bluff + 0.32 * inland
    : 0.55 * bluff + 0.83 * inland
  return 2.2 + smooth(32, 58, depth) * (dunes + relief + 1.1 * crags)
}

// The two coordinates used for material detail are distances along and
// across the landform. A third value marks beach, mountain, or escarpment.
class LandMesh {
  private readonly position: number[] = []
  private readonly surface: number[] = []
  private readonly index: number[] = []

  add(x: number, y: number, z: number, along: number, depth: number, type: number) {
    this.position.push(x, y, z)
    this.surface.push(along, depth, type)
  }

  join(width: number, height: number) {
    const start = this.position.length / 3 - width * height
    for (let j = 1; j < height; j++) {
      for (let i = 1; i < width; i++) {
        const end = start + i + j * width
        this.index.push(end - width - 1, end - width, end - 1, end - 1, end - width, end)
      }
    }
  }

  geometry() {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    geometry.setAttribute('surface', new THREE.Float32BufferAttribute(this.surface, 3))
    geometry.setIndex(this.index)
    geometry.computeVertexNormals()
    return geometry
  }
}

export class Shore {
  private readonly waterline = new Float32Array(columns + 1)
  private readonly ground = new Float32Array((columns + 1) * shoreRows.length)

  constructor(spot: Spot) {
    for (let i = 0; i <= columns; i++) {
      const x = i * spacing - period / 2
      this.waterline[i] = spot === 'progreso'
        ? -184 + 6 * field(x, 985, 6) + 4 * field(x, 38, 17) + 2 * field(x, 47, 39)
        : -271 + 26 * field(x, 985, 6) + 12 * field(x, 38, 17)
          + 5 * field(x, 47, 39) + 69 * promontory(x)
      shoreRows.forEach((d, j) => {
        this.ground[i * shoreRows.length + j] = terrain(x, d, spot)
      })
    }
  }

  private column(x: number) {
    const u = (x + period / 2) / period
    return (u - Math.floor(u)) * columns
  }

  beachZ(x: number) {
    const column = this.column(x)
    const i = Math.floor(column)
    return this.waterline[i] + (this.waterline[i + 1] - this.waterline[i]) * (column - i)
  }

  height(x: number, z: number) {
    const d = this.beachZ(x) - z
    if (d < 0) return 0
    const count = shoreRows.length
    let j = 0
    while (j < count - 2 && d > shoreRows[j + 1]) j++
    const coordinate = this.column(x)
    const i = Math.floor(coordinate)
    const a = coordinate - i
    const b = Math.min(1, (d - shoreRows[j]) / (shoreRows[j + 1] - shoreRows[j]))
    const start = i * count + j
    const h = this.ground
    // Use the actual face diagonal, including on steep terrain, so palms,
    // huts and turbine foundations meet the rendered surface exactly.
    if (a + b <= 1) return (1 - a - b) * h[start] + a * h[start + count] + b * h[start + 1]
    return (a + b - 1) * h[start + count + 1] + (1 - a) * h[start + 1] + (1 - b) * h[start + count]
  }

  geometry(section: number) {
    const mesh = new LandMesh()
    shoreRows.forEach((depth, j) => {
      for (let i = section * steps; i <= (section + 1) * steps; i++) {
        const x = i * spacing - period / 2
        const y = this.ground[i * shoreRows.length + j]
        mesh.add(x, y, this.waterline[i] - depth, x, depth, 0)
      }
    })
    mesh.join(steps + 1, shoreRows.length)
    return mesh.geometry()
  }
}

// Relative elevation of the Cape as seen from across Table Bay. The left
// shoulder is Devil's Peak, the flat middle is the table, then Lion's Head.
const table = [
  [-1.12, 0], [-0.92, 0.05], [-0.73, 0.20], [-0.66, 0.33], [-0.59, 0.48],
  [-0.55, 0.50], [-0.52, 0.67], [-0.47, 0.71], [-0.41, 0.79], [-0.38, 0.98],
  [-0.35, 1], [-0.31, 0.92], [-0.25, 0.80], [-0.22, 0.97], [-0.19, 0.99],
  [-0.08, 0.98], [0.01, 0.97], [0.22, 0.99], [0.26, 0.98], [0.27, 0.86],
  [0.35, 0.82], [0.39, 0.61], [0.43, 0.58], [0.48, 0.44], [0.54, 0.40],
  [0.61, 0.22], [0.66, 0.29], [0.70, 0.45], [0.75, 0.66], [0.77, 0.67],
  [0.79, 0.49], [0.88, 0.25], [1, 0.08], [1.12, 0],
]

function tableHeight(t: number) {
  for (let i = 1; i < table.length; i++) {
    const [x, h] = table[i]
    if (t > x) continue
    const [prevX, prevH] = table[i - 1]
    return prevH + (h - prevH) * (t - prevX) / (x - prevX)
  }
  return 0
}

const rockFace = [-0.02, 0.10, 0.21, 0.35, 0.46, 0.56, 0.64, 0.77, 0.90, 0.96, 1, 0.99, 0.67, 0]
const strata = [-1.0, -0.83, -0.64, -0.45, -0.30, -0.18, -0.10, -0.055, -0.029, -0.009, 0, 0.18, 0.42, 0.69]

function ridge(mesh: LandMesh, bearing: number, distance: number, width: number, height: number, cape = false) {
  const angle = THREE.MathUtils.degToRad(bearing)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const count = cape ? 288 : Math.max(46, Math.ceil(width / 8))
  const layers = cape ? strata : [-1, -0.72, -0.50, -0.28, -0.13, 0, 0.22, 0.54]
  layers.forEach((v, row) => {
    for (let i = 0; i <= count; i++) {
      const t = 2 * i / count - 1
      const x = t * width
      const center = x + bearing * 19
      const depth = v * height * 1.98
      const crags = field(center + v * 12, depth * 0.48, 155)
      const folds = field(center + v * 60, depth * 0.24 + 370, 46)
      const valleys = field(center + v * 156, depth * 0.64, 11)
      const erosion = 0.24 * valleys + 0.096 * folds + 0.045 * crags
      const front = distance + depth + height * (0.25 * valleys + 0.078 * folds + 0.038 * crags)
      const profile = cape ? tableHeight(t * 1.12) : (1 - t * t) * (0.91 - 0.29 * Math.abs(field(center, 139, 6)))
      const relief = cape ? rockFace[row] : Math.max(0, 1 - Math.abs(v) * (v > 0 ? 1.9 : 1))
      const mask = cape ? 0.025 + 0.60 * smooth(0, 0.56, -v) : 1
      const altitude = height * profile * relief * (1 + mask * erosion) - 3
      mesh.add(x * sin + front * cos, altitude, x * cos - front * sin, x, depth, cape ? 2 : 1)
    }
  })
  mesh.join(count + 1, layers.length)
}

export function mountains(spot: Spot) {
  const mesh = new LandMesh()
  if (spot === 'lagoon') {
    ridge(mesh, 89, 2030, 1340, 493)
    ridge(mesh, 61, 1900, 1060, 397)
    ridge(mesh, 53, 1380, 1060, 222)
    ridge(mesh, 138, 1240, 1070, 224)
    ridge(mesh, 182, 940, 620, 82)
    ridge(mesh, -40, 1680, 760, 130)
    ridge(mesh, -114, 1550, 460, 116)
  } else if (spot === 'cape') {
    ridge(mesh, 51, 1580, 1350, 297, true)
    ridge(mesh, 137, 1870, 1440, 300)
    ridge(mesh, 155, 1125, 880, 105)
    ridge(mesh, -43, 1620, 770, 62)
  } else {
    ridge(mesh, 82, 1600, 1370, 274)
    ridge(mesh, 66, 979, 830, 125)
    ridge(mesh, 148, 1830, 1280, 295)
    ridge(mesh, 170, 1210, 910, 117)
    ridge(mesh, -63, 2280, 1810, 253)
    ridge(mesh, -131, 1970, 1310, 184)
  }
  return mesh.geometry()
}
