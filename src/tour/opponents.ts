import type { CourseChoice, Player } from '../../server/protocol'
import { gearKeys, spotKeys, spots, tricks, type Spot, type Trick } from '../catalog'
import { centerAt, gates } from '../cross/layout'
import { Run } from '../online/run'
import type { RideInput } from '../sim'

type Level = 1 | 2 | 3 | 4

const names: Record<Spot, string[]> = {
  lagoon: ['Caju', 'Lua do Mar', 'Duna', 'Jangada', 'Sabiá', 'Maré Alta'],
  cape: ['Spindrift', 'Kelp Kid', 'Southpaw', 'Gannet', 'Cloudline', 'Salt Jack'],
  sunset: ['Poniente', 'Brisa', 'Medusa', 'Luna Sur', 'Chispa', 'Levante'],
  progreso: ['Alisio', 'Marea', 'Arena', 'Faro', 'Garza', 'Salina'],
}

// Each row has three signatures. Safer options come first so riders can
// choose a simpler line when the wind drops or after a failed attempt.
const big = [
  ['boost back front fs180 fs360', 'boost grab nose indy mute', 'boost back front loop mega'],
  ['back front fs360 bs360 double-back', 'grab method indy-back one-foot board', 'loop heli mega combo kiteloop-front'],
  ['double-front fs540 method-360 back-to-toe triple-back', 'one-foot board board-spin front-one-foot back-board', 'mega loop contra kiteloop-360 late'],
  ['fs720 triple-back kiteloop-front mega-back-board doobie', 'board-spin back-flip superman mega-flip boogie-board', 'combo boogie late-front s-loop double'],
]
const style = [
  ['raley powered-back sbend krypt', 'raley indy-raley hoochie raley-blind', 'raley sbend krypt powered-back'],
  ['powered-back sbend revert back-blind', 'hoochie raley-blind sbend-toe blind', 'krypt loop-raley sbend-blind 313'],
  ['back-blind sbend-toe double-sbend kgb', 'blind 313 f16 double-pass', 'sbend-blind 313 blind-5 smobe'],
  ['revert kgb back-mobe kgb-5', '313 double-pass slim 315', 'f16 smobe front-mobe loop-blind'],
]
const lessons = new Map(tricks.map(t => [t.id, t]))

function clamp(x: number, low = -1, high = 1) {
  return Math.min(high, Math.max(low, x))
}

interface Attempt {
  move: Trick
  delay: number
  tempo: number
  lead: number
  redirect: number
  approach: number
  snap: number
  fault: boolean
  highKite: boolean
}

interface Line {
  gate: number
  offset: number
  steer: number
  nextRead: number
  hold: number
  secondsOut: number
  loading: boolean
}

/** An offline rider operating the same 60 Hz controls, scoring and gate
 * intersections as a player. The seed only affects their decisions. */
export class Rival {
  readonly run: Run
  readonly player: Player

  private seed: number
  private readonly rank: number
  private readonly freestyle: boolean
  private readonly deck: string[][]
  private attempt!: Attempt
  private previous = ''
  private wait = 0
  private load = 0
  private transition = false
  private rideOut = 0
  private line?: Line

  constructor(choice: CourseChoice, level: Level, private readonly index: number, seed: number) {
    this.run = new Run(choice)
    this.rank = level - 1
    this.freestyle = choice.mode === 'style'
    this.deck = (this.freestyle ? style : big)[this.rank].map(list => list.split(' '))
    this.seed = (seed ^ Math.imul(index + 1, 0x9368e53d) ^ Math.imul(level, 0x9e3779b1)) >>> 0
    const local = names[choice.spot]
    const slot = (index + Math.abs(seed | 0) % local.length) % local.length
    const palette = (spotKeys.indexOf(choice.spot) * 2 + level + 3 * index) % gearKeys.length
    this.player = { id: 'rival-' + index, name: local[slot], gear: gearKeys[palette], connected: true, ready: true }
    if (choice.mode !== 'cross') this.plan(true)
  }

