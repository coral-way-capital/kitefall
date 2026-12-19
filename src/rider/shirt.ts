import * as THREE from 'three'
import { onInkReady, stamp } from '../brand/ink'
import { accent, Form, tau } from './forms'

type Ink = CanvasRenderingContext2D
type Row = [height: number, width: number, depth: number, offset?: number]

/** Two 600 × 400 mm pattern pieces. Clear fabric takes the selected kit dye.
 * Both inks and seams receive the same light as the underlying stretch fabric. */
function print(ctx: Ink, back: boolean) {
  ctx.save()
  ctx.translate(back ? 900 : 300, 0)

  // Raglan yoke, vented side inserts and the flatlocked seams joining them.
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    const cut = new Path2D('M57 33 Q90 49 177 89 C190 106 207 125 241 149')
    ctx.strokeStyle = '#0c162999'
    ctx.lineWidth = 4
    ctx.stroke(cut)
    ctx.strokeStyle = '#fff6e593'
    ctx.lineWidth = 1
    ctx.setLineDash([3, 2])
    ctx.stroke(cut)
    ctx.setLineDash([])
    const sidewall = new Path2D('M242 106 C165 211 173 272 119 375 L300 375 L300 138 Z')
    ctx.fillStyle = '#04112364'
    ctx.fill(sidewall)
    ctx.clip(sidewall)
    ctx.fillStyle = '#07182a48'
    // Apply the sidewall clip once for the complete ventilation pattern.
    const mesh = new Path2D()
    for (let j = 0; j < 34; j++) {
      for (let i = 0; i < 19; i++) {
        mesh.rect(135 + i * 9 + j % 2 * 4.5, 114 + j * 8, 3.3, 2.3)
      }
    }
    ctx.fill(mesh)
    ctx.restore()
  }

  const center = new Path2D(back
    ? 'M-73 18 L73 18 L89 51 Q98 61 158 88 C130 174 129 268 105 351 L-105 351 C-129 268 -130 174 -158 88 Q-98 61 -89 51 Z'
    : 'M-70 17 L70 17 L90 55 L193 103 L181 184 Q124 226 0 251 Q-124 226 -181 184 L-193 103 L-90 55 Z')
  const dye = ctx.createLinearGradient(0, 52, 54, 332)
  dye.addColorStop(0, '#1c314a')
  dye.addColorStop(.54, '#0a192d')
  dye.addColorStop(1, '#112438')
  ctx.fillStyle = dye
  ctx.fill(center)
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#061121cc'
  ctx.lineWidth = 6
  ctx.stroke(center)
  ctx.strokeStyle = '#fffaea85'
  ctx.setLineDash([3, 1.7])
  ctx.lineWidth = 1.15
  ctx.stroke(center)
  ctx.setLineDash([])

  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    // Narrow reflective piping wraps under each arm.
    ctx.fillStyle = '#fff4db'
    ctx.fill(new Path2D(back
      ? 'M176 83 Q155 142 144 230 Q159 154 184 87 Z'
      : 'M27 258 Q112 239 173 203 L167 215 Q103 244 27 258 Z'))
    ctx.fillStyle = '#06182c77'
    ctx.fill(new Path2D(back
      ? 'M166 206 Q150 324 105 357 L78 357 Q128 341 166 206'
      : 'M0 324 Q79 310 160 245 Q85 334 0 348 Z'))
    ctx.restore()
  }
  ctx.fillStyle = '#081625'
  ctx.fillRect(-300, 344, 600, 24)
  ctx.fillStyle = '#c5d7e098'
  for (let i = -294; i < 300; i += 6) ctx.fillRect(i, 348, 3.5, 1.25)

  // Curved neck binding continues the neoprene collar into the cloth.
  const band = new Path2D()
  band.moveTo(-95, 12)
  band.bezierCurveTo(-76, back ? 68 : 82, 76, back ? 68 : 82, 95, 12)
  ctx.fillStyle = '#080e18'
  ctx.fill(band)
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#06131e'
  ctx.stroke(band)
  ctx.setLineDash([3, 1.7])
  ctx.lineWidth = 1
  ctx.strokeStyle = '#9aafc3'
  ctx.stroke(band)
  ctx.setLineDash([])

  if (back) stamp(ctx, 'echo', 0, 193, 218, 223)
  else stamp(ctx, 'cwc', 0, 156, 306, 82)
  ctx.restore()
}

