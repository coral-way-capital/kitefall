import { el, label } from '../menu'
import { passReady, releaseReady } from '../school/lines'
import type { Trick } from '../catalog'
import type { RideState } from '../sim'

const directions: Record<string,string> = { left:'w', right:'e', up:'n', down:'s' }

/** Show the next finger movement on the actual buttons. These cues read
 * the lesson clock and never send an input to the simulation. */
export class TouchDeck {
  private readonly root = el('touch')
  private readonly stick = el('stick')
  private readonly edge = el('touch-edge')
  private readonly pads = [...this.root.querySelectorAll<HTMLElement>('[data-hold]')]
  private readonly pass = el('touch-pass')
  private readonly other = el('touch-turn')
  private reach = -1
  private open = false
  private layout = ''
  private last = ''
  private charge = -1
  private powered = false

  update(s: RideState, guide: boolean, goal?: Trick, override?:string, boost = false, cross = false) {
    const air = s.phase === 'air'
    const layout = (air ? 'fly' : 'water') + (s.unhooked ? '-out' : '')
    const changed = layout !== this.layout
    if (changed) {
      this.layout = layout
      const turn = this.other
      const hook = el('touch-unhook')
      this.edge.dataset.grip = s.unhooked ? 'arms' : 'hook'
      this.edge.setAttribute('aria-label', air
        ? s.unhooked ? 'Pull the bar to your hip. Slide up to extend.' : 'Sheet in. Slide up to ease the bar out.'
        : s.unhooked ? 'Hold Edge and release to pop' : 'Hold Edge. Slide down to sheet in, up to ease. Release to jump.')
      if (air) {
        this.edge.dataset.alt = 'bar'
        turn.dataset.alt = s.unhooked ? 'pass' : 'loop'
        hook.dataset.alt = 'grab'
      } else {
        delete this.edge.dataset.alt
        delete turn.dataset.alt
        delete hook.dataset.alt
      }
      label('touch-turn',air ? s.unhooked ? 'Pass' : 'Loop' : 'Turn')
      label('touch-unhook',air ? 'Grab' : s.unhooked ? 'Hook' : 'Unhook')
      el('touch-off').hidden = s.unhooked
      this.pass.hidden = !s.unhooked
      this.root.classList.toggle('in-air',air)
    }
    const passing = override === undefined ? !goal || goal.actions.includes('pass') : override === 'pass'
    const open = passing && passReady(s) && !s.passes
    if (changed || this.open !== open) {
      this.open = open
      this.pass.classList.toggle('slack', open)
      this.other.classList.toggle('slack', open)
    }
    const reach = Math.round(100 * (s.unhooked ? 1 - s.barReach : s.sheet))
    if (changed || reach !== this.reach) {
      this.reach = reach
      this.edge.style.setProperty('--pull', reach + '%')
    }
    const power = s.phase === 'ride' && s.charge ? Math.max(1, Math.round(s.load * 100)) : 0
    const ready = releaseReady(s,boost,cross)
    if (changed || power !== this.charge || this.powered !== ready) {
      this.charge = power
      this.edge.style.setProperty('--load',power + '%')
      this.edge.classList.toggle('charging',power > 0)
      this.edge.classList.toggle('ready',ready)
      this.edge.classList.toggle('faded',power > 0 && s.stalling)
      label('edge-word', air ? 'Pull' : ready ? 'Release' : power ? power + '%' : 'Edge')
    }

    let now = '', soon = ''
    if (guide && s.phase === 'ride') {
      if (s.hookBlocked) now = s.tack > 0 ? 'left' : 'right'
      else if (goal && (goal.group === 'Freestyle') !== s.unhooked) now = 'unhook'
      else if (!power) now = 'edge'
      else if (goal) soon = goal.sequence.find(b=>b.start >= 0 && b.start < .6)?.actions.join(' ') || ''
    } else if (guide && air) {
      if (goal) {
        for (const beat of goal.sequence) {
          if (beat.start < 0 || s.airTime >= beat.end + .015) continue
          if (s.airTime >= beat.start - .075) now += ' ' + beat.actions.join(' ')
          else if (beat.start - s.airTime <= .55) soon += ' ' + beat.actions.join(' ')
        }
      } else if (!s.unhooked && s.airTime < .66 && !s.loops && !s.loopProgress) now = 'loop'
    }
    if (air && s.unhooked && guide && !goal && open) now = 'pass'
    if (override !== undefined) {
      now = override
      soon = ''
    }
    const next = now + '|' + soon
    if (next !== this.last || changed) {
      this.last = next
      const active = now.split(' ')
      const pending = soon.split(' ')
      for (const pad of this.pads) {
        const action = pad.dataset.alt || pad.dataset.hold!
        // Keep a single target highlighted unless two actions coincide.
        const other = !!pad.dataset.alt
        const guides = !other || active.includes('boardOff') || action === 'bar' || (override === 'pass' && action === 'pass')
        pad.classList.toggle('cue', guides && active.includes(action))
        pad.classList.toggle('soon', guides && pending.includes(action) && !active.includes(action))
      }
      for (const [action,direction] of Object.entries(directions)) {
        this.stick.querySelector('.' + direction)!.classList.toggle('cue',active.includes(action))
      }
    }
    this.powered = ready
  }
}
