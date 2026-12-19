import type { Scene } from 'three'
import type { Spot } from '../catalog'
import type { Ocean } from '../ocean'
import type { RideState } from '../sim'
import { finishX, GhostTrack, pose, sample } from './ghostTrack'
import { GhostView } from './ghostView'
import { gates } from './layout'

const key = (spot: Spot) => 'kitefall.ghost.v1.' + spot

/** The rider follows elapsed time. The split compares both penalty-adjusted
 * clocks at the current course position, so a miss never teleports the ghost. */
export class PaceGhost {
  private view?: GhostView
  private spot?: Spot
  private best?: GhostTrack
  private difference?: number
  private memory = new Map<Spot, GhostTrack>()
  private path = [sample()]
  private last = sample()
  private penalties: number[] = []
  private startTime?: number
  private stopped = true
  private finalized = true

  get bestTime() { return this.best?.score ?? 0 }
  get delta() { return this.difference }

  attach(scene: Scene, ocean: Pick<Ocean, 'height'>) {
    this.view ??= new GhostView(scene, ocean)
  }

  private load(spot: Spot) {
    const fallback = this.memory.get(spot)
    try {
      const saved = GhostTrack.decode(localStorage.getItem(key(spot)))
      if (saved && (!fallback || saved.score < fallback.score)) return saved
    } catch {
      // A private or file:// context may block storage access entirely.
    }
    return fallback
  }

  reset(spot: Spot) {
    this.spot = spot
    this.best = this.load(spot)
    this.difference = undefined
    this.path = [sample()]
    this.last = sample()
    this.penalties = []
    this.startTime = undefined
    this.stopped = this.finalized = false
    if (this.view) this.view.group.visible = false
  }

  step(s: RideState, penalty: number) {
    if (this.stopped) return
    // A session may have a pre-roll pose one frame before its timer starts.
    this.startTime ??= Math.max(0, s.time - 1 / 60)
    const elapsed = s.time - this.startTime
    if (elapsed <= this.last.t) return
    if (elapsed > 120.05 || !Number.isFinite(elapsed) || this.path.length > 3100) {
      this.stopped = true
      return
    }
    if (this.best) {
      const gap = elapsed + penalty - this.best.correctedAt(s.x)
      this.difference = Math.abs(gap) < 0.005 ? 0 : gap
    }

    const n = this.penalties.length
    while (this.penalties.length < gates.length && gates[this.penalties.length].x <= s.x) {
      this.penalties.push(penalty)
    }
    const previous = this.path[this.path.length - 1]
    const transition = (this.last.y > 0) !== (s.y > 0) || this.last.tack !== s.tack
    if (transition && this.last.t > previous.t) this.path.push({ ...this.last })
    pose(this.last, s, elapsed)
    if (!previous.t || elapsed - previous.t >= 1 / 12 - 1e-8 || transition || n !== this.penalties.length) {
      this.path.push({ ...this.last })
    }
    if (s.x >= finishX) this.stopped = true
  }

  finish(correctedTime: number) {
    if (this.finalized) return
    this.stopped = this.finalized = true
    if (!this.spot || this.penalties.length !== gates.length || this.last.x < finishX) return
    const current = this.load(this.spot) ?? this.best
    if (current && current.score <= correctedTime) {
      this.best = current
      return
    }
    const encoded = new GhostTrack(correctedTime, this.path, this.penalties).encode()
    // Use exactly the same quantized path whether storage is available or not.
    const verified = GhostTrack.decode(encoded)
    if (!verified) return
    this.best = verified
    this.memory.set(this.spot, verified)
    try {
      localStorage.setItem(key(this.spot), encoded)
    } catch {
      // Keep the in-memory run for the next race when the quota is exhausted.
    }
  }

  draw(s: RideState, visible: boolean) {
    if (!this.view) return
    if (!visible || this.finalized || !this.best) {
      this.view.group.visible = false
      return
    }
    this.view.draw(s, this.best, s.time - (this.startTime ?? 0))
  }
}
