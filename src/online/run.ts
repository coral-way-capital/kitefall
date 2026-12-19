import type { CourseChoice, RiderFrame } from '../../server/protocol'
import { spots } from '../catalog'
import { Course } from '../cross'
import { frameOf, isLanding, Recorder, step } from '../film'
import { emptyRecords, Session } from '../session'
import type { Records } from '../session'
import { Simulation } from '../sim'
import type { RideInput } from '../sim'

/** A rider on a competition clock. Rebuilding an input history must never
 * play sounds, repeat medals or overwrite local records during reconstruction. */
export class Run {
  readonly session: Session
  readonly sim: Simulation
  readonly camera?: Recorder
  tick = 0
  done = false
  dnf = false
  note = ''
  gate = ''

  constructor(
    readonly choice: CourseChoice,
    readonly course = new Course(),
    record = false,
    records = emptyRecords(),
    persist = false,
  ) {
    const { mode, spot } = choice
    const { size, gust, wind } = spots[spot]
    this.sim = new Simulation({ spot, gust, wind, assist: true, kiteSize: size })
    this.session = new Session(mode, records, persist)
    this.course.reset()
    const start = { unhook: mode === 'style' }
    this.sim.step(step, start)
    if (record) {
      this.camera = new Recorder()
      this.camera.record(frameOf(this.sim, start), null)
    }
  }

  advance(input: RideInput) {
    if (this.done) return
    this.tick++
    const { sim, session, course } = this
    sim.step(step, input)
    const s = sim.state
    this.note = this.gate = ''
    session.tick(step, s)
    if (session.mode === 'cross' && !session.overtime) {
      const gate = course.passed
      course.step(s)
      if (gate !== course.passed) this.gate = course.feedback
      if (course.finished) session.finishRace(course.penalty, 0)
    }
    for (const event of sim.events) {
      if (!isLanding(event)) continue
      if (!session.eligible(event)) s.combo = 1
      this.note = session.land(event)
    }
    this.camera?.record(frameOf(sim, input), session.best)
    if (session.mode === 'cross') {
      this.done = course.finished || session.overtime
      this.dnf = this.done && !course.finished
    } else {
      this.done = session.overtime && s.phase !== 'air'
    }
    if (this.done) sim.cancelCharge()
  }

  snapshot(id: string): RiderFrame {
    const { session, course, sim } = this
    return {
      id, state: sim.state, score: session.score, peak: session.peak,
      landed: session.landed, crashes: session.crashes, best: session.best?.name || '',
      passed: course.passed, penalty: course.penalty, done: this.done, dnf: this.dnf,
    }
  }
}

/** Commit one completed heat, once, even after a history repair. */
export function mergeRecords(records: Records, run: Run) {
  const update = run.session.records
  records.highest = Math.max(records.highest, update.highest)
  records.longest = Math.max(records.longest, update.longest)
  if (records.mostPoints < update.mostPoints) {
    records.mostPoints = update.mostPoints
    records.bestMove = update.bestMove
  }
  records.learned = [...new Set([...records.learned, ...update.learned])]
  records.landed += run.session.landed
  records.crashes += run.session.crashes
  const mode = run.session.mode
  const best = records.sessions[mode]
  if (mode !== 'cross' || !best || best > update.sessions[mode] && update.sessions[mode] > 0) {
    records.sessions[mode] = mode === 'cross' ? update.sessions[mode] : Math.max(best, update.sessions[mode])
  }
}

export function positionOrder(cross: boolean) {
  return (a: RiderFrame, b: RiderFrame) => {
    if (a.dnf !== b.dnf) return a.dnf ? 1 : -1
    if (!cross) return b.score - a.score
    if (a.done && b.done) return a.score - b.score
    if (a.done || b.done) return a.done ? -1 : 1
    return (b.state.x - b.penalty * 13) - (a.state.x - a.penalty * 13)
  }
}
