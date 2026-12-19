import * as THREE from 'three'
import type { Ocean } from '../ocean'
import type { RideState } from '../sim'
import { centerAt, gates, start } from './layout'
import { flagPrint, gatePost, inflatable, ribbonPrint } from './graphics'

const rows = 12
const columns = 3

function cloth(map: THREE.Texture, panels: number, width: number, height: number) {
  const size = (width + 1) * (height + 1) * panels
  const points = new THREE.BufferAttribute(new Float32Array(size * 3), 3)
  points.setUsage(THREE.DynamicDrawUsage)
  const uv: number[] = []
  const index: number[] = []
  for (let part = 0; part < panels; part++) {
    for (let j = 0; j <= height; j++) {
      for (let i = 0; i <= width; i++) {
        const a = uv.length / 2
        uv.push((part + i / width) / panels, j / height)
        if (i === width || j === height) continue
        const b = a + width + 1
        index.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position', points)
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map, transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
  }))
  mesh.frustumCulled = false
  return mesh
}

type Cloth = ReturnType<typeof cloth>

function flags(mesh: Cloth, width: number, left: number, right: number, time: number) {
  const points = mesh.geometry.attributes.position
  let n = 0
  for (let side = -1; side <= 1; side += 2) {
    const water = side < 0 ? left : right
    for (let j = 0; j <= rows; j++) {
      const v = j / rows
      const reach = 1.72 - 0.56 * v ** 6
      const flick = 0.10 * Math.sin(time * 6 + v * 6 + side)
      for (let i = 0; i <= columns; i++) {
        const u = side > 0 ? i / columns : 1 - i / columns
        const x = flick * u + 0.17 * Math.sin(Math.PI * u)
        const y = water + 1.29 + v * 5.31 + 0.31 * u * (1 - v) ** 6 - 0.38 * u ** 2 * v ** 6
        const z = side * (width / 2 + u * reach)
        points.setXYZ(n++, x, y, z)
      }
    }
  }
  points.needsUpdate = true
}

function ribbon(mesh: Cloth, width: number, left: number, right: number, time: number) {
  const points = mesh.geometry.attributes.position
  const across = points.count / 2
  for (let i = 0; i < across; i++) {
    const t = i / (across - 1)
    const z = (t - 0.5) * width
    const dip = Math.sin(t * Math.PI)
    const x = dip * (0.41 + 0.18 * Math.sin(time * 4 + 11 * t))
    const y = left + (right - left) * t + 6.6 - 0.26 * dip
    points.setXYZ(i, x * 1.25, y - 1.68, z)
    points.setXYZ(i + across, x, y, z)
  }
  points.needsUpdate = true
}

export class CourseView {
  readonly group = new THREE.Group()
  private readonly posts: THREE.InstancedMesh
  private readonly pose = new THREE.Matrix4()
  // The thirteen pairs of narrow pennants use most of the course artwork.
  // Keep the full-length ribbons and the shared tube at full resolution.
  private readonly flagScale = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? .75 : 1
  private readonly jump = inflatable()
  private readonly markers = [start, ...gates].map((gate, i) => {
    const finish = i === gates.length
    const group = new THREE.Group()
    group.name = i === 0 ? 'Start line' : 'Gate ' + i
    const banners = cloth(flagPrint(i, gate.jump, finish, this.flagScale), 2, columns, rows)
    group.add(banners)
    const header = i === 0 || finish ? cloth(ribbonPrint(finish), 1, 20, 1) : null
    if (header) group.add(header)
    const tube = gate.jump ? this.jump.clone() : null
    if (tube) {
      // Fade independently while sharing the cylinder and its printed map.
      tube.material = this.jump.material.clone()
      tube.material.transparent = true
      group.add(tube)
    }
    this.group.add(group)
    return { gate, group, banners, header, tube }
  })

  constructor(scene: THREE.Scene, private readonly ocean: Ocean) {
    this.group.name = 'Kitecross'
    const post = gatePost()
    this.posts = new THREE.InstancedMesh(post.geometry, post.material, this.markers.length * 2)
    this.posts.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.posts.frustumCulled = false
    this.group.add(this.posts)
    scene.add(this.group)
  }

  draw(s: RideState) {
    let count = 0
    for (const { gate, group, banners, header, tube } of this.markers) {
      const ahead = gate.x - s.x
      const opacity = THREE.MathUtils.smoothstep(ahead, -51, -23) * (1 - THREE.MathUtils.smoothstep(ahead, 136, 216))
      group.visible = opacity > 0.001
      if (!group.visible) continue
      const z = centerAt(gate, s.time)
      const leftZ = z - gate.width / 2
      const rightZ = z + gate.width / 2
      const left = this.ocean.height(gate.x, leftZ, s.time)
      const right = this.ocean.height(gate.x, rightZ, s.time)
      group.position.set(gate.x, 0, z)
      this.pose.makeScale(opacity, 1, opacity)
      this.posts.setMatrixAt(count++, this.pose.setPosition(gate.x, left, leftZ))
      this.posts.setMatrixAt(count++, this.pose.setPosition(gate.x, right, rightZ))
      banners.material.opacity = opacity
      flags(banners, gate.width, left, right, s.time + 0.14 * gate.x)
      if (header) {
        header.material.opacity = opacity
        ribbon(header, gate.width, left, right, s.time)
      }
      if (tube) {
        tube.material.opacity = opacity
        tube.scale.z = gate.width / 20
        tube.rotation.x = Math.atan2(left - right, gate.width)
        tube.position.y = 0.38 + 0.5 * (left + right)
      }
    }
    this.posts.count = count
    this.posts.instanceMatrix.needsUpdate = true
  }
}
