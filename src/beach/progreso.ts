import type { Coast } from '../coast'
import { randomSource } from '../ocean/textures'
import { Batch } from './batch'
import { palm, umbrella } from './lagoon'

type Point = [number, number, number]
const chalk = 0xfff9e9
const timber = 0x673d22
const slate = 0x253f4d
const paint = [0x18c5bc, 0xfe806d, 0xffce47, 0x96d9ef, 0xf6b3aa, 0xfff5d8, 0xd7ed9e, 0xfafaff]

function palapa(b: Batch, radius: number) {
  const h = 2.4 + radius * 0.17
  b.pole(timber, [0, -0.4, 0], [0, h + 1, 0], 0.23, 0.15, 5)
  // The lower ring of straw hangs below the conical roof.
  const edge = (a: number, r: number, y: number): Point => [r * Math.cos(a), y, r * Math.sin(a)]
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5, end = a + Math.PI / 5
    const light = 0.80 + 0.29 * Math.cos(a + 0.7)
    const x = edge(a, radius, h), z = edge(end, radius, h)
    b.face(i % 3 ? 0xda9c54 : 0xf0b769, light, x, z, [0, h + radius * 0.87, 0])
    b.face(0xad6333, light, x, z, edge(end, radius, h - 0.48), edge(a, radius, h - 0.48))
  }
  b.box(0xfa4933, 0, 0.72, 0.53, 2.2, 0.38, 1.18)
  for (const sign of [-1, 1]) b.box(0xce2826, sign * 1.38, 0, 0.65, 0.46, 1.27, 0.85)
}

function villa(b: Batch, rand: () => number) {
  const shade = paint[Math.floor(rand() * paint.length)]
  const width = 11 + 6 * rand(), floors = 1 + Math.floor(rand() * 3)
  const height = floors * 3.1
  b.box(shade, 0, -1.8, 0, width, height + 1.8, 10, 4)
  b.box(chalk, 0, height - 0.16, 0, width + 0.94, 0.49, 11)
  if (floors > 1) {
    b.box(chalk, 0, 2.72, 5.65, width - 0.64, 0.53, 2.59)
    for (const side of [-1, 1]) b.box(chalk, side * (width * 0.45 - 0.3), -0.5, 6.24, 0.54, 3.36, 0.52)
  }
  if (rand() < 0.62) b.box(shade, -width * 0.18, height, -1, width * 0.47, 2.13, 6)
  if (rand() < 0.33) b.pole(slate, [3.5, height, -3], [3.5, height + 1.97, -3], 0.9, 0.84, 6)
}

function faro(b: Batch, x: number) {
  b.at(x, 59)
  b.box(0xffdc94, 0, -1, 0, 18, 6.3, 10, 5)
  b.box(chalk, 0, 5, 0, 19, 0.62, 11)
  b.pole(chalk, [0, 5, 0], [0, 33, 0], 3.55, 1.85, 12)
  for (let i = 0; i < 4; i++) b.box(slate, 0, 8 + i * 6, 3.19 - i * 0.35, 0.79, 1.76, 0.54)
  b.pole(chalk, [0, 31, 0], [0, 33.5, 0], 1.9, 3.47, 12)
  b.pole(slate, [0, 33.5, 0], [0, 34.24, 0], 3.62, 3.62, 12)
  b.lantern(true)
  b.pole(0xffc157, [0, 34, 0], [0, 37.1, 0], 1.82, 1.82, 8)
  b.lantern(false)
  for (const sign of [-1, 1]) b.box(slate, 1.9 * sign, 34, 0, 0.44, 3.1, 0.67)
  b.pole(0x163c4b, [0, 37.1, 0], [0, 38.85, 0], 2.6, 0.45, 10)
  b.pole(slate, [0, 38.6, 0], [0, 41.6, 0], 0.15, 0.12, 4)
}

