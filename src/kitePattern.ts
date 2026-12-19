import * as THREE from 'three'
import { stamp, onInkReady } from './brand/ink'
import { gear, type Gear } from './catalog'

type Canvas = CanvasRenderingContext2D
const width = 1536
const height = 384
const pitch = width / 20
const ink = '#101b2b'
const ivory = '#fffdf1'

function panel(ctx: Canvas, fill: string | CanvasGradient, points: number[]) {
  ctx.beginPath()
  ctx.moveTo(points[0], points[1])
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
}

// A compact KF cut from two solid pieces of Dacron. Shape the letters
// directly so the tips stay sharp and identical before web fonts load.
function monogram(ctx: Canvas, x: number) {
  ctx.save()
  ctx.translate(x, 150)
  ctx.transform(.84, 0, -.13, .84, 0, 0)
  panel(ctx, ivory, [-67,-58, -43,-58, -43,-13, -16,-58, 8,-58, -26,-3, -2,58,
    -28,58, -44,11, -44,58, -67,58])
  panel(ctx, ivory, [11,-58, 69,-58, 69,-36, 34,-36, 34,-10, 63,-10, 63,11, 34,11, 34,58, 11,58])
  ctx.restore()
}

function reinforcement(ctx: Canvas) {
  // Twenty sewn cells follow the actual rib spacing of the curved surface.
  for (let i = 0; i < 20; i++) {
    const x = i * pitch
    panel(ctx, 'rgba(5,20,35,.13)', [x,370, x + pitch / 2,336, x + pitch,370])
    if (i === 0) continue
    ctx.fillStyle = 'rgba(14,29,38,.14)'
    ctx.fillRect(x - 1.7, 0, 3.4, height)
    ctx.fillStyle = 'rgba(255,255,255,.28)'
    ctx.fillRect(x + 1.7, 0, 1, height)
  }
  ctx.fillStyle = 'rgba(255,255,235,.067)'
  for (let i = 0; i < width; i += 8) ctx.fillRect(i, 0, .8, height)
  for (let i = 0; i < height; i += 8) ctx.fillRect(0, i, width, .8)
  ctx.fillStyle = ink
  ctx.fillRect(0, 0, width, 14)
  ctx.fillRect(0, 368, width, 16)
  ctx.lineWidth = 1.4
  ctx.strokeStyle = 'rgba(255,251,235,.50)'
  ctx.setLineDash([4, 2])
  ctx.strokeRect(6, 9, width - 12, height - 17)
  ctx.strokeRect(11, 14, width - 22, height - 27)
}

/** One map for both sides. Everything except the marks is symmetrical
 * inside the colored port and starboard identification strips. */
export function canopyPrint(style: Gear, scale = 1) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(scale, scale)
  const [primary, light, shadow] = gear[style]
  const accent = style === 'Citrus' || style === 'Solar' || style === 'Mint' ? '#ff542d' : '#d9fb37'
  const sail = ctx.createLinearGradient(0, 0, 0, height)
  sail.addColorStop(0, light)
  sail.addColorStop(.45, primary)
  sail.addColorStop(1, shadow)
  ctx.fillStyle = sail
  ctx.fillRect(0, 0, width, height)
  const center = ctx.createLinearGradient(0, 65, 0, 304)
  center.addColorStop(0, '#f1f5ee')
  center.addColorStop(.35, ivory)
  center.addColorStop(1, '#f8f2df')

  for (const side of [-1, 1]) {
    ctx.save()
    if (side === 1) {
      ctx.translate(width, 0)
      ctx.scale(-1, 1)
    }
    // Swept battens and a high-visibility sliver follow the leading edge.
    panel(ctx, ink, [0,0, 192,0, 317,187, 226,132, 361,384, 0,384])
    panel(ctx, primary, [0,232, 91,288, 199,306, 297,384, 0,384])
    panel(ctx, shadow, [0,293, 164,336, 219,384, 0,384])
    panel(ctx, light, [53,0, 211,0, 280,107, 156,49])
    panel(ctx, accent, [148,0, 182,0, 270,127, 218,84])
    panel(ctx, ink, [299,0, 376,0, 484,79, 417,65])
    panel(ctx, shadow, [233,0, 398,81, 329,66])
    panel(ctx, ink, [276,219, 496,384, 405,384])
    panel(ctx, accent, [273,231, 359,323, 371,350, 333,318])
    panel(ctx, center, [210,23, 423,86, 769,78, 769,287, 523,287, 376,350,
      424,287, 327,287, 263,190, 301,209])
    // The asymmetrical patches remain fixed to the corresponding lines.
    panel(ctx, side === -1 ? '#ff4021' : '#ccfb2e', [12,55, 45,71, 45,234, 12,215])
    ctx.restore()
    monogram(ctx, side === -1 ? 129 : width - 129)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  onInkReady(() => {
    // The central strut falls between the green sail and the K on both
    // faces. Keep the sewn tape over the print like real assembled panels.
    ctx.imageSmoothingQuality = 'high'
    stamp(ctx, 'yuckite-wing', 794, 184, 814, 136)
    reinforcement(ctx)
    texture.needsUpdate = true
  })
  return texture
}
