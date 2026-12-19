import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Rider } from './rider'
import type { RideState } from './sim'
import { gear } from './catalog'
import type { Gear } from './catalog'
import { canopyPrint } from './kitePattern'

export function lineLength(size: number) {
  return 21 + (size - 9) * .42
}

/** Transport the wing across the wind window without a pole at twelve.
 * The camera, canopy and remote racers all use this same moving frame. */
export function kiteAxes(s: RideState, axis: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3,
  bank = s.kiteBank + .025 * Math.sin(3.8 * s.time)) {
  axis.set(s.kx, s.ky, s.kz).normalize()
  const c = Math.cos(bank), d = Math.sin(bank)
  const dot = c * axis.x + d * axis.y
  const offset = dot / Math.max(.001, 1 - axis.z)
  x.set(c - offset * axis.x, d - offset * axis.y, dot).normalize()
  y.crossVectors(axis, x).normalize()
}

/** Loaded lines carry the bar with the unhooked rider. During a transfer
 * the kite coasts through the window while the rider travels toward it.
 * Axis is the normalized direction of pull supplied by kiteAxes. */
export function kiteCenter(s: RideState, rider: Rider, size: number, center: THREE.Vector3, axis: THREE.Vector3) {
  const loose = s.slack
  const follow = s.hookBlend * (.85 - .48 * loose)
  center.subVectors(rider.barCenter, rider.harness)
  const reach = center.dot(axis)
  // Carry only a little lateral hand motion up a twenty-metre line set.
  // The bowed lines have a shorter chord when the board catches the kite.
  center.multiplyScalar(.19 * follow).add(rider.harness)
    .addScaledVector(axis, lineLength(size) + .81 * follow * reach - .34 * loose * loose)
}

/** Use the same rig pose for the mesh and wing-mounted cameras. */
export function kitePose(s: RideState, rider: Rider, size: number, center: THREE.Vector3,
  axis: THREE.Vector3, span: THREE.Vector3, chord: THREE.Vector3) {
  kiteAxes(s, axis, span, chord)
  kiteCenter(s, rider, size, center, axis)
  // Hauling the rear leaders rotates the trailing edge toward the bar.
  // A momentary release lets the kite pitch forward onto the front bridle.
  const pitch = (.56 - s.sheet) * .186 - s.trim * .047 + .132 * s.slack
  chord.multiplyScalar(Math.cos(pitch)).addScaledVector(axis, Math.sin(pitch))
  axis.crossVectors(span, chord)
}

/** Gravity and the downwind bow of the lines, perpendicular to the pull. */
export function lineBow(s: RideState, out: THREE.Vector3) {
  const wind = .21 + .007 * s.wind
  const along = s.ky + s.kz * wind
  out.set(s.kx * along, s.ky * along - 1, s.kz * along - wind)
  const slack = s.slack
  const depth = .018 + .48 * (1 - s.tension) ** 2 + slack * (1.16 + .26 * slack)
  return out.setLength(depth)
}

// u travels from wingtip to wingtip. v travels from the inflated nose
// to the scalloped trailing edge. The local +Z axis points along the lines.
function surface(u: number, v: number, inset = 0) {
  const theta = 1.47 * u
  const chord = 1.9 - 0.98 * Math.abs(u) ** 2.8
  const rib = Math.sin(u * Math.PI * 10)
  const radius = 2.9 - inset + (0.126 + 0.028 * rib ** 2) * Math.sin(v * Math.PI)
  const sweep = 0.85 * Math.abs(u) ** 2.4
  return new THREE.Vector3(
    radius * Math.sin(theta),
    -1 + sweep + v * (chord - 0.045 * rib ** 2 * v),
    radius * Math.cos(theta) - 2.9,
  )
}

// Bounding both edges of the curved wing is much tighter than enclosing
// it in a sphere, particularly for a narrow portrait camera.
export const canopyRim = Array.from({ length: 34 }, (_, i) =>
  surface(Math.floor(i / 2) / 8 - 1, i % 2))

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