function flag(b: Batch, x: number) {
  b.at(x, 26)
  b.pole(0xeeefe6, [0, 0, 0], [0, 23, 0], 0.25, 0.13, 6)
  b.flag()
  const cloth = (s: number, t: number): Point => [s * 12.6, 22.3 - t * 7.1 - 1.37 * s, -s * 3.4 + Math.sin(s * 7)]
  for (let i = 0; i < 9; i++) {
    const a = i / 9, d = (i + 1) / 9
    b.face([0x00805a, 0xfffdf4, 0xeb142c][Math.floor(i / 3)], 0.93 + 0.15 * Math.sin(i),
      cloth(a, 0), cloth(d, 0), cloth(d, 1), cloth(a, 1))
  }
  // At this distance only the eagle silhouette and laurel are resolved.
  const crest = (x: number, y: number): Point => {
    const p = cloth(0.5 + x / 12.6, 0.5 - y / 7.1)
    p[2] += 0.19
    return p
  }
  b.face(0x8d5733, 1, crest(-0.57, 0.28), crest(0.67, 1.09), crest(0.95, -0.24), crest(-0.2, -0.47))
  b.face(0xc4852e, 1, crest(-0.94, 0.44), crest(-0.31, 0.84), crest(0.21, 0.24))
  for (const sign of [-1, 1]) {
    b.face(0x358450, 1, crest(0, -0.92), crest(sign * 0.74, -0.75), crest(sign * 1.08, 0.05), crest(0, -0.58))
  }
}

// The colorful promenade letters use thick, rounded extruded strokes.
function sign(b: Batch) {
  type XY = [number, number]
  b.at(24, 17.5)
  b.box(chalk, 0, -0.41, 0, 43, 1.12, 2.7)
  const colors = [0xef334e, 0xfdb227, 0x16aacd, 0xfa486e, 0x9ec829, 0xfc8712, 0x3873ba, 0xe82481]
  const ellipse = (a: number, end: number, count: number, cx: number, cy: number, rx: number, ry: number) =>
    Array.from({ length: count + 1 }, (_, i): XY => {
      const angle = a + (end - a) * i / count
      return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]
    })
  for (const [i, letter] of [...'PROGRESO'].entries()) {
    const ink = colors[i]
    const x = (i - 3.5) * 5.2
    const stroke = (points: XY[]) => {
      const edges = points.map(([u, v], j) => {
        const [l, d] = points[Math.max(0, j - 1)]
        const [r, h] = points[Math.min(points.length - 1, j + 1)]
        const scale = 0.59 / Math.hypot(r - l, h - d)
        const corner = (side: number, z: number): Point => [x + u + side * (d - h) * scale,
          0.75 + v + side * (r - l) * scale, z]
        return [corner(-1, 0.68), corner(1, 0.68), corner(1, -0.68), corner(-1, -0.68)]
      })
      for (let j = 1; j < edges.length; j++) {
        const a = edges[j - 1], c = edges[j]
        b.face(ink, 1.02, a[0], a[1], c[1], c[0])
        b.face(ink, 0.45, a[0], a[3], c[3], c[0])
        b.face(ink, 0.6, a[1], a[2], c[2], c[1])
      }
    }
    if (letter === 'P' || letter === 'R') {
      stroke([[-1.39, 0], [-1.39, 5.98]])
      stroke([[-1.39, 5.42], ...ellipse(Math.PI / 2, -Math.PI / 2, 8, 0.33, 4.05, 1.32, 1.37), [-1.39, 2.68]])
      if (letter === 'R') stroke([[-0.32, 2.74], [1.59, 0.24]])
    } else if (letter === 'O') {
      stroke(ellipse(0, 2 * Math.PI, 18, 0, 3, 1.76, 2.44))
    } else if (letter === 'G') {
      stroke(ellipse(0.7, 2 * Math.PI, 16, 0, 3, 1.77, 2.44))
      stroke([[0, 2.75], [2.27, 2.75]])
    } else if (letter === 'E') {
      stroke([[-1.39, 0], [-1.39, 6]])
      for (const y of [0.58, 3, 5.42]) stroke([[-1.39, y], [y === 3 ? 1.07 : 1.76, y]])
    } else {
      stroke([...ellipse(0.28, Math.PI * 1.5, 9, 0, 4.21, 1.51, 1.21),
        ...ellipse(Math.PI / 2 - 0.32, -Math.PI + 0.22, 9, 0, 1.79, 1.59, 1.21)])
    }
  }
}

