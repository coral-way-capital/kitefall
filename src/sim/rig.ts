import type { RideInput, RideOptions, RideState } from '../sim'

export function clamp(x: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, x))
}

export function smooth(x: number): number {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}

export function damp(from: number, to: number, rate: number, dt: number): number {
  return to + (from - to) * Math.exp(-rate * dt)
}

export function approach(x: number, target: number, step: number): number {
  return x + clamp(target - x, -step, step)
}

/**
 * A reduced line model. Kite direction comes from the wind window, while
 * slack is a separate length balance. This avoids treating the prescribed
 * unit ray as proof that the lines are always taut. Speeds are in m/s.
 */
export class Rig {
  private transfer = 0
  private oversheet = 0
  private loose = 0
  private coast = 0
  private lastPull = 0
  private lastAngle = 45
  private downTurn = 0
  private overhead = 0
  private loadedDive = false
  private bearing = 0
  private barAxis = 0
  private approachSpeed = 0
  private lowAngle = 45
  private loaded = false
  private sustained = 0

  constructor(private readonly options: RideOptions) {}

  private get assist() { return this.options.assist }
  get swing() { return 4 * this.transfer * (1 - this.transfer) }
  get settled() { return this.transfer === 0 || this.transfer === 1 }
  get stalled() { return smooth((this.oversheet - 0.27) / 0.7) }
  get redirect() { return this.downTurn }
  get pendulum() { return this.overhead }
  get sheetInput() { return this.barAxis }

  request(s: RideState) {
    const loaded = s.edge > .57 || s.tension > .81 || s.load > .35 || s.armLoad > .4
    s.hookBlocked = !this.assist && !s.hookBlocked && loaded && this.transfer !== Number(s.unhooked)
  }

  /** U changes the requested mode at once. The physical load crosses
   * between hook and hands as the bar passes the spreader. */
  change(s: RideState, dt: number) {
    if (this.assist || s.vz < -.13 * s.speed || s.phase !== 'ride') s.hookBlocked = false
    const easy = clamp(-s.steer * s.tack + (1 - s.tension))
    const duration = (this.assist ? .34 : .43) - .12 * easy
    const target = s.hookBlocked ? (s.unhooked ? .16 : .84) : Number(s.unhooked)
    this.transfer = approach(this.transfer, target, dt / duration)
    s.hookBlend = smooth(this.transfer)
  }

  sheet(s: RideState, input: RideInput, dt: number) {
    // The strap changes the baseline angle of attack. Only reach it
    // on a settled hooked run. Once out, even fully extended arms leave
    // the bar against the loop and the last trim setting in effect.
    if (s.phase === 'ride' && !s.unhooked && s.hookBlend === 0 && !input.edge) {
      s.trim = approach(s.trim, this.options.trim ?? 0, dt * 3.2)
    }
    const command = clamp(input.sheet ?? 0, -1, 1) * (1 - s.hookBlend)
    this.barAxis = damp(this.barAxis, command, 20, dt)
    const neutral = s.phase === 'air' ? .76 : .56 + .23 * smooth((s.charge - .64) / .36)
    const bar = neutral + this.barAxis * (this.barAxis > 0 ? 1 - neutral : neutral)
    // Unhooked the bar rests on the chicken loop. Pulling at the hips
    // moves the rider relative to the kite, not the bar along the throw.
    s.sheet = damp(s.sheet, (bar + (1 - bar) * s.hookBlend) * (1 - .85 * s.barLost), 21, dt)
    const pinned = !s.unhooked && this.barAxis > .55 && s.phase === 'ride'
    const rate = 1 + .52 * s.trim
    this.oversheet = clamp(this.oversheet + (pinned ? rate : -2.5) * dt)
  }

  /** Briefly follow the kite to unload the hook. A deliberate turn off
   * the wind stores approach speed for the subsequent cut upwind. */
  bearOff(s: RideState, dt: number, loading: boolean) {
    if (!loading) {
      const downhill = clamp(-s.steer * s.tack)
      this.bearing = damp(this.bearing, downhill, downhill > this.bearing ? 8 : 2, dt)
      this.approachSpeed = s.speed
      this.lowAngle = s.kiteAngle
      this.loaded = false
    } else if (!this.loaded) {
      this.approachSpeed = s.speed
      this.lowAngle = s.kiteAngle
      this.loaded = true
    }
    const release = this.swing * (this.assist ? .42 : s.hookBlocked ? .02 : .20)
    const setUp = this.assist && s.unhooked && loading ? .14 * (1 - smooth(s.charge * 2.4)) : 0
    return Math.max(setUp, release)
  }

