import { spots } from './catalog'
import type { Spot, Trick } from './catalog'
import { Simulation } from './sim'
import type { Landing, RideState, RideInput, RideEvent } from './sim'

export const fps = 60
export const step = 1 / fps

export interface Frame {
  state: RideState
  events: RideEvent[]
  input: RideInput
}

export interface Clip {
  frames: Frame[]
  landing: Landing
  contact: number
}

export function frameOf(sim: Simulation, input: RideInput): Frame {
  return { state: { ...sim.state }, events: sim.events.slice(), input }
}

export function isLanding(event: RideEvent): event is Landing {
  return event.type === 'land' || event.type === 'crash'
}

export class Recorder {
  readonly live: Frame[] = []
  last: Clip | null = null
  best: Clip | null = null

  record(frame: Frame, best: Landing | null) {
    this.live.push(frame)
    if (this.live.length > 20 * fps) this.live.splice(0, 2 * fps)
    const landing = frame.events.find(isLanding)
    if (landing) {
      const length = Math.ceil((1.35 + landing.airTime) * fps)
      const frames = this.live.slice(-length)
      this.last = { frames, landing, contact: frames.length - 1 }
      if (best === landing) this.best = this.last
    } else if (this.last && this.last.frames.length < this.last.contact + 0.86 * fps && frame.state.phase !== 'air') {
      this.last.frames.push(frame)
    }
  }
}

/** Book previews use exactly the same fixed-step inputs as the player. */
export function demonstrate(trick: Trick, spot: Spot): Clip {
  const preset = spots[spot]
  const sim = new Simulation({ spot, wind: preset.wind, gust: preset.gust, assist: true, kiteSize: preset.size })
  const unhooked = trick.group === 'Freestyle'
  const frames: Frame[] = []
  let contact = -1
  let landing: Landing | undefined
  for (let i = -84; i < fps * 15; i++) {
    const t = i * step
    const input: RideInput = {
      unhook: unhooked && i === -80,
      edge: i < 0 && i >= (unhooked ? -34 : -50),
      ...trick.demo?.(t),
    }
    sim.step(step, input)
    frames.push(frameOf(sim, input))
    if (!landing) {
      landing = sim.events.find(isLanding)
      if (landing) contact = frames.length - 1
    }
    if (contact >= 0 && frames.length > contact + fps) break
  }
  if (!landing) throw new Error('Demo did not finish for ' + trick.name)
  return { frames, landing, contact }
}
