import { flyKite, KiteLoop } from './sim/kite'
import { judge, trickName } from './sim/judging'
import type { Spot } from './catalog'
import { kicker } from './ocean/swell'

export interface RideOptions {
  spot?: Spot
  wind: number
  gust: number
  assist: boolean
  kiteSize: number
}

/** Held buttons. All axes are -1..1, with neutral defaults. */
export interface RideInput {
  steer?: number  // left / right
  kite?: number   // dive / raise
  edge?: boolean
  loop?: boolean
  roll?: number   // back / front
  grab?: boolean
  boardOff?: boolean
  unhook?: boolean
  pass?: boolean
  tack?: boolean
}

export interface TrickStats {
  unhooked: boolean
  loops: number  // includes megaloops, excludes heliloops
  megaloops: number
  helis: number
  backRolls: number
  frontRolls: number
  boogies: number       // front rolls inverted through the bottom of a megaloop
  lateBackRolls: number // back rolls initiated after a powered loop catches
  passes: number
  passRoll: -1 | 0 | 1 // rotation entering the first pass (back, none, front)
  grabbed: boolean
  boardRemoved: boolean
}

/** All fields are primitives so a replay frame is just a shallow copy. */
export interface RideState extends TrickStats {
  time: number
  phase: 'ride' | 'turn' | 'air' | 'crash'
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  speed: number  // horizontal, m/s
  wind: number   // knots
  heading: number // radians, board travels along (cos, 0, -sin)
  tack: 1 | -1
  kx: number
  ky: number
  kz: number
  kiteAngle: number // elevation, degrees
  kiteBank: number  // radians
  tension: number
  steer: number
  edge: number
  charge: number
  stalling: boolean
  kicker: number
  tuck: number
  raley: number
  grab: number
  boardOff: number
  passProgress: number
  passYaw: number   // radians
  roll: number      // radians
  compression: number
  crash: number
  loopProgress: number
  airTime: number
  peak: number
  trick: string
  combo: number
}

export type Landing = TrickStats & ({ type: 'land' } | { type: 'crash' }) & {
  name: string
  points: number
  peak: number
  airTime: number
  speed: number
  impact: number  // vertical speed at contact, m/s
  quality: 'perfect' | 'clean' | 'sketchy' | 'crash'
  reason: string
  combo: number
}

export type RideEvent = Landing | {
  type: 'jump' | 'loop' | 'catch' | 'pass' | 'roll' | 'grab' | 'boardOff' | 'unhook' | 'tack' | 'recover'
  name: string
}

const TAU = Math.PI * 2
const GRAVITY = 9.81
const TURN_TIME = 1.3
const RECOVERY_TIME = 1.6

function clamp(x: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, x))
}

function smooth(x: number): number {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}

function damp(from: number, to: number, rate: number, dt: number): number {
  return to + (from - to) * Math.exp(-rate * dt)
}

function approach(x: number, target: number, step: number): number {
  return x + clamp(target - x, -step, step)
}

function baseHeading(tack: number): number {
  return tack < 0 ? Math.PI : 0
}

const emptyTrick = {
  peak: 0, airTime: 0, trick: '', loops: 0, megaloops: 0, helis: 0,
  backRolls: 0, frontRolls: 0, boogies: 0, lateBackRolls: 0,
  passes: 0, passRoll: 0 as const, grabbed: false, boardRemoved: false,
}

interface Rotation {
  direction: number
  elapsed: number
  duration: number
  late: boolean
  invert: boolean
  invertedTime: number
  megaloop: number
}

interface Flight {
  launch: number
  ascentTime: number
  styleTime: number
  loop?: KiteLoop
  loopQueued: boolean
  catchLift: number
  rotation?: Rotation
  lateUntil: number
  pendingBoogie: boolean
  passQueued: boolean
  lastRoll: TrickStats['passRoll']
}

/** Deterministic, fixed-step simulation. Distances are metres, wind blows towards -Z. */
export class Simulation {
  readonly state: RideState
  readonly events: RideEvent[] = []
  readonly options: RideOptions

  private previous: RideInput = {}
  private loadTime = 0
  private lastLowKite = 0
  private transitionTime = 0
  private startSpeed = 0
  private startTack: 1 | -1 = 1
  private startYaw = 0
  private lastTricks: string[] = []
  private flight!: Flight

