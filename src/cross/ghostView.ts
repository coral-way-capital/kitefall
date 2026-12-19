import * as THREE from 'three'
import type { Ocean } from '../ocean'
import type { RideState } from '../sim'
import { Form, type Point } from '../rider/forms'
import { sample, type GhostTrack } from './ghostTrack'

const { smoothstep } = THREE.MathUtils

// Bake three stances with identical topology. The shader articulates the whole
// rider and twin-tip in one draw while the board follows the recorded edge.
function silhouette(load: number, tuck: number) {
  const form = new Form()
  const white = 0xffffff, mid = 0x999999, dark = 0x404040
  const up = new THREE.Vector3(0, 1, 0)
  function limb(a: Point, b: Point, r1: number, r2: number, ink: number) {
    const start = new THREE.Vector3(...a)
    const delta = new THREE.Vector3(...b).sub(start)
    const shape = new THREE.CylinderGeometry(r2, r1, delta.length(), 8)
    start.addScaledVector(delta, 0.5)
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, delta.normalize()))
    form.add(shape.translate(start.x, start.y, start.z), ink)
  }

  const x = -0.26 + 0.25 * tuck
  const y = 0.83 - 0.15 * load + 0.06 * tuck
  const z = 0.28 + 0.17 * load - 0.28 * tuck
  const lean = 0.23 + 0.1 * load - 0.22 * tuck
  form.loft([
    [y - 0.09, 0.16, 0.105, z, x],
    [y + 0.07, 0.17, 0.133, z, x],
    [y + 0.24, 0.144, 0.115, z + lean * 0.5, x],
    [y + 0.42, 0.218, 0.112, z + lean, x + 0.04],
    [y + 0.5, 0.16, 0.089, z + lean, x + 0.04],
    [y + 0.59, 0.068, 0.078, z + lean, x + 0.05],
  ], (_, h) => h < y + 0.15 ? dark : h < y + 0.37 ? mid : white, 12)
  form.oval([x + 0.08, y + 0.646, z + lean - 0.054], [0.111, 0.149, 0.121], mid)
  form.oval([x + 0.057, y + 0.71, z + lean - 0.049], [0.124, 0.106, 0.128], white)

  const angle = 0.39 + load * 0.3 - tuck * 0.14
  const base = 0.192 * Math.sin(angle) + 0.015 + 0.22 * tuck
  const deck = new THREE.BoxGeometry(1.43, 0.038, 0.398, 12, 1, 2)
  const vertices = deck.attributes.position
  for (let i = 0; i < vertices.count; i++) {
    const tip = (vertices.getX(i) / 0.715) ** 4
    vertices.setY(i, vertices.getY(i) + 0.054 * tip)
    vertices.setZ(i, vertices.getZ(i) * (1 - 0.22 * tip))
  }
  deck.rotateX(angle).rotateZ(0.25 * tuck).translate(0, base, -0.23 * tuck)
  form.add(deck, white)

  const barY = y + 0.41 + tuck * 0.19
  const barZ = z - 0.36 + tuck * 0.04
  form.block([0.14, barY, barZ], [0.52, 0.032, 0.04], white)
  for (const side of [-1, 1]) {
    const hip: Point = [x + side * 0.105, y, z]
    const knee: Point = [x * 0.34 + side * 0.32, y * 0.58 + 0.23 * tuck, -0.12 - 0.26 * tuck]
    const heel: Point = [0.289 * side, base + 0.069 + 0.072 * side * tuck, -0.23 * tuck]
    limb(hip, knee, 0.11, 0.075, dark)
    form.oval(knee, [0.083, 0.088, 0.084], mid)
    limb(knee, heel, 0.079, 0.046, mid)
    form.oval(heel, [0.068, 0.061, 0.129], white)
    const shoulder: Point = [x + side * 0.189, y + 0.429, z + lean]
    const elbow: Point = [x + 0.145 + side * 0.29, y + 0.258 + 0.14 * tuck, z - 0.074]
    const hand: Point = [0.14 + side * 0.136, barY, barZ]
    limb(shoulder, elbow, 0.067, 0.049, dark)
    limb(elbow, hand, 0.052, 0.037, mid)
    form.oval(hand, [0.052, 0.06, 0.051], white)
  }
  return form.mesh('Pace rider').geometry
}