function inflatedFrame(compact = false) {
  const parts: THREE.BufferGeometry[] = []
  const strutTaper = (t: number) => 1.2 - .83 * t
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
      const taper = nose ? 1.1 - .54 * end ** 2.5 : strutTaper(t)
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
    const radius = u === 0 ? .06 : .04
    for (let j = 0; j <= 12; j++) {
      const v = j / 12
      // Follow the tapered radius underneath the cloth. A fixed inset lets
      // the inflated nose of the strut pierce the print on the outer face.
      const inset = radius * strutTaper(v) * 1.05 + (compact ? .01 : .006)
      path.push(surface(u, v, inset))
    }
    tube(path, compact ? 4 : 12, radius, compact ? 4 : 7, false)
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

// Concentrate segments at the bar and the tips, where an action camera
// can see the bend up close. The other racers keep a compact line set.
const cableSamples = (n: number) => Array.from({ length: n + 1 }, (_, i) =>
  .5 * (i / n) + .25 * (1 - Math.cos(Math.PI * i / n)))
const localSamples = cableSamples(16)
const remoteSamples = cableSamples(8)

export class Kite {
  readonly rig = new THREE.Group()
  readonly lines: THREE.LineSegments
  readonly canopy: THREE.Mesh
  private readonly fabric = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, vertexColors: true,
  })
  private readonly clock = { value: 0 }
  private readonly flutter = { value: 0 }
  private readonly pressure = { value: 0 }
  private style: Gear = 'Coral'
  private readonly axis = new THREE.Vector3()
  private readonly x = new THREE.Vector3()
  private readonly y = new THREE.Vector3()
  private readonly basis = new THREE.Matrix4()
  private readonly cable: THREE.BufferAttribute
  private readonly samples: number[]
  private readonly point = new THREE.Vector3()
  private readonly end = new THREE.Vector3()
  private readonly tips = [surface(-1, 0.94), surface(1, 0.94)]
  private readonly bridles = [new THREE.Vector3(-1.84, -0.28, -3.35), new THREE.Vector3(1.84, -0.28, -3.35)]
  private readonly fork = new THREE.Vector3()
  private readonly bow = new THREE.Vector3()
  private skew = 0
  private drift = 0

  constructor(scene: THREE.Object3D, private readonly shared?: RaceSails) {
    this.fabric.map = shared ? shared.texture(this.style) : canopyPrint(this.style)
    const sail = this.canopy = new THREE.Mesh(shared?.sail ?? canopyGeometry(), this.fabric)
    this.fabric.onBeforeCompile = shader => {
      // Riders see the back face. Reverse the ink on the other side,
      // keeping the outer port and starboard patches on their actual tips.
      // Use continuous gradients across that boundary for clean mip levels.
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
        #ifdef USE_MAP
          float face = gl_FrontFacing && abs(vMapUv.x - .5) < .46 ? -1. : 1.;
          vec2 direction = vec2(face, 1.);
          vec2 imprint = (vMapUv - .5) * direction + .5;
          diffuseColor *= textureGrad(map, imprint, dFdx(vMapUv) * direction, dFdy(vMapUv) * direction);
        #endif
      `)
      shader.uniforms.uSailTime = this.clock
      shader.uniforms.uLuff = this.flutter
      shader.uniforms.uPressure = this.pressure
      shader.vertexShader = 'uniform float uSailTime, uLuff, uPressure;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', /* glsl */ `
          vec3 transformed = position;
          float span = (uv.x - 0.5) * 6.2831853;
          float cell = sin(span * 3.0);
          float aft = 1.0 - uv.y;
          float flap = sin(5.0 * span + 11.3 * uSailTime + 8.0 * aft)
                     + 0.45 * sin(19.0 * span - 21.1 * uSailTime);
          // The inflated leading edge and struts stay rigid. Cloth between
          // the struts fills under load and ripples aft on the release.
          float panel = cell * cell * aft;
          transformed.z += panel * (uPressure * (1. - aft) + uLuff * aft * flap);
          transformed.y -= panel * aft * uLuff * (.5 + .27 * flap);
        `)
    }
    if (!this.fabric.map) this.fabric.color.set(gear[this.style][0])
    const ribs = new THREE.Mesh(shared?.frame ?? inflatedFrame(), new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.52, metalness: 0.08,
      // Keep grazing multisample edges of the tubes behind the ripstop.
      polygonOffset: true, polygonOffsetFactor: 1,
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
    this.samples = shared ? remoteSamples : localSamples
    const segments = this.samples.length - 1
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
    const previous = this.fabric.map
    if (!this.shared) previous?.dispose()
    this.fabric.map = this.shared ? this.shared.texture(style) : canopyPrint(style)
    this.fabric.color.set(this.fabric.map ? 0xffffff : gear[style][0])
    if (!!previous !== !!this.fabric.map) this.fabric.needsUpdate = true
  }

  private line(index: number, from: THREE.Vector3, to: THREE.Vector3, depth: number) {
    const segments = this.samples.length - 1
    for (let i = 0; i <= segments; i++) {
      const t = this.samples[i]
      const arc = 4 * t * (1 - t) * depth
      // More of the loose line hangs near the bar during the pass. The
      // asymmetric bow straightens from the wing as the pull comes back.
      const shift = 1 - 2 * t
      this.point.lerpVectors(from, to, t)
        .addScaledVector(this.bow, arc * (1 + this.skew * shift))
        .addScaledVector(this.x, arc * shift * this.drift)
      const { x, y, z } = this.point
      const vertex = 2 * (index * segments + i)
      if (i > 0) this.cable.setXYZ(vertex - 1, x, y, z)
      if (i < segments) this.cable.setXYZ(vertex, x, y, z)
    }
  }

  update(state: RideState, rider: Rider, size: number) {
    const axis = this.axis
    kitePose(state, rider, size, this.rig.position, axis, this.x, this.y)
    this.clock.value = state.time
    this.flutter.value = .006 + .041 * (1 - state.tension) + .067 * state.slack
    this.pressure.value = .21 * (state.tension - .62) - .32 * state.slack
    this.rig.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.x, this.y, axis))
    this.rig.scale.setScalar(Math.sqrt(size / 9))
    this.rig.updateMatrixWorld(true)

    const depower = rider.depower
    lineBow(state, this.bow)
    this.skew = state.slack * (.34 + .17 * state.barPull)
    this.drift = .25 * state.slack * Math.sin(8.3 * state.airTime) * state.tack
    // The trim line points at the centre of the front bridle even when
    // sheeting rotates the canopy. Its length stays fixed as the V sags.
    this.fork.lerpVectors(this.bridles[0], this.bridles[1], .5).applyMatrix4(this.rig.matrixWorld)
      .sub(depower).normalize().addScaledVector(this.bow, .19).setLength(1.03).add(depower)
    const rear = 1 + .67 * (1 - state.sheet)
    for (let i = 0; i < 2; i++) {
      this.end.copy(this.tips[i]).applyMatrix4(this.rig.matrixWorld)
      this.line(i, i === 0 ? rider.barLeft : rider.barRight, this.end, rear)
      this.end.copy(this.bridles[i]).applyMatrix4(this.rig.matrixWorld)
      this.line(i + 2, this.fork, this.end, .74)
    }
    this.line(4, depower, this.fork, .006)
    this.cable.needsUpdate = true
  }
}
