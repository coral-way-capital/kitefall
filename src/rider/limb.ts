import * as THREE from 'three'
import { Form, accent, black, panel, ringIndices, shade, skin, suit, tau } from './forms'
import { sleeve } from './sleeve'

type Ring = [station: number, width: number, depth: number, color: number]
// Each profile is measured along two bones. Station 1 is the knee or elbow.
const arm: Ring[] = [
  [-.2, 0, 0, accent], [-.15, .043, .046, accent],
  [-.07, .069, .073, accent], [.025, .08, .080, accent],
  [.13, .081, .083, accent], [.28, .073, .078, accent],
  [.357, .068, .073, shade], [.386, .072, .078, accent],
  [.433, .07, .075, accent], [.436, .063, .068, shade],
  [.446, .062, .067, suit], [.61, .059, .066, suit],
  [.8, .047, .053, suit], [.94, .047, .046, black],
  [1, .046, .046, suit], [1.07, .045, .046, suit],
  [1.19, .047, .048, panel], [1.35, .045, .045, suit],
  [1.57, .036, .036, suit], [1.63, .035, .035, black],
  [1.65, .035, .034, panel], [1.674, .034, .034, suit],
  [1.73, .032, .033, suit], [1.77, .029, .03, suit],
  [1.79, .032, .033, panel], [1.82, .031, .032, black],
  [1.825, .028, .028, skin], [1.913, .03, .026, skin],
  [1.995, .033, .025, skin], [2, .003, .003, skin],
]
const leg: Ring[] = [
  [-.18, 0, 0, suit], [-.11, .066, .073, suit],
  [0, .086, .099, suit], [.12, .09, .106, suit], [.28, .088, .098, suit],
  [.51, .08, .092, suit], [.70, .071, .08, suit],
  [.8, .067, .07, suit], [.817, .067, .071, black],
  [.845, .065, .069, black], [.92, .062, .063, panel],
  [.99, .062, .067, panel], [1.06, .058, .061, panel],
  [1.1, .056, .059, black], [1.14, .055, .059, black],
  [1.18, .055, .06, suit], [1.35, .059, .071, suit],
  [1.49, .056, .065, suit], [1.65, .047, .054, suit],
  [1.68, .046, .052, panel], [1.695, .045, .051, panel],
  [1.711, .045, .051, suit], [1.745, .043, .048, suit],
  [1.75, .043, .048, shade], [1.76, .043, .048, shade], [1.775, .043, .047, black],
  [1.78, .04, .044, skin], [1.92, .035, .04, skin], [2.03, .034, .04, skin],
]
const sides = 14
const cos = Array.from({ length: sides }, (_, i) => Math.cos(tau * i / sides))
const sin = Array.from({ length: sides }, (_, i) => Math.sin(tau * i / sides))

export const lengths = {
  arm: [.313, .345],
  leg: [.444, .439],
} as const

/** Bind pose of the same suit profiles for skinning multiple racers on the GPU. */
export function raceLimb(kind: keyof typeof lengths) {
  const [upper, lower] = lengths[kind]
  const shape = kind === 'arm' ? arm : leg
  const form = new Form()
  const sides = 8
  let i = 0
  form.loft(shape.map(([t, x, z]) => [t <= 1 ? t * upper : upper + (t - 1) * lower, x, z]),
    () => shape[Math.floor(i++ / sides)][3], sides)
  return form.mesh(kind)
}

export class Limb {
  readonly mesh?: THREE.Mesh
  private readonly shape: Ring[]
  private readonly boneA: number
  private readonly boneB: number
  private readonly vertices?: THREE.BufferAttribute
  private readonly axis = new THREE.Vector3()
  private readonly bend = new THREE.Vector3()
  private readonly radius = new THREE.Vector3()
  readonly joint = new THREE.Vector3()
  private readonly upper = new THREE.Vector3()
  private readonly lower = new THREE.Vector3()
  private readonly center = new THREE.Vector3()
  private readonly tangent = new THREE.Vector3()
  private readonly depth = new THREE.Vector3()