function figure() {
  const geometry = silhouette(0, 0)
  geometry.setAttribute('loaded', silhouette(1, 0).attributes.position)
  geometry.setAttribute('tucked', silhouette(0, 1).attributes.position)
  const material = new THREE.ShaderMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
    uniforms: { load: { value: 0 }, air: { value: 0 }, visibility: { value: 0 } },
    vertexShader: `
      attribute vec3 loaded;
      attribute vec3 tucked;
      uniform float load;
      uniform float air;
      varying float rim;
      varying float ink;
      void main() {
        vec3 p = mix(mix(position, loaded, load), tucked, air);
        p.y -= 0.83;
        vec4 eye = modelViewMatrix * vec4(p, 1.);
        rim = 1. - abs(dot(normalize(normalMatrix * normal), normalize(eye.xyz)));
        ink = color.r;
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: `
      uniform float visibility;
      varying float rim;
      varying float ink;
      void main() {
        float line = 0.9 + 0.1 * cos(gl_FragCoord.y * 2.094);
        vec3 cyan = mix(vec3(0.002, 0.16, 0.42), vec3(0.025, 0.86, 1.), ink);
        cyan = mix(cyan, vec3(0.68, 1., 1.), smoothstep(.32, .9, rim));
        gl_FragColor = vec4(cyan * line, visibility * (.57 + .31 * rim + .12 * ink));
        #include <colorspace_fragment>
      }
    `,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'Pace rider'
  return mesh
}

const segments = 22
const profile = [0, 0.72, 0.11, 0.72, 0]

function trail() {
  const count = (segments + 1) * profile.length
  const geometry = new THREE.BufferGeometry()
  const points = new THREE.BufferAttribute(new Float32Array(count * 3), 3)
  const colors = new THREE.BufferAttribute(new Float32Array(count * 4), 4)
  geometry.setAttribute('position', points.setUsage(THREE.DynamicDrawUsage))
  geometry.setAttribute('color', colors.setUsage(THREE.DynamicDrawUsage))
  const triangles = []
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < profile.length - 1; j++) {
      const a = i * profile.length + j
      const b = a + profile.length
      triangles.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  geometry.setIndex(triangles)
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false,
    side: THREE.DoubleSide, forceSinglePass: true,
  }))
  mesh.name = 'Pace trail'
  mesh.frustumCulled = false
  return mesh
}

export class GhostView {
  readonly group = new THREE.Group()
  private readonly body = figure()
  private readonly wake = trail()
  private readonly ghost = sample()

  constructor(scene: THREE.Scene, private readonly ocean: Pick<Ocean, 'height'>) {
    this.group.name = 'Personal best'
    this.group.visible = false
    this.group.add(this.body, this.wake)
    scene.add(this.group)
  }

  draw(s: RideState, track: GhostTrack, elapsed: number) {
    const g = this.ghost
    track.at(elapsed, g)
    const distance = Math.hypot(s.x - g.x, s.z - g.z, s.y - g.y)
    const alpha = smoothstep(distance, 0.4, 2.5) * (1 - smoothstep(distance, 72, 120))
      * (1 - smoothstep(elapsed, track.duration - 0.5, track.duration))
    this.group.visible = alpha > 0.01
    if (!this.group.visible) return

    const surface = this.ocean.height(g.x, g.z, s.time)
    const base = g.y + surface * (1 - smoothstep(g.y, 0, 2.5))
    const uniforms = this.body.material.uniforms
    uniforms.visibility.value = alpha * (1 - 0.6 * g.crash)
    uniforms.load.value = g.load
    uniforms.air.value = smoothstep(g.y, 0, 1.3) * (0.57 + 0.43 * g.tuck)
    this.body.position.set(g.x, base + 0.83 - g.crash * 0.71, g.z)
    this.body.rotation.set(g.crash * 1.1, g.yaw, g.roll, 'YXZ')
    this.body.scale.x = g.tack
    this.wake.material.opacity = alpha

    const { position, color } = this.wake.geometry.attributes
    let vertex = 0
    for (let i = 0; i <= segments; i++) {
      const f = i / segments
      track.at(elapsed - 0.65 * f, g)
      const fade = (1 - f) ** 1.3 * smoothstep(g.t, 0, 0.12) * (1 - g.crash)
      const air = smoothstep(g.y, 0, 1)
      const width = (0.19 + f * 0.66) * (1 - air * 0.6)
      for (let j = 0; j < profile.length; j++) {
        const d = (j * 0.5 - 1) * width
        const x = g.x + Math.sin(g.yaw) * d
        const z = g.z + Math.cos(g.yaw) * d
        const y = g.y + this.ocean.height(x, z, s.time) * (1 - smoothstep(g.y, 0, 2.5))
        position.setXYZ(vertex, x, y + 0.046 + 0.22 * air, z)
        color.setXYZW(vertex++, 0.11, 0.92, 1, fade * profile[j] * (1 - 0.48 * air))
      }
    }
    position.needsUpdate = color.needsUpdate = true
  }
}
