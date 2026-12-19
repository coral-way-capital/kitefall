import type { Quality } from './catalog'

/** The primary pointer matches the game's initial controls. A touchscreen
 * laptop using a mouse should retain the desktop defaults. */
export function renderProfile() {
  const mobile = matchMedia('(pointer: coarse)').matches
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const cores = navigator.hardwareConcurrency
  const constrained = mobile && (cores <= 2 || (memory !== undefined && (memory <= 2 || memory <= 4 && cores <= 4)))
  const touch = mobile || navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches
  return { mobile, constrained, touch }
}

/** Gate only the expensive display pass. Physics, input, audio and the network
 * keep their own clocks. Keep fractional credit on e.g. 90 and 144 Hz panels. */
export class FramePacer {
  private elapsed = 0
  private phase = 0
  private pending = false
  target: 30 | 60 = 60

  constructor(private readonly mobile: boolean, private readonly touch = mobile) {}

  interval(dt: number, dirty = false, battery = false, changed = true): number | null {
    const target = this.touch && battery ? 30 : 60
    const capped = this.mobile || target === 30
    if (target !== this.target) {
      this.target = target
      this.phase = 0
    }
    const step = 1 / target
    const gap = !Number.isFinite(dt) || dt < 0 || dt > .3
    if (gap) this.phase = this.elapsed = 0
    else {
      this.elapsed += dt
      this.phase += dt
    }
    // A new simulation pose may arrive one refresh before the next draw.
    this.pending ||= changed
    if (!dirty && (!this.pending || capped && !gap && this.phase + .00075 < step)) return null
    const elapsed = this.elapsed
    this.pending = false
    this.elapsed = 0
    // Don't burst to make up frames missed while paused or in a long stall.
    this.phase = dirty || gap || !capped || this.phase >= 2 * step ? 0 : this.phase - step
    return elapsed
  }
}

/** Resolution controller. Only the backing store scales, never the CSS HUD,
 * simulation step, camera aspect, manual quality selections or capture size. */
export class RenderBudget {
  private frames = 0
  private elapsed = 0
  private cost = 0
  private headroom = 0
  private scale = 1
  private target: 30 | 60 = 60

  constructor(
    private readonly mobile: boolean,
    private readonly software: boolean,
    private readonly constrained = false,
  ) {
    this.reset()
  }

  reset() {
    this.scale = this.mobile && !this.software ? .86 : 1
    this.frames = this.elapsed = this.cost = this.headroom = 0
  }

  ratio(w: number, h: number, dpr: number, quality: Quality) {
    let pixels = 3_500_000
    if (quality === 'low') pixels = this.software ? 560_000 : 1_050_000
    else if (quality === 'auto') {
      if (this.software) pixels = 560_000
      else if (this.mobile) pixels = this.constrained ? 840_000 : 1_360_000
    }
    const base = Math.min(dpr, 2, Math.sqrt(pixels / (w * h)))
    if (quality !== 'auto') return base
    // Very small screens rarely benefit from subsampling below CSS pixels.
    const floor = this.mobile ? Math.min(base, 1, Math.sqrt(360_000 / (w * h))) : 0
    return Math.max(floor, base * this.scale)
  }

  /** Returns true only when the next draw needs a resize. Feed elapsed time
   * between displayed frames, excluding paused and slow-motion playback. */
  sample(dt: number, target: 30 | 60) {
    if (!(dt > 0 && dt <= .3)) return false
    if (target !== this.target) {
      this.frames = this.elapsed = this.cost = this.headroom = 0
      this.target = target
    }
    this.frames++
    this.elapsed += dt
    // A single busy event loop turn or shader compile isn't sustained load.
    this.cost += this.mobile ? Math.min(dt, 4 / target) : dt
    if (this.elapsed < (this.mobile ? .85 : 2.5)) return false
    const rate = this.frames / this.cost
    const before = this.scale
    const minimum = this.software ? 21 : this.mobile ? target * .79 : target * .7
    if (rate < minimum) {
      const down = this.mobile ? rate < target * .56 ? .15 : .08 : .1
      this.scale = Math.max(this.mobile ? .62 : .7, before - down)
    }
    // Require several healthy windows before spending more GPU work.
    this.headroom = rate > target * .933 ? this.headroom + this.elapsed : 0
    if (this.headroom >= 2.5) {
      this.scale = Math.min(1, before + (this.mobile ? .06 : .05))
      this.headroom = 0
    }
    this.frames = this.elapsed = this.cost = 0
    return before !== this.scale
  }
}