  constructor(options: RideOptions) {
    this.options = options
    const speed = this.cruiseSpeed(options.wind)
    this.state = {
      phase: 'ride', time: 0, x: 0, y: 0, z: 0, vx: speed, vy: 0, vz: 0,
      speed, wind: options.wind, heading: 0, tack: 1,
      kx: 0, ky: 0, kz: 0, kiteAngle: 0, kiteBank: 0,
      tension: 0.65, steer: 0, edge: 0.37, charge: 0, stalling: false, kicker: 0, tuck: 0, raley: 0,
      grab: 0, boardOff: 0, passProgress: 0, passYaw: 0, roll: 0,
      compression: 0, crash: 0, loopProgress: 0, unhooked: false, combo: 1,
      ...emptyTrick,
    }
    flyKite(this.state, 45, 1)
  }

  step(dt: number, input: RideInput): void {
    this.events.length = 0
    if (dt <= 0) return
    const s = this.state
    const { wind, gust } = this.options
    const { vx, vz } = s
    s.time += dt
    const breeze = 0.52 * Math.sin(0.43 * s.time) + 0.32 * Math.sin(1.17 * s.time)
      + 0.16 * Math.sin(2.67 * s.time)
    s.wind = Math.max(1, wind + gust * breeze)
    s.steer = damp(s.steer, clamp(input.steer ?? 0, -1, 1), 8.5, dt)
    s.compression = approach(s.compression, 0, dt * 2.6)

    switch (s.phase) {
      case 'ride': this.ride(dt, input); break
      case 'turn': this.turn(dt); break
      case 'air': this.air(dt, input); break
      case 'crash': this.recover(dt); break
    }

    s.x += (vx + s.vx) * dt * 0.5
    s.z += (vz + s.vz) * dt * 0.5
    this.previous = { ...input }
  }

  private cruiseSpeed(wind: number): number {
    return clamp(2.25 + 0.415 * wind * Math.sqrt(this.options.kiteSize / 9), 5, 18)
  }

  /** A forced control reset (pause, replay, focus loss) is not a board pop. */
  cancelCharge() {
    if (this.state.phase !== 'ride') return
    this.loadTime = 0
    this.state.charge = this.state.kicker = 0
    this.state.stalling = false
  }

  private steerKite(dt: number, input: RideInput, target: number): void {
    const s = this.state
    const speed = Math.sqrt(9 / this.options.kiteSize)
    let angle = s.kiteAngle
    if (input.kite) angle += clamp(input.kite, -1, 1) * 102 * dt * speed
    else if (this.options.assist) angle = damp(angle, target, 9 * speed, dt)
    flyKite(s, clamp(angle, 16, 88), s.tack)
  }

  private ride(dt: number, input: RideInput): void {
    const s = this.state
    if (input.unhook && !this.previous.unhook) {
      s.unhooked = !s.unhooked
      this.events.push({ type: 'unhook', name: s.unhooked ? 'Unhooked' : 'Hooked in' })
    }
    if (input.tack && !this.previous.tack) {
      this.transitionTime = 0
      this.startSpeed = s.speed
      this.startYaw = s.heading - baseHeading(s.tack)
      this.startTack = s.tack
      this.loadTime = s.charge = 0
      s.kicker = 0
      s.stalling = false
      s.phase = 'turn'
      this.events.push({ type: 'tack', name: 'Transition' })
      this.turn(dt)
      return
    }
    if (this.loadTime > 0 && !input.edge) {
      this.launch()
      this.air(dt, input)
      return
    }

    // Keep the rail loaded briefly. A long hold bleeds speed and line pressure.
    if (input.edge) this.loadTime += dt
    const build = this.loadTime / (s.unhooked ? 0.48 : 0.74)
    const stall = smooth((this.loadTime - 1.65) / 2)
    s.stalling = stall > 0.01
    s.charge = clamp(build) * (1 - 0.6 * stall)
    const send = smooth((this.loadTime - 0.15) / 0.48)
    this.steerKite(dt, input, s.unhooked ? 39 : 45 + 43 * send)
    if (s.kiteAngle < 58) this.lastLowKite = s.time

    const upwind = s.steer * s.tack
    const carve = -s.steer * (upwind > 0 ? 0.58 : 0.88) - s.tack * 0.23 * s.charge
    s.heading = damp(s.heading, baseHeading(s.tack) + carve, 6.6, dt)
    s.edge = damp(s.edge, clamp(0.37 + 0.30 * upwind + 0.59 * s.charge), 11, dt)
    s.tension = clamp(0.54 + 0.24 * s.edge + 0.26 * s.charge - 0.22 * stall)

    const offReach = Math.abs(s.kiteAngle - 38) / 50
    const drive = 1 - 0.23 * upwind - 0.11 * upwind ** 2 - 0.13 * offReach
    const target = this.cruiseSpeed(s.wind) * drive * (1 - 0.11 * s.charge - 0.35 * stall)
    s.speed = damp(s.speed, target, 1.05, dt)
    s.vx = Math.cos(s.heading) * s.speed
    s.vz = -Math.sin(s.heading) * s.speed
    // Show the approaching lip soon enough to let the player time the pop.
    const lookAhead = 0.16
    s.kicker = this.options.spot && !s.unhooked && input.edge
      ? kicker(this.options.spot, s.x + s.vx * lookAhead, s.z + s.vz * lookAhead, s.time + lookAhead, s.vx, s.vz)
      : 0
  }