export function progreso(b: Batch) {
  const rand = randomSource(61294)
  for (let i = -10; i <= 10; i++) {
    const x = i * 146
    const houses = 5 + Math.floor(rand() * 4)
    for (let j = 0; j < houses; j++) {
      const along = x + (j - 3) * 18 + rand() * 2
      if (Math.abs(along - 116) < 14) continue
      b.at(along, 55 + 22 * rand(), (rand() - 0.5) * 0.35)
      villa(b, rand)
    }
    // Alternating open sand patches, palm groves, and palapa concessions.
    const trees = 6 + Math.floor(rand() * 5)
    for (let j = 0; j < trees; j++) {
      const along = x + 7.7 * j - 26 + 6 * rand()
      if (Math.abs(along - 116) < 8) continue
      b.at(along, 28 + 19 * rand())
      palm(b, rand)
    }
    b.at(x + 52, 37)
    b.box(timber, 0, -0.45, 0, 13, 4.82, 6.51)
    b.box(paint[(i + 12) % paint.length], 0, 0.21, 3.34, 13, 1.43, 0.33)
    b.roof(0xce883a, 4.04, 15, 4.55, 11)
    for (let j = 0; j < 5; j++) {
      const along = x + 40 + 9.3 * j
      if (along < 48 && along > -1) continue
      b.at(along, 19 + 4 * rand())
      palapa(b, 3.47 + 0.72 * rand())
    }
    if (i % 2) {
      for (let j = 0; j < 4; j++) {
        b.at(x - 35 + j * 6.2, 15.5)
        umbrella(b, j % 2 ? 0xff502d : 0x08cfd7)
      }
    }
  }
  sign(b)
  faro(b, 116)
  flag(b, 75)
}

// The old concrete arches meet a low modern cargo terminal offshore. This
// single mesh has its own distant parallax so riders never hit a bridge.
export function puerto(coast: Coast) {
  const b = new Batch(coast)
  const length = 27
  const spans = 46
  const end = spans * length
  for (let i = 0; i < spans; i++) {
    const z = i * length
    b.box(0xd6c6ab, 0, -2.1, z, 13, 12.65, 4.05)
    b.box(0xb6ab99, 0, 4.29, z, 13.66, 0.68, 4.65)
    b.box(0x867968, 0, -1.4, z, 15, 3.6, 6)
    b.box(0xa89982, 0, 10.5, z + length / 2, 14.4, 1.89, length)
    b.box(0xfff4d5, -7.1, 12.2, z + length / 2, 0.53, 1.02, length)
    const lower = (t: number): Point => [-6.5, 4.7 + 5.9 * Math.sin(t * Math.PI), z + 2 + 23 * t]
    for (let j = 0; j < 6; j++) {
      const a = lower(j / 6)
      const c = lower((j + 1) / 6)
      b.face(0xe7d6b4, 0.86, a, c, [-6.5, 10.57, c[2]], [-6.5, 10.57, a[2]])
      b.face(0x635d51, 0.59, a, c, [6.5, c[1], c[2]], [6.5, a[1], a[2]])
    }
    if (i % 2 === 0) {
      b.box(slate, -7, 13, z, 0.32, 5, 0.32)
      b.box(slate, -6.25, 18, z, 1.92, 0.43, 0.42)
    }
    if (i % 7 === 4) {
      b.box(i % 2 ? 0xd94b20 : 0x33869d, -2.5, 12.37, z, 3.32, 3.82, 11.73)
      b.box(chalk, -2.5, 12.37, z - 7.8, 3.29, 3.21, 3.61)
    }
  }
  b.box(0x716f68, 0, -1.8, end + 28, 308, 13, 100)
  for (let i = 0; i < 4; i++) {
    const x = -112 + i * 71, z = end + 20
    for (const sign of [-1, 1]) {
      b.pole(0xe77736, [x + sign * 10, 10, z], [x + sign * 5, 46, z], 2.1, 1.65, 4)
      b.pole(0xf6924a, [x + sign * 5, 46, z], [x, 79, z], 1.83, 1.34, 4)
    }
    b.box(0xe26328, x, 45, z - 12, 14, 4, 92)
    b.box(chalk, x, 49, z + 22, 18, 9, 23)
    b.pole(slate, [x, 49, z - 53], [x, 79, z], 0.78, 0.78, 4)
  }
  return b.geometry()
}