function fabric(compact: boolean) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = compact ? 768 : 1536
  canvas.height = canvas.width / 3
  const ctx = canvas.getContext('2d')!
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = compact ? 1 : 4
  texture.name = 'Coral Way Capital / sublimated jersey'
  ctx.scale(canvas.width / 1200, canvas.height / 400)
  const paint = () => {
    ctx.clearRect(0, 0, 1200, 400)
    print(ctx, false)
    print(ctx, true)
    texture.needsUpdate = true
  }
  onInkReady(paint, true)
  return texture
}

/** Cut directly into the torso mesh. Only the underarm seam has duplicate
 * vertices, so there are no decal surfaces or polygon offsets. */
export function shirt(form: Form, compact: boolean) {
  const rows: Row[] = [
    [.20, .15, .103], [.217, .152, .107], [.221, .156, .111],
    [.227, .155, .108], [.248, .161, .113], [.26, .166, .115],
    [.31, .184, .123], [.37, .20, .131, -.008], [.42, .216, .129, -.01],
    [.47, .226, .108], [.495, .202, .093], [.526, .125, .081, -.005],
    [.54, .08, .068, -.01], [.542, .001, .001],
  ]
  const sides = compact ? 20 : 40
  const points: number[] = []
  const indices: number[] = []
  const coords: number[] = []
  for (let row = 0; row < rows.length; row++) {
    const [y, rx, rz, z = 0] = rows[row]
    for (let i = 0; i <= sides; i++) {
      const a = tau * (i % sides) / sides
      const c = Math.cos(a), s = Math.sin(a)
      const x = rx * c
      const h = compact || row === 0 || y > .29 ? y
        : y + .004 * Math.sin(6 * a + y * 185) * Math.exp(-((y - .236) ** 2) / .00053)
      const start = points.length / 3
      points.push(x, h, z + rz * s)
      // Keep the print square across the shoulder blades. Distribute the
      // remaining cloth around the ribs and reverse X on the front panel.
      const flat = x * 1000 + (300 - rx * 1000) * c ** 9
      coords.push((i <= sides / 2 ? 900 + flat : 300 - flat) / 1200, (h - .165) / .4)
      if (i < sides && row + 1 < rows.length) {
        const next = start + sides + 1
        indices.push(start, next, start + 1, start + 1, next, next + 1)
      }
    }
  }
  const shape = new THREE.BufferGeometry()
  shape.setIndex(indices)
  shape.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  shape.computeVertexNormals()
  const normals = shape.attributes.normal
  for (let i = 0; i < normals.count; i += sides + 1) {
    const n = new THREE.Vector3().fromBufferAttribute(normals, i)
      .add(new THREE.Vector3().fromBufferAttribute(normals, i + sides)).normalize()
    normals.setXYZ(i, n.x, n.y, n.z)
    normals.setXYZ(i + sides, n.x, n.y, n.z)
  }
  form.add(shape, accent)

  return (name: string) => {
    const mesh = form.mesh(name, .64)
    const uv = new Float32Array(mesh.geometry.attributes.position.count * 2)
    uv.set(coords)
    mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    mesh.material.map = fabric(compact)
    if (mesh.material.map) mesh.material.onBeforeCompile = program => {
      // Composite the dyes before PBR lighting. A little retroreflection
      // keeps the print legible when riding into the low Tarifa sun.
      program.fragmentShader = program.fragmentShader
        .replace('#include <map_fragment>', '')
        .replace('#include <color_fragment>', /* glsl */ `
          #include <color_fragment>
          if (vMapUv.y > .0) {
            vec4 ink = texture2D(map, vMapUv, -.44);
            diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb, ink.a);
            float retro = max(0., dot(normalize(vNormal), normalize(vViewPosition)));
            totalEmissiveRadiance += ink.rgb * (.065 * retro * retro * ink.a);
          }
        `)
    }
    return mesh
  }
}
