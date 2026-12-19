import * as THREE from 'three'
import { period } from '../coast/land'
import type { Coast } from '../coast'

type Point = [number, number, number]
const circle = Math.PI * 2

// Everything on the shore is small on screen. Bake face lighting and the
// local frames into one mesh. Rotation, wind and light use simulation time.
export class Batch {
  private readonly xyz: number[] = []
  private readonly rgb: number[] = []
  private readonly pivots: number[] = []
  private readonly panes: number[] = []
  private readonly index: number[] = []
  private readonly ink = new THREE.Color()
  private x = 0
  private y = 0
  private z = 0
  private cos = 1
  private sin = 0
  private axis = 0
  private motion = 0

  constructor(private readonly coast: Coast) {}

  // The model's origin is on the terrain. +Z faces the water, +Y is up.
  at(x: number, depth: number, angle = 0) {
    this.x = x
    this.z = this.coast.beachZ(x) - depth
    this.y = this.coast.height(x, this.z)
    this.cos = Math.cos(angle)
    this.sin = Math.sin(angle)
    this.axis = this.motion = 0
  }

  rotor(height: number, rpm: number) {
    this.axis = this.y + height
    this.motion = rpm
  }

  palm(height: number) {
    this.axis = this.y + height
    this.motion = -1
  }

  flag() {
    this.motion = -3
  }

  lantern(active: boolean) {
    this.motion = active ? -2 : 0
  }

  face(color: number, light: number, a: Point, b: Point, c: Point, d?: Point, windows = 0) {
    const i = this.xyz.length / 3
    const { r, g, b: blue } = this.ink.setHex(color)
    for (const [x, y, z] of d ? [a, b, c, d] : [a, b, c]) {
      this.xyz.push(this.x + x * this.cos - z * this.sin, this.y + y, this.z + z * this.cos + x * this.sin)
      this.rgb.push(r * light, g * light, blue * light)
      this.pivots.push(this.x, this.axis, this.motion)
      if (windows) {
        const along = (x === a[0] && z === a[2]) ? 0 : windows
        this.panes.push(Math.floor(this.x) + along, y / 3.1, c[1] / 3.1)
      } else this.panes.push(0, 0, 0)
    }
    this.index.push(i, i + 1, i + 2)
    if (d) this.index.push(i, i + 2, i + 3)
  }

  box(color: number, x: number, y: number, z: number, width: number, height: number, depth: number, windows = 0) {
    const a = x - width * .5, b = x + width * .5
    const u = z - depth * .5, v = z + depth * .5
    const h = y + height
    this.face(color, .89, [a, y, v], [b, y, v], [b, h, v], [a, h, v], windows)
    const side = windows ? Math.max(1, windows - 1) : 0
    this.face(color, .43, [a, y, u], [a, y, v], [a, h, v], [a, h, u], side)
    this.face(color, .59, [b, y, u], [b, y, v], [b, h, v], [b, h, u], side)
    this.face(color, 1.15, [a, h, u], [a, h, v], [b, h, v], [b, h, u])
    this.face(color, .69, [a, y, u], [b, y, u], [b, h, u], [a, h, u])
  }

  pole(color: number, a: Point, b: Point, lower: number, upper: number, count = 7) {
    const ring = ([x, y, z]: Point, r: number, t: number): Point => [x + Math.cos(t) * r, y, z + Math.sin(t) * r]
    for (let i = 0; i < count; i++) {
      const t = circle * i / count
      const u = circle * (i + 1) / count
      this.face(color, .76 + .31 * Math.cos((t + u) / 2 - .3),
        ring(a, lower, t), ring(a, lower, u), ring(b, upper, u), upper ? ring(b, upper, t) : undefined)
    }
  }

  roof(color: number, y: number, width: number, height: number, depth: number) {
    const w = width / 2, d = depth / 2
    const left: Point = [-w * .54, y + height, 0], right: Point = [w * .54, y + height, 0]
    this.face(color, .98, [-w, y, d], [w, y, d], right, left)
    this.face(color, .52, [-w, y, d], [-w, y, -d], left)
    this.face(color, .84, [w, y, d], [w, y, -d], right)
    this.face(color, 1.09, [-w, y, -d], [w, y, -d], right, left)
  }

  geometry() {
    const mesh = new THREE.BufferGeometry()
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3))
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3))
    mesh.setAttribute('pivot', new THREE.Float32BufferAttribute(this.pivots, 3))
    mesh.setAttribute('panes', new THREE.Float32BufferAttribute(this.panes, 3))
    mesh.setIndex(this.index)
    return mesh
  }
}

/** Sort the index buffer once so the visible stretch of shoreline still
 * takes one draw. The structures wrap in the vertex shader, so ordinary
 * object frustum culling cannot reject offscreen buildings or palms. */
export class BeachView {
  private readonly frustum = new THREE.Frustum()
  private readonly product = new THREE.Matrix4()
  private readonly box = new THREE.Box3()
  private readonly blocks: { center: number, bounds: THREE.Box3, start: number, end: number }[]

