import type { Batch } from './batch'
import { randomSource } from '../ocean/textures'

const white = 0xfffaeb, red = 0xef2913, iron = 0x162530

function lighthouse(b: Batch, x: number, height: number, spain = false) {
  b.at(x, spain ? 44 : 24)
  const drum = (color: number, y: number, h: number, r: number, top = r) =>
    b.pole(color, [0, y, 0], [0, y + h, 0], r, top, 12)
  b.box(0x806557, 0, -8, 0, 18.3, 9.6, 12)
  b.box(white, -6, 1.6, 0, 7, 4.2, 8.8)
  b.box(spain ? 0xb55433 : red, -6, 5.8, 0, 8, .68, 9.4)
  b.box(iron, -7, 1.6, 4.62, 1.7, 2.74, .46)
  b.box(iron, -4.7, 3.4, 4.62, 1.16, 1.16, .46)
  drum(iron, 1.5, 1.8, 4.84, 4.12)
  const bands = spain ? 3 : 5
  const radius = (i: number) => spain ? 3.03 - .43 * i / bands : 4.05 - 1.45 * i / bands
  for (let i = 0; i < bands; i++) {
    drum(i % 2 ? red : white, 3.3 + i * height / bands, height / bands, radius(i), radius(i + 1))
    if (i % 2 === 0) b.box(iron, 0, 4.7 + i * height / bands, radius(i) - .26, .76, 1.5, .72)
  }
  const y = 3.3 + height
  drum(iron, y, 1.45, 2.6, 3.76)
  drum(iron, y + 1.45, .43, 3.76)
  b.lantern(true)
  drum(0xffcc47, y + 1.88, 2.91, 2.1)
  b.lantern(false)
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, u = Math.cos(a) * 2.12, v = Math.sin(a) * 2.12
    b.box(iron, u, y + 1.82, v, .29, 3, .29)
  }
  drum(iron, y + 4.76, .46, 2.86)
  drum(spain ? iron : red, y + 5.22, 2.11, 2.86, .28)
  drum(iron, y + 7.33, 1.66, .16)
  const rand = randomSource(19)
  for (let i = 0; i < 16; i++) {
    const dx = (rand() - .5) * 23
    const reach = rand() * 3 + 5.6
    b.at(x + dx, (spain ? 44 : 24) - reach, rand())
    const height = .68 + rand() * (spain ? 3.1 : 1.25)
    b.pole(i % 2 ? 0x644837 : 0x836b55, [0, -1.5, 0], [0, height, 0], 2.7, 1.13, 5)
    b.pole(0x997c64, [0, height, 0], [0, height + .47, 0], 1.13, 0, 5)
  }
}

function hotel(b: Batch, floors: number, width: number, glass: number) {
  const h = floors * 3.05
  b.box(glass, 0, -2.8, 0, width, h + 2.8, 12)
  for (let i = 0; i <= floors; i++) {
    const y = i * 3.05
    b.box(white, 0, y - .2, .8, width + 1.13, .82, 14.48)
    if (i === floors) break
    for (let j = 0; j < 5; j++) {
      const x = width * (j / 5 - .5) + .25
      b.face(0xf8f7e7, .67, [x, y, 6.46], [x + .42, y, 6.46], [x + .42, y + 3, 6.46], [x, y + 3, 6.46])
    }
  }
  b.box(0xe8e9da, width * .25, -2.7, 1, width * .21, h + 5.16, 14.85)
  b.box(white, -width * .17, h, -1.72, width * .38, 2.78, 7)
  b.box(0x42667a, -width * .17, h + .54, 1.89, width * .34, 1.42, .36)
}

