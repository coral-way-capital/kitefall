import * as THREE from 'three'
import { Form, black, lime, panel, suit, white, type Point } from './forms'

export const stance = .292
export const deckHandle = .122
export const steeringAnchor = .271
export const floatHeight = .164
export const deckLength = .696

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
      uv.push(.015, .96)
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

function paintBoard(texture: THREE.CanvasTexture, color: string) {
  const context = (texture.image as HTMLCanvasElement).getContext('2d')!
  function print(ink: string, coordinates: number[]) {
    context.beginPath()
    for (let i = 0; i < coordinates.length; i += 2) {
      context.lineTo(coordinates[i], coordinates[i + 1])
    }
    context.closePath()
    context.fillStyle = ink
    context.fill()
  }
  const dark = '#101a29'
  const bone = '#fff5db'
  context.fillStyle = color
  context.fillRect(0, 0, 1024, 640)
  context.save()
  context.beginPath()
  context.rect(0, 0, 1024, 320)
  context.clip()
  print(dark, [30, 320, 353, -2, 559, -2, 219, 320])
  print(dark, [484, 321, 715, 0, 996, -2, 620, 320])
  print(bone, [590, 0, 704, 0, 288, 322, 497, 101, 403, 146])
  print(bone, [808, 180, 949, 0, 1024, 0])
  print('#dbff35', [40, 226, 111, 284, 177, 101, 107, 194])
  // Thin laminate stripes. The size plate and serial marks sit clear of the
  // pad inserts so they remain readable with the feet strapped in.
  print(bone, [63, 320, 387, 0, 395, 0, 71, 320])
  print(dark, [109, 230, 136, 207, 186, 207, 160, 230])
  context.fillStyle = bone
  context.font = 'bold 12px sans-serif'
  context.fillText('139 × 42', 129, 223)
  context.fillStyle = dark
  for (let i = 0; i < 12; i++) context.fillRect(740 + 6 * i, 222, 3, i % 3 === 0 ? 24 : 14)
  context.fillStyle = 'rgba(255,255,255,.094)'
  for (let i = -320; i < 1024; i += 7) {
    context.beginPath()
    context.moveTo(i, 0)
    context.lineTo(i + 320, 320)
    context.lineTo(i + 319.1, 320)
    context.fill()
  }
  context.translate(888, 110)
  context.rotate(Math.PI / 2)
  context.transform(1, 0, -.21, 1, 0, 0)
  context.fillStyle = dark
  context.fillRect(-50, -12, 203, 60)
  context.fillStyle = bone
  context.font = '900 50px Anton, Impact, sans-serif'
  context.fillText('KITEFALL', -40, 38, 185)
  context.restore()

  context.save()
  context.translate(0, 640)
  context.scale(1, -1)
  print(dark, [43, 226, 226, -1, 311, 0])
  print(dark, [253, 320, 637, 0, 847, 0, 679, 148, 984, 81, 508, 320])
  print(bone, [394, 0, 724, 0, 551, 117, 647, 87, 268, 320, 467, 78, 353, 115])
  print(bone, [836, 320, 963, 320, 1018, 216])
  print(dark, [56, 226, 242, 0, 250, 0])
  print('#dbff35', [760, 296, 944, 112, 783, 295])
  context.fillStyle = 'rgba(255,255,255,.16)'
  for (let i = 0; i < 8; i++) context.fillRect(420 + 5 * i, 266, 3, 29)
  context.restore()
  texture.needsUpdate = true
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

  constructor() {
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas')
      canvas.width = 1024
      canvas.height = 640
      this.texture = new THREE.CanvasTexture(canvas)
      this.texture.colorSpace = THREE.SRGBColorSpace
      this.texture.anisotropy = 4
    }
    const material = new THREE.MeshStandardMaterial({ map: this.texture ?? null, roughness: .39 })
    this.mesh = new THREE.Mesh(boardSkin(), material)
    this.mesh.name = 'Kitefall / 139 × 42 twin-tip'
    this.mesh.add(fittings())
    this.setColor('#ff4821')
  }

  setColor(color: string) {
    if (this.texture) paintBoard(this.texture, color)
    else this.mesh.material.color.set(color)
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
  bar.pipe([[0, 0, 0], [0, .20, 0]], .007, black)
  bar.oval([0, .161, 0], [.015, .031, .013], panel)
  return bar.mesh('Control bar / EVA grips + floats', .58)
}

/** Unit-length trim line. Its lower end unclips from the harness on an unhook. */
export function buildTrim() {
  const trim = new Form()
  trim.pipe([[-.001, 0, 0], [.028, .09, 0], [.02, .17, 0], [0, .195, 0], [-.02, .17, 0], [-.028, .09, 0], [-.001, 0, 0]], .008, black)
  trim.pipe([[0, .185, 0], [0, 1, 0]], .007, black, 6)
  trim.loft([
    [.15, .014, .014], [.18, .028, .028], [.212, .029, .029], [.3, .02, .02],
    [.32, .025, .025], [.35, .025, .025], [.351, .007, .007],
  ], (_, y) => y > .20 && y < .35 ? 0xfb1914 : suit, 10)
  return trim.mesh('Chicken loop + quick release', .44)
}
