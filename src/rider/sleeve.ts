import * as THREE from 'three'
import { onInkReady, stamp } from '../brand/ink'
import { tau } from './forms'

// The printed area is 128 by 64 mm at four texels per mm.
function tab(c: CanvasRenderingContext2D, tropical: boolean) {
  c.save()
  c.translate(256, 128)
  const w = 212
  const h = tropical ? 87 : 74
  const border = (inset: number) => {
    c.beginPath()
    c.roundRect(-w + inset, -h + inset, (w - inset) * 2, (h - inset) * 2, 18 - inset * .55)
  }
  const ink = c.createLinearGradient(0, -h, 12, h)
  ink.addColorStop(0, tropical ? '#104956' : '#fff8e1')
  ink.addColorStop(1, tropical ? '#062634' : '#f3e7c9')
  border(0)
  c.fillStyle = ink
  c.fill()
  c.strokeStyle = '#03152c99'
  c.lineWidth = 5
  c.stroke()

  border(4)
  c.lineWidth = 2
  c.strokeStyle = tropical ? '#76c7c3a8' : '#fffcf0'
  c.stroke()
  border(11)
  c.lineWidth = 3
  c.setLineDash([9, 6])
  c.strokeStyle = tropical ? '#a4e3da9e' : '#735c44a1'
  c.stroke()

  const printed = stamp(c, tropical ? 'tropical' : 'yuckite-wing', 0, 0, 361, 104)
  c.restore()
  if (!printed) c.clearRect(0, 0, c.canvas.width, c.canvas.height)
}

/** Unwrap just the outside of the upper arm. The same vertices carry the
 * print as the arm bends, leaving the wrist, cuff and opposite seam bare. */
export function sleeve(
  geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial,
  side: number, stations: number[], sides: number, length: number,
) {
  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const c = canvas.getContext('2d')
  if (!c) return

  const uv: number[] = []
  // Mirror the center of the patch across the shoulders while keeping
  // the lettering upright on both arms.
  const phase = side > 0 ? Math.PI - .52 : .52
  for (const t of stations) {
    for (let i = 0; i < sides; i++) {
      const angle = THREE.MathUtils.euclideanModulo(tau * i / sides - phase + Math.PI, tau) - Math.PI
      // Move the inner seam out of the printed strip before U wraps.
      const v = Math.abs(angle) > 2 ? 0 : .5 + (.17 - t) * length / .064
      uv.push(.5 + angle * .078 / .128, v)
    }
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  texture.name = side > 0 ? 'Instituto Tropical / sleeve' : 'YucKite / sleeve'
  material.map = texture
  let disposed = false
  texture.addEventListener('dispose', () => { disposed = true })
  onInkReady(() => {
    if (disposed) return
    tab(c, side > 0)
    texture.needsUpdate = true
  })

  // Replace the dye under the label before lighting, retaining the
  // selectable jersey color and neoprene details everywhere else.
  material.onBeforeCompile = program => {
    program.fragmentShader = program.fragmentShader
      .replace('#include <map_fragment>', '')
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        if (all(lessThan(abs(vMapUv - .5), vec2(.5)))) {
          vec4 label = texture2D(map, vMapUv, -.35);
          diffuseColor.rgb = mix(diffuseColor.rgb, label.rgb, label.a);
        }
      `)
  }
}