function house(b: Batch, rand: () => number, spain: boolean) {
  const width = 7.6 + rand() * 6.8, depth = 7.2 + rand() * 3.4
  const floors = 1 + Math.floor(rand() * (spain ? 3 : 4))
  const height = floors * 3.1
  const lime = [0xfcf9e0, 0xfffeef, 0xebebdb, 0xe5dfc9, 0xffefe2][Math.floor(rand() * 5)]
  b.box(lime, 0, -11, 0, width, height + 11, depth, Math.round(width / 3.45))
  if (spain && rand() < .47) b.roof(0xca5d2b, height, width + .82, 1 + rand(), depth + .78)
  else {
    b.box(white, 0, height - .2, 0, width + .58, .51, depth + .54)
    b.box(lime, -.19 * width, height, -1.5, width * .45, 1 + rand(), 3.45)
  }
  if (rand() < .52) {
    const tint = spain ? 0xb45936 : 0xe6e2cf
    b.box(tint, .07 * width, 2.45, depth / 2 + .5, width * .78, .45, 1.4)
    b.box(iron, -.14 * width, -.26, depth / 2 + .2, width * .13, 2.6, .46)
  }
}

function village(b: Batch, rand: () => number, x: number, count: number, spain: boolean) {
  for (let i = 0; i < count; i++) {
    const row = i % 3
    const along = x + 17.6 * (Math.floor(i / 3) - count / 6) + rand() * 5 + row * 4
    b.at(along, 29 + row * 19 + rand() * 6.5, rand() * .66 - .33)
    house(b, rand, spain)
  }
}

export function cape(b: Batch) {
  const rand = randomSource(585)
  for (const [x, count] of [[-1440, 28], [-1150, 19], [-880, 23], [-560, 13], [-268, 34],
    [-14, 19], [282, 41], [570, 19], [936, 30], [1218, 27]]) village(b, rand, x, count, false)
  for (const [x, floors, width] of [[-1196, 8, 27], [-1168, 12, 21], [-872, 7, 24],
    [-309, 10, 23], [-279, 6, 25], [-240, 11, 26], [-25, 9, 20], [2, 6, 23],
    [217, 8, 29], [248, 13, 24], [277, 10, 23], [341, 7, 32], [554, 9, 21],
    [913, 7, 26], [946, 10, 22], [1234, 7, 27]]) {
    b.at(x, 80 + rand() * 24, rand() * .34 - .17)
    hotel(b, floors, width, rand() < .5 ? 0x416b7f : 0x355365)
  }
  lighthouse(b, 109, 20)
}

function turbine(b: Batch, rand: () => number, h: number) {
  b.pole(0xe9e2dc, [0, -1, 0], [0, h, 0], 1.77, .85)
  b.box(white, 0, h - 1.18, 0, 2.8, 2.7, 5)
  b.box(0xc5bfb5, 0, h - 1.16, 2.65, 2.32, 2.32, 2)
  b.rotor(h, 7.8 + 3.4 * rand())
  const theta = rand() * Math.PI * 2
  const radius = h * .49
  for (let i = 0; i < 3; i++) {
    const angle = theta + i * Math.PI * 2 / 3
    const c = Math.cos(angle), s = Math.sin(angle)
    const blade = (t: number, w: number): [number, number, number] =>
      [c * radius * t - s * w, h + s * radius * t + c * w, 3.23]
    b.face(0xfffdf0, .94, blade(0, -.44), blade(0, .59), blade(.26, 1.65), blade(.26, -.72))
    b.face(0xfffdf0, .94, blade(.26, -.72), blade(.26, 1.65), blade(1, .24), blade(1, -.32))
  }
}

export function tarifa(b: Batch) {
  const rand = randomSource(51290)
  for (const [x, count] of [[-1193, 48], [-935, 21], [-539, 27], [-345, 17], [-125, 40],
    [20, 16], [324, 55], [708, 24], [1154, 41], [1378, 9]]) village(b, rand, x, count, true)
  lighthouse(b, 84, 20, true)
  for (const [x, count, depth] of [[-1450, 4, 304], [-914, 6, 282], [-200, 6, 331],
    [441, 4, 290], [955, 5, 340]]) {
    for (let i = 0; i < count; i++) {
      b.at(x + i * 82 + rand() * 30, depth + Math.sin(i * .61) * 72)
      turbine(b, rand, 48 + rand() * 14)
    }
  }
}
