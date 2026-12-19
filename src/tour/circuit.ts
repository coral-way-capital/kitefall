import { gearKeys, spots, tricks, type Gear, type Spot } from '../catalog'
import type { Course } from '../cross'
import { isLanding } from '../film'
import { lineup } from '../online/heat'
import { Run, positionOrder } from '../online/run'
import type { RideInput } from '../sim'
import type { CourseChoice, HeatMode, Player, Result } from '../../server/protocol'
import { Rival } from './opponents'

export interface Stop extends CourseChoice {
  id: string
  name: string
  level: 1 | 2 | 3 | 4
  move?: string
  gates?: number
  seed: number
}

const stop = (spot: Spot, mode: HeatMode, name: string, level: Stop['level'], seed: number, goal: string | number): Stop =>
  ({ spot, mode, name, level, seed, id: spot + '-' + mode,
    ...(typeof goal === 'string' ? { move: goal } : { gates: goal }) })

export const series: Stop[] = [
  stop('progreso', 'big', 'El Playón Open', 1, 732, 'mega'),
  stop('lagoon', 'style', 'Lagoon Sessions', 1, 916, 'sbend'),
  stop('sunset', 'cross', 'Strait Sprint', 1, 327, 6),
  stop('lagoon', 'big', 'Dune Classic', 2, 45, 'board'),
  stop('progreso', 'cross', 'Gulf Run', 2, 786, 8),
  stop('sunset', 'style', 'Poniente Pro', 2, 562, 'blind'),
  stop('cape', 'cross', 'Table Bay Dash', 3, 465, 10),
  stop('progreso', 'style', 'Yucatán Freestyle', 3, 691, 'kgb'),
  stop('sunset', 'big', 'Levante High', 3, 22, 'boogie'),
  stop('lagoon', 'cross', 'Taíba Slalom', 4, 888, 12),
  stop('cape', 'style', 'Atlantic Masters', 4, 541, 'double-pass'),
  stop('cape', 'big', 'Big Bay Final', 4, 2026, 'doobie'),
]

export function goalText(event: Stop) {
  const trick = tricks.find(t => t.id === event.move)
  return trick ? 'Land a ' + trick.name : 'Clear ' + event.gates + ' gates'
}

export interface Medal { place: number; bonus: boolean; score: number }
const medalsKey = 'kitefall.worldtour.v1'

export class Passport {
  readonly history = new Map<string, Medal>()
  constructor() {
    try {
      const data = JSON.parse(localStorage.getItem(medalsKey) || '{}')
      for (const event of series) {
        const m = data[event.id]
        if (m && [1,2,3,4].includes(m.place) && Number.isFinite(m.score) && m.score > 0) {
          this.history.set(event.id, { place:m.place, bonus:!!m.bonus, score:m.score })
        }
      }
    } catch { /* Use session-only progress. */ }
  }

  get wins() { return [...this.history.values()].filter(m => m.place === 1).length }
  get seals() { return [...this.history.values()].filter(m => m.bonus).length }
  get points() {
    return [...this.history.values()].reduce((n,m) => n + [0, 10, 6, 4, 1][m.place] + (m.bonus ? 2 : 0), 0)
  }
  get next() { return series.findIndex(event => !this.history.has(event.id)) }

  update(event: Stop, result: Result, bonus: boolean) {
    if (![1,2,3,4].includes(result.place) || !Number.isFinite(result.score) || result.score <= 0 || result.dnf) return
    this.record(event, { score: result.score, place: result.place, bonus })
    this.persist()
  }

  mergeMedals(medals: Record<string, Medal>) {
    const latest = new Passport()
    for (const event of series) {
      const current = latest.history.get(event.id)
      if (current) this.record(event, current)
      if (medals[event.id]) this.record(event, medals[event.id])
    }
    return this.persist()
  }

  private record(event: Stop, result: Medal) {
    const was = this.history.get(event.id)
    const best = !was || (event.mode === 'cross' ? result.score < was.score : result.score > was.score)
    if (was && !best && was.place <= result.place && (was.bonus || !result.bonus)) return
    this.history.set(event.id, {
      score: best ? result.score : was.score, bonus: result.bonus || !!was?.bonus,
      place: Math.min(was?.place || 4, result.place),
    })
  }

  private persist() {
    try {
      localStorage.setItem(medalsKey, JSON.stringify(Object.fromEntries(this.history)))
      return true
    } catch { return false }
  }
}

export interface Challenger {
  run: Run
  player: Player
  step: () => void
}

export class Circuit {
  readonly run: Run
  readonly rivals: Challenger[]
  readonly players: Player[]
  readonly event?: Stop
  bonus = false
  countdown = 2.7
  ending = 0
  results: Result[] = []
  elapsed = 0
  readonly me = 'local'
  constructor(readonly choice: CourseChoice, course: Course, gear: Gear, challenger?: Challenger) {
    this.run = new Run(choice, course, true)
    if (challenger) this.rivals = [challenger]
    else {
      const event = this.event = series.find(t=>t.spot === choice.spot && t.mode === choice.mode)!
      this.rivals = [0,1,2].map(i => new Rival(choice,event.level,i,event.seed))
    }
    this.players = [
      { id:this.me, gear, name:'You', ready:true, connected:true },
      ...this.rivals.map(o => o.player),
    ]
    this.equip(gear)
  }

  equip(gear: Gear) {
    const inks = new Set([gear])
    this.players[0].gear = gear
    for (const {player} of this.rivals) {
      if (inks.has(player.gear)) player.gear = gearKeys.find(key=>!inks.has(key))!
      inks.add(player.gear)
    }
  }

  get rows() {
    return [this.run.snapshot(this.me), ...this.rivals.map(r => r.run.snapshot(r.player.id))]
  }

  poses() {
    return lineup(this.players, this.me, this.rows, this.run.sim.state, this.choice.mode === 'cross', spots[this.choice.spot].size)
  }

  step(input: RideInput) {
    this.run.advance(input)
    this.elapsed++
    for (const rider of this.rivals) rider.step()
    if (this.event && !this.bonus) {
      if (this.event.gates) this.bonus = this.run.course.cleared >= this.event.gates
      else if (this.run.sim.events.length) {
        const lesson = tricks.find(t => t.id === this.event?.move)!
        this.bonus = this.run.sim.events.some(e => isLanding(e) && e.type === 'land' && lesson.match(e))
      }
    }
    if (this.run.done) this.ending = .9
  }

  finish() {
    // Resolve the other riders with the same inputs and clock, so crossing
    // first never leaves a player waiting for a slower rider to catch up.
    for (const rider of this.rivals) {
      for (let n = 0; n < 8400 && !rider.run.done; n++) rider.step()
    }
    const order = this.rows.sort(positionOrder(this.choice.mode === 'cross'))
    let place = 1
    this.results = order.map((row,i) => {
      if (i > 0 && Math.round(row.score*100) !== Math.round(order[i-1].score*100)) place = i+1
      return { ...row, place: row.dnf || !row.score ? 0 : place }
    })
    return this.results.find(r => r.id === this.me)!
  }
}
