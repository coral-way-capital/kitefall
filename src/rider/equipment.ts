import * as THREE from 'three'
import { Form, black, lime, panel, suit, white, type Point } from './forms'
import { onInkReady } from '../brand/ink'
import { paintBoard } from './board-art'

export const stance = .292
export const deckHandle = .122
export const steeringAnchor = .271
export const floatHeight = .164
export const deckLength = .696
// Bottom of the chicken loop to the face of the untwister. The loop and
// release are one rigid assembly. Only the bar moves on the throw above it.
export const loopLength = .198
export const depowerLength = .542

function rocker(x: number, z: number) {
  const t = x / deckLength
  return .048 * t * t + .013 * t ** 8 - .009 * z * z
}

export function boardSkin(length = 36, width = 12) {
  const positions: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  const stride = length + 1
  const plane = (width + 1) * stride

  for (let side = 0; side <= 1; side++) {
    for (let row = 0; row <= width; row++) {
      const v = row * 2 / width - 1
      for (let col = 0; col <= length; col++) {
        const u = col * 2 / length - 1
        const x = u * (deckLength - .023 * v ** 8 * u ** 10)
        const z = v * (.208 - .037 * u * u - .012 * u ** 10 - .024 * u ** 40)
        const thickness = .012 - .004 * v ** 6
        positions.push(x, rocker(x, v) + thickness * (1 - side * 2), z)
        uv.push(col / length, 1 - side * .5 - .5 * row / width)
        if (col === length || row === width) continue
        const a = side * plane + row * stride + col
        const b = a + stride
        if (side === 0) indices.push(a, b, a + 1, a + 1, b, b + 1)
        else indices.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
  }
  // Keep rail normals separate from the bow and deck, and sample a plain part of the print.
  function rail(a: number, b: number) {
    const start = positions.length / 3
    for (const i of [a, b, a + plane, b + plane]) {
      positions.push(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
      uv.push(.003, .96)
    }
    indices.push(start, start + 1, start + 2, start + 2, start + 1, start + 3)
  }
  for (let i = 0; i < length; i++) {
    rail(i, i + 1)
    rail(plane - i - 1, plane - i - 2)
  }
  for (let i = 0; i < width; i++) {
    rail((i + 1) * stride, i * stride)
    rail(i * stride + length, (i + 1) * stride + length)
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function fittings() {
  const equipment = new Form()
  for (const side of [-1, 1]) {
    const x = stance * side
    const angle = -side * .215
    const y = rocker(x, 0) + .011
    function pad(dx: number, dy: number, dz: number): Point {
      return [x + Math.cos(angle) * dx + Math.sin(angle) * dz, y + dy, Math.cos(angle) * dz - Math.sin(angle) * dx]
    }
    equipment.oval(pad(0, .009, 0), [.093, .025, .173], black, [0, angle, 0], 16)
    equipment.oval(pad(0, .019, 0), [.085, .023, .16], panel, [0, angle, 0], 16)
    // Moulded EVA tread follows the curved pad, clear of the central strap.
    for (const rail of [-1, 1]) for (let i = 0; i < 6; i++) {
      const dz = (.069 + .014 * i) * rail
      const span = Math.sqrt(1 - (dz / .16) ** 2)
      const arc: Point[] = []
      for (const j of [-1, 0, 1]) {
        const dx = span * j * .063
        const h = .019 + .023 * Math.sqrt(span ** 2 - (dx / .085) ** 2)
        arc.push(pad(dx, h, dz))
      }
      equipment.pipe(arc, .0029, i === 0 ? 0x536171 : 0x12182a, 4)
    }
    for (const z of [-.04, -.01, .02]) {
      const strip = (offset: number): Point[] => [
        pad(-.088, .02 + offset, z), pad(-.059, .106 + offset, z),
        pad(0, .112 + offset, z), pad(.059, .106 + offset, z), pad(.088, .02 + offset, z),
      ]
      equipment.pipe(strip(0), .021, black)
      if (z === -.04) equipment.pipe(strip(.011), .013, white)
    }
    equipment.block(pad(.046 * side, .131, -.01), [.051, .011, .067], panel, [0, angle, -.12 * side])
    equipment.block(pad(.046 * side, .138, -.01), [.025, .004, .019], lime, [0, angle, -.12 * side])
    for (const x of [-.038, -.024, -.01]) {
      equipment.block(pad(x * side, .134, -.005), [.005, .004, .052], panel, [0, angle, 0])
    }

    for (const rail of [-1, 1]) {
      const fx = .573 * side
      const fz = .107 * rail
      const fy = rocker(fx, .66) - .003
      // Swept twin-tip fins pointing toward the tail on either tack.
      const fin = new THREE.Shape()
      fin.moveTo(-.063, 0)
      fin.lineTo(.06, 0)
      fin.lineTo(.067, -.054)
      fin.lineTo(.036, -.054)
      fin.quadraticCurveTo(-.032, -.047, -.063, 0)
      const foil = new THREE.ExtrudeGeometry(fin, {
        depth: .009, bevelEnabled: true, bevelThickness: .002,
        bevelSize: .002, bevelSegments: 1, curveSegments: 5,
      })
      if (side < 0) foil.rotateY(Math.PI)
      equipment.add(foil.rotateZ(side * .14).translate(fx, fy, fz), white)
      for (const dx of [-.031, .031]) {
        const y = fy + .018 + side * .14 * dx
        equipment.oval([fx + dx, y, fz], [.009, .003, .009], 0x9cabb3, [0, 0, side * .14], 8)
        equipment.block([fx + dx, y + .003, fz], [.011, .001, .002], black, [0, .65, side * .14])
      }
    }
  }
  const handle: Point[] = [[-.094, .016, 0], [-.069, .109, 0], [0, deckHandle, 0], [.069, .109, 0], [.094, .016, 0]]
  equipment.pipe(handle, .014, black)
  equipment.pipe([[-.044, .116, 0], [0, deckHandle, 0], [.044, .116, 0]], .015, lime)
  for (const side of [-1, 1]) for (const n of [0, 1]) {
    const x = .027 + .007 * n
    const y = deckHandle - x * .095
    equipment.pipe([[side * x, y, 0], [side * (x + .003), y, 0]], .0156, black, 7)
  }
  return equipment.mesh('Twin-tip / straps, pads, handle + fins', .52)
}

export class Twintip {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  private texture?: THREE.CanvasTexture
  private color = ''

  constructor() {
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas')
      canvas.width = 1536
      canvas.height = 960
      this.texture = new THREE.CanvasTexture(canvas)
      this.texture.colorSpace = THREE.SRGBColorSpace
      this.texture.anisotropy = 4
      this.texture.addEventListener('dispose', () => { this.texture = undefined })
    }
    const map = this.texture ?? null
    // Cool reflected light from the water keeps the print readable when
    // the board is in shadow. Reuse the atlas to preserve the dark inks.
    const material = new THREE.MeshStandardMaterial({
      map, roughness: .47, emissiveMap: map,
      emissive: 0xd5f6ff, emissiveIntensity: map ? .15 : 0,
    })
    this.mesh = new THREE.Mesh(boardSkin(), material)
    this.mesh.name = 'Instituto Tropical / Yucatán 139 × 42 twin-tip'
    this.mesh.add(fittings())
    if (this.texture) {
      this.color = '#ff4821'
      onInkReady(() => this.redraw(), true)
    } else this.setColor('#ff4821')
  }

  setColor(color: string) {
    if (color === this.color) return
    this.color = color
    if (this.texture) this.redraw()
    else this.mesh.material.color.set(color)
  }

  private redraw() {
    if (!this.texture) return
    paintBoard(this.texture.image as HTMLCanvasElement, this.color)
    this.texture.needsUpdate = true
  }
}

export function buildBar() {
  const bar = new Form()
  const red = 0xff2727
  bar.pipe([[-.273, 0, 0], [.273, 0, 0]], .016, black, 10)
  for (const side of [-1, 1]) {
    const x = side * steeringAnchor
    const end = side < 0 ? red : suit
    bar.pipe([[x * .56, 0, 0], [x, 0, 0]], .018, end, 10)
    bar.oval([x, .004, 0], [.024, .025, .022], end)
    bar.pipe([[x, .002, 0], [x + side * .007, .053, 0], [x, floatHeight, 0]], .013, end)
    for (const y of [.03, .046, .062, .078, .094, .11]) {
      bar.pipe([[x + side * .005, y, 0], [x + side * .005, y + .007, 0]], .015, side < 0 ? 0xd81525 : panel)
    }
    bar.pipe([[x, floatHeight - .012, 0], [x, floatHeight, 0]], .014, white)
    bar.pipe([[side * .025, 0, 0], [side * .035, 0, 0]], .017, white)
  }
  bar.oval([0, 0, 0], [.04, .024, .021], black)
  for (const side of [-1, 1]) {
    bar.pipe([[.012 * side, -.019, 0], [.012 * side, .02, 0]], .006, 0x8094a1)
    for (const x of [.147, .176, .205, .234]) {
      bar.pipe([[x * side, 0, 0], [(x + .004) * side, 0, 0]], .0187, side < 0 ? 0xc71e1b : panel)
    }
  }
  return bar.mesh('Control bar / EVA grips + floats', .58)
}

export function buildTrim(compact = false) {
  const trim = new Form()
  trim.pipe([[0, 0, 0], [.034, .012, 0], [.048, .048, 0], [.038, .091, 0],
    [.014, .119, 0], [-.014, .119, 0], [-.038, .091, 0], [-.048, .048, 0],
    [-.034, .012, 0], [0, 0, 0]], .009, black, compact ? 5 : 8)
  trim.loft([
    [.096, .018, .012], [.107, .028, .025], [.113, .029, .026], [.114, .029, .026],
    [.138, .025, .023], [.158, .022, .021], [.16, .025, .023], [.161, .024, .023],
    [.176, .016, .015], [.181, .022, .022], [.187, .022, .022], [.192, .009, .009],
    [loopLength, .008, .008],
  ], (_, y) => y < .113 || y > .16 ? suit : 0xff2716, compact ? 6 : 12)
  if (!compact) {
    trim.pipe([[-.015, .116, -.006], [-.038, .105, -.006], [-.041, .115, .009],
      [-.027, .121, .013], [-.013, .117, .001]], .004, 0xb3c7cf)
    trim.pipe([[0, .165, 0], [0, .17, 0]], .019, 0xb3c7cf, 12)
    trim.pipe([[.041, .044, 0], [.037, .073, 0]], .0095, panel)
    trim.pipe([[-.041, .044, 0], [-.037, .073, 0]], .0095, panel)
  }
  return trim.mesh('Chicken loop + quick release', .44)
}

/** Straight PU-covered power line with a stopper and trim cleat at its tip. */
export function buildLeader(compact = false) {
  const cord = new Form()
  const top = depowerLength
  cord.pipe([[0, 0, 0], [0, top, 0]], .007, black, 6)
  cord.loft([
    [top - .066, .008, .008], [top - .064, .015, .014], [top - .043, .017, .015],
    [top - .033, .012, .012], [top - .016, .011, .01], [top, .006, .006],
  ], (_, y) => y < top - .04 ? panel : black, compact ? 5 : 9)
  if (!compact) {
    cord.pipe([[0, top - .063, 0], [0, top - .056, 0]], .0157, lime)
    cord.pipe([[0, top - .019, 0], [.012, top - .052, .01], [.019, top - .121, .018]], .0035, panel)
    cord.block([.02, top - .124, .018], [.028, .016, .013], black)
  }
  return cord.mesh('Depower line + trim cleat', .52)
}
