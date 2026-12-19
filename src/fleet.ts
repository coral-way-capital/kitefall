import * as THREE from 'three'
import { gear, type Gear } from './catalog'
import { Kite, RaceSails } from './kite'
import type { Ocean } from './ocean'
import { Rider } from './rider'
import { racerGeometry, RacerSkin } from './rider/racer'
import type { RideState } from './sim'

export interface RemoteRider {
  id: string
  name: string
  gear: Gear
  state: RideState
  size: number
}

const { smoothstep, lerp } = THREE.MathUtils

/** High resolution type with a kit-color stripe and a pointer to the rider. */
function plate(name: string, color: string) {
  if (typeof document === 'undefined') return null
  const title = Array.from(name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, '').trim())
    .slice(0, 20).join('') || 'Rider'
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  const font = 'bold 39px Arial, sans-serif'
  context.font = font
  canvas.width = Math.min(440, Math.ceil(context.measureText(title).width) + 68)
  canvas.height = 88
  const width = canvas.width
  context.fillStyle = 'rgba(4,18,32,.87)'
  context.beginPath()
  context.roundRect(0, 0, width, 72, 15)
  context.fill()
  context.fillStyle = color
  context.beginPath()
  context.moveTo(width * .5 - 15, 71)
  context.lineTo(width * .5 + 15, 71)
  context.lineTo(width * .5, 88)
  context.fill()
  context.beginPath()
  context.roundRect(14, 16, 11, 40, 4)
  context.fill()
  context.font = font
  context.fillStyle = '#fff'
  context.textBaseline = 'middle'
  context.fillText(title, 38, 38, width - 55)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** The spray fans from the loaded rail, with foam following the wave height. */
