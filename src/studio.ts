import * as THREE from 'three'
import { gear as kits, type Gear } from './catalog'
import { Kite } from './kite'
import { Rider } from './rider'
import { Twintip } from './rider/equipment'
import { Simulation, type RideState } from './sim'

export type StudioView = 'rider' | 'jersey' | 'air' | 'kite' | 'board'
export interface StudioInsets { left: number; top: number; right: number; bottom: number }

// A seamless cyclorama behind the product. All shading is in linear space.
const background = /* glsl */ `
  varying vec2 vPoint;
  uniform vec3 kit;
  uniform float aspect;
  void main() {
    vec2 p = vPoint * vec2(sqrt(aspect), 1.);
    float beam = exp(-2.6 * pow(abs(p.x + .32 * p.y + .28), 2.));
    float pool = exp(-2.5 * dot(p + vec2(0., .27), p + vec2(0., .27)));
    vec3 glow = vec3(.0015, .005, .014);
    glow += vec3(.008, .046, .122) * pool;
    glow += vec3(.003, .022, .062) * beam * (.83 + .5 * p.y);
    glow += kit * .043 * exp(-4. * dot(p - vec2(.50, -.14), p - vec2(.50, -.14)));
    float dither = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711, .00584)))) - .5;
    gl_FragColor = vec4(glow, 1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb += dither * .011;
  }
`

const floor = /* glsl */ `
  varying vec2 vPoint;
  uniform vec3 kit;
  uniform vec3 shadow;
  void main() {
    vec2 p = vPoint;
    float r = length(p);
    float angle = atan(p.x, p.y);
    float aa = max(fwidth(r), .001);
    float rim = 1. - smoothstep(.002, .003 + aa, abs(r - 1.));
    float edge = 1. - smoothstep(.001, .002 + aa, abs(r - .97));
    float stage = 1. - smoothstep(.993, 1. + aa, r);
    vec3 color = vec3(.006, .016, .034) + vec3(.022, .044, .079) * stage;
    color += vec3(.015, .035, .058) * exp(-1.2 * r);
    float streak = pow(max(.0, cos(angle * 2. + .5)), 6.);
    color += vec3(.016, .056, .115) * exp(-4. * abs(r - 1.)) * streak;
    vec3 light = mix(kit, vec3(.48, .83, 1.), .34 + .31 * cos(angle + 1.));
    color += light * (.8 * rim + .12 * edge + .13 * exp(-32. * abs(r - 1.)));
    float tick = abs(fract(angle * 15.27887 + .5) - .5);
    color += vec3(.093, .154, .18) * (1. - smoothstep(.055, .155, tick))
      * (1. - smoothstep(.009, .012 + aa, abs(r - .933)));
    vec2 q = p / shadow.xy;
    color *= 1. - shadow.z * exp(-dot(q, q));
    color *= 1. - .42 * exp(-3.4 * dot(p, p));
    gl_FragColor = vec4(color, 1. - smoothstep(1.15, 3.6, r));
    #include <colorspace_fragment>
  }
`

/** Dedicated scene, sharing the existing WebGL context. No render targets,
 * renderer state changes, animation loop, DOM elements or input listeners. */
