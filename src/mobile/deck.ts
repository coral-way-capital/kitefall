import { el, label } from '../menu'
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
  private layout = ''
  private last = ''
  private charge = -1
  private powered = false

  update(s: RideState, guide: boolean, goal?: Trick) {
    const air = s.phase === 'air'
    const layout = (air ? 'fly' : 'water') + (s.unhooked ? '-out' : '')
    const changed = layout !== this.layout
    if (changed) {
      this.layout = layout
      const turn = el('touch-turn')
      const hook = el('touch-unhook')
      if (air) {
        turn.dataset.alt = s.unhooked ? 'pass' : 'loop'
        hook.dataset.alt = 'grab'
      } else {
        delete turn.dataset.alt
        delete hook.dataset.alt
      }
      label('touch-turn',air ? s.unhooked ? 'Pass' : 'Loop' : 'Turn')
      label('touch-unhook',air ? 'Grab' : s.unhooked ? 'Hook' : 'Unhook')
      el('touch-off').hidden = s.unhooked
      el('touch-pass').hidden = !s.unhooked
      this.root.classList.toggle('in-air',air)
    }
    const power = !air && s.phase === 'ride' ? Math.round(s.charge * 100) : 0
    const ready = power > 0 && s.charge >= .93 && !s.stalling
    if (power !== this.charge || this.powered !== ready) {
      this.charge = power
      this.edge.style.setProperty('--load',power + '%')
      this.edge.classList.toggle('charging',power > 0)
      this.edge.classList.toggle('ready',ready)
      this.edge.classList.toggle('faded',power > 0 && s.stalling)
      label('edge-word', ready ? 'Release' : power ? power + '%' : 'Edge')
    }

    let now = '', soon = ''
    if (guide && s.phase === 'ride') {
      if (goal && (goal.group === 'Freestyle') !== s.unhooked) now = 'unhook'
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
    const next = now + '|' + soon
    if (next !== this.last || changed) {
      this.last = next
      const active = now.split(' ')
      const pending = soon.split(' ')
      for (const pad of this.pads) {
        const action = pad.dataset.alt || pad.dataset.hold!
        // Keep a single target highlighted unless two actions coincide.
        const other = !!pad.dataset.alt
        const guides = !other || active.includes('boardOff')
        pad.classList.toggle('cue', guides && active.includes(action))
        pad.classList.toggle('soon', guides && pending.includes(action) && !active.includes(action))
      }
      for (const [action,direction] of Object.entries(directions)) {
        this.stick.querySelector('.' + direction)!.classList.toggle('cue',active.includes(action))
      }
    }
    const full = ready && !this.powered
    this.powered = ready
    return full
  }
}
