import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Rider } from './rider'
import type { RideState } from './sim'
import { gear } from './catalog'
import type { Gear } from './catalog'

// u travels from wingtip to wingtip. v travels from the inflated nose
// to the scalloped trailing edge. The local +Z axis points along the lines.
function surface(u: number, v: number) {
  const theta = 1.47 * u
  const chord = 1.9 - 0.98 * Math.abs(u) ** 2.8
  const rib = Math.sin(u * Math.PI * 10)
  const radius = 2.9 + (0.126 + 0.028 * rib ** 2) * Math.sin(v * Math.PI)
  const sweep = 0.85 * Math.abs(u) ** 2.4
  return new THREE.Vector3(
    radius * Math.sin(theta),
    -1 + sweep + v * (chord - 0.045 * rib ** 2 * v),
    radius * Math.cos(theta) - 2.9,
  )
}

export function canopyGeometry(columns = 64, rows = 12) {
  const position: number[] = []
  const uv: number[] = []
  const color: number[] = []
  const indices: number[] = []
  for (let j = 0; j <= rows; j++) {
    const v = j / rows
    for (let i = 0; i <= columns; i++) {
      const u = i / columns * 2 - 1
      surface(u, v).toArray(position, position.length)
      uv.push(i / columns, 1 - v)
      const light = 1 - 0.28 * u ** 2 - 0.1 * v + 0.08 * Math.cos(u * Math.PI * 20)
      color.push(light, light, light)
      if (i < columns && j < rows) {
        const a = j * (columns + 1) + i
        const b = a + columns + 1
        indices.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
  }
  const fabric = new THREE.BufferGeometry()
  fabric.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  fabric.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  fabric.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  fabric.setIndex(indices)
  fabric.computeVertexNormals()
  return fabric
}

function canopyPrint(style: Gear) {
  const canvas = document.createElement('canvas')
  canvas.width = 1536
  canvas.height = 384
  const ctx = canvas.getContext('2d')!
  const ink = '#101a24'
  const white = '#fff9df'
  const [primary, light, shadow] = gear[style]
  const base = ctx.createLinearGradient(0, 0, 0, 384)
  base.addColorStop(0, light)
  base.addColorStop(0.5, primary)
  base.addColorStop(1, shadow)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, 1536, 384)
  const shape = (points: number[], fill: string) => {
    ctx.beginPath()
    ctx.moveTo(points[0], points[1])
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
    ctx.fillStyle = fill
    ctx.fill()
  }
  for (const sign of [1, -1]) {
    ctx.save()
    if (sign < 0) {
      ctx.translate(1536, 0)
      ctx.scale(-1, 1)
    }
    shape([0, 0, 184, 0, 365, 310, 247, 236, 351, 384, 0, 384], ink)
    shape([0, 165, 105, 275, 68, 112, 225, 372, 0, 355], primary)
    shape([221, 0, 296, 0, 483, 298, 382, 226, 509, 384, 387, 384], white)
    shape([331, 0, 386, 0, 462, 123], ink)
    shape([37, 0, 72, 0, 200, 206, 188, 123, 270, 260], '#d9fb37')
    ctx.restore()
  }
  ctx.fillStyle = ink
  ctx.fillRect(0, 0, 1536, 16)
  ctx.fillRect(0, 367, 1536, 17)
  ctx.save()
  ctx.translate(776, 194)
  ctx.transform(1, 0, -0.19, 1, 0, 0)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = white
  ctx.font = '152px Anton, sans-serif'
  ctx.fillText('KITEFALL', 0, 0, 536)
  ctx.restore()
  for (let i = 1; i < 20; i++) {
    ctx.fillStyle = 'rgba(60, 17, 18, 0.24)'
    ctx.fillRect(i * 76.8, 0, 3, 384)
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.fillRect(i * 76.8 + 3, 0, 2, 384)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function inflatedFrame() {
  const parts: THREE.BufferGeometry[] = []
  const nose: THREE.Vector3[] = []
  for (let i = 0; i <= 64; i++) nose.push(surface(i / 32 - 1, 0))
  parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(nose), 64, 0.105, 9, false))
  for (const u of [-1, -0.66, -0.33, 0, 0.33, 0.66, 1]) {
    const path: THREE.Vector3[] = []
    for (let j = 0; j <= 12; j++) {
      const p = surface(u, j / 12)
      p.x *= 0.984
      p.z -= 0.041 * Math.cos(1.47 * u)
      path.push(p)
    }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 12, u === 0 ? 0.06 : 0.04, 7, false))
  }
  return mergeGeometries(parts)
}