  constructor(geometry: THREE.BufferGeometry) {
    const width = 96
    const blocks = new Map<number, typeof this.blocks[number]>()
    const positions = geometry.getAttribute('position')
    const pivots = geometry.getAttribute('pivot')
    const indices = geometry.index!.array
    const point = new THREE.Vector3()
    for (let i = 0; i < positions.count; i++) {
      const key = Math.round(pivots.getX(i) / width)
      let block = blocks.get(key)
      if (!block) {
        block = { center: key * width, bounds: new THREE.Box3(), start: 0, end: 0 }
        blocks.set(key, block)
      }
      block.bounds.expandByPoint(point.fromBufferAttribute(positions, i))
    }
    // Counting sort preserves every triangle's order within a block.
    const blockOf = (i: number) => blocks.get(Math.round(pivots.getX(i) / width))!
    for (const i of indices) blockOf(i).end++
    let offset = 0
    this.blocks = [...blocks.values()].sort((a, b) => a.center - b.center)
    for (const block of this.blocks) {
      block.start = offset
      offset += block.end
      block.end = block.start
      // Allow for spinning turbine blades, flags and the distant fade into
      // the sea. The largest rotor radius is 31 metres.
      block.bounds.expandByVector(point.set(32, 32, 2))
      block.bounds.min.y = Math.min(-5, block.bounds.min.y)
    }
    for (const i of indices.slice()) indices[blockOf(i).end++] = i
  }

  clip(mesh: THREE.Mesh, camera: THREE.PerspectiveCamera, x: number) {
    this.frustum.setFromProjectionMatrix(this.product.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    let start = Infinity, end = 0
    for (const block of this.blocks) {
      const dx = Math.round((x - block.center) / period) * period
      this.box.copy(block.bounds).translate(mesh.position)
      this.box.min.x += dx
      this.box.max.x += dx
      // A block at the wrap seam is already fully submerged at 1148 m.
      if (this.box.min.x > x + 1148 || this.box.max.x < x - 1148 || !this.frustum.intersectsBox(this.box)) continue
      start = Math.min(start, block.start)
      end = Math.max(end, block.end)
    }
    mesh.visible = end > start
    if (mesh.visible) mesh.geometry.setDrawRange(start, end - start)
  }
}

export function shoreMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexColors: true,
    uniforms: {
      uTime: { value: 0 },
      uRiderX: { value: 0 },
      uPeriod: { value: period },
      uSunset: { value: 0 },
      uHorizon: { value: new THREE.Color(0xb2d8ef) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 pivot;
      attribute vec3 panes;
      uniform float uTime, uRiderX, uPeriod, uSunset;
      uniform vec3 uHorizon;
      varying vec3 vColor;
      varying vec4 vFacade;
      void main() {
        vec3 p = position;
        if (pivot.z > 0.0) {
          float a = uTime * pivot.z * 0.104719755;
          p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * (p.xy - pivot.xy) + pivot.xy;
        } else if (pivot.z == -1.0) {
          float gust = uTime * 2.7 + pivot.x * 0.093 + sin(pivot.x);
          float tip = smoothstep(pivot.y - 9.5, pivot.y + 1.5, p.y);
          p.xz += vec2(0.32, -0.46) * tip * (sin(gust) + 0.29 * sin(gust * 2.27));
        } else if (pivot.z == -3.0) {
          float sheet = p.x - pivot.x;
          float gust = 0.82 * sheet - 4.6 * uTime;
          p.z += sheet * 0.087 * sin(gust);
          p.y += sheet * 0.035 * cos(gust * 1.36);
        }
        // Wrap each building as a unit. Use the same fade as the terrain.
        p.x += floor(0.5 + (uRiderX - pivot.x) / uPeriod) * uPeriod;
        p.y -= (p.y + 4.0) * smoothstep(906.0, 1148.0, abs(p.x - uRiderX));
        vec4 world = modelMatrix * vec4(p, 1.0);
        float d = distance(world.xyz, cameraPosition);
        float valley = exp(-0.012 * max(p.y, 0.0)) * smoothstep(250.0, 1250.0, d);
        float clarity = exp(-d*d * 0.00000030) * (1.0 - valley * 0.36);
        vec3 haze = mix(uHorizon * vec3(0.28, 0.52, 0.72), vec3(0.39, 0.13, 0.17), uSunset);
        vec3 painted = color * mix(vec3(1.0), vec3(0.86, 0.50, 0.39), uSunset);
        if (pivot.z == -2.0) {
          float ray = atan(cameraPosition.x - world.x, cameraPosition.z - world.z);
          painted += vec3(1.4, 1.2, 0.74) * pow(abs(cos(uTime * 0.72 + ray)), 22.0);
        }
        vColor = mix(mix(haze, uHorizon, valley * 0.52), painted, clarity);
        vFacade = vec4(panes, clarity);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying vec4 vFacade;
      uniform float uSunset;
      void main() {
        vec3 color = vColor;
        // Filter window edges at their screen size. Separate panes would
        // fight the wall's depth buffer when viewed across the bay.
        if (vFacade.z > 0.0) {
          vec2 p = vFacade.xy;
          vec2 halfSize = mix(vec2(0.34, 0.28), vec2(0.205, 0.255), uSunset);
          vec2 uv = fract(p);
          vec2 aa = clamp(fwidth(p) * 0.5, 0.02, 0.38);
          vec2 pane = 1.0 - smoothstep(halfSize - aa, halfSize + aa, abs(uv - 0.5));
          float seed = fract(dot(floor(p), vec2(0.618, 0.255)));
          vec3 glass = mix(vec3(0.045, 0.12, 0.18), vec3(0.17, 0.10, 0.135), uSunset);
          glass *= 0.62 + 0.92 * seed;
          glass = mix(glass, vec3(1.0, 0.52, 0.15), uSunset * step(0.87, seed));
          color *= mix(vec3(0.21, 0.165, 0.15), vec3(1.0), smoothstep(-0.2, 0.33, p.y));
          color *= 1.0 - 0.23 * smoothstep(vFacade.z - 0.20, vFacade.z, p.y);
          color = mix(color, glass, pane.x * pane.y * step(0.0, p.y) * vFacade.w);
        }
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}
