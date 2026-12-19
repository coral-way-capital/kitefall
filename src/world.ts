import * as THREE from 'three'
import { Ocean } from './ocean'
import { Rider } from './rider'
import { StartFlags } from './startflags'
import { Fleet, type RemoteRider } from './fleet'
import { Kite } from './kite'
import { FollowCamera } from './camera'
import { Spray } from './spray'
import { Coast } from './coast'
import { Traffic } from './traffic'
import { Beach } from './beach'
import { Course } from './cross'
import { PaceGhost } from './cross/ghost'
import type { Frame } from './film'
import { gear } from './catalog'
import type { CameraName, Gear, Quality, Spot } from './catalog'

export class World {
  readonly camera = new FollowCamera()
  readonly course = new Course()
  readonly ghost = new PaceGhost()
  showGhost = true
  competition = false
  private flags?: StartFlags
  readonly renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private fleet?: Fleet
  rivals: RemoteRider[] = []
  private ocean: Ocean
  private rider: Rider
  private kite: Kite
  private spray: Spray
  private coast: Coast
  private traffic: Traffic
  private beach: Beach
  private sunlight = new THREE.DirectionalLight(0xfff3da, 2.3)
  private hemisphere = new THREE.HemisphereLight(0xcbeaff, 0x87bfc3, 2.1)
  private edge = new THREE.DirectionalLight(0xfff2d9, 0.85)
  private spot?: Spot
  private quality: Quality = 'auto'
  private software = false
  private low = false
  private width = 0
  private height = 0
  private resolution = 1
  private size = 10
  private style: Gear = 'Coral'
  private samples = 0
  private elapsed = 0