export class GearStudio {
  private readonly scene = new THREE.Scene()
  private readonly lens = new THREE.PerspectiveCamera(32, 1, .025, 100)
  private readonly rider = new Rider(this.scene)
  private readonly kite = new Kite(this.scene)
  private readonly board = new Twintip()
  private readonly key = new THREE.DirectionalLight(0xffedd6, 2.65)
  private readonly rim = new THREE.DirectionalLight(0x86deff, 3.4)
  private readonly fill = new THREE.DirectionalLight(0xffeddb, 1.08)
  private readonly kit = new THREE.Color()
  private readonly aspect = { value: 1 }
  private readonly shadow = new THREE.Vector3()
  private readonly target = new THREE.Vector3()
  private readonly point = new THREE.Vector3()
  private readonly outline: THREE.Vector3[] = []
  private readonly platform: THREE.Mesh
  private readonly state: RideState = {
    ...new Simulation({ wind: 24, gust: 0, kiteSize: 9, assist: true }).state,
    phase: 'air', y: 1.35, tuck: .62, grab: 1, grabKind: 'indy', kx: .35, ky: .84, kz: -.41,
  }
  private color?: Gear

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const fabric = this.kite.canopy
    const vertices = fabric.geometry.attributes.position
    const uv = fabric.geometry.attributes.uv
    for (let i = 0; i < vertices.count; i++) {
      if (uv.getY(i) === 0 || uv.getY(i) === 1) this.outline.push(new THREE.Vector3().fromBufferAttribute(vertices, i))
    }
    const uniforms = { kit: { value: this.kit }, aspect: this.aspect, shadow: { value: this.shadow } }
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms, depthWrite: false, depthTest: false,
      vertexShader: 'varying vec2 vPoint; void main(){vPoint=position.xy; gl_Position=vec4(position.xy,1.,1.);}',
      fragmentShader: background,
    }))
    backdrop.frustumCulled = false
    backdrop.renderOrder = -100
    this.platform = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShaderMaterial({
      uniforms, depthWrite: false, transparent: true,
      vertexShader: /* glsl */ `
        varying vec2 vPoint;
        void main() {
          vPoint = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: floor,
    }))
    this.platform.rotation.x = -Math.PI / 2
    this.platform.renderOrder = -1
    this.scene.add(backdrop, this.platform, this.board.mesh, this.key, this.fill, this.rim,
      new THREE.HemisphereLight(0xc9e5ff, 0x486485, 1.45))
  }

  draw(gear: Gear, view: StudioView, time: number, yaw: number, aspect: number, insets?: StudioInsets) {
    if (gear !== this.color) {
      this.color = gear
      const [primary] = kits[gear]
      this.kit.set(primary)
      this.rider.setColor(primary)
      this.board.setColor(primary)
      this.kite.setStyle(gear)
    }
    // Frame the product inside the usable portion of the phone. The backdrop
    // continues under the navigation row, rounded corners and camera cutout.
    this.aspect.value = Math.max(.1, aspect)
    const width = insets ? Math.max(.1, 1 - insets.left - insets.right) : 1
    const height = insets ? Math.max(.1, 1 - insets.top - insets.bottom) : 1
    const ratio = this.lens.aspect = this.aspect.value * width / height
    const tall = THREE.MathUtils.smoothstep(1.27 - ratio, 0, .76)
    const float = Math.sin(time * 1.67)
    const sway = Math.sin(time * .92)
    const s = this.state
    s.time = s.airTime = time
    const board = this.board.mesh
    const rig = this.kite.rig
    board.visible = view === 'board'
    rig.visible = view === 'kite'
    this.kite.lines.visible = view === 'air'
    this.rider.group.visible = view === 'rider' || view === 'jersey' || view === 'air'
    let angle: number, pitch: number, halfHeight: number

    if (view === 'rider') {
      this.rider.stand(time)
      this.target.set(0, .869, 0)
      angle = Math.PI - .51 + yaw
      pitch = .153
      halfHeight = Math.max(1.165, .813 / ratio)
      this.platform.scale.setScalar(.94)
      this.shadow.set(.73, .195, .97)
    } else if (view === 'jersey') {
      // Place the camera at chest height and turn about the print so the
      // front and back stay centered even in a very narrow view.
      this.rider.stand(time)
      this.target.set(-.042, 1.364, .019)
      angle = Math.PI - .22 + yaw
      pitch = .024
      halfHeight = Math.max(.362, .403 / ratio)
      this.platform.scale.setScalar(.91)
      this.shadow.set(.73, .195, .97)
    } else if (view === 'air') {
      s.roll = -.33 + .078 * sway
      s.tweak = .57 + float * .26
      this.rider.update(s, -.97 + .034 * float)
      this.kite.update(s, this.rider, 9)
      this.target.set(.068, 1.269, -.204)
      angle = Math.PI - .016 + yaw
      pitch = -.046
      halfHeight = Math.max(.847, .687 / ratio)
      this.platform.scale.setScalar(1.06)
      this.shadow.set(.61, .46, .65)
    } else if (view === 'kite') {
      this.kite.update(s, this.rider, 9)
      const height = 1.48 + 2 * tall
      rig.rotation.set(Math.PI - .10 + .039 * sway, -.12, .13 + 1.01 * tall, 'YZX')
      rig.position.set(0, 0, 1.24).applyQuaternion(rig.quaternion)
      rig.position.y += height + float * .054
      this.target.set(0, height, -.05)
      angle = .29 + yaw
      pitch = .11
      halfHeight = Math.max(2.16 + 1.83 * tall, (3.88 - 1.36 * tall) / ratio)
      this.platform.scale.setScalar(3.54)
      this.shadow.set(.79, .43, .73)
    } else {
      const height = .48 + .384 * tall
      board.position.set(0, height + .02 * float, 0)
      board.rotation.set(1.04 + .056 * sway, .105, .245 + .98 * tall, 'ZYX')
      // Flip across the short axis so the bottom graphic faces the same
      // way as it does in a front-on shot of an airborne rider.
      board.rotateZ(yaw)
      this.target.set(0, height, 0)
      angle = -.08
      pitch = .147
      halfHeight = Math.max(.525 + .371 * tall, (.839 - .278 * tall) / ratio)
      this.platform.scale.setScalar(.935)
      this.shadow.set(.68 - .31 * tall, .26, .86)
    }
    const range = halfHeight / Math.tan(this.lens.fov * Math.PI / 360)
    this.lens.position.set(Math.sin(angle), pitch, Math.cos(angle)).multiplyScalar(range).add(this.target)
    this.lens.lookAt(this.target)
    this.lens.updateMatrixWorld()
    this.lens.zoom = 1
    if (view === 'air') {
      this.fit(this.rider.head, .168)
      this.fit(this.rider.tip, .155)
      this.fit(this.rider.tail, .155)
      this.fit(this.rider.barLeft, .044)
      this.fit(this.rider.barRight, .044)
    } else if (view === 'board') {
      board.updateMatrixWorld()
      for (const x of [-.696, .696]) for (const z of [-.175, .175]) {
        this.fit(this.point.set(x,.06,z).applyMatrix4(board.matrixWorld), .045)
      }
    } else if (view === 'kite') {
      rig.updateMatrixWorld()
      for (const point of this.outline) this.fit(this.point.copy(point).applyMatrix4(rig.matrixWorld), .12)
    }
    if (insets) {
      this.lens.zoom *= height
      const x = (insets.right - insets.left) * aspect / 2
      this.lens.setViewOffset(aspect, 1, x, (insets.bottom - insets.top) / 2, aspect, 1)
    } else if (this.lens.view?.enabled) this.lens.clearViewOffset()
    else this.lens.updateProjectionMatrix()
    this.key.position.set(Math.sin(angle + .67), 1.04, Math.cos(angle + .67))
    this.rim.position.set(Math.sin(angle - 2.41), .76, Math.cos(angle - 2.41))
    this.fill.position.set(Math.sin(angle - .73), .25, Math.cos(angle - .73))
    this.renderer.render(this.scene, this.lens)
  }

  // A camera orbit can swing the tip of a six-metre canopy toward the lens.
  // Fit its actual curved outline, so edge-on views can still fill the stage.
  private fit(at: THREE.Vector3, radius: number) {
    const p = this.point.copy(at).applyMatrix4(this.lens.matrixWorldInverse)
    const edge = Math.max(Math.abs(p.y) + radius, (Math.abs(p.x) + radius) / this.lens.aspect)
    this.lens.zoom = Math.min(this.lens.zoom, -p.z * Math.tan(this.lens.fov * Math.PI / 360) * .911 / edge)
  }

  dispose() {
    this.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return
      object.geometry.dispose()
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      for (const material of materials) {
        material.map?.dispose()
        material.dispose()
      }
    })
    this.scene.clear()
  }
}
