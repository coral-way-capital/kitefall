import type { Player, RankedReplay } from '../../server/protocol'
import { gearKeys, spots } from '../catalog'
import { frameOf, type Frame } from '../film'
import { Run } from './run'

export class VerifiedRival {
  readonly run: Run
  readonly player: Player
  private index = 0
  private remaining: number

  constructor(readonly tape: RankedReplay) {
    reconstruct(tape)
    this.run = new Run(tape)
    this.player = { id:'recorded', gear:tape.gear, name:tape.name, connected:true, ready:true }
    this.remaining = tape.runs[0]?.[0] ?? 0
  }

  step() {
    if (this.run.done) return
    const sample = this.tape.runs[this.index][1]
    this.run.advance(sample)
    if (--this.remaining <= 0) this.remaining = this.tape.runs[++this.index]?.[0] ?? 0
  }
}

function reconstruct(tape: RankedReplay, frames?: Frame[], chapters = [0]) {
  if (tape.type !== 'replay' || !['big','cross','style'].includes(tape.mode) ||
    !Object.hasOwn(spots,tape.spot) || !gearKeys.includes(tape.gear) ||
    !Number.isFinite(tape.score) || tape.score <= 0 || !Number.isInteger(tape.tick) ||
    tape.tick < 1 || tape.tick > 8400 || !Array.isArray(tape.runs) ||
    tape.runs.length > tape.tick) throw new Error('Invalid heat')
  const run = new Run(tape)
  frames?.push(frameOf(run.sim, {}))
  for (const [count, input] of tape.runs) {
    if (!Number.isInteger(count) || count < 1 || count + run.tick > tape.tick) throw new Error('Invalid heat length')
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid controls')
    for (const [key,value] of Object.entries(input)) {
      const valid = key === 'steer' || key === 'kite' || key === 'sheet' ? Number.isFinite(value) && Math.abs(value) <= 1 :
        key === 'roll' || key === 'spin' ? [0,1,-1].includes(value) :
        ['edge','loop','grab','boardOff','unhook','pass','tack'].includes(key) && typeof value === 'boolean'
      if (!valid) throw new Error('Invalid controls')
    }
    for (let i = 0; i < count; i++) {
      if (run.done) throw new Error('Invalid heat length')
      run.advance(input)
      if (!frames) continue
      if (run.sim.events.some(e => e.type === 'jump') || (run.gate && tape.mode === 'cross')) {
        const start = Math.max(0, frames.length - 73)
        if (start - chapters.at(-1)! > 50) chapters.push(start)
      }
      frames.push(frameOf(run.sim, input))
    }
  }
  if (!run.done || run.dnf || run.tick !== tape.tick ||
      Math.abs(run.session.score - tape.score) > .005001) throw new Error('Heat rules have changed')
  return chapters
}

export function viewRecording(tape: RankedReplay) {
  const frames: Frame[] = []
  return { tape, frames, chapters: reconstruct(tape,frames) }
}