  private turn(dt: number): void {
    const s = this.state
    this.transitionTime += dt
    const progress = smooth(this.transitionTime / TURN_TIME)
    const sweep = Math.cos(Math.PI * progress)
    s.tack = progress < 0.5 ? this.startTack : this.startTack === 1 ? -1 : 1
    const yaw = this.startYaw * (1 - progress) + this.startTack * 0.2 * Math.sin(TAU * progress)
    s.heading = baseHeading(s.tack) + yaw
    const speed = this.startSpeed * (1 - 0.25 * progress)
    s.vx = this.startTack * Math.cos(yaw) * speed * sweep
    s.vz = -this.startTack * Math.sin(yaw) * speed * sweep - speed * 0.2 * (1 - sweep ** 2)
    s.speed = Math.hypot(s.vx, s.vz)
    s.edge = 0.12 + 0.32 * Math.abs(sweep)
    s.tension = 0.48 + 0.2 * Math.abs(sweep)
    const high = s.unhooked ? 62 : 85
    flyKite(s, damp(s.kiteAngle, high - (high - 45) * Math.abs(sweep), 13, dt), this.startTack * sweep)
    if (progress === 1) s.phase = 'ride'
  }

  private launch(): void {
    const s = this.state
    const upwind = s.steer * s.tack
    const reach = 1 - 0.38 * Math.max(0, -upwind)
    const poweredWind = s.wind * Math.sqrt(this.options.kiteSize / 9)
    const momentum = clamp((s.speed + 3) / 15, 0.4, 1.35)
    const overpowered = smooth((poweredWind - 37) / 12)
    const energy = clamp(poweredWind / 27 * momentum * reach, 0.20, 2.15)
    const send = s.unhooked ? 1 - smooth((s.kiteAngle - 48) / 35) : smooth((s.kiteAngle - 44) / 39)
    const load = (0.23 + 0.77 * s.charge) ** 1.3
    const boost = this.options.assist ? 0.48 + 0.52 * send : 0.14 + 0.86 * send

    // A brief upwind carve keeps approach speed. An early send, or a kite too
    // big for a gust, unloads the rail before the board can release cleanly.
    const timing = 1 - smooth(Math.abs(this.loadTime - 0.82) / 0.44)
    const snap = Math.max(0, upwind) * timing * smooth((s.edge - 0.65) / 0.35)
    const lateSend = clamp(this.previous.kite ?? 0) * (1 - smooth((s.time - this.lastLowKite - 0.34) / 0.40))
    const transfer = (1 + 0.19 * snap + 0.10 * lateSend * send) * (1 - (0.48 - 0.2 * snap) * overpowered)
    s.kicker = this.options.spot && !s.unhooked
      ? load * kicker(this.options.spot, s.x, s.z, s.time, s.vx, s.vz)
      : 0
    const height = s.unhooked
      ? 0.62 + 1.8 * Math.min(1.5, 0.24 + 0.76 * energy) * load * (1.28 - 0.28 * send)
      : 0.84 + 13.45 * energy * load * boost * transfer * (1 + 0.16 * s.kicker)

    // Convert stored edge/line energy to a launch impulse. The rest of the arc
    // evolves under gravity, kite lift and drag, including player redirects.
    s.vy = Math.sqrt(2 * height * (s.unhooked ? 8.9 : 4.9))
    s.vx *= s.unhooked ? 0.99 : 0.86
    s.vz *= 0.35
    this.flight = {
      launch: s.charge * (0.52 + 0.48 * send) * reach,
      ascentTime: 2 * height / s.vy,
      styleTime: 0, loopQueued: false, catchLift: 0, passQueued: false,
      lateUntil: 0, pendingBoogie: false, lastRoll: 0,
    }
    this.loadTime = 0
    Object.assign(s, emptyTrick)
    s.phase = 'air'
    s.stalling = false
    s.charge = 0
    s.trick = trickName(s)
    this.events.push({ type: 'jump', name: s.trick })
  }