export class Kite {
  readonly rig = new THREE.Group()
  private readonly fabric = new THREE.MeshBasicMaterial({
    map: canopyPrint('Coral'), side: THREE.DoubleSide, vertexColors: true,
  })
  private readonly axis = new THREE.Vector3()
  private readonly x = new THREE.Vector3()
  private readonly y = new THREE.Vector3()
  private readonly basis = new THREE.Matrix4()
  private readonly cable: THREE.BufferAttribute
  private readonly point = new THREE.Vector3()
  private readonly end = new THREE.Vector3()
  private readonly tips = [surface(-1, 0.94), surface(1, 0.94)]
  private readonly bridles = [new THREE.Vector3(-1.84, -0.28, -3.35), new THREE.Vector3(1.84, -0.28, -3.35)]
  private readonly fork = new THREE.Vector3()

  constructor(scene: THREE.Scene) {
    const sail = new THREE.Mesh(canopyGeometry(), this.fabric)
    const ribs = new THREE.Mesh(inflatedFrame(), new THREE.MeshStandardMaterial({
      color: 0x10131d, roughness: 0.52, metalness: 0.08,
    }))
    const bridlePoints: THREE.Vector3[] = []
    for (const [i, direction] of [-1, 1].entries()) {
      for (const u of [0.34, 0.64, 0.84, 0.99]) bridlePoints.push(this.bridles[i], surface(direction * u, 0.02))
    }
    const bridle = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(bridlePoints),
      new THREE.LineBasicMaterial({ color: 0x142337, transparent: true, opacity: 0.65 }))
    this.rig.add(sail, ribs, bridle)

    // Two rear steering lines and the two front lines which split above the trim.
    const geometry = new THREE.BufferGeometry()
    const colors: number[] = []
    const segments = 8
    for (const color of [0xc92519, 0x132437, 0x1d2633, 0x1d2633, 0x191d25]) {
      const c = new THREE.Color(color)
      for (let i = 0; i < 2 * segments; i++) colors.push(c.r, c.g, c.b)
    }
    this.cable = new THREE.BufferAttribute(new Float32Array(colors.length), 3).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', this.cable)
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.79, depthWrite: false,
    }))
    lines.frustumCulled = false
    this.rig.name = 'Kite'
    lines.name = 'Flying lines'
    scene.add(this.rig, lines)
  }

  setStyle(style: Gear) {
    this.fabric.map?.dispose()
    this.fabric.map = canopyPrint(style)
  }

  private line(index: number, from: THREE.Vector3, to: THREE.Vector3, slack: number) {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8
      this.point.lerpVectors(from, to, t)
      const bend = 4 * t * (1 - t) * slack
      const { x, y, z } = this.point
      const vertex = index * 16 + i * 2
      if (i > 0) this.cable.setXYZ(vertex - 1, x, y - bend, z - bend * 0.23)
      if (i < 8) this.cable.setXYZ(vertex, x, y - bend, z - bend * 0.23)
    }
  }

  update(state: RideState, rider: Rider, size: number) {
    const axis = this.axis.set(state.kx, state.ky, state.kz).normalize()
    const bank = state.kiteBank + 0.025 * Math.sin(3.8 * state.time)
    this.x.set(Math.cos(bank), Math.sin(bank), 0).projectOnPlane(axis).normalize()
    this.y.crossVectors(axis, this.x)
    this.rig.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.x, this.y, axis))
    const lineLength = 21 + (size - 9) * 0.42
    this.rig.position.copy(rider.harness).addScaledVector(axis, lineLength)
    this.rig.scale.setScalar(Math.sqrt(size / 9))
    this.rig.updateMatrixWorld(true)

    const sag = 0.04 + 0.75 * (1 - state.tension) ** 2
    this.fork.copy(rider.barCenter).addScaledVector(axis, 1.26)
    for (let i = 0; i < 2; i++) {
      this.end.copy(this.tips[i]).applyMatrix4(this.rig.matrixWorld)
      this.line(i, i === 0 ? rider.barLeft : rider.barRight, this.end, sag)
      this.end.copy(this.bridles[i]).applyMatrix4(this.rig.matrixWorld)
      this.line(i + 2, this.fork, this.end, sag * 0.7)
    }
    this.line(4, rider.barCenter, this.fork, 0)
    this.cable.needsUpdate = true
  }
}