class RoosterTail {
  private static readonly noise = (() => {
    let seed = 6135
    return Float32Array.from({ length: 320 * 3 }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    })
  })()
  private readonly heights = new Float32Array(6)
  private readonly screen = new THREE.Vector2()
  private readonly points = new THREE.BufferAttribute(new Float32Array(320 * 3), 3)
    .setUsage(THREE.DynamicDrawUsage)
  private readonly flecks = new THREE.BufferAttribute(new Float32Array(320 * 3), 3)
    .setUsage(THREE.DynamicDrawUsage)
  private readonly scale = { value: 720 }
  readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>

  constructor() {
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', this.points)
    shape.setAttribute('fleck', this.flecks)
    this.mesh = new THREE.Points(shape, new THREE.ShaderMaterial({
      uniforms: { screenHeight: this.scale },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        attribute vec3 fleck;
        uniform float screenHeight;
        varying vec3 foam;
        void main() {
          vec4 eye = viewMatrix * vec4(position, 1.);
          gl_Position = projectionMatrix * eye;
          foam = fleck;
          foam.y *= smoothstep(.4, 1.5, -eye.z);
          gl_PointSize = clamp(fleck.x * screenHeight * projectionMatrix[1][1] * .5 / max(.1, -eye.z), 1., 120.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 foam;
        void main() {
          vec2 uv = gl_PointCoord - .5;
          float r = dot(uv, uv);
          if (r > .25) discard;
          vec3 pixel = fract(vec3(floor(uv * 48.), foam.z * 11.) * .1031);
          pixel += dot(pixel, pixel.yzx + 33.33);
          float grain = fract((pixel.x + pixel.y) * pixel.z);
          float rim = 1. - smoothstep(.01, .24, r);
          float frost = foam.x < .1 ? 1. : .45 + .75 * grain;
          gl_FragColor = vec4(.84, .98, 1., rim * foam.y * frost);
          #include <colorspace_fragment>
        }
      `,
    }))
    this.mesh.onBeforeRender = renderer => { this.scale.value = renderer.getDrawingBufferSize(this.screen).y }
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
    this.mesh.name = 'Race wake'
  }

  update(s: RideState, ocean: Ocean, low: boolean, distance: number) {
    // Remote frames have no event stream. Backtrack the last contact along
    // the travel vector, leaving its fan behind instead of lifting it with
    // the board. The next fan starts only when the rider touches down.
    const flying = s.phase === 'air'
    const ageAtRail = flying ? s.airTime : 0
    const intensity = smoothstep(s.speed, 1, 7) * (1 - smoothstep(ageAtRail, .05, .64)) *
      (1 - smoothstep(distance, 90, 135))
    this.mesh.visible = intensity > .01
    if (!this.mesh.visible) return
    const count = low ? 160 : 320
    this.mesh.geometry.setDrawRange(0, count)
    const dx = s.vx * .67
    const dz = s.vz * .67
    const vx = Math.cos(s.heading)
    const vz = -Math.sin(s.heading)
    const start = ageAtRail / .67
    const clock = s.time - ageAtRail
    const pop = flying ? s.load : 0
    const cut = s.hookBlend * (flying ? pop : s.load * s.edge)
    const skid = s.compression * s.hookBlend
    const energy = .45 + s.edge + .55 * cut + .72 * pop + .6 * s.compression
    const width = 1 + .4 * cut + (.6 * s.compression + 1.45 * skid) * Math.min(1.35, s.speed / 12)
    for (let i = 0; i < this.heights.length; i++) {
      this.heights[i] = ocean.height(s.x - dx * i / 5, s.z - dz * i / 5, s.time)
    }
    for (let i = 0; i < count; i++) {
      const mist = i % 3 !== 0
      const noise = RoosterTail.noise[i * 3]
      const seed = RoosterTail.noise[i * 3 + 1]
      const age = (RoosterTail.noise[i * 3 + 2] + clock / (mist ? .31 : .67)) % 1
      const t = start + (1 - start) * (mist ? age * (.14 + noise * .27) : age)
      const j = Math.floor(t * 5)
      const water = lerp(this.heights[j], this.heights[j + 1], t * 5 - j)
      const spray = mist ? noise * energy * 2.25 * age * (1 - age) : 0
      const rail = (.42 + .28 * cut) * spray + ageAtRail * noise * (1 + 3.8 * cut)
      const spread = ((.29 + age) * width * (seed - .45) + rail) * s.tack
      const radius = mist ? i % 3 === 1 ? .035 + seed * .04 : .12 + seed * .16 : .32 + noise * .45
      const opacity = (low ? .92 : .7) * intensity * (1 - age)
      this.flecks.setXYZ(i, radius, opacity, noise)
      this.points.setXYZ(i,
        s.x - vx * .4 - dx * t - spread * vz,
        water + .031 + spray,
        s.z - vz * .4 - dz * t + spread * vx)
    }
    this.points.needsUpdate = true
    this.flecks.needsUpdate = true
  }
}

class Rival {
  readonly group = new THREE.Group()
  private rider = new Rider(null)
  private readonly skin: RacerSkin
  private readonly kite: Kite
  private readonly wake = new RoosterTail()
  private readonly label = new THREE.Sprite(new THREE.SpriteMaterial({
    transparent: true, depthWrite: false, depthTest: false, fog: false,
  }))
  private color?: Gear
  private name = ''
  private aspect = 3
  private readonly screen = new THREE.Vector3()
  private halfWidth = 0
  private halfHeight = 0
  id = ''

  constructor(shape: THREE.BufferGeometry, sails: RaceSails, private readonly ocean: Ocean) {
    this.skin = new RacerSkin(shape, ocean)
    this.kite = new Kite(this.group, sails)
    this.label.renderOrder = 20
    this.label.name = 'Competitor name'
    this.group.add(this.skin.mesh, this.wake.mesh, this.label)
    this.group.name = 'Competitor'
  }

  update(player: RemoteRider, camera: THREE.PerspectiveCamera, low: boolean, placed: Rival[], subject: THREE.Box2) {
    if (this.id && this.id !== player.id) this.rider = new Rider(null)
    this.id = player.id
    this.group.visible = true
    if (this.color !== player.gear || this.name !== player.name) {
      this.color = player.gear
      this.name = player.name
      const color = gear[this.color][0]
      this.skin.kit.set(color)
      this.kite.setStyle(this.color)
      const material = this.label.material
      material.map?.dispose()
      material.map = plate(this.name, color)
      this.aspect = material.map ? material.map.image.width / material.map.image.height : 3
      material.needsUpdate = true
    }
    const s = player.state
    const float = this.ocean.height(s.x, s.z, s.time) * (1 - smoothstep(s.y, 0, 2.5))
    this.rider.update(s, float)
    this.kite.update(s, this.rider, player.size)
    const distance = camera.position.distanceTo(this.rider.harness)
    // A competitor can cross the floating lens even when the two boards
    // are several metres apart. Keep their distant wing and the simulation
    // running, but do not fill the frame with the underside of their deck.
    const show = distance > 3 || !this.atLens(camera.position)
    this.skin.mesh.visible = this.kite.lines.visible = show
    if (!show) {
      this.wake.mesh.visible = this.label.visible = false
      return
    }
    this.rider.writeMatrices(this.skin.matrices)
    this.wake.update(s, this.ocean, low, distance)
    this.placeLabel(camera, distance, placed, subject)
  }

  private atLens(eye: THREE.Vector3) {
    const { harness, head, board, tip, tail } = this.rider
    return eye.distanceToSquared(harness) < 1.15 ** 2 || eye.distanceToSquared(head) < .86 ** 2 ||
      eye.distanceToSquared(board) < .96 ** 2 || eye.distanceToSquared(tip) < .7 ** 2 ||
      eye.distanceToSquared(tail) < .7 ** 2
  }

  /** Project each tag into the camera plane, then stack overlapping tags. */
  private placeLabel(camera: THREE.PerspectiveCamera, distance: number, placed: Rival[], subject: THREE.Box2) {
    const plate = this.label
    plate.visible = false
    if (distance < 1 || distance > 215) return
    const { head, board, harness } = this.rider
    plate.position.copy(harness)
    plate.position.y = Math.max(head.y + .27, board.y + .25, harness.y + .68)
    const point = this.screen.copy(plate.position).applyMatrix4(camera.matrixWorldInverse)
    const depth = -point.z
    if (depth < 1) return
    point.applyMatrix4(camera.projectionMatrix)
    const h = this.halfHeight = (.046 - .015 * smoothstep(distance, 16, 90)) * Math.min(1, .8 + camera.aspect * .2)
    const w = this.halfWidth = Math.min(h * this.aspect / camera.aspect, .32)
    if (Math.abs(point.x) > 1 - w || point.y < -.94) return
    point.y += h
    for (let iteration = 0; iteration <= placed.length + 1; iteration++) {
      const y = point.y
      // These sprites normally draw through other objects. Let them ride
      // just above the local athlete, or disappear if no space remains.
      if (point.x + w >= subject.min.x && point.x - w <= subject.max.x &&
          point.y + h >= subject.min.y && point.y - h <= subject.max.y) {
        if (subject.max.y - point.y > .16) return
        point.y = subject.max.y + h + .012
      }
      for (const other of placed) {
        if (Math.abs(point.x - other.screen.x) < w + other.halfWidth + .012 &&
          Math.abs(point.y - other.screen.y) < h + other.halfHeight + .006) {
          point.y = other.screen.y + h + other.halfHeight + .012
        }
      }
      if (point.y === y) break
    }
    if (point.y > .95 - h) return
    const span = 2 * depth / camera.projectionMatrix.elements[5]
    plate.position.copy(point).unproject(camera)
    plate.scale.set(span * w * camera.aspect, span * h, 1)
    plate.material.opacity = 1 - smoothstep(distance, 140, 215)
    plate.visible = true
    placed.push(this)
  }
}

/** The pool grows only to the largest connected fleet. Offline play builds no rigs. */
export class Fleet {
  private readonly group = new THREE.Group()
  private readonly slots: Rival[] = []
  private readonly placed: Rival[] = []
  private readonly frustum = new THREE.Frustum()
  private readonly product = new THREE.Matrix4()
  private readonly bounds = new THREE.Sphere(new THREE.Vector3(), 28)
  private readonly subject = new THREE.Box2()
  private readonly point = new THREE.Vector3()
  private shape?: THREE.BufferGeometry
  private sails?: RaceSails

  constructor(scene: THREE.Scene, private readonly ocean: Ocean, private readonly rider?: Rider) {
    this.group.visible = false
    this.group.name = 'Online fleet'
    scene.add(this.group)
  }

  clear() {
    if (!this.group.visible) return
    this.group.visible = false
    for (const slot of this.slots) slot.group.visible = false
    this.placed.length = 0
  }

  private reserve(camera: THREE.PerspectiveCamera, center: THREE.Vector3, radius: number) {
    const point = this.point.copy(center).applyMatrix4(camera.matrixWorldInverse)
    if (point.z > -.35) return
    const dy = radius * camera.projectionMatrix.elements[5] / -point.z
    const dx = dy / camera.aspect
    point.applyMatrix4(camera.projectionMatrix)
    const { min, max } = this.subject
    min.x = Math.min(min.x, point.x - dx)
    max.x = Math.max(max.x, point.x + dx)
    min.y = Math.min(min.y, point.y - dy)
    max.y = Math.max(max.y, point.y + dy)
  }

  update(riders: readonly RemoteRider[], local: RideState, camera: THREE.PerspectiveCamera, low: boolean) {
    this.clear()
    if (!riders.length) return
    this.subject.makeEmpty()
    // The first-person lens sits at the helmet, with no visible head.
    if (this.rider && camera.position.distanceToSquared(this.rider.head) > .8 ** 2) {
      this.reserve(camera, this.rider.head, .19)
      this.reserve(camera, this.rider.harness, .26)
      // The bar and board extend on opposite sides of a raley. Avoid
      // floating a competitor's tag over the grip or the trailing feet.
      if (local.hookBlend > .1 && local.phase === 'air') {
        this.reserve(camera, this.rider.barLeft, .08)
        this.reserve(camera, this.rider.barRight, .08)
        this.reserve(camera, this.rider.tip, .12)
        this.reserve(camera, this.rider.tail, .12)
      }
    }
    this.frustum.setFromProjectionMatrix(this.product.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const player of riders) {
      const s = player.state
      if ((s.x - local.x) ** 2 + (s.z - local.z) ** 2 > 600 ** 2) continue
      this.bounds.center.set(s.x, s.y + 1, s.z)
      if (!this.frustum.intersectsSphere(this.bounds)) continue
      let slot = this.slots.find(other => other.id === player.id)
      if (!slot) slot = this.slots.find(other => !other.group.visible && !riders.some(p => p.id === other.id))
      if (!slot) {
        this.shape ??= racerGeometry()
        this.sails ??= new RaceSails()
        slot = new Rival(this.shape, this.sails, this.ocean)
        this.group.add(slot.group)
        this.slots.push(slot)
      }
      this.group.visible = true
      slot.update(player, camera, low, this.placed, this.subject)
    }
  }
}
