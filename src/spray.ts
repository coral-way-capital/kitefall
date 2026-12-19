import * as THREE from 'three'
import type { Ocean } from './ocean'
import type { Frame } from './film'
import type { RideState } from './sim'
import { fps } from './film'

const rows = 90
const across = 13
const maxDrops = 6200

/** Periodic, seeded noise for foam ribbons and atomized spray. */
function foamNoise() {
  let seed = 78028
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const field = new Float32Array(256 * 256)
  let total = 0
  for (let size = 8; size <= 256; size *= 2) {
    const grid = Float32Array.from({ length: size * size }, random)
    const gain = (8 / size) ** 0.31
    total += gain
    const sample = (u: number, v: number) => grid[(v % size) * size + u % size]
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const u = x * size / 256
        const v = y * size / 256
        const i = Math.floor(u)
        const j = Math.floor(v)
        const h0 = THREE.MathUtils.lerp(sample(i, j), sample(i + 1, j), u - i)
        const h1 = THREE.MathUtils.lerp(sample(i, j + 1), sample(i + 1, j + 1), u - i)
        field[y * 256 + x] += gain * THREE.MathUtils.lerp(h0, h1, v - j)
      }
    }
  }
  const pixels = Uint8Array.from(field, v => THREE.MathUtils.clamp((v / total - 0.5) * 420 + 127, 0, 255))
  const map = new THREE.DataTexture(pixels, 256, 256, THREE.RedFormat)
  map.generateMipmaps = true
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.minFilter = THREE.LinearMipMapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

function stream(count: number, size: number) {
  return new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage)
}

const wakeVertex = /* glsl */ `
  attribute vec3 crest;
  varying vec3 vCrest;
  void main() {
    vCrest = crest;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
  }
`

const wakeFragment = /* glsl */ `
  uniform sampler2D foam;
  uniform vec3 white;
  varying vec3 vCrest;
  void main() {
    vec2 st = vec2(vCrest.x * 0.66, vCrest.y);
    float n = texture2D(foam, st).r;
    float detail = texture2D(foam, st * vec2(3.7, 2.5) + n * 0.13).r;
    float across = vCrest.x + 0.67 * (n - 0.5);
    float feather = (1. - smoothstep(0.47, 0.92, abs(across))) * (1. - smoothstep(0.72, 1., abs(vCrest.x)));
    float froth = smoothstep(0.29, 0.86, n * 0.53 + detail * 0.7);
    float rail = exp(-abs(across - .28) * 5.4);
    float bow = exp(-abs(abs(across) - .69) * 9.);
    float alpha = vCrest.z * feather * (0.25 + 0.52 * rail + 0.98 * bow + 0.45 * froth);
    gl_FragColor = vec4(white * (0.67 + froth * 0.43), min(0.89, alpha * froth * 1.38));
    #include <colorspace_fragment>
  }
`

const sprayVertex = /* glsl */ `
  attribute vec3 drop;
  uniform float scale;
  varying vec3 vDrop;
  void main() {
    vec4 eye = viewMatrix * vec4(position, 1.);
    vDrop = drop;
    vDrop.y *= smoothstep(0.25, 1.0, -eye.z);
    gl_Position = projectionMatrix * eye;
    gl_PointSize = clamp(drop.x * scale * projectionMatrix[1][1] * 0.5 / max(0.1, -eye.z), 1., 136.);
  }
`
const sprayFragment = /* glsl */ `
  uniform sampler2D foam;
  uniform vec3 white;
  varying vec3 vDrop;
  void main() {
    vec2 p = gl_PointCoord - .5;
    float r2 = dot(p, p);
    if (r2 > 0.25) discard;
    float edge = 1. - smoothstep(0.0, 0.25, r2);
    float a;
    if (vDrop.x < 0.06) {
      a = (1. - smoothstep(0.05, 0.24, r2)) * vDrop.y;
    } else {
      float n = texture2D(foam, 0.52 * p + vec2(vDrop.z, vDrop.z * 2.4)).r;
      a = vDrop.y * edge * smoothstep(0.06, 0.65, n);
    }
    gl_FragColor = vec4(white * (1.05 + 0.18 * vDrop.z), a);
    #include <colorspace_fragment>
  }
`

/** Reconstruct the last few seconds from absolute positions. Pausing or
 * scrubbing the recording never leaves a plume at the wrong end of the bay. */
