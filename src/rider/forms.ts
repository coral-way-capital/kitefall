import * as THREE from 'three'

export type Point = [number, number, number]
type Section = [height: number, width: number, depth: number, centerZ?: number, centerX?: number]

export const suit = 0x121e2f
export const panel = 0x24344b
export const black = 0x080e18
export const white = 0xfff3dc
export const skin = 0xd99162
export const accent = 0xff4821
export const shade = 0xcc2511
export const lime = 0xd5ff39
export const tau = Math.PI * 2

const colors = new Map<number, THREE.Color>()

function linear(hex: number) {
  if (!colors.has(hex)) colors.set(hex, new THREE.Color(hex))
  return colors.get(hex)!
}

/** Bakes all the separate hard and soft parts of a joint into one indexed mesh. */
export class Form {
  private points: number[] = []
  private normals: number[] = []
  private colors: number[] = []
  private triangles: number[] = []
  private accents: number[] = []
  private shadows: number[] = []

  add(shape: THREE.BufferGeometry, tint: number | ((x: number, y: number, z: number) => number)) {
    const { position, normal } = shape.attributes
    const offset = this.points.length / 3
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const y = position.getY(i)
      const z = position.getZ(i)
      this.points.push(x, y, z)
      this.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      const ink = typeof tint === 'function' ? tint(x, y, z) : tint
      const color = linear(ink)
      this.colors.push(color.r, color.g, color.b)
      if (ink === accent) this.accents.push(offset + i)
      if (ink === shade) this.shadows.push(offset + i)
    }
    if (shape.index) {
      for (const index of shape.index.array) this.triangles.push(offset + index)
    } else {
      for (let i = 0; i < position.count; i++) this.triangles.push(offset + i)
    }
    shape.dispose()
  }

  loft(rows: Section[], tint: Parameters<Form['add']>[1], sides = 20) {
    const points: number[] = []
    for (const [y, rx, rz, z = 0, x = 0] of rows) {
      for (let i = 0; i < sides; i++) {
        const a = tau * i / sides
        points.push(x + rx * Math.cos(a), y, z + rz * Math.sin(a))
      }
    }
    const shape = new THREE.BufferGeometry()
    shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    shape.setIndex(ringIndices(rows.length, sides))
    shape.computeVertexNormals()
    this.add(shape, tint)
  }

  oval(at: Point, radii: Point, tint: number, rotation: Point = [0, 0, 0], detail = 10) {
    const geometry = new THREE.SphereGeometry(1, detail, Math.max(6, Math.floor(detail * .65)))
    geometry.scale(...radii).rotateX(rotation[0]).rotateY(rotation[1]).rotateZ(rotation[2])
    this.add(geometry.translate(...at), tint)
  }

  block(at: Point, size: Point, tint: number, rotation: Point = [0, 0, 0]) {
    const geometry = new THREE.BoxGeometry(...size)
    geometry.rotateX(rotation[0]).rotateY(rotation[1]).rotateZ(rotation[2])
    this.add(geometry.translate(...at), tint)
  }

  pipe(points: Point[], radius: number, tint: number, sides = 7) {
    const line = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)))
    const steps = points.length === 2 ? 1 : points.length * 2
    this.add(new THREE.TubeGeometry(line, steps, radius, sides), tint)
  }

  mesh(name: string, roughness = .68) {
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(this.triangles)
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geometry.userData.accents = this.accents
    geometry.userData.shadows = this.shadows
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    return mesh
  }
}

export function ringIndices(rows: number, sides: number) {
  const indices: number[] = []
  for (let row = 0; row < rows - 1; row++) {
    for (let k = 0; k < sides; k++) {
      const start = row * sides + k
      const end = row * sides + (k + 1) % sides
      indices.push(start, start + sides, end, end, start + sides, end + sides)
    }
  }
  return indices
}

export function tintForm(geometry: THREE.BufferGeometry, color: THREE.Color) {
  const { accents, shadows } = geometry.userData
  if (!accents) return
  const attribute = geometry.attributes.color
  for (const i of accents) attribute.setXYZ(i, color.r, color.g, color.b)
  for (const i of shadows) attribute.setXYZ(i, color.r * .60, color.g * .35, color.b * .45)
  attribute.needsUpdate = true
}
