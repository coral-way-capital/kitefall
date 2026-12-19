import { flyKite, KiteLoop } from './sim/kite'
import { judge, trickName } from './sim/judging'
import { AirStyle, recordTiming, type BoardKind, type GrabKind } from './sim/style'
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
  spin?: number   // backside / frontside
  grab?: boolean
  boardOff?: boolean
  unhook?: boolean
  pass?: boolean
  tack?: boolean
}

export interface TrickStats {
  unhooked: boolean
  links: number
  loops: number  // includes megaloops, excludes heliloops
  megaloops: number
  contras: number
  sLoops: number
  helis: number
  backRolls: number
  frontRolls: number
  boogies: number       // front rolls inverted through the bottom of a megaloop
  doobies: number      // two inverted fronts through a single power dive
  lateBackRolls: number // back rolls initiated after a powered loop catches
  lateFrontRolls: number
  backSpins: number    // completed 180° turns
  frontSpins: number
  passes: number
  passRoll: -1 | 0 | 1 // rotation entering the first pass (back, none, front)
  passSide: -1 | 1     // frontside / backside rotation about the bar
  slim: boolean
  grabbed: boolean
  grabMask: number
  tweaked: boolean
  boardRemoved: boolean
  boardSpins: number
  boardFlips: number
  oneFooted: boolean
  deadmanHeld: boolean
  supermanHeld: boolean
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
  grabKind: GrabKind
  tweak: number
  boardOff: number
  boardKind: BoardKind
  boardRotation: number
  oneFoot: number
  deadman: number
  superman: number
  spinProgress: number
  spinYaw: number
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

function axis(x = 0): number {
  return x < -0.4 ? -1 : x > 0.4 ? 1 : 0
}

const emptyTrick = {
  peak: 0, airTime: 0, trick: '', loops: 0, megaloops: 0, helis: 0, links: 0,
  contras: 0, sLoops: 0, backRolls: 0, frontRolls: 0, boogies: 0, doobies: 0,
  lateBackRolls: 0, lateFrontRolls: 0, backSpins: 0, frontSpins: 0,
  passes: 0, passRoll: 0 as const, passSide: 1 as const, slim: false,
  grabbed: false, grabMask: 0, tweaked: false, boardRemoved: false,
  boardSpins: 0, boardFlips: 0, oneFooted: false, deadmanHeld: false, supermanHeld: false,
  grabKind: 'tail' as const, boardKind: 'off' as const,
  tweak: 0, boardRotation: 0, oneFoot: 0, deadman: 0, superman: 0, spinProgress: 0,
}

interface Rotation {
  direction: number
  elapsed: number
  duration: number
  late: boolean
  invert: boolean
  invertedTime: number
  megaloop: number
  double: boolean
  firstPhase: number
}

interface Flight {
  launch: number
  ascentTime: number
  style: AirStyle
  loop?: KiteLoop
  loopQueued: boolean
  contraQueued: boolean
  catchLift: number
  rotation?: Rotation
  lateUntil: number
  pendingBoogie: boolean
  pendingDoobie: boolean
  passQueued: boolean
  passModifier: number
  lastRoll: TrickStats['passRoll']
  spinQueued: number
  spinDir: number
  spinStart: number
  spinEntry: number
  spinExit: number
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
  private startSpin = 0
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
      grab: 0, boardOff: 0, passProgress: 0, passYaw: 0, roll: 0, spinYaw: 0,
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
    const modifier = (s.phase === 'air' || (this.loadTime && !input.edge))
      && (input.grab || input.boardOff || input.loop || input.pass)
    s.steer = damp(s.steer, modifier ? 0 : clamp(input.steer ?? 0, -1, 1), 8.5, dt)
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
      this.startSpin = s.spinYaw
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
    s.spinYaw = this.startSpin * (1 - progress)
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
      style: new AirStyle(), loopQueued: false, contraQueued: false, catchLift: 0,
      lateUntil: 0, pendingBoogie: false, pendingDoobie: false,
      passQueued: false, passModifier: 0, lastRoll: 0,
      spinQueued: 0, spinDir: 0, spinStart: s.spinYaw, spinEntry: 0, spinExit: 0,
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
    this.spin(dt, input, justLaunched)
    this.style(dt, input)
    recordTiming(s)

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
    if (input.loop && (!this.previous.loop || justLaunched)) {
      const contra = (input.steer ?? 0) < -0.4
      if (!s.unhooked && contra && f.loop?.reverse(s.loopProgress)) {
        s.trick = 'S-Loop'
      } else {
        f.loopQueued = true
        f.contraQueued = contra
      }
    }
    if (f.loopQueued && !f.loop) {
      f.lateUntil = 0
      f.loop = new KiteLoop(s, this.options.kiteSize, f.contraQueued)
      f.loopQueued = false
      s.trick = f.loop.contra && f.loop.kind !== 'Heliloop' ? 'Contra Loop' : f.loop.kind
      this.events.push({ type: 'loop', name: s.trick })
    }
    if (!f.loop) {
      const redirect = s.vy < 0 ? smooth((8 - s.y) / 7) : 0
      const modifier = input.grab || input.boardOff
      this.steerKite(dt, modifier ? {} : input, s.unhooked ? 40 : 86 - 28 * redirect)
      return 0
    }
    const pull = f.loop.update(s, dt)
    if (s.loopProgress === 1) {
      if (f.loop.kind === 'Heliloop') s.helis++
      else {
        s.loops++
        if (f.loop.reversing) s.sLoops++
        if (f.loop.contra) s.contras++
        f.lateUntil = s.airTime + 1.15
      }
      if (f.loop.kind === 'Megaloop') {
        s.megaloops++
        if (f.pendingBoogie) s.boogies++
        if (f.pendingDoobie) s.doobies++
        f.pendingBoogie = false
        f.pendingDoobie = false
      }
      f.catchLift = f.loop.kind === 'Heliloop' ? 2.6 : f.loop.contra ? 0.76 : 1.2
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
      const late = !s.unhooked && fresh && s.airTime <= f.lateUntil
      const invert = !s.unhooked && direction > 0 && f.loop?.kind === 'Megaloop'
      f.rotation = { direction, elapsed: 0, duration, late, invert, invertedTime: 0, megaloop: 0,
        double: false, firstPhase: 0 }
      f.lastRoll = direction < 0 ? -1 : 1
      f.lateUntil = 0
    }
    const turn = f.rotation
    if (!turn) return
    turn.elapsed += dt
    // Commit to the second inversion by holding front through the first fifth
    // of the dive. A tap or a front begun later still gives a single boogie.
    if (turn.invert && !turn.double && turn.elapsed >= 0.24 && direction > 0 &&
      s.loopProgress > 0 && s.loopProgress < 0.20 && f.loop?.kind === 'Megaloop') {
      turn.double = true
      turn.duration = 1.32
    }
    const fraction = clamp(turn.elapsed / turn.duration)
    // A late back snaps through the first half and opens slowly. On a boogie
    // the rider folds early, holding the board overhead through the pull.
    let phase = fraction
    if (turn.late) phase += 0.56 * fraction * (1 - fraction)
    if (turn.invert) phase += 0.12 * Math.sin(TAU * fraction)
    let turns = smooth(phase)
    if (turn.double) {
      const start = 0.24 / 1.08
      const entry = smooth(start + 0.12 * Math.sin(TAU * start))
      const t = clamp((turn.elapsed - 0.24) / (turn.duration - 0.24))
      turns = entry + (2 - entry) * (t + t * t - t ** 3)
      if (turns < 1 && Math.cos(TAU * turns) < -0.7) turn.firstPhase += dt
    }
    if (s.slim && f.rotation?.direction === 1 && !s.frontRolls) {
      // Keep the first pass centred on the inversion in a Slim Chance.
      const atStart = smooth(turn.firstPhase / 0.67)
      turns = atStart + (0.5 - atStart) * smooth((turn.elapsed - turn.firstPhase) / (0.38 - turn.firstPhase))
        + 0.5 * smooth((turn.elapsed - 0.65) / 0.3)
    }
    s.roll = TAU * (s.frontRolls - s.backRolls + turn.direction * turns)
    if (turn.invert && f.loop?.kind === 'Megaloop' && s.kiteAngle < 5 && Math.cos(s.roll) < -0.7) {
      turn.invertedTime += dt
      if (turn.invertedTime >= 0.09) turn.megaloop = s.megaloops + 1
    }
    if (turn.double && turn.firstPhase > 0.05 && turns > 1 && Math.cos(s.roll) < -0.7 &&
      f.loop?.kind === 'Megaloop' && s.loopProgress < 0.87) turn.megaloop = s.megaloops + 1
    if (fraction >= 1) {
      if (turn.direction > 0) s.frontRolls += turn.double ? 2 : 1
      else s.backRolls++
      if (turn.late && turn.direction < 0) s.lateBackRolls++
      if (turn.late && turn.direction > 0) s.lateFrontRolls++
      // Either the body or the canopy can finish first. Both must be around
      // before a boogie is credited and the combination appears in the HUD.
      if (turn.megaloop) {
        if (turn.double) {
          if (turn.megaloop <= s.megaloops) s.doobies++
          else f.pendingDoobie = true
        } else if (turn.megaloop <= s.megaloops) s.boogies++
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
    if (input.pass && (!this.previous.pass || justLaunched) && transfers < 2) {
      f.passQueued = true
      f.passModifier = axis(input.steer)
    }
    if (f.passQueued && !s.passes && f.passModifier > 0 && !s.slim && !s.frontRolls &&
        f.rotation?.direction === 1 && f.rotation.elapsed < 0.31) {
      s.slim = true
      f.rotation.firstPhase = f.rotation.elapsed
      f.rotation.duration = 0.95
    }
    const turnReady = !f.rotation || f.rotation.elapsed > (s.slim ? 0.36 : 0.49) * f.rotation.duration
    const slack = s.airTime > 0.38 * f.ascentTime && s.kiteAngle < 62 && (!f.loop || s.loopProgress > 0.8)
    if (f.passQueued && slack && turnReady && !s.passProgress && !s.spinProgress && !s.grab) {
      // Classify when the transfer actually starts. A buffered pass can enter
      // a roll, but an extra rotation after the pass is a separate move.
      if (!s.passes) {
        s.passRoll = f.lastRoll
        // S-Mobe naturally passes frontside. Blind Judge and KGB pass backside.
        s.passSide = f.passModifier > 0 || (!f.passModifier && s.passRoll > 0) ? -1 : 1
      }
      f.passQueued = false
      s.passProgress = 0.001
    }
    if (!s.passProgress) return
    const duration = s.passes ? 0.43 : 0.56
    s.passProgress = Math.min(1, s.passProgress + dt / duration)
    s.passYaw = s.tack * s.passSide * TAU * (s.passes + smooth(s.passProgress))
    if (s.passProgress === 1) {
      s.passProgress = 0
      s.passes++
      this.completed('pass')
    }
  }

  /** Each tap is one half turn, with held inputs continuing the spin. The
   * resulting stance is carried into the next reach independently of tack. */
  private spin(dt: number, input: RideInput, justLaunched: boolean): void {
    const s = this.state
    const f = this.flight
    const direction = axis(input.spin)
    if (s.backSpins + s.frontSpins >= (s.unhooked ? 1 : 6)) {
      f.spinQueued = 0
      return
    }
    if (direction && (justLaunched || axis(this.previous.spin) !== direction)) f.spinQueued = direction
    if (!s.spinProgress && (f.passQueued || s.passProgress)) return
    const duration = s.unhooked ? 0.35 : 0.48
    const timeLeft = (s.vy + Math.sqrt(s.vy ** 2 + 9.8 * s.y)) / 4.9
    if (!s.spinProgress) {
      const repeat = !this.options.assist || timeLeft > duration + 0.12
      const next = f.spinQueued || (repeat ? direction : 0)
      f.spinEntry = next === f.spinDir ? f.spinExit : 0
      f.spinDir = next
      if (!f.spinDir) return
      f.spinQueued = 0
      f.spinStart = s.spinYaw
    }
    s.spinProgress = clamp(s.spinProgress + dt / duration)
    // Match angular speed at each half-turn boundary while the stick is held.
    // Isolated taps ease to rest, so a landing at 180° still feels deliberate.
    const continuous = direction === f.spinDir && !s.unhooked && s.frontSpins + s.backSpins < 5
    f.spinExit = approach(f.spinExit, continuous ? 1 : 0, dt * 8)
    const p = s.spinProgress
    const angle = smooth(p) + p * (1 - p) * ((1 - p) * f.spinEntry - p * f.spinExit)
    s.spinYaw = f.spinStart - s.tack * Math.PI * f.spinDir * angle
    if (s.spinProgress === 1) {
      if (f.spinDir > 0) s.frontSpins++
      else s.backSpins++
      s.spinProgress = 0
      this.completed('roll')
    }
  }

  private style(dt: number, input: RideInput): void {
    const s = this.state
    const styleInput = this.flight.passQueued && input.grab ? { ...input, grab: false } : input
    const event = this.flight.style.update(s, dt, styleInput, this.options.assist)
    if (event) this.completed(event)
    const extend = smooth(s.airTime / 0.23) * smooth(s.y / (s.unhooked ? 1.05 : 3.6))
    const pressure = Math.sin(Math.PI * s.loopProgress) ** 2
    const slack = smooth(s.airTime / 0.22) * smooth(s.y / 0.8) * smooth((68 - s.kiteAngle) / 20)
    const pullIn = smooth(s.passProgress * 2 + s.passes)
    const backRoll = this.flight.rotation?.direction === -1 || s.backRolls > 0
    const twist = s.backSpins || s.frontSpins ? 0 : 1 - smooth(s.spinProgress * 1.7)
    s.raley = s.unhooked ? extend * (1 - pullIn) * (backRoll || s.slim ? 0.24 : 1) * twist : 0
    s.tension = s.unhooked ? 0.83 - 0.59 * slack * (1 - pressure) : 0.84 + 0.16 * pressure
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
    if (f.style.boardLoose) return 'Missed the board catch'
    if (s.oneFoot > 0.2) return 'Foot out of the strap'
    if (s.deadman > 0.2) return 'Still inverted'
    if (s.boardOff > 0.20) return 'Board still off'
    if (s.grab > 0.45) return 'Held the grab too long'
    if (s.passProgress || f.passQueued) return 'Missed the handle pass'
    if (s.spinProgress) return 'Unfinished spin'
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
      alignment, styleTime: this.flight.style.heldTime, lastTricks: this.lastTricks,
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
      s.spinYaw = Math.atan2(Math.sin(s.spinYaw), Math.cos(s.spinYaw))
      s.boardRotation = Math.atan2(Math.sin(s.boardRotation), Math.cos(s.boardRotation))
      return
    }
    s.roll = s.grab = s.boardOff = s.passProgress = s.passYaw = 0
    s.boardRotation = s.oneFoot = s.deadman = s.superman = s.tweak = 0
    s.spinYaw = (Math.round(s.spinYaw / Math.PI) % 2) * Math.PI || 0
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
    s.spinYaw = approach(s.spinYaw, 0, dt * 8)
    s.spinProgress = approach(s.spinProgress, 0, dt * 5)
    s.boardRotation = approach(s.boardRotation, 0, dt * 8)
    s.deadman = approach(s.deadman, 0, dt * 2)
    s.superman = approach(s.superman, 0, dt * 2)
    s.oneFoot = approach(s.oneFoot, 0, dt * 2)
    s.tweak = approach(s.tweak, 0, dt * 4)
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
