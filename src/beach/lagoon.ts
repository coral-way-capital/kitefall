import type { Batch } from './batch'
import { randomSource } from '../ocean/textures'

const foliage = [0x28491e, 0x425e1a, 0x263f19, 0x67832c, 0x384c13, 0x789434]
const canvas = [0xfc3915, 0xffbc00, 0x007ba8, 0x06b2be, 0xf64826]
type Point = [number, number, number]

export function palm(b: Batch, rand: () => number) {
  const h = 9.5 + 11 * rand()
  const x = h * (rand() - .58) * .78, z = h * (.1 + .33 * rand())
  const heel: Point = [x * .65, h * .45, z * .56]
  const heart: Point = [x, h, z]
  b.palm(h)
  b.pole(0x644320, [0, -.48, 0], heel, .52, .33, 4)
  b.pole(0x74552e, heel, heart, .33, .27, 4)
  // A lower ring of long, drooping fronds and a brighter upright crown.
  const phase = rand() * Math.PI
  for (let i = 0; i < 13; i++) {
    const crown = i > 7
    const length = (crown ? 4.15 : 5.45) + rand() * 2
    const yaw = i * 2.39996 + phase
    const u = Math.cos(yaw), v = Math.sin(yaw)
    const rise = (crown ? 2.6 : 1.08) + rand() * 1.2
    const droop = rand() * 2.5 + (crown ? .49 : 2.65)
    const p = (t: number, y: number, side: number): Point =>
      [x + u * t * length - v * side, h + y, z + v * t * length + u * side]
    const color = foliage[Math.floor(rand() * 4) + (crown ? 2 : 0)]
    const tip = p(1, rise - droop, 0)
    const spine = p(.42, rise, 0)
    const knee = p(.76, rise - droop * .32, 0)
    for (const sign of [-1, 1]) {
      const edge = p(.5, rise - 1.03, sign * 1.16)
      const curl = p(.79, rise - droop * .46 - .56, sign * .68)
      b.face(color, .78 + sign * .27, heart, spine, edge)
      b.face(color, 1.12 + sign * .29, spine, knee, curl, edge)
      b.face(color, .79 + sign * .25, knee, curl, tip)
    }
  }
}

export function umbrella(b: Batch, color: number) {
  b.pole(0x522f1f, [0, -.4, 0], [0, 2.6, 0], .085, .085, 4)
  for (let i = 0; i < 8; i++) {
    const edge = (a: number, y: number): Point => [2 * Math.cos(a), y, 2 * Math.sin(a)]
    const t = i * Math.PI / 4, u = t + Math.PI / 4
    const cloth = i % 2 ? color : 0xfff3da
    b.face(cloth, 1, edge(t, 2.33), edge(u, 2.33), [0, 3.37, 0])
    b.face(cloth, .83, edge(t, 2.33), edge(u, 2.33), edge(u, 2.05), edge(t, 2.05))
  }
  for (const s of [-1, 1]) {
    const a = s * .77 - .36, c = a + .72
    b.face(color, .79, [a, 1.16, .2], [c, 1.16, .2], [c, .38, .61], [a, .38, .61])
    b.face(0xfffadf, .88, [a, .38, .61], [c, .38, .61], [c, .53, 1.82], [a, .53, 1.82])
    for (const u of [a, c]) b.face(0x65412a, .52, [u, 0, .42], [u, 0, 1.56], [u, .53, 1.39], [u, .38, .69])
  }
}

function kiosk(b: Batch, color: number) {
  b.box(0x39281d, 0, -.47, 0, 9, 4.1, 4.5)
  b.box(color, 0, .16, 2.34, 9.1, 1.4, .28)
  for (const x of [-5, -1.68, 1.68, 5]) b.box(0xf2d295, x, -.6, 3, .27, 4, .28)
  b.box(0x774826, 0, 3.5, 0, 12.2, .63, 8.8)
  b.roof(0xc88538, 4.1, 12.4, 3.3, 9.35)
  b.pole(0xfcfded, [-8, -.3, 4], [-8, 6.5, 4], .09, .065, 4)
  b.face(color, 1, [-8, 6.5, 4], [-10, 5.7, 2], [-9.8, 4.4, 2], [-8, 4.7, 4])
}

export function lagoon(b: Batch) {
  const rand = randomSource(9741)
  // Leave openings between the coconut groves for the cliffs and dunes.
  const groves = [-1410, -1170, -1010, -778, -674, -498, -304, -202, -64,
    1, 65, 126, 275, 363, 528, 720, 780, 939, 1104, 1377, 1446]
  for (const x of groves) {
    const trees = 5 + Math.floor(rand() * 7)
    for (let j = 0; j < trees; j++) {
      b.at(x + (j - trees * .5) * 6 + 7 * rand(), 20 + rand() * 20)
      palm(b, rand)
    }
  }
  for (const x of [-1243, -805, -462, -327, -92, 27, 111, 296, 346, 555, 856, 1309]) {
    const color = canvas[Math.floor(rand() * canvas.length)]
    b.at(x, 27)
    kiosk(b, color)
    for (let i = -2; i <= 2; i++) {
      b.at(x + i * 5.3, 18.4)
      umbrella(b, i % 2 ? color : 0xfd6d13)
    }
  }
}