  private random(): number {
    this.seed = (this.seed + 0x6d2b79f5) | 0
    let x = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }

  private vary(amount: number) {
    return (2 * this.random() - 1) * amount
  }

  step(): void {
    const { run } = this
    if (run.done) return
    if (run.choice.mode === 'cross') {
      run.advance(this.steerCourse())
      return
    }
    run.advance(this.ride())
    for (const event of run.sim.events) {
      if (event.type === 'land' || event.type === 'crash') this.plan(false, event.type === 'crash')
    }
  }

  private plan(first: boolean, recovery = false): void {
    const { rank: r, freestyle, run } = this
    const s = run.sim.state
    const choice = this.random() < 0.8 ? this.index : (this.index + 1 + Number(this.random() < 0.5)) % 3
    const list = this.deck[choice]
    const closing = run.session.remaining < 23
    const lull = s.wind < spots[run.choice.spot].wind - 1.5
    let pick = Math.floor(this.random() * list.length)
    if (recovery || lull) pick = Math.max(0, pick - 1)
    if (closing && !recovery) pick = Math.min(list.length - 1, pick + 1)
    if (list[pick] === this.previous) pick = (pick + 1) % list.length
    this.previous = list[pick]

    // Carve back across the window between attempts to recover approach
    // speed. A rider behind the horn shortens the run-in for one final pop.
    const runway = (freestyle ? [11, 10.5, 11.6, 11.9] : [12, 11, 12, 11.4])[r]
    const delay = first ? 1.4 + this.index * 0.79 + this.random() * 0.68 : runway + this.vary(2.7)
    this.wait = Math.round(60 * Math.max(0.6, Math.min(delay, run.session.remaining - 1.45)))
    this.rideOut = !first && freestyle && this.wait > 135 ? 20 : 0
    this.transition = !first && !closing && (s.x * s.tack > 94 || this.random() < 0.4)
    const duration = freestyle ? [0.345, 0.384, 0.412, 0.44][r] : [0.525, 0.58, 0.645, 0.72][r]
    const hold = duration + this.vary((freestyle ? 0.07 : 0.105) * (1 - r * 0.115))
    this.load = Math.round(60 * hold)
    const jitters = [0.23, 0.15, 0.09, 0.04][r]
    this.attempt = {
      move: lessons.get(this.previous)!,
      delay: Math.max(0, jitters * (freestyle ? 0.40 : 0.7) + this.vary(jitters * (freestyle ? 0.3 : 1))),
      tempo: 1 + this.vary(jitters * 0.32),
      lead: this.vary(0.27) + (first ? (this.index - 1) * 0.31 : 0),
      redirect: this.vary([0.84, 0.63, 0.55, 0.29][r]),
      approach: this.vary(0.29) - 0.07,
      snap: clamp(0.06 + r * 0.095 + this.vary(0.25)),
      fault: this.random() < [0.16, 0.12, 0.085, 0.05][r],
      highKite: !freestyle && this.random() < 0.14 + r * 0.14,
    }
  }

