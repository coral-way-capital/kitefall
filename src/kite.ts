import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Rider } from './rider'
import type { RideState } from './sim'
import { gear } from './catalog'
import type { Gear } from './catalog'

export function lineLength(size: number) {
  return 21 + (size - 9) * .42
}

/** Transport the wing across the wind window without a pole at twelve.
 * The camera, canopy and remote racers all use this same moving frame. */
export function kiteAxes(s: RideState, axis: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3) {
  axis.set(s.kx, s.ky, s.kz).normalize()
  const bank = s.kiteBank + .025 * Math.sin(3.8 * s.time)
  const c = Math.cos(bank), d = Math.sin(bank)
  const dot = c * axis.x + d * axis.y
  const offset = dot / Math.max(.001, 1 - axis.z)
  x.set(c - offset * axis.x, d - offset * axis.y, dot).normalize()
  y.crossVectors(axis, x).normalize()
}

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

function canopyPrint(style: Gear, scale = 1) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 1536 * scale
  canvas.height = 384 * scale
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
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
  // Ripstop weave, reinforced panels and contrasting port/starboard patches.
  ctx.fillStyle = 'rgba(255,244,218,.062)'
  for (let i = 0; i < 1536; i += 8) ctx.fillRect(i, 0, .72, 384)
  for (let i = 0; i < 384; i += 8) ctx.fillRect(0, i, 1536, .72)
  for (let i = 0; i < 20; i++) {
    const x = i * 76.8
    shape([x, 366, x + 38.4, 331, x + 76.8, 366], 'rgba(15,22,34,.17)')
  }
  ctx.lineWidth = 1.4
  ctx.strokeStyle = 'rgba(254,252,239,.49)'
  ctx.setLineDash([4, 2])
  ctx.strokeRect(6, 10, 1524, 363)
  ctx.font = 'bold 13px sans-serif'
  for (const side of [-1, 1]) {
    const x = side < 0 ? 8 : 1494
    ctx.fillStyle = side < 0 ? '#f83823' : '#dcf739'
    ctx.fillRect(x, 26, 34, 104)
    ctx.fillStyle = white
    ctx.save()
    ctx.translate(x + 21, 147)
    ctx.rotate(Math.PI / 2)
    ctx.fillText('KF  /  FREESTYLE', 0, 0)
    ctx.restore()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function inflatedFrame(compact = false) {
  const parts: THREE.BufferGeometry[] = []
  function tube(points: THREE.Vector3[], stations: number, radius: number, sides: number, nose: boolean) {
    const path = new THREE.CatmullRomCurve3(points)
    const tube = new THREE.TubeGeometry(path, stations, radius, sides, false)
    const positions = tube.attributes.position
    const center = new THREE.Vector3()
    const p = new THREE.Vector3()
    const colors: number[] = []
    const dark = new THREE.Color(0x10131d)
    const webbing = new THREE.Color(0x283445)
    const stitch = new THREE.Color(0xabb7c1)
    for (let i = 0; i <= stations; i++) {
      const t = i / stations
      const end = Math.abs(t - .5) * 2
      // Inflated tubes narrow at the wingtips and toward the trailing edge.
      const taper = nose ? 1.1 - .54 * end ** 2.5 : 1.2 - .83 * t
      const join = nose ? Math.abs(Math.round(t * 6) - t * 6) < .08 : i < 2 || i === stations - 1
      const band = !compact && nose && (i === 6 || i === stations - 6)
      const color = band ? stitch : join ? webbing : dark
      path.getPointAt(t, center)
      for (let j = 0; j <= sides; j++) {
        const k = i * (sides + 1) + j
        p.fromBufferAttribute(positions, k).sub(center).multiplyScalar(taper * (join ? 1.04 : 1)).add(center)
        positions.setXYZ(k, p.x, p.y, p.z)
        colors.push(color.r, color.g, color.b)
      }
    }
    tube.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    parts.push(tube)
  }
  const nose: THREE.Vector3[] = []
  for (let i = 0; i <= 64; i++) nose.push(surface(i / 32 - 1, 0))
  tube(nose, compact ? 28 : 96, .105, compact ? 5 : 11, true)
  for (const u of [-1, -0.66, -0.33, 0, 0.33, 0.66, 1]) {
    const path: THREE.Vector3[] = []
    for (let j = 0; j <= 12; j++) {
      const p = surface(u, j / 12)
      p.x *= 0.984
      p.z -= 0.041 * Math.cos(1.47 * u)
      path.push(p)
    }
    tube(path, compact ? 4 : 12, u === 0 ? .06 : .04, compact ? 4 : 7, false)
  }
  return mergeGeometries(parts)
}

/** One set of sails and one print per team color, shared across a race. */
export class RaceSails {
  readonly sail = canopyGeometry(28, 6)
  readonly frame = inflatedFrame(true)
  private readonly maps = new Map<Gear, THREE.CanvasTexture | null>()

  texture(style: Gear) {
    if (!this.maps.has(style)) this.maps.set(style, canopyPrint(style, .5))
    return this.maps.get(style) ?? null
  }
}

export class Kite {
  readonly rig = new THREE.Group()
  readonly lines: THREE.LineSegments
  readonly canopy: THREE.Mesh
  private readonly fabric = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, vertexColors: true,
  })
  private readonly clock = { value: 0 }
  private readonly flutter = { value: 0 }
  private style: Gear = 'Coral'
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

  constructor(scene: THREE.Object3D, private readonly shared?: RaceSails) {
    this.fabric.map = shared ? shared.texture(this.style) : canopyPrint(this.style)
    const sail = this.canopy = new THREE.Mesh(shared?.sail ?? canopyGeometry(), this.fabric)
    this.fabric.onBeforeCompile = shader => {
      shader.uniforms.uSailTime = this.clock
      shader.uniforms.uLuff = this.flutter
      shader.vertexShader = 'uniform float uSailTime, uLuff;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', /* glsl */ `
          vec3 transformed = position;
          float span = (uv.x - 0.5) * 6.2831853;
          float cell = sin(span * 3.0);
          float aft = 1.0 - uv.y;
          float flap = sin(5.0 * span + 11.3 * uSailTime + 8.0 * aft)
                     + 0.45 * sin(19.0 * span - 21.1 * uSailTime);
          transformed.z += uLuff * cell * cell * aft * aft * flap;
        `)
    }
    if (!this.fabric.map) this.fabric.color.set(gear[this.style][0])
    const ribs = new THREE.Mesh(shared?.frame ?? inflatedFrame(), new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.52, metalness: 0.08,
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
    const lines = this.lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.79, depthWrite: false,
    }))
    lines.frustumCulled = false
    this.rig.name = 'Kite'
    lines.name = 'Flying lines'
    scene.add(this.rig, lines)
  }

  setStyle(style: Gear) {
    if (style === this.style) return
    this.style = style
    if (!this.shared) this.fabric.map?.dispose()
    this.fabric.map = this.shared ? this.shared.texture(style) : canopyPrint(style)
    if (!this.fabric.map) this.fabric.color.set(gear[style][0])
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
    const axis = this.axis
    kiteAxes(state, axis, this.x, this.y)
    this.clock.value = state.time
    this.flutter.value = .009 + .057 * (1 - state.tension)
    this.rig.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.x, this.y, axis))
    this.rig.position.copy(rider.harness).addScaledVector(axis, lineLength(size))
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
