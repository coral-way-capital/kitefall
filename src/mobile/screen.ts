/** A request may complete after the rider has already paused or left.
 * A system release (e.g. power saving) must not start a retry loop. */
export class RideScreen {
  private requested = false
  private asking = false
  private lock?: WakeLockSentinel

  async keep(active: boolean) {
    this.requested = active && !document.hidden
    if (!this.requested) {
      const held = this.lock
      this.lock = undefined
      if (held) await held.release().catch(() => {})
      return
    }
    if (this.lock || this.asking || !navigator.wakeLock) return
    this.asking = true
    try {
      const lock = await navigator.wakeLock.request('screen')
      if (!this.requested || document.hidden) {
        await lock.release()
        return
      }
      this.lock = lock
      lock.addEventListener('release', () => { if (this.lock === lock) this.lock = undefined }, {once:true})
    } catch { /* Unsupported, denied or low battery. */ }
    finally { this.asking = false }
  }
}

// Mobile browsers can shrink just the visual viewport while leaving
// the game and its WebGL drawing buffer behind the on-screen keyboard.
// Move only the active form. Ignore pinch zoom and browser toolbar changes.
export function fitKeyboard(game: HTMLElement) {
  const view = window.visualViewport
  if (!view) return
  let pending = 0
  function fit() {
    pending = 0
    const field = document.activeElement
    const editing = field instanceof HTMLInputElement && ['text','search'].includes(field.type)
    const raised = editing && view!.scale < 1.12 && innerHeight - view!.height > 80
    const compact = editing && view!.height < 415
    game.classList.toggle('typing', !!(raised || compact))
    if (raised || compact) {
      game.style.setProperty('--form-height', Math.floor(view!.height) + 'px')
      game.style.setProperty('--form-top', Math.max(0, Math.round(view!.offsetTop)) + 'px')
      if (field instanceof HTMLElement) field.scrollIntoView({block:'nearest',inline:'nearest'})
    }
  }
  function schedule() {
    if (!pending) pending = requestAnimationFrame(fit)
  }
  view.addEventListener('resize',schedule)
  view.addEventListener('scroll',schedule)
  document.addEventListener('focusin',schedule)
  document.addEventListener('focusout',schedule)
}