  drive(s: RideState) {
    const out = Math.max(0, -this.barAxis)
    const gust = smooth((s.wind - 24) / 12)
    return 1 + .055 * this.barAxis + gust * .17 * out - .36 * out ** 2 - .26 * this.stalled
  }

  /** With the hook out, wind pressure on the whole canopy can drag
   * the arms straight. Average the supported load across gusts. Slack,
   * following the pull, or giving the load to the harness restores grip. */
  private support(s: RideState, dt: number) {
    const follow = smooth((-s.vz / Math.max(2, s.speed) - .11) / .32)
    const pressure = s.hookBlend * s.tension * s.wind ** 2 * this.options.kiteSize * (1 + .095 * s.trim) ** 2 / (32 ** 2 * 9) * (1 - .64 * follow)
    const effort = clamp((pressure - .27) / .57)
    const unload = Math.max(1 - s.hookBlend, follow, s.slack, smooth((.55 - s.tension) / .31), s.crash)
    const rate = effort > this.sustained ? .16 : .32 + 3 * unload
    this.sustained = damp(this.sustained, effort, rate, dt)
    s.armLoad = smooth((this.sustained - .36) / .56) * s.hookBlend
  }

  water(s: RideState, dt: number, stall: number, cruise: number) {
    const up = s.steer * s.tack
    const release = Math.max(s.hookBlocked ? 0 : this.swing, smooth((-up - .08) / .88))
    const pressure = .53 + .26 * s.edge + .25 * s.charge - .23 * stall + .09 * s.trim
    const tension = pressure * (1 - .7 * release) * (1 + .17 * this.barAxis - .39 * Math.min(0, this.barAxis) ** 2)
    s.tension = damp(s.tension, clamp(tension), release > .2 ? 18 : 12, dt)
    s.slack = damp(s.slack, release * (1 - s.tension), 17, dt)
    this.support(s, dt)
    this.lowAngle = Math.min(this.lowAngle, s.kiteAngle)
    // A flat board, a hook still being changed, or exhausted speed cannot
    // store the same energy as a fast edge. Charge alone is not line load.
    const speed = smooth((Math.max(this.approachSpeed, s.speed) / cruise - .35) / .53)
    const edge = smooth((s.edge - .25) / .62)
    const anchor = s.unhooked ? smooth(s.hookBlend) : 1 - smooth(s.hookBlend)
    const trim = 1 - .34 * this.stalled - .46 * Math.min(0, this.barAxis) ** 2
    const loading = (.68 + .32 * edge) * (.66 + .34 * speed) * (.42 + .58 * s.tension)
    s.load = clamp(s.charge * loading * anchor * trim * (1 - .24 * s.armLoad))
    s.barPull = this.swing
    const reach = (.67 - .43 * s.sheet) * (1 - s.hookBlend) + clamp(.50 + .42 * s.tension + .25 * s.armLoad) * s.hookBlend
    s.barReach = damp(s.barReach, reach * (1 - this.swing) ** 2, 28, dt)
    s.passWindow = 0
    s.passQueued = s.passMissed = false
  }

  get bearingSpeed() { return this.bearing }
  send(s: RideState) {
    const travel = smooth((s.kiteAngle - this.lowAngle) / 30)
    const overhead = smooth((s.kiteAngle - 44) / 39)
    return overhead * (.26 + .74 * travel)
  }

  launch(s: RideState) {
    this.loose = this.lastPull = this.downTurn = this.overhead = 0
    this.loadedDive = false
    this.lastAngle = s.kiteAngle
    this.coast = s.vx
    this.bearing = 0
    this.loaded = false
    s.passMissed = s.passQueued = false
    s.passWindow = 0
  }