export class Spray {
  private readonly white = new THREE.Color(0xecffff)
  private readonly scale = { value: 720 }
  private readonly strip = stream(rows * across, 3)
  private readonly crest = stream(rows * across, 3)
  private readonly dropPos = stream(maxDrops, 3)
  private readonly dropInfo = stream(maxDrops, 3)
  private readonly trail = new THREE.BufferGeometry()
  private readonly particles = new THREE.BufferGeometry()
  private count = 0
  private seed = 1

  constructor(scene: THREE.Scene, private ocean: Ocean) {
    const uniforms = {
      white: { value: this.white },
      foam: { value: foamNoise() },
      scale: this.scale,
    }
    this.trail.setAttribute('position', this.strip)
    this.trail.setAttribute('crest', this.crest)
    const indices: number[] = []
    for (let i = 1; i < rows; i++) {
      for (let j = 1; j < across; j++) {
        const a = i * across + j
        indices.push(a, a - across, a - 1, a - 1, a - across, a - across - 1)
      }
    }
    this.trail.setIndex(indices)
    const wake = new THREE.Mesh(this.trail, new THREE.ShaderMaterial({
      vertexShader: wakeVertex, fragmentShader: wakeFragment, uniforms,
      side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
    }))
    this.particles.setAttribute('position', this.dropPos)
    this.particles.setAttribute('drop', this.dropInfo)
    const spray = new THREE.Points(this.particles, new THREE.ShaderMaterial({
      vertexShader: sprayVertex, fragmentShader: sprayFragment, uniforms,
      transparent: true, depthWrite: false,
    }))
    wake.frustumCulled = spray.frustumCulled = false
    wake.renderOrder = 1
    spray.renderOrder = 2
    wake.name = 'Rail wake'
    spray.name = 'Sea spray'
    scene.add(wake, spray)
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  private add(x: number, y: number, z: number, radius: number, alpha: number, floor: number) {
    // Consume the entire sample even if this droplet just hit the water.
    // Every subsequent droplet then follows the same arc on the next frame.
    const grain = this.random()
    if (y < floor || this.count >= maxDrops) return
    this.dropPos.setXYZ(this.count, x, y, z)
    this.dropInfo.setXYZ(this.count, radius, alpha, grain)
    this.count++
  }

  private ribbon(frames: Frame[], index: number, time: number) {
    const count = Math.min(rows, Math.floor(index / 3) + 1)
    for (let i = 0; i < count; i++) {
      const s = frames[index - i * 3].state
      const age = i * 3 / fps
      const x = -Math.cos(s.heading) * 0.33 + s.x
      const z = Math.sin(s.heading) * 0.33 + s.z
      const nx = s.tack * Math.sin(s.heading)
      const nz = s.tack * Math.cos(s.heading)
      const skid = s.hookBlend * s.compression
      const cut = s.hookBlend * s.load
      const width = .42 + age * 1.66 + .22 * s.edge + .75 * s.compression + .54 * skid
      // At the start of a ride or replay the history may be shorter
      // than the foam trail. Feather its oldest edge into the water.
      const fade = THREE.MathUtils.smoothstep(index - i * 3, 0, 22)
      const strength = s.y > 0.05 ? 0 : fade * Math.min(1, s.speed / 7 + s.crash) * (1 - i / (rows - 1)) ** 1.65
      for (let j = 0; j < across; j++) {
        const u = (2 * j) / (across - 1) - 1
        const dist = u * width + (.125 + s.edge * .4 + .23 * cut) * (1 - .66 * skid) * (1 + Math.min(age, .5))
        const px = x + nx * dist
        const pz = z + nz * dist - age * 0.26
        const y = this.ocean.height(px, pz, time) + 0.024
        const k = i * across + j
        this.strip.setXYZ(k, px, y, pz)
        this.crest.setXYZ(k, u, s.time * 5.2 + age * 0.36, strength)
      }
    }
    this.trail.setDrawRange(0, Math.max(0, count - 1) * (across - 1) * 6)
    this.strip.needsUpdate = this.crest.needsUpdate = true
  }

  /** Release a sheet off the loaded heel rail, then split the landing fan
   * across the board's new track. Use the speed at impact, before braking. */
  private railBurst(s: RideState, age: number, water: number, dx: number, dz: number,
    takeoff: boolean, speed: number, impact: number, low: boolean) {
    const lifetime = takeoff ? .63 : .88
    if (age >= lifetime) return
    const shove = Math.min(1.35, speed / 12)
    const lift = takeoff ? .52 + .57 * s.load : .45 + Math.min(.85, impact / 11)
    const opacity = (1 - age / lifetime) ** 1.35
    const count = (low ? 520 : 1300) * Math.min(1, .44 + .33 * shove + .26 * lift)
    for (let i = 0; i < count; i++) {
      const mist = i % 5 === 0
      const side = takeoff || i % 3 ? s.tack : -s.tack
      const spread = this.random()
      const high = this.random()
      const vy = lift * (.62 + (takeoff ? 4.53 : 3.94) * high)
      const y = water + .055 + age * (vy - 6.2 * age)
      const roll = this.random()
      const rail = side * (.14 + age * (1.3 + spread * (takeoff ? 7.8 : 5.7)) * shove)
      const carry = takeoff ? speed * (.06 + .21 * roll) - 1.5 : speed * (.19 + .54 * roll)
      const along = -.61 + this.random() * (takeoff ? .54 : 1.12) + age * carry
      const x = s.x + along * dx - rail * dz
      const z = s.z + along * dz + rail * dx - age * age * 2.35
      const size = mist ? .13 + .10 * spread + age * .61 : .006 + .025 * this.random()
      this.add(x, y, z, size, opacity * (mist ? .46 : 1), water)
    }
  }

  update(frames: Frame[], index: number, height: number, twilight: boolean, low: boolean) {
    this.white.setHex(twilight ? 0xffdfba : 0xe8fbff)
    this.scale.value = height
    const time = frames[index].state.time
    this.ribbon(frames, index, time)
    this.count = 0
    for (let n = 0; n <= Math.min(index, fps); n++) {
      const frame = frames[index - n]
      const s = frame.state
      const age = n / fps
      const splash = frame.events.find(e => e.type === 'land' || e.type === 'crash' || e.type === 'jump')
      if (!splash && (s.phase === 'air' || age > 0.61 || s.speed < 1)) continue
      this.seed = (Math.round(s.time * fps) * 2654435761) >>> 0
      const y0 = this.ocean.height(s.x, s.z, s.time)
      const speed = Math.min(1.55, s.speed / 12)
      const dx = Math.cos(s.heading)
      const dz = -Math.sin(s.heading)
      const cut = s.hookBlend * s.load * s.edge
      const skid = s.hookBlend * s.compression
      const energy = speed * (.55 + .88 * s.edge + s.compression * .66)
      const drops = Math.floor((low ? 42 : 89) * energy)
      for (let i = 0; i < drops; i++) {
        const mist = i % 6 === 0
        const rand = this.random()
        const vy = (.6 + 3.42 * rand ** 2) * energy * (1 + .17 * cut - .29 * skid)
        const y = y0 + 0.046 + age * (vy - 5.8 * age)
        const distance = 0.58 * this.random() + age * (this.random() * 2.1 - 0.2) - 0.07
        const lateral = (.16 + age * (1.7 + this.random() * 4.6) * energy * (1 + .19 * cut + .29 * skid)) * s.tack
        const x = s.x - distance * dx - lateral * dz
        const z = s.z - distance * dz + lateral * dx - age ** 2 * 2.9
        const life = Math.max(0, (1 - age * 1.55))
        const size = mist ? 0.13 + age * 0.64 + this.random() * 0.13 : 0.004 + 0.024 * this.random()
        this.add(x, y, z, size, life * (mist ? 0.36 : 1), y0 - .04)
      }

      if (!splash) continue
      const landing = splash.type === 'land' ? splash : undefined
      if ((splash.type === 'jump' && s.unhooked) || landing?.unhooked) {
        this.railBurst(s, age, y0, dx, dz, !landing, landing?.speed ?? s.speed, landing?.impact ?? 0, low)
        continue
      }
      const intensity = splash.type === 'crash' ? 1.45 :
        landing ? .61 + Math.min(.64, landing.impact / 16) : .62 + .25 * s.load
      for (let i = 0; i < (low ? 520 : 1300); i++) {
        const mist = i % 4 === 0
        const theta = this.random() * 2 * Math.PI
        const radius = 0.08 + age * (1.6 + 4.2 * this.random()) * intensity
        const vy = intensity * (0.55 + 5.4 * this.random())
        const x = s.x + Math.cos(theta) * radius + s.vx * age * 0.36
        const z = s.z + Math.sin(theta) * radius + s.vz * age * 0.36 - age * age * 2.1
        const y = y0 + 0.09 + (vy - 6.7 * age) * age
        this.add(x, y, z, mist ? 0.25 + age * 0.86 : 0.008 + 0.033 * this.random(),
          (1 - age) ** 1.6 * (mist ? 0.46 : 1), y0)
      }
    }
    this.particles.setDrawRange(0, this.count)
    this.dropPos.needsUpdate = this.dropInfo.needsUpdate = true
  }
}
