import type { RideState } from '../sim'

const DEG = Math.PI / 180
const TAU = Math.PI * 2

/** Normal flight on the edge of the wind window. A lower kite sits further downwind. */
export function flyKite(s: RideState, elevation: number, side: number): void {
  const angle = elevation * DEG
  const reach = Math.cos(angle)
  // A fully sheeted freestyle kite sits deeper. Let the canopy drift
  // downwind when the lines go loose and follow pressure back out on
  // the reach. The stored edge load clears abruptly after touchdown.
  const depth = Math.min(1, s.tension + .78 * s.slack)
  const azimuth = (.95 + .29 * reach - s.hookBlend * (.13 + .08 * depth) - .054 * s.trim) * side
  s.kx = Math.sin(azimuth) * reach
  s.ky = Math.sin(angle)
  s.kz = -Math.cos(azimuth) * reach
  s.kiteAngle = elevation
  s.kiteBank = -side * (Math.PI / 2 - angle)
}

export type LoopKind = 'Kiteloop' | 'Megaloop' | 'Heliloop'

/**
 * A bar pull carves a small circle on the sphere of fixed-length lines.
 * The original line direction is one point on the circle. The local tangent
 * is across the window, with the far point deep in the power zone.
 */
export class KiteLoop {
  readonly kind: LoopKind
  readonly duration: number
  private readonly x: number
  private readonly y: number
  private readonly z: number
  private readonly bank: number
  private readonly radius: number
  private readonly direction: number
  private reversal = 0

  constructor(s: RideState, kiteSize: number, readonly contra = false) {
    const projectedPeak = s.y + Math.max(0, s.vy) ** 2 / 10
    const linked = s.loops > 0 && s.airTime < 2 && s.vy > -2
    const early = (s.airTime < 0.75 || linked) && s.vy > 0 && projectedPeak > 9 && s.kiteAngle > 58
    const heli = !s.unhooked && !linked && s.vy < -0.4 && s.kiteAngle > 50
    this.kind = heli ? 'Heliloop' : early ? 'Megaloop' : 'Kiteloop'
    this.x = s.kx
    this.y = s.ky
    this.z = s.kz
    this.bank = s.kiteBank
    this.direction = (heli ? -s.tack : s.tack) * (contra ? -1 : 1)

    const sizeFactor = Math.sqrt(kiteSize / 9)
    const nominalDuration = heli ? 0.79 : early ? 1.48 : s.unhooked ? 0.95 : 1.17
    this.duration = nominalDuration * sizeFactor * (contra && !heli ? 1.05 : 1)
    const bottom = heli ? 55 : early ? (contra ? -11 : -8) : (contra ? 12 : 18)
    const projection = Math.hypot(this.x, this.y)
    const endArc = Math.acos(Math.min(1, Math.sin(bottom * DEG) * projection / this.y))
    this.radius = Math.max(0.22, (endArc + Math.asin(this.z)) / 2)
  }

  /** Change the steering hand at the bottom of the dive. */
  reverse(progress: number): boolean {
    if (this.contra || this.reversal || this.kind === 'Heliloop' || progress < 0.31 || progress > 0.54) return false
    this.reversal = progress
    return true
  }

  get reversing(): boolean {
    return this.reversal > 0
  }

  /** Returns the instantaneous downwind pull in m/s². */
  update(s: RideState, dt: number): number {
    const rate = this.reversing ? 0.76 : 1
    s.loopProgress = Math.min(1, s.loopProgress + rate * dt / this.duration)
    const turn = s.loopProgress * TAU
    let angle = turn - 0.24 * Math.sin(turn)
    if (this.reversing) {
      // Cubic turn-around preserves speed at the hand change. The kite briefly
      // overshoots before cutting back out on the original side of the window.
      const a = this.reversal * TAU
      const start = a - 0.24 * Math.sin(a)
      const slope = (1 - 0.24 * Math.cos(a)) * (TAU - a) / rate
      const t = (s.loopProgress - this.reversal) / (1 - this.reversal)
      angle = (start * (1 + 2 * t) + slope * t) * (1 - t) ** 2
    }
    const sinRadius = Math.sin(this.radius)
    const across = this.direction * sinRadius * Math.sin(angle)
    const dive = sinRadius * Math.cos(this.radius) * (1 - Math.cos(angle))
    const along = 1 - sinRadius ** 2 * (1 - Math.cos(angle))
    const h = Math.hypot(this.x, this.y)
    s.kx = this.x * along + (this.z * this.x * dive - this.y * across) / h
    s.ky = this.y * along + (this.z * this.y * dive + this.x * across) / h
    s.kz = this.z * along - h * dive
    s.kiteAngle = Math.asin(Math.max(-1, Math.min(1, s.ky))) / DEG
    s.kiteBank = this.bank + this.direction * angle
    const strength = this.kind === 'Megaloop' ? 19 : this.kind === 'Kiteloop' ? 12 : 3
    return strength * (1 + s.trim * .12) * (this.contra ? 1.14 : 1) * Math.sin(angle / 2) ** 2
  }
}
