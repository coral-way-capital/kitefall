import './launch.css'
import { spots, type Spot } from '../catalog'
import { el, label, visible } from '../menu'

/** Only used before the first 3D scene. Reuse the existing hero photograph
 * and show the actual setup for this session, including the starting hook. */
export function rigging(spot: Spot, size: number, unhooked: boolean, tip: string) {
  const place = spots[spot]
  label('launch-place', place.name)
  label('launch-wind', place.wind + ' kn')
  label('launch-size', (size || place.size) + ' m²')
  label('launch-hook', unhooked ? 'Unhooked' : 'Hooked in')
  label('launch-lesson', tip)
  visible('launch', true)
}

/** A lesson link bypasses the menu. Let the bundled shirt, board and kite
 * graphics decode together so the first frame only uploads each print once.
 * If the platform stalls in decode(), keep the normal fallback textures. */
export async function prepareLesson(artwork: Promise<void> | undefined) {
  const game = el('game')
  game.inert = true
  let timeout = 0
  try {
    await Promise.race([artwork, new Promise<void>(resolve => {
      timeout = window.setTimeout(resolve, 600)
    })])
  } finally {
    clearTimeout(timeout)
    game.inert = false
  }
}
