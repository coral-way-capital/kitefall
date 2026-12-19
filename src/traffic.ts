import * as THREE from 'three'
import type { Spot } from './catalog'
import type { Ocean } from './ocean'
import type { RideState } from './sim'
import { channelMarker, flamingo, freighter, gull, otherKite, otherRider, yacht } from './traffic/models'

const { clamp, smoothstep, euclideanModulo } = THREE.MathUtils
const tau = Math.PI * 2
const sailors = [
  { x: 59, z: -53, speed: -9.3, phase: 6, tint: 0xe3f42c },
  { x: 186, z: -72, speed: 8.6, phase: 14, tint: 0x2060ec },
  { x: 9, z: -125, speed: 10.1, phase: 2, tint: 0xff2c69 },
  { x: -132, z: -86, speed: 9.0, phase: 19, tint: 0x2adfc2 },
  { x: 112, z: 64, speed: -8.3, phase: 11, tint: 0xffac1d },
  { x: -46, z: 103, speed: -11.1, phase: 9, tint: 0xd6376d },
]
const yachts = [
  { x: 122, z: -146, speed: -2.2, scale: 0.95, tint: 0xf95826 },
  { x: -225, z: -112, speed: 1.6, scale: 0.73, tint: 0x268ba5 },
  { x: 95, z: 193, speed: 2.6, scale: 1.13, tint: 0xe7ae17 },
]

// Wrapping happens beyond the fade-out, even when traversing a replay backwards.
function lane(x: number, half: number) {
  return euclideanModulo(x + half, 2 * half) - half
}

function visibility(offset: number, half: number) {
  return 1 - smoothstep(Math.abs(offset), half * 0.72, half * 0.98)
}

const vertexShader = /* glsl */ `
  attribute vec3 color;
  attribute float marking;
  attribute vec4 paint;
  attribute float beat;
  uniform vec3 sun;
  uniform vec3 horizon;
  varying vec4 vShade;
  void main() {
    vec3 p = position;
    p.y += beat * abs(p.z);
    vec4 world = instanceMatrix * vec4(p, 1.);
    vec3 n = normalize(mat3(instanceMatrix) * normal);
    float lighting = 0.56 + 0.19 * n.y + 0.49 * max(0., dot(n, sun));
    vec3 albedo = mix(color, paint.rgb, marking);
    vec3 daylight = mix(vec3(0.81,0.52,0.41), vec3(1.), smoothstep(0.07, 0.34, sun.y));
    float haze = 1. - exp(-0.00094 * distance(cameraPosition, world.xyz));
    vShade = vec4(mix(albedo * lighting * daylight, horizon, haze), paint.a);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`
const fragmentShader = /* glsl */ `
  varying vec4 vShade;
  void main() {
    if (vShade.a < 0.005) discard;
    gl_FragColor = vShade;
    #include <colorspace_fragment>
  }
`

/** One draw call per model. Paint only the accent panels on each copy. */
class Batch {
  readonly mesh: THREE.InstancedMesh
  private readonly paint: THREE.InstancedBufferAttribute
  private readonly beat: THREE.InstancedBufferAttribute

  constructor(scene: THREE.Scene, material: THREE.ShaderMaterial, geometry: THREE.BufferGeometry,
    name: string, colors: number[]) {
    const marked = new Float32Array(geometry.attributes.position.count)
    for (const i of geometry.userData.accents) marked[i] = 1
    this.paint = new THREE.InstancedBufferAttribute(new Float32Array(colors.length * 4), 4)
    this.beat = new THREE.InstancedBufferAttribute(new Float32Array(colors.length), 1)
    this.paint.setUsage(THREE.DynamicDrawUsage)
    this.beat.setUsage(THREE.DynamicDrawUsage)
    for (const [i, hex] of colors.entries()) {
      const color = new THREE.Color(hex)
      this.paint.setXYZW(i, color.r, color.g, color.b, 0)
    }
    geometry.setAttribute('marking', new THREE.BufferAttribute(marked, 1))
    geometry.setAttribute('paint', this.paint)
    geometry.setAttribute('beat', this.beat)
    this.mesh = new THREE.InstancedMesh(geometry, material, colors.length)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.name = name
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }

  put(i: number, pose: THREE.Object3D, alpha: number, flap = 0) {
    pose.updateMatrix()
    this.mesh.setMatrixAt(i, pose.matrix)
    this.paint.setW(i, alpha)
    this.beat.setX(i, flap)
    if (i === this.mesh.count - 1) {
      this.mesh.instanceMatrix.needsUpdate = this.paint.needsUpdate = this.beat.needsUpdate = true
    }
  }
}

function stream(count: number, size: number) {
  return new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage)
}

function mistMap() {
  const pixels = new Uint8Array(16 * 16 * 4)
  for (let i = 0; i < 256; i++) {
    const radius = Math.hypot((i % 16) - 7.5, Math.floor(i / 16) - 7.5)
    pixels.set([255, 255, 255, 255 * (1 - smoothstep(radius, 1, 8))], i * 4)
  }
  const map = new THREE.DataTexture(pixels, 16, 16)
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

const droplets = 28
const sprayCount = (sailors.length + yachts.length + 1) * droplets
const gulls = 6

export class Traffic {
  private readonly riders: Batch
  private readonly kites: Batch
  private readonly boats: Batch
  private readonly birds: Batch
  private readonly flamingos: Batch
  private readonly channel: Batch
  private readonly cargo: Batch
  private spot: Spot = 'lagoon'
  private readonly pose = new THREE.Object3D()
  private readonly axis = new THREE.Vector3()
  private readonly span = new THREE.Vector3()
  private readonly chord = new THREE.Vector3()
  private readonly basis = new THREE.Matrix4()
  private readonly bar = new THREE.Vector3()
  private readonly tip = new THREE.Vector3()
  private readonly linePosition = stream(sailors.length * 4, 3)
  private readonly lineColor = stream(sailors.length * 4, 4)
  private readonly sprayPosition = stream(sprayCount, 3)
  private readonly sprayColor = stream(sprayCount, 4)

  constructor(scene: THREE.Scene, private readonly ocean: Ocean) {
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader,
      uniforms: { sun: { value: ocean.sun }, horizon: { value: ocean.horizon } },
      transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
    })
    const colors = sailors.map(r => r.tint)
    this.riders = new Batch(scene, material, otherRider(), 'Local riders', colors)
    this.kites = new Batch(scene, material, otherKite(), 'Distant kites', colors)
    this.boats = new Batch(scene, material, yacht(), 'Sloops', yachts.map(b => b.tint))
    this.birds = new Batch(scene, material, gull(), 'Gulls', Array(gulls).fill(0xffffff))
    this.flamingos = new Batch(scene, material, flamingo(), 'Flamencos del Golfo', Array(9).fill(0xff7799))
    this.channel = new Batch(scene, material, channelMarker(), 'Channel markers', Array(6).fill(0xff321b))
    this.cargo = new Batch(scene, material, freighter(), 'Freighter', [0xffffff])

    const rigging = new THREE.BufferGeometry()
    rigging.setAttribute('position', this.linePosition)
    rigging.setAttribute('color', this.lineColor)
    const lines = new THREE.LineSegments(rigging, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
    }))
    const mist = new THREE.BufferGeometry()
    mist.setAttribute('position', this.sprayPosition)
    mist.setAttribute('color', this.sprayColor)
    const spray = new THREE.Points(mist, new THREE.PointsMaterial({
      map: mistMap(), vertexColors: true, transparent: true, depthWrite: false, size: 0.72,
    }))
    spray.frustumCulled = lines.frustumCulled = false
    lines.name = 'Distant flying lines'
    spray.name = 'Distant spray'
    scene.add(lines, spray)
    this.configure('lagoon')
  }

  configure(spot: Spot) {
    this.spot = spot
    this.cargo.mesh.visible = spot !== 'lagoon'
    this.flamingos.mesh.visible = spot === 'progreso'
    this.birds.mesh.visible = !this.flamingos.mesh.visible
  }

  update(s: RideState) {
    this.updateRiders(s)
    this.updateBoats(s)
    this.sprayPosition.needsUpdate = this.sprayColor.needsUpdate = true
    if (this.spot === 'progreso') this.updateFlamingos(s)
    else this.updateBirds(s)
    this.updateBuoys(s)
  }

  private updateRiders(s: RideState) {
    const pose = this.pose
    for (let i = 0; i < sailors.length; i++) {
      const rider = sailors[i]
      const t = s.time + rider.phase
      const direction = Math.sign(rider.speed)
      const offset = lane(rider.x + s.time * rider.speed - s.x, 246)
      const alpha = visibility(offset, 246)
      const x = s.x + offset
      const z = s.z + rider.z + 5.9 * Math.sin(t * 0.31)
      const surface = this.ocean.height(x, z, s.time) * 0.72
      const age = euclideanModulo(t, 19 + i * 1.4)
      const phase = clamp(age / 3.9, 0, 1)
      const lift = 4 * phase * (1 - phase)
      const altitude = surface + lift * (this.spot === 'cape' ? 10 : 6.7)
      const roll = i % 2 ? direction * tau * smoothstep(phase, 0.11, 0.7) : 0
      pose.rotation.set(0, 0.17 * Math.sin(t * 0.37), roll, 'YXZ')
      pose.scale.set(direction, 1, 1)
      pose.position.set(0, -0.78, 0).applyQuaternion(pose.quaternion)
      pose.position.x += x
      pose.position.y += altitude + 0.78
      pose.position.z += z
      this.riders.put(i, pose, alpha)
      this.bar.set(0.2, 1.21, -0.12).applyMatrix4(pose.matrix)

      const angle = 0.81 + 0.21 * Math.sin(t * 0.76) + 0.48 * lift
      const loop = i % 3 === 0 ? tau * smoothstep(age, 0.34, 1.86) : 0
      const dive = Math.sin(loop / 2) ** 2
      this.axis.set(direction * (0.84 * Math.cos(angle) - 0.71 * Math.sin(loop)),
        Math.sin(angle) - 0.86 * dive, -0.54 * Math.cos(angle) - 0.83 * dive).normalize()
      this.span.set(this.axis.y, -this.axis.x, 0).normalize().applyAxisAngle(this.axis, direction * loop)
      this.chord.crossVectors(this.axis, this.span)
      pose.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.span, this.chord, this.axis))
      pose.scale.setScalar(0.96 + 0.08 * (i % 3))
      pose.position.copy(this.bar).addScaledVector(this.axis, 21)
      this.kites.put(i, pose, alpha)
      const lineAlpha = alpha * 0.29 * (1 - smoothstep(Math.hypot(offset, rider.z), 48, 175))
      for (let k = 0; k < 4; k++) {
        const index = 4 * i + k
        this.tip.set(k < 2 ? -2.88 : 2.88, 0.68, -2.62).applyMatrix4(pose.matrix)
        const p = k % 2 === 0 ? this.tip : this.bar
        this.linePosition.setXYZ(index, p.x, p.y, p.z)
        this.lineColor.setXYZW(index, 0.02, 0.04, 0.08, lineAlpha)
      }
      this.spray(i, x, surface, z, s.time, direction, alpha * (1 - smoothstep(lift, 0, 0.11)))
    }
    this.linePosition.needsUpdate = this.lineColor.needsUpdate = true
  }

  private spray(index: number, x: number, y: number, z: number, time: number, direction: number, fade: number) {
    for (let j = 0; j < droplets; j++) {
      const k = index * droplets + j
      const age = (time * 1.63 + j / droplets) % 1
      const height = 4 * age * (1 - age) * (0.3 + 0.22 * Math.sin(k * 2.47))
      this.sprayPosition.setXYZ(k, x - direction * (0.35 + age * 5), y + height + 0.045,
        z + age * (0.74 + Math.sin(k * 4.29)))
      this.sprayColor.setXYZW(k, 0.85, 0.95, 1, 0.63 * (1 - age) * fade)
    }
  }

  private updateBoats(s: RideState) {
    const pose = this.pose
    for (let i = 0; i < yachts.length; i++) {
      const boat = yachts[i]
      const offset = lane(boat.x + s.time * boat.speed - s.x, 332)
      const x = s.x + offset
      const z = s.z + boat.z
      pose.position.set(x, 0.28 * this.ocean.height(x, z, s.time), z)
      pose.scale.setScalar(boat.scale)
      pose.rotation.set(-0.12 + 0.035 * Math.sin(s.time + i), boat.speed > 0 ? 0.17 : 2.95,
        0.028 * Math.cos(1.31 * s.time + i), 'YXZ')
      this.boats.put(i, pose, visibility(offset, 332))
      this.wash(i, 5, 1.3, visibility(offset, 332), s.time)
    }
    // The landward shipping lane clears even the closest headland at z = -199.
    const offset = lane(370 - 2.15 * s.time - s.x, 930)
    // Keep cargo beyond the end of the Progreso causeway.
    pose.position.set(s.x + offset, 0, s.z + (this.spot === 'cape' ? -173 : this.spot === 'progreso' ? 1240 : 496))
    pose.scale.setScalar(this.spot === 'cape' ? 0.74 : this.spot === 'progreso' ? 1.6 : 1)
    pose.rotation.set(0, Math.PI - 0.12, 0)
    this.cargo.put(0, pose, visibility(offset, 930))
    this.wash(yachts.length, 55, 8.3, this.cargo.mesh.visible ? visibility(offset, 930) : 0, s.time)
  }

  private wash(index: number, length: number, width: number, fade: number, time: number) {
    for (let j = 0; j < droplets; j++) {
      const k = (sailors.length + index) * droplets + j
      const t = (time * 1.2 / length + j / droplets) % 1
      const side = j % 2 ? -1 : 1
      const point = this.tip.set(-length * (0.41 + t * 1.68), 0, side * width * (0.93 + 1.5 * t))
      point.applyMatrix4(this.pose.matrix)
      this.sprayPosition.setXYZ(k, point.x, 0.11 + 0.08 * Math.sin(k * 2.71), point.z)
      this.sprayColor.setXYZW(k, 0.87, 0.97, 1, fade * (1 - t) * 0.65)
    }
  }

  private updateFlamingos(s: RideState) {
    const pose = this.pose
    const offset = lane(91 - 9.1 * s.time - s.x, 223)
    const center = -55 + Math.sin(s.time * 0.17) * 9
    // Staggered skein. The two arms trail behind the lead bird while
    // each bird alternates between sustained flapping and a short glide.
    for (let i = 0; i < this.flamingos.mesh.count; i++) {
      const rank = Math.ceil(i / 2)
      const wing = i % 2 ? -1 : 1
      const t = s.time + i * 0.73
      const glide = smoothstep(Math.sin(t * 0.81), -0.74, 0.18)
      const beat = Math.sin(t * 10.3) * 0.66 * glide
      pose.position.set(s.x + offset + rank * 3.6 + 1.1 * Math.cos(t),
        12.4 + 0.82 * Math.sin(t) + 0.34 * rank, s.z + center + wing * rank * 4.15)
      pose.rotation.set(0.09 * Math.sin(t * 0.9), Math.PI + 0.16 * Math.cos(t * 0.17), 0.05 * beat)
      pose.scale.setScalar(1.08 + 0.05 * (i % 3))
      this.flamingos.put(i, pose, visibility(offset, 223), beat)
    }
  }

  private updateBirds(s: RideState) {
    const pose = this.pose
    const offset = lane(121 - 6.4 * s.time - s.x, 260)
    for (let i = 0; i < gulls; i++) {
      const t = s.time + i * 1.91
      const side = i % 2 ? 1 : -1
      const rise = Math.sin(t * 0.63)
      const offsetZ = -52 + 14 * Math.sin(s.time * 0.15) + side * (i * 3.1 + 3.3 * rise)
      pose.position.set(s.x + offset + i * 1.45, 12 + 2.6 * rise + i * 0.72, s.z + offsetZ)
      pose.scale.setScalar(0.86 + (i % 3) * 0.10)
      pose.rotation.set(0.22 * rise, Math.PI + 0.37 * Math.cos(t * 0.15), -0.125 * Math.cos(t * 0.63))
      const beat = 0.61 * Math.sin(t * 13.1) * Math.max(0, Math.sin(t * 1.2)) ** 2
      this.birds.put(i, pose, visibility(offset, 260), beat)
    }
  }

  private updateBuoys(s: RideState) {
    const pose = this.pose
    pose.scale.setScalar(1)
    for (let i = 0; i < 6; i++) {
      const nearShore = i < 3
      const offset = lane((nearShore ? 42 : -72) + (i % 3) * 118 - s.x, 177)
      const x = s.x + offset
      const z = s.z + (nearShore ? -27 : 34)
      const wave = this.ocean.height(x, z, s.time)
      pose.position.set(x, wave, z)
      pose.rotation.set(0.14 * Math.cos(1.78 * s.time + i), 0, 0.17 * Math.sin(2.01 * s.time + i))
      this.channel.put(i, pose, visibility(offset, 177))
    }
  }
}
