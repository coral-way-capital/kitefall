import * as THREE from 'three'
import { Ocean } from './ocean'
import { FramePacer, RenderBudget, renderProfile } from './performance'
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

function softwareGL(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  return !!debug && /swiftshader|llvmpipe|software rasterizer/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
}

export class World {
  readonly camera = new FollowCamera()
  readonly course = new Course()
  readonly ghost = new PaceGhost()
  showGhost = true
  competition = false
  private flags?: StartFlags
  private raceReady = false
  private capture?: { fit: string, touch: boolean }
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
  private readonly software: boolean
  private readonly profile = renderProfile()
  private readonly pacer = new FramePacer(this.profile.mobile, this.profile.touch)
  private readonly budget: RenderBudget
  private low = false
  private width = 0
  private height = 0
  private dpr = 0
  private size = 10
  private style: Gear = 'Coral'

  constructor(public readonly canvas: HTMLCanvasElement, quality: Quality = 'auto') {
    // On touch devices the dense drawing buffer already supersamples the CSS
    // viewport. Avoid a second GL context and multisample attachments there.
    let aa = !this.profile.mobile || quality === 'high'
    if (aa) {
      const probe = document.createElement('canvas').getContext('webgl2')
      if (!probe) throw new Error('WebGL 2 unavailable')
      aa = !softwareGL(probe)
      probe.getExtension('WEBGL_lose_context')?.loseContext()
    }
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: aa, powerPreference: 'high-performance' })
    this.quality = quality
    this.software = softwareGL(this.renderer.getContext())
    this.budget = new RenderBudget(this.profile.mobile, this.software, this.profile.constrained)
    this.ocean = new Ocean(this.scene, this.detail(quality))
    this.rider = new Rider(this.scene)
    this.kite = new Kite(this.scene)
    this.spray = new Spray(this.scene, this.ocean)
    this.coast = new Coast(this.scene, this.ocean)
    this.beach = new Beach(this.scene, this.coast, this.profile.mobile)
    this.traffic = new Traffic(this.scene, this.ocean)
    this.edge.position.set(-0.7, 0.85, 0.6)
    this.scene.add(this.sunlight, this.edge, this.hemisphere)
  }

  // Prepare every gate during race setup, before the countdown. Solo rides,
  // the trick book and the gear studio can skip all these canvas textures.
  set racing(enabled: boolean) {
    this.course.visible = enabled
    if (!enabled || this.raceReady) return
    this.course.attach(this.scene, this.ocean)
    this.ghost.attach(this.scene, this.ocean)
    this.raceReady = true
  }

  private detail(quality: Quality) {
    if (quality !== 'auto') return quality
    if (this.software || this.profile.constrained) return 'low'
    return this.profile.mobile ? 'mobile' : 'high'
  }

  configure(spot: Spot, quality: Quality, size: number, style: Gear = 'Coral') {
    this.size = size
    if (style !== this.style) {
      this.rider.setColor(gear[style][0])
      this.kite.setStyle(style)
      this.style = style
    }
    if (this.spot === spot && this.quality === quality) return
    if (quality !== this.quality) this.budget.reset()
    this.quality = quality
    const detail = this.detail(quality)
    this.low = detail !== 'high'
    const evening = spot === 'sunset'
    this.ocean.configure(spot, detail)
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
    this.camera.reset()
  }

  /** Canvas media tracks must keep one frame size while the user rotates
   * the device. Letterbox only the live preview, never the encoded pixels. */
  set recording(enabled: boolean) {
    if (enabled === !!this.capture) return
    const { canvas, camera } = this
    if (enabled) {
      this.resize()
      this.capture = { fit: canvas.style.objectFit, touch: camera.touchFraming }
      canvas.style.objectFit = 'contain'
      camera.touchFraming = false
      // Some video encoders require an even number of rows and columns.
      const width = canvas.width + canvas.width % 2, height = canvas.height + canvas.height % 2
      if (width !== canvas.width || height !== canvas.height) this.renderer.setSize(width, height, false)
      camera.camera.aspect = width / height
      camera.camera.clearViewOffset()
    } else {
      canvas.style.objectFit = this.capture!.fit
      camera.touchFraming = this.capture!.touch
      this.capture = undefined
      this.width = 0
      this.resize()
      camera.camera.updateProjectionMatrix()
    }
  }

  resize() {
    if (this.capture) return
    const { clientWidth: w, clientHeight: h } = this.canvas
    const dpr = window.devicePixelRatio
    if (!w || !h || this.width === w && this.height === h && dpr === this.dpr) return
    this.width = w
    this.height = h
    this.dpr = dpr
    const ratio = this.budget.ratio(w, h, dpr, this.quality)
    const width = Math.round(w * ratio), height = Math.round(h * ratio)
    if (width !== this.canvas.width || height !== this.canvas.height) this.renderer.setSize(width, height, false)
    this.camera.camera.aspect = w / h
  }

  renderInterval(dt: number, dirty = false, battery = false, changed = true) {
    return this.pacer.interval(dt, dirty, battery, changed)
  }

  adjust(dt: number) {
    if (this.quality === 'auto' && this.budget.sample(dt, this.pacer.target)) this.width = 0
  }

  // Render a still at a larger resolution even on Adaptive. The callback
  // reads the color buffer synchronously before the renderer is restored.
  photo(read: (canvas: HTMLCanvasElement) => Promise<void>) {
    this.resize()
    const lens = this.camera.camera
    const offset = lens.view?.enabled
    const { width, height } = this.canvas
    const scale = Math.max(1, 2048 / Math.max(width, height))
    try {
      lens.clearViewOffset()
      this.renderer.setSize(Math.round(width * scale), Math.round(height * scale), false)
      this.renderer.render(this.scene, this.camera.camera)
      return read(this.canvas)
    } finally {
      if (offset && lens.view) {
        lens.view.enabled = true
        lens.updateProjectionMatrix()
      }
      this.renderer.setSize(width, height, false)
      this.renderer.render(this.scene, this.camera.camera)
    }
  }

  /** Copy the fully rendered pose while the drawing buffer is still available.
   * Results cards exclude other people's handles, regardless of race visibility. */
  square(frames: Frame[], index: number, mode: CameraName, side = 1080) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = side
    const { rivals, competition, showGhost } = this
    const { touchFraming } = this.camera
    this.resize()
    try {
      this.camera.touchFraming = false
      this.camera.reset()
      this.camera.camera.aspect = 1
      this.rivals = []
      this.competition = this.showGhost = false
      this.renderer.setSize(side,side,false)
      this.draw(frames,index,mode,false)
      canvas.getContext('2d')!.drawImage(this.canvas,0,0)
      return canvas
    } finally {
      this.camera.touchFraming = touchFraming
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
    this.beach.update(s, this.camera.camera)
    this.traffic.update(s)
    if (this.course.visible && !this.raceReady) this.racing = true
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