  private air(dt: number, input: RideInput): void {
    const s = this.state
    const justLaunched = s.airTime === 0
    s.airTime += dt
    s.edge = damp(s.edge, 0, 9, dt)
    const pull = this.flyLoop(dt, input, justLaunched)
    this.rotate(dt, input, justLaunched)
    this.passBar(dt, input, justLaunched)
    this.style(dt, input)

    const down = Math.max(0, -s.vy)
    const overhead = Math.max(0, s.ky)
    const landing = smooth((6 - s.y) / 5)
    const lift = s.unhooked ? 1.35 * overhead : 4.91 * s.ky
    const drag = s.unhooked ? 0 : 0.046 * down ** 2 * overhead
    const brake = s.unhooked ? 0 : overhead ** 2 * Math.max(0, down - 4) * (2.8 * landing + this.flight.catchLift)
    const acceleration = lift + drag + brake - GRAVITY
    s.y += (s.vy + 0.5 * acceleration * dt) * dt
    s.vy += acceleration * dt
    s.peak = Math.max(s.peak, s.y)

    // Horizontal motion carries the board under the kite. Loops add a pronounced
    // downwind yank. Aligning the board to this new track makes the landing.
    const windSpeed = s.wind * 0.514444
    s.vx = damp(s.vx, s.tack * 0.37 * windSpeed + 4 * s.kx, 0.25, dt)
    s.vz = damp(s.vz, -windSpeed * 0.68, s.unhooked ? 0.52 : 0.27, dt) - pull * dt
    s.speed = Math.hypot(s.vx, s.vz)
    const track = s.tack * Math.atan2(-s.vz, Math.abs(s.vx))
    const target = this.options.assist ? track - 0.70 * s.steer : track * 0.57 - 1.14 * s.steer
    s.heading = damp(s.heading, baseHeading(s.tack) + target, 5.2, dt)
    if (s.y <= 0 && s.vy < 0) this.touchdown(track)
  }

  private flyLoop(dt: number, input: RideInput, justLaunched: boolean): number {
    const s = this.state
    const f = this.flight
    f.catchLift = approach(f.catchLift, 0, dt * 1.8)
    if (input.loop && (!this.previous.loop || justLaunched)) f.loopQueued = true
    if (f.loopQueued && !f.loop) {
      f.lateUntil = 0
      f.loop = new KiteLoop(s, this.options.kiteSize)
      f.loopQueued = false
      this.events.push({ type: 'loop', name: f.loop.kind })
      s.trick = f.loop.kind
    }
    if (!f.loop) {
      const redirect = s.vy < 0 ? smooth((8 - s.y) / 7) : 0
      this.steerKite(dt, input, s.unhooked ? 40 : 86 - 28 * redirect)
      return 0
    }
    const pull = f.loop.update(s, dt)
    if (s.loopProgress === 1) {
      if (f.loop.kind === 'Heliloop') s.helis++
      else {
        s.loops++
        f.lateUntil = s.airTime + 1.15
      }
      if (f.loop.kind === 'Megaloop') {
        s.megaloops++
        if (f.pendingBoogie) s.boogies++
        f.pendingBoogie = false
      }
      f.catchLift = f.loop.kind === 'Heliloop' ? 2.6 : 1.2
      f.loop = undefined
      s.loopProgress = 0
      this.completed('catch')
    }
    return pull
  }