  private ride(): RideInput {
    const { run, attempt: a } = this
    const s = run.sim.state
    if (s.phase === 'turn' || s.phase === 'crash') return {}
    if (s.phase === 'air' || !this.load) {
      const t = s.phase === 'air' ? s.airTime : 0
      const input = a.move.demo!(Math.max(0, t - a.delay) * a.tempo)
      if (this.freestyle && this.rank >= 2 && !s.passes && !s.passProgress && !s.passQueued &&
          a.move.actions.includes('pass') && s.slack > .28 && t > .26 && !input.grab) {
        // Draw the bar closer as the lines unload. The demo still needs
        // to issue its own pass request and complete the handoff.
        input.sheet = .42 + .15 * this.rank
      }
      if (s.phase === 'air' && s.vy < 0) {
        if (input.steer === undefined && s.y < 4.5 && !input.loop && !input.boardOff && !input.grab && !input.pass) {
          input.steer = a.redirect * s.tack
        }
        if (a.fault && s.y < (this.freestyle ? 1.7 : 2.1)) {
          // Overreach for a final rotation or a late pass instead of spotting
          // the landing. There is no privileged crash or score adjustment.
          if (this.freestyle) input.pass = true
          else if (this.index === 2) input.loop = true
          else input.roll = this.index === 1 ? 1 : -1
        }
      }
      return input
    }
    if (this.rideOut > 0) {
      // Follow the pull, bring the loop back to the spreader and make
      // the long return leg on the harness.
      this.rideOut--
      this.wait--
      return { steer:-.47 * s.tack, unhook: s.unhooked && this.rideOut === 12 }
    }
    if (this.transition) {
      this.transition = false
      return { tack: true }
    }
    if (this.wait > 0) {
      this.wait--
      const carve = Math.sin(s.time * 1.7 + this.index) * 0.13
      const reach = clamp(a.lead + carve + (14 - s.z) / 74, -0.56, 0.66)
      const setup = this.freestyle && this.wait < 47 && this.wait > 17
      const steer = setup ? -.24 - .05 * this.rank : this.wait < 44 ? a.approach : reach
      return {
        steer: s.tack * steer, kite: this.wait > 59 && this.wait < 67 ? -0.42 : 0,
        unhook: this.freestyle && !s.unhooked && this.wait < 36,
      }
    }
    this.load--
    return {
      edge: true,
      steer: s.tack * (this.load < 9 ? a.snap : a.approach),
      kite: a.highKite && this.load < 18 ? 1 : 0,
      sheet: !this.freestyle && this.rank > 0 && this.load < 9 ? .14 * this.rank : 0,
    }
  }

  private steerCourse(): RideInput {
    const { run, rank: r } = this
    const s = run.sim.state
    const n = run.course.passed
    const gate = gates[n]
    if (!gate || s.phase !== 'ride') return {}
    if (this.line?.gate !== n) {
      const next = gates[n + 1]
      const incoming = (gates[n - 1]?.z ?? 0) - gate.z
      const outgoing = next ? next.z - gate.z : incoming
      const inside = clamp((incoming + outgoing) / gate.width) * [0, 0.12, 0.22, 0.3][r]
      const spread = [0.57, 0.39, 0.25, 0.14][r]
      const offset = (inside + this.vary(spread)) * gate.width
      this.line = {
        gate: n, offset, steer: this.line?.steer ?? 0, nextRead: run.tick,
        hold: Math.round(60 * ([0.6, 0.48, 0.36, 0.27][r] + this.vary(0.07))),
        secondsOut: [0.89, 0.8, 0.65, 0.58][r] + this.vary([0.36, 0.22, 0.14, 0.07][r]),
        loading: false,
      }
    }
    const line = this.line
    const dx = gate.x - s.x
    if (run.tick >= line.nextRead) {
      // Aim at a moving point inside the gate. Correct for the board's
      // current momentum and the different upwind and downwind carve radii.
      line.nextRead = run.tick + Math.round([17, 12, 8, 5][r] * (1 + this.vary(0.2)))
      const look = centerAt(gate, s.time + dx / Math.max(1, s.vx))
      const dz = look + line.offset - s.z - 0.19 * s.vz
      const angle = Math.atan2(dz, Math.max(6, dx - 0.22 * s.vx))
      const trim = angle / (angle > 0 ? 0.58 : 0.88)
      line.steer = clamp(trim * (1.03 + this.vary(0.055)) + this.vary([0.11, 0.08, 0.045, 0.018][r]))
    }
    if (gate.jump && dx <= s.vx * (line.hold / 60 + line.secondsOut)) line.loading = true
    if (line.loading && line.hold > 0) {
      line.hold--
      return { edge: true, steer: clamp(line.steer - 0.15 * s.charge) }
    }
    const unhook = run.tick === 0 && (r === 3 || (r === 2 && this.index === 1))
    return { steer: line.loading ? 0 : line.steer, unhook }
  }
}