  air(s: RideState, dt: number, pull: number) {
    const slew = (s.kiteAngle - this.lastAngle) / dt
    this.lastAngle = s.kiteAngle
    const pressure = clamp(pull / 11)
    if (!s.unhooked) {
      // A late front-hand dive puts the harness back under useful load.
      const near = s.vy < 0 ? smooth((10 - s.y) / 7) : 0
      const dive = near * clamp(-slew / 32) * smooth((s.kiteAngle - 25) / 24)
      this.downTurn = Math.max(dive, this.downTurn * Math.exp(-dt * .94))
      // Without a redirect the rider swings under the kite. As it loses
      // forward drive there is less support and less board speed to ride out.
      this.overhead = near * smooth((s.kiteAngle - 72) / 14) * (1 - this.downTurn) * (1 - pressure)
      const support = .73 + .13 * s.ky + .25 * pressure + .13 * this.downTurn + .07 * s.trim
      s.tension = damp(s.tension, clamp(support * (.40 + .78 * s.sheet) * (1 - .43 * this.overhead)), 14, dt)
      s.slack = damp(s.slack, .18 * (1 - s.tension), 10, dt)
      s.barReach = damp(s.barReach, .67 - .43 * s.sheet, 18, dt)
      s.barPull = 0
      return
    }

    if (s.barLost) {
      s.tension = damp(s.tension,.18,12,dt)
      s.slack = damp(s.slack,.7,10,dt)
      return
    }

    // The free kite carries across at the rider's release speed and
    // drifts downwind. Closing along the actual line builds loose line.
    // Descent, pulling the kite through the power zone and an overhead
    // kite all take it out again. Pressure drops after a loop's yank
    // give a short second chance to get the bar in.
    const wind = s.wind * .514444
    const drift = .24 * wind
    const closure = (s.vx - this.coast) * s.kx + (s.vz + drift) * s.kz + s.vy * s.ky
    const moving = clamp((Math.abs(slew) - 32) / 72)
    const high = smooth((s.ky - .72) / .2)
    const release = clamp(this.lastPull - pressure) * clamp(-s.vz / Math.max(1, wind * .45))
    this.loadedDive = pressure > .27 || (pressure > 0 && pressure >= this.lastPull)
    this.lastPull = pressure
    // Rear-line pressure from full power leaves less margin for a
    // transfer. Shortening the front lines costs approach speed and lift.
    const free = clamp(s.load * (1 - high) * (1 - .15 * s.trim))
    const pay = Math.max(0, closure) * free * (1 - pressure)
    const take = Math.max(0, -closure) + 2.8 * pressure + 2.2 * high + .62 * moving + .61 * this.loose
    this.loose = clamp(this.loose + (pay - take) * dt + 1.16 * release * free, 0, .77 * free)
    // The hips drop as the legs return underneath the rider. This uses
    // the last part of the loose line even on a fast downwind catch.
    const extend = s.vy < 0 ? smooth(s.y / 1.95) : 1
    const ease = smooth(this.loose / .62) * smooth(s.airTime / .26) * extend
    const slack = ease * free * (1 - pressure) * (1 - .3 * moving)
    s.slack = damp(s.slack, slack, 20, dt)
    s.tension = damp(s.tension, clamp(.63 + .25 * s.load + .22 * pressure + .08 * high + .07 * s.trim - .78 * s.slack), 21, dt)
    this.support(s, dt)
  }

  /** Positive while a low-load transfer is physically available. */
  window(s: RideState, remaining: number) {
    if (this.loadedDive) return 0
    const time = smooth((remaining - (s.passes ? .39 : .54)) / .2)
    const light = smooth((s.slack - (this.assist ? .23 : .36)) / .5) * smooth((.63 - s.tension) / .34)
    return time * light * smooth((s.load - .42) / .36)
  }

  arms(s: RideState, dt: number, sheet: number) {
    const through = s.passProgress > 0 && s.passProgress < .78
    // Once unhooked, the same action draws the hips to the bar. A
    // pre-pull shortens the reach on a later F, but never commands one.
    const manual = clamp(sheet, -1, 1)
    const pulling = through || (s.passQueued && manual >= 0)
    const target = pulling ? 1 : s.passQueued ? 1 + manual : Math.max(0, manual)
    const rate = s.barPull < target ? 4.8 + 4 * s.slack + 1.8 * Math.max(0, manual) : 6.5
    s.barPull = approach(s.barPull, target, dt * rate)
    const leverage = through ? 1 : 1 - .60 * smooth((s.tension - .29) / .59) - .18 * s.armLoad
    const open = clamp(.64 + .41 * s.tension + .34 * s.raley)
    const out = through ? 0 : Math.max(0, -manual)
    s.barReach = damp(s.barReach, out + (1 - out) * open * (1 - s.barPull * leverage), 24, dt)
  }

  reset(s: RideState, dt: number) {
    this.change(s, dt)
    this.sheet(s, {}, dt)
    this.oversheet = this.bearing = 0
    this.loaded = false
    s.load = s.passWindow = 0
    s.slack = damp(s.slack, s.crash * .75, 12, dt)
    this.support(s, dt)
    s.barPull = approach(s.barPull, 0, 6 * dt)
    s.barReach = damp(s.barReach, s.unhooked ? .78 : .43, 10, dt)
    s.passQueued = s.passMissed = false
  }
}