  private rotate(dt: number, input: RideInput, justLaunched: boolean): void {
    const s = this.state
    const f = this.flight
    const direction = Math.sign(input.roll ?? 0)
    const fresh = justLaunched || direction !== Math.sign(this.previous.roll ?? 0)
    const duration = s.unhooked ? 0.67 : 1.08
    const timeLeft = (s.vy + Math.sqrt(s.vy ** 2 + 9.8 * s.y)) / 4.9
    const repeat = !s.unhooked && (!this.options.assist || timeLeft > duration + 0.2)
    if (direction && !f.rotation && !s.passProgress && (fresh || repeat)) {
      const late = !s.unhooked && fresh && direction < 0 && s.airTime <= f.lateUntil
      const invert = !s.unhooked && direction > 0 && f.loop?.kind === 'Megaloop'
      f.rotation = { direction, elapsed: 0, duration, late, invert, invertedTime: 0, megaloop: 0 }
      f.lastRoll = direction < 0 ? -1 : 1
      f.lateUntil = 0
    }
    const turn = f.rotation
    if (!turn) return
    turn.elapsed += dt
    const fraction = clamp(turn.elapsed / turn.duration)
    // A late back snaps through the first half and opens slowly. On a boogie
    // the rider folds early, holding the board overhead through the pull.
    let phase = fraction
    if (turn.late) phase += 0.56 * fraction * (1 - fraction)
    if (turn.invert) phase += 0.12 * Math.sin(TAU * fraction)
    s.roll = TAU * (s.frontRolls - s.backRolls + turn.direction * smooth(phase))
    if (turn.invert && f.loop?.kind === 'Megaloop' && s.kiteAngle < 5 && Math.cos(s.roll) < -0.7) {
      turn.invertedTime += dt
      if (turn.invertedTime >= 0.09) turn.megaloop = s.megaloops + 1
    }
    if (fraction >= 1) {
      if (turn.direction > 0) s.frontRolls++
      else s.backRolls++
      if (turn.late) s.lateBackRolls++
      // Either the body or the canopy can finish first. Both must be around
      // before a boogie is credited and the combination appears in the HUD.
      if (turn.megaloop) {
        if (turn.megaloop <= s.megaloops) s.boogies++
        else f.pendingBoogie = true
      }
      f.rotation = undefined
      this.completed('roll')
    }
  }

  private passBar(dt: number, input: RideInput, justLaunched: boolean): void {
    const s = this.state
    if (!s.unhooked) return
    const f = this.flight
    const transfers = s.passes + Number(s.passProgress > 0)
    if (input.pass && (!this.previous.pass || justLaunched) && transfers < 2) f.passQueued = true
    const turnReady = !f.rotation || f.rotation.elapsed > 0.49 * f.rotation.duration
    const slack = s.airTime > 0.38 * f.ascentTime && s.kiteAngle < 62 && !f.loop
    if (f.passQueued && slack && turnReady && !s.passProgress) {
      // Classify when the transfer actually starts. A buffered pass can enter
      // a roll, but an extra rotation after the pass is a separate move.
      if (!s.passes) s.passRoll = f.lastRoll
      f.passQueued = false
      s.passProgress = 0.001
    }
    if (!s.passProgress) return
    const duration = s.passes ? 0.43 : 0.56
    s.passProgress = Math.min(1, s.passProgress + dt / duration)
    s.passYaw = s.tack * TAU * (s.passes + smooth(s.passProgress))
    if (s.passProgress === 1) {
      s.passProgress = 0
      s.passes++
      this.completed('pass')
    }
  }

  private style(dt: number, input: RideInput): void {
    const s = this.state
    const wantBoard = !s.unhooked && input.boardOff
    const releaseGrab = this.options.assist && s.vy < 0 && s.y < 1.9
    const wantGrab = input.grab && !wantBoard && !s.passProgress && !releaseGrab
    s.boardOff = approach(s.boardOff, wantBoard ? 1 : 0, dt * (wantBoard ? 2.1 : 3.1))
    s.grab = approach(s.grab, wantGrab ? 1 : 0, dt * 5.5)
    if (s.grab === 1 && !s.grabbed) {
      s.grabbed = true
      this.completed('grab')
    }
    if (s.boardOff === 1 && !s.boardRemoved) {
      s.boardRemoved = true
      this.completed('boardOff')
    }
    if (s.grab === 1 || s.boardOff === 1) this.flight.styleTime += dt
    const extend = smooth(s.airTime / 0.23) * smooth(s.y / (s.unhooked ? 1.05 : 3.6))
    const pressure = Math.sin(Math.PI * s.loopProgress) ** 2
    const slack = smooth(s.airTime / 0.22) * smooth(s.y / 0.8) * smooth((68 - s.kiteAngle) / 20)
    const pullIn = smooth(s.passProgress * 2 + s.passes)
    const backRoll = this.flight.rotation?.direction === -1 || s.backRolls > 0
    s.raley = s.unhooked ? extend * (1 - pullIn) * (backRoll ? 0.24 : 1) : 0
    s.tension = s.unhooked ? 0.83 - 0.59 * slack : 0.84 + 0.16 * pressure
    const inversion = 0.5 - 0.5 * Math.cos(s.roll)
    s.tuck = extend * (0.48 + 0.34 * inversion + 0.18 * pressure)
  }