  constructor(public readonly canvas: HTMLCanvasElement) {
    const probe = document.createElement('canvas').getContext('webgl2')
    if (!probe) throw new Error('WebGL 2 unavailable')
    const debug = probe.getExtension('WEBGL_debug_renderer_info')
    if (debug) {
      const gpu = probe.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      this.software = /swiftshader|llvmpipe|software rasterizer/i.test(gpu)
    }
    probe.getExtension('WEBGL_lose_context')?.loseContext()
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.software, powerPreference: 'high-performance' })
    this.ocean = new Ocean(this.scene)
    this.rider = new Rider(this.scene)
    this.kite = new Kite(this.scene)
    this.spray = new Spray(this.scene, this.ocean)
    this.coast = new Coast(this.scene, this.ocean)
    this.beach = new Beach(this.scene, this.coast)
    this.traffic = new Traffic(this.scene, this.ocean)
    this.course.attach(this.scene, this.ocean)
    this.ghost.attach(this.scene, this.ocean)
    this.edge.position.set(-0.7, 0.85, 0.6)
    this.scene.add(this.sunlight, this.edge, this.hemisphere)
  }

  configure(spot: Spot, quality: Quality, size: number, style: Gear = 'Coral') {
    this.size = size
    if (style !== this.style) {
      this.rider.setColor(gear[style][0])
      this.kite.setStyle(style)
      this.style = style
    }
    if (this.spot === spot && this.quality === quality) return
    this.quality = quality
    this.low = quality === 'low' || (quality === 'auto' && this.software)
    const evening = spot === 'sunset'
    this.ocean.configure(spot, this.low ? 'low' : 'high')
    this.sunlight.position.copy(this.ocean.sun)
    this.sunlight.color.setHex(evening ? 0xffaf66 : 0xfff2db)
    this.sunlight.intensity = evening ? 2.95 : 2.45
    this.hemisphere.intensity = evening ? 1.56 : 2.3
    this.hemisphere.color.setHex(evening ? 0xf6d9de : 0xdaf2ff)
    this.hemisphere.groundColor.setHex(evening ? 0x706077 : 0x76bfca)
    this.edge.intensity = evening ? 0.56 : 0.98
    this.scene.fog = new THREE.FogExp2(this.ocean.horizon, { lagoon: 0.00105, cape: 0.00098, sunset: 0.00125, progreso: 0.00108 }[spot])
    this.coast.configure(spot)
    this.beach.configure(spot)
    this.traffic.configure(spot)
    this.spot = spot
    this.width = 0
    this.resolution = 1
    this.samples = this.elapsed = 0
    this.camera.reset()
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h || (this.width === w && this.height === h)) return
    this.width = w
    this.height = h
    const pixels = this.low ? (this.software ? 560_000 : 1_050_000) : 3_500_000
    const ratio = Math.min(devicePixelRatio, Math.sqrt(pixels / (w * h)), 2) * this.resolution
    this.renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
    this.camera.camera.aspect = w / h
  }

  adjust(dt: number) {
    if (this.quality !== 'auto' || dt <= 0 || dt > 0.3) return
    this.elapsed += dt
    this.samples++
    if (this.elapsed < 2.5) return
    const rate = this.samples / this.elapsed
    const before = this.resolution
    if (rate < (this.software ? 21 : 42)) this.resolution = Math.max(0.7, before - 0.1)
    if (rate > 56) this.resolution = Math.min(1, before + 0.05)
    if (before !== this.resolution) this.width = 0
    this.samples = this.elapsed = 0
  }

  // Render a still at a larger resolution even on Adaptive. The callback
  // reads the color buffer synchronously before the renderer is restored.
  photo(read: (canvas: HTMLCanvasElement) => Promise<void>) {
    const { width, height } = this.canvas
    const scale = Math.max(1, 2048 / Math.max(width, height))
    try {
      this.renderer.setSize(Math.round(width * scale), Math.round(height * scale), false)
      this.renderer.render(this.scene, this.camera.camera)
      return read(this.canvas)
    } finally {
      this.renderer.setSize(width, height, false)
      this.renderer.render(this.scene, this.camera.camera)
    }
  }

  /** Copy the fully rendered pose while the drawing buffer is still available.
   * Results cards exclude other people's handles, regardless of race visibility. */
  square(frames: Frame[], index: number, mode: CameraName) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1080
    const { rivals, competition, showGhost } = this
    this.resize()
    try {
      this.camera.reset()
      this.camera.camera.aspect = 1
      this.rivals = []
      this.competition = this.showGhost = false
      this.renderer.setSize(1080,1080,false)
      this.draw(frames,index,mode,false)
      canvas.getContext('2d')!.drawImage(this.canvas,0,0)
      return canvas
    } finally {
      this.rivals = rivals
      this.competition = competition
      this.showGhost = showGhost
      this.width = 0
      this.resize()
      this.camera.reset()
      this.camera.camera.updateProjectionMatrix()
      this.renderer.render(this.scene,this.camera.camera)
    }
  }

  draw(frames: Frame[], index: number, mode: CameraName, motion: boolean) {
    this.resize()
    const s = frames[index].state
    const water = this.ocean.height(s.x, s.z, s.time)
    const float = water * (1 - THREE.MathUtils.smoothstep(s.y, 0, 2.5))
    this.rider.update(s, float)
    this.kite.update(s, this.rider, this.size)
    this.camera.position(s, this.rider, mode, motion, this.ocean, this.course.visible, this.size)
    this.ocean.update(s.time, this.camera.camera, this.rider.group.position, this.kite.rig.position, s.wind)
    const flyFlags = this.competition || this.spot === 'progreso'
    if (flyFlags && !this.flags) this.flags = new StartFlags(this.scene, this.ocean)
    this.flags?.update(s, this.spot!, flyFlags, this.camera.camera.position)
    this.coast.update(s)
    this.beach.update(s)
    this.traffic.update(s)
    this.course.draw(s)
    this.ghost.draw(s, this.course.visible && this.showGhost)
    if (this.rivals.length) {
      this.fleet ??= new Fleet(this.scene, this.ocean, this.rider)
      this.fleet.update(this.rivals, s, this.camera.camera, this.low)
    } else this.fleet?.clear()
    this.spray.update(frames, index, this.canvas.height, this.spot === 'sunset', this.low)
    this.renderer.render(this.scene, this.camera.camera)
  }
}
