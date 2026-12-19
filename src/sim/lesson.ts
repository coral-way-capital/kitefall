import type { Landing, RideInput } from '../sim'
import { grabBits, grabNames, links, type BoardKind, type GrabKind } from './style'

export const trickFamilies = [
  'Foundations', 'Grabs', 'Rotations', 'Board offs', 'Old school',
  'Kiteloops', 'Megaloops', 'Powered', 'Handle passes',
] as const
export type TrickFamily = typeof trickFamilies[number]
export type LessonStep = { start: number; end: number; actions: string[]; cue: string }
export type Trick = {
  id: string
  name: string
  group: 'Basics' | 'Big air' | 'Freestyle'
  family: TrickFamily
  level: 1 | 2 | 3 | 4
  instructions: string
  actions: string[]
  sequence: LessonStep[]
  match: (landing: Landing) => boolean
  /** Seconds from takeoff, or negative while loading. */
  demo?: (t: number) => RideInput
}

type Button = 'unhook' | 'edge' | 'loop' | 'pass' | 'grab' | 'boardOff'
type Direction = 'left' | 'right' | 'up' | 'down'
type Action = Button | Direction | 'back' | 'front' | 'spinFront' | 'spinBack'

export function at(start: number, end: number, cue: string, ...actions: Action[]): LessonStep {
  return { start, end, cue, actions }
}

/** One timing chart drives both the lesson prompts and the playable demo. */
function demo(sequence: LessonStep[], t: number): RideInput {
  const input: RideInput = {}
  for (const step of sequence) {
    if (t < step.start || t >= step.end) continue
    for (const action of step.actions) {
      switch (action) {
        case 'left': input.steer = -1; break
        case 'right': input.steer = 1; break
        case 'up': input.kite = 1; break
        case 'down': input.kite = -1; break
        case 'back': input.roll = -1; break
        case 'front': input.roll = 1; break
        case 'spinBack': input.spin = -1; break
        case 'spinFront': input.spin = 1; break
        default: input[action as Button] = true
      }
    }
  }
  return input
}

export function lesson(
  family: TrickFamily, level: Trick['level'], id: string, name: string,
  instructions: string, match: Trick['match'], ...moves: LessonStep[]
): Trick {
  const unhooked = family === 'Powered' || family === 'Handle passes'
  const basics = family === 'Foundations' || family === 'Rotations' || family === 'Grabs'
  const sequence = [
    ...unhooked ? [at(-80 / 60, -1.2, 'Unhook', 'unhook')] : [],
    at((unhooked ? -34 : -50) / 60, 0, 'Load edge', 'edge'),
    ...moves,
  ].sort((a, b) => a.start - b.start)
  return {
    id, name, group: unhooked ? 'Freestyle' : basics ? 'Basics' : 'Big air',
    family, level, instructions, sequence, actions: sequence.flatMap(step => step.actions),
    match: l => l.type === 'land' && l.unhooked === unhooked && match(l),
    demo: t => demo(sequence, t),
  }
}

export function linked(l: Landing, link: keyof typeof links): boolean {
  return !!(l.links & links[link])
}

export function took(l: Landing, grip: GrabKind): boolean {
  return !!(l.grabMask & grabBits[grip])
}

const gripKeys: Record<GrabKind, Direction[]> = {
  tail: [], nose: ['left'], indy: ['right'], mute: ['up'], melon: ['down'],
  method: ['up', 'left'], seatbelt: ['up', 'right'], stalefish: ['down', 'left'],
}
const boardKeys: Record<BoardKind, Direction[]> = {
  off: [], oneFoot: ['left'], spin: ['right'], flip: ['up'], deadman: ['down'], superman: ['up', 'left'],
}
const boardCues: Record<BoardKind, string> = {
  off: 'Board off', oneFoot: 'One foot', spin: 'Spin board', flip: 'Flip board', deadman: 'Invert', superman: 'Superman',
}

export function grab(kind: GrabKind, from = 0.4, to = 2.2) {
  return at(from, to, grabNames[kind] + ' grab', ...gripKeys[kind], 'grab')
}

export function board(kind: BoardKind, from = 0.55, to = 2.65) {
  return at(from, to, boardCues[kind], ...boardKeys[kind], 'boardOff')
}

export function loop(t: number, contra = false) {
  return contra ? at(t, t + 0.15, 'Contra loop', 'left', 'loop') : at(t, t + 0.15, 'Loop', 'loop')
}

export function roll(t: number, direction: 'back' | 'front', count = 1) {
  const name = direction === 'back' ? 'Back roll' : 'Front roll'
  return at(t, t + (count === 1 ? 0.15 : (count - 0.5) * 1.08),
    count === 1 ? name : name + ' ×' + count, direction)
}

export function spin(t: number, halfTurns: number) {
  const fs = halfTurns > 0
  return at(t, t + 0.48 * (Math.abs(halfTurns) - 0.5),
    (fs ? 'Frontside ' : 'Backside ') + Math.abs(halfTurns) * 180 + '°', fs ? 'spinFront' : 'spinBack')
}

export function pass(t: number, direction?: 'left' | 'right') {
  if (direction) return at(t, t + 0.13, direction === 'left' ? 'Backside pass' : 'Frontside pass', direction, 'pass')
  return at(t, t + 0.13, 'Handle pass', 'pass')
}
