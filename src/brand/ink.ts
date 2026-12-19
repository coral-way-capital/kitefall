/** Print the same artwork on the riding gear and in the studio. The
 * simulation imports the rig in Node too, where no image APIs are needed. */
type Print = 'echo' | 'cwc' | 'tropical' | 'yuckite' | 'yuckite-wing'
const images: Partial<Record<'tropical' | 'yuckite', HTMLImageElement>> = {}
let ready: Promise<void> | undefined
let loaded = false

export function prepareInk() {
  if (ready || typeof document === 'undefined') return ready
  const artwork = import.meta.glob<string>(['./instituto-tropical.png', './yuckite.png'], {
    eager: true, query: '?inline', import: 'default',
  })
  async function decode(brand: 'tropical' | 'yuckite', url: string) {
    const image = new Image()
    image.src = url
    await image.decode()
    images[brand] = image
  }
  return ready = Promise.allSettled([
    decode('tropical', artwork['./instituto-tropical.png']),
    decode('yuckite', artwork['./yuckite.png']),
    document.fonts.load('700 22px Archivo'),
  ]).then(() => { loaded = true })
}

// Subsequent color changes must finish before the very first frame of a
// new kit. The studio can render just once with reduced motion enabled.
export function onInkReady(draw: () => void, drawFallback = false) {
  if (loaded || drawFallback) draw()
  if (!loaded) void prepareInk()?.then(draw)
}

type Canvas = CanvasRenderingContext2D

/** Double Echo from the supplied 64-unit brand master. Drawing vectors
 * directly keeps the outlines crisp, even in a macro photo of the fabric. */
function echo(ctx: Canvas) {
  ctx.lineWidth = 5
  ctx.lineCap = 'square'
  ctx.lineJoin = 'miter'
  ctx.strokeStyle = '#f2e9d8'
  ctx.stroke(new Path2D('M50 24V10H10V54H50V40 M42 24V19H19V45H42V40'))
  ctx.fillStyle = '#ff784f'
  ctx.fillRect(45, 27, 10, 10)
}

/** Center an undistorted, transparent imprint inside a rectangle. */
export function stamp(ctx: Canvas, brand: Print, cx: number, cy: number, maxWidth: number, maxHeight: number) {
  if (brand === 'cwc' || brand === 'echo') {
    const full = brand === 'cwc'
    const width = full ? 210 : 48
    const scale = Math.min(maxWidth / width, maxHeight / 49)
    ctx.save()
    ctx.translate(cx - width * scale / 2, cy - 24.5 * scale)
    ctx.scale(scale, scale)
    ctx.translate(-7.5, -7.5)
    echo(ctx)
    if (full) {
      ctx.fillStyle = '#f2e9d8'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.font = '700 22px Archivo, Arial, sans-serif'
      ctx.letterSpacing = '.8px'
      ctx.fillText('CORAL WAY', 76, 27, 140)
      ctx.font = '700 17px Archivo, Arial, sans-serif'
      ctx.letterSpacing = '2.5px'
      ctx.fillText('CAPITAL', 76, 48)
    }
    ctx.restore()
    return true
  }
  const image = images[brand === 'tropical' ? 'tropical' : 'yuckite']
  if (!image) return false
  const w = image.naturalWidth
  // The very small line of text below the wing is meant for close views.
  const h = brand === 'yuckite-wing' ? 82 : image.naturalHeight
  const scale = Math.min(maxWidth / w, maxHeight / h)
  const width = w * scale
  const height = h * scale
  ctx.drawImage(image, 0, 0, w, h, cx - width * .5, cy - height * .5, width, height)
  return true
}