  private completed(type: 'catch' | 'roll' | 'pass' | 'grab' | 'boardOff'): void {
    this.state.trick = trickName(this.state)
    this.events.push({ type, name: this.state.trick })
  }

  private landingError(alignment: number): string {
    const s = this.state
    const f = this.flight
    if (s.boardOff > 0.20) return 'Board still off'
    if (s.grab > 0.45) return 'Held the grab too long'
    if (s.passProgress || f.passQueued) return 'Missed the handle pass'
    if (f.rotation && f.rotation.elapsed < 0.88 * f.rotation.duration) return 'Under-rotated'
    if (f.loop && s.loopProgress < 0.88) return 'Kite missed the catch'
    if (alignment > 0.87) return 'Caught an edge'
    if (s.vy < -10.8) return 'Hard impact'
    return ''
  }

  private touchdown(track: number): void {
    const s = this.state
    const alignment = Math.abs(s.heading - baseHeading(s.tack) - track)
    const result = judge(s, {
      error: this.landingError(alignment), launch: this.flight.launch,
      alignment, styleTime: this.flight.styleTime, lastTricks: this.lastTricks,
    })
    this.events.push(result)
    s.trick = result.name
    s.y = s.vy = s.tuck = s.raley = s.loopProgress = 0
    s.compression = clamp(result.impact / 7)
    if (result.type === 'crash') {
      this.transitionTime = 0
      s.phase = 'crash'
      s.combo = 1
      // Preserve the interrupted pose through impact without unwinding extra turns.
      s.roll = Math.atan2(Math.sin(s.roll), Math.cos(s.roll))
      s.passYaw = Math.atan2(Math.sin(s.passYaw), Math.cos(s.passYaw))
      return
    }
    s.roll = s.grab = s.boardOff = s.passProgress = s.passYaw = 0
    this.lastTricks.unshift(result.name)
    this.lastTricks.length = Math.min(this.lastTricks.length, 3)
    const sketchy = result.quality === 'sketchy'
    // A quick hop is useful for a gate but doesn't build a heat multiplier.
    s.combo = sketchy ? 1 : this.flight.launch < 0.58 ? s.combo : Math.min(3, s.combo + 0.25)
    s.phase = 'ride'
    s.speed *= sketchy ? 0.58 : 0.95
    s.vx = Math.cos(s.heading) * s.speed
    s.vz = -Math.sin(s.heading) * s.speed
  }

  private recover(dt: number): void {
    const s = this.state
    this.transitionTime += dt
    const left = RECOVERY_TIME - this.transitionTime
    s.crash = smooth(this.transitionTime / 0.17) * smooth(left / 0.55)
    s.roll = approach(s.roll, 0, dt * 8)
    s.passYaw = approach(s.passYaw, 0, dt * 8)
    s.passProgress = approach(s.passProgress, 0, dt * 5)
    s.boardOff = approach(s.boardOff, 0, dt * 1.5)
    s.grab = approach(s.grab, 0, dt * 4)
    s.heading = damp(s.heading, baseHeading(s.tack), 4.2, dt)
    s.edge = 0.18 * (1 - s.crash)
    s.tension = 0.2 + 0.4 * (1 - s.crash)
    const restart = 0.75 * this.cruiseSpeed(s.wind) * smooth(1 - left)
    s.speed = damp(s.speed, restart, 5, dt)
    s.vx = Math.cos(s.heading) * s.speed
    s.vz = -Math.sin(s.heading) * s.speed
    flyKite(s, damp(s.kiteAngle, 45 + 27 * s.crash, 5, dt), s.tack)
    if (left <= 0) {
      s.phase = 'ride'
      this.events.push({ type: 'recover', name: 'Back riding' })
    }
  }
}