  constructor(kind: 'arm' | 'leg', compact = false, side = 0) {
    const isArm = kind === 'arm'
    this.boneA = lengths[kind][0]
    this.boneB = lengths[kind][1]
    this.shape = isArm ? arm : leg
    if (compact) return
    const geometry = new THREE.BufferGeometry()
    this.vertices = new THREE.BufferAttribute(new Float32Array(this.shape.length * sides * 3), 3)
      .setUsage(THREE.DynamicDrawUsage)
    const colors: number[] = []
    const accents = []
    const shadows = []
    for (const [station, , , ink] of this.shape) {
      for (let i = 0; i < sides; i++) {
        const seam = (i === 0 || i === sides / 2) && ink === suit && station < 1.7
        const tint = new THREE.Color(seam ? panel : ink)
        if (ink === accent) accents.push(colors.length / 3)
        if (ink === shade) shadows.push(colors.length / 3)
        colors.push(tint.r, tint.g, tint.b)
      }
    }
    geometry.userData.accents = accents
    geometry.userData.shadows = shadows
    geometry.setAttribute('position', this.vertices)
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(ringIndices(this.shape.length, sides))
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .49 })
    if (isArm && side) sleeve(geometry, material, side, arm.map(row => row[0]), sides, this.boneA)
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.frustumCulled = false
    this.mesh.name = 'Rider / ' + kind
  }

  /** Two-bone IK followed by one continuous suit surface through the joint. */
  pose(start: THREE.Vector3, end: THREE.Vector3, pole: THREE.Vector3) {
    const distance = Math.max(.001, this.axis.subVectors(end, start).length())
    this.axis.divideScalar(distance)
    this.bend.copy(pole).addScaledVector(this.axis, -pole.dot(this.axis))
    if (this.bend.lengthSq() < .00001) {
      const fallback = Math.abs(this.axis.x) > .8 ? this.bend.set(0, 1, 0) : this.bend.set(1, 0, 0)
      this.bend.addScaledVector(this.axis, -fallback.dot(this.axis))
    }
    this.bend.normalize()
    this.radius.crossVectors(this.axis, this.bend).normalize()
    const mid = (distance * distance + this.boneA ** 2 - this.boneB ** 2) / (2 * distance)
    const flex = Math.sqrt(Math.max(.0004, this.boneA ** 2 - mid * mid))
    this.joint.copy(start).addScaledVector(this.axis, mid).addScaledVector(this.bend, flex)
    this.upper.subVectors(this.joint, start).normalize()
    this.lower.subVectors(end, this.joint).normalize()
    if (!this.vertices || !this.mesh) return

    let i = 0
    for (const [t, width, thickness] of this.shape) {
      if (t < 1) this.center.lerpVectors(start, this.joint, t)
      else this.center.lerpVectors(this.joint, end, t - 1)
      const mix = THREE.MathUtils.smoothstep(t, .82, 1.18)
      this.tangent.lerpVectors(this.upper, this.lower, mix).normalize()
      this.depth.crossVectors(this.radius, this.tangent)
      for (let k = 0; k < sides; k++) {
        const u = cos[k] * width
        const v = sin[k] * thickness
        this.vertices.setXYZ(i++,
          this.center.x + this.radius.x * u + this.depth.x * v,
          this.center.y + this.radius.y * u + this.depth.y * v,
          this.center.z + this.radius.z * u + this.depth.z * v)
      }
    }
    this.vertices.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }

  /** Compact rigs bend the same two segments in the vertex shader. */
  matrices(first: THREE.Matrix4, second: THREE.Matrix4, parent: THREE.Matrix4, start: THREE.Vector3) {
    this.depth.crossVectors(this.radius, this.upper)
    first.makeBasis(this.radius, this.upper, this.depth).setPosition(start).premultiply(parent)
    this.center.copy(this.joint).addScaledVector(this.lower, -this.boneA)
    this.depth.crossVectors(this.radius, this.lower)
    second.makeBasis(this.radius, this.lower, this.depth).setPosition(this.center).premultiply(parent)
  }

  wrist(watch: THREE.Mesh, basis: THREE.Matrix4) {
    this.depth.crossVectors(this.lower, this.radius)
    watch.position.copy(this.joint).addScaledVector(this.lower, this.boneB * .762)
    watch.quaternion.setFromRotationMatrix(basis.makeBasis(this.depth, this.lower, this.radius))
  }
}

/** A flexible leash that stays clipped to the harness even during an air pass. */
export class Leash {
  readonly mesh: THREE.Mesh
  private readonly vertices = new THREE.BufferAttribute(new Float32Array(17 * 6 * 3), 3)
    .setUsage(THREE.DynamicDrawUsage)
  private readonly tangent = new THREE.Vector3()
  private readonly center = new THREE.Vector3()
  private readonly radius = new THREE.Vector3()
  private readonly depth = new THREE.Vector3()

  constructor() {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', this.vertices)
    geometry.setIndex(ringIndices(17, 6))
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: .55 }))
    this.mesh.frustumCulled = false
    this.mesh.name = 'Safety leash'
  }

  pose(start: THREE.Vector3, guide: THREE.Vector3, end: THREE.Vector3) {
    let index = 0
    for (let row = 0; row <= 16; row++) {
      const t = row / 16
      const s = 1 - t
      this.center.copy(start).multiplyScalar(s * s).addScaledVector(guide, 2 * t * s).addScaledVector(end, t * t)
      this.tangent.copy(start).multiplyScalar(-s).addScaledVector(guide, s - t).addScaledVector(end, t).normalize()
      if (row === 0) this.radius.set(1, 0, 0)
      this.depth.crossVectors(this.radius, this.tangent).normalize()
      this.radius.crossVectors(this.tangent, this.depth).normalize()
      for (let k = 0; k < 6; k++) {
        const u = .007 * Math.cos(tau * k / 6)
        const v = .007 * Math.sin(tau * k / 6)
        this.vertices.setXYZ(index++,
          this.center.x + this.radius.x * u + this.depth.x * v,
          this.center.y + this.radius.y * u + this.depth.y * v,
          this.center.z + this.radius.z * u + this.depth.z * v)
      }
    }
    this.vertices.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }
}
