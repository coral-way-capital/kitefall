import type { Landing, RideState, TrickStats } from '../sim'

function multiple(count: number, name: string): string {
  if (count === 1) return name
  if (count === 2) return 'Double ' + name
  if (count === 3) return 'Triple ' + name
  return count + '× ' + name
}

/** Name the actual combinations instead of concatenating their inputs. */
export function trickName(t: TrickStats): string {
  const parts: string[] = []
  if (t.loops) {
    const loops = multiple(t.loops, t.megaloops === t.loops ? 'Megaloop' : 'Kiteloop')
    if (t.boogies) parts.push(loops + ' ' + multiple(t.boogies, 'Boogie'))
    else if (t.lateBackRolls) parts.push(loops + ' ' + multiple(t.lateBackRolls, 'Late Back Roll'))
    else parts.push(loops)
    if (t.boogies && t.lateBackRolls) parts.push(multiple(t.lateBackRolls, 'Late Back Roll'))
  }
  const passRoll = t.passes ? t.passRoll : 0
  if (t.passes) {
    parts.push(passRoll < 0 ? 'KGB' : passRoll > 0 ? 'S-Mobe' : 'Blind Judge 3')
    if (t.passes > 1) parts.push('Double Pass')
  }
  const back = t.backRolls - t.lateBackRolls - Number(passRoll < 0)
  const front = t.frontRolls - t.boogies - Number(passRoll > 0)
  if (back > 0) parts.push(multiple(back, 'Back Roll'))
  if (front > 0) parts.push(multiple(front, t.unhooked && !t.passes ? 'S-Bend' : 'Front Roll'))
  if (t.unhooked && !t.passes && !t.frontRolls && !t.backRolls) parts.push('Raley')
  if (t.grabbed) parts.push('Tail Grab')
  if (t.boardRemoved) parts.push('Board Off')
  if (t.helis) parts.push(multiple(t.helis, 'Heliloop'))
  return parts.join(' + ') || 'Straight Air'
}

interface Execution {
  error: string
  launch: number
  alignment: number
  styleTime: number
  lastTricks: string[]
}

function grade(s: RideState, execution: Execution): Landing['quality'] {
  if (execution.error) return 'crash'
  if (execution.alignment > 0.51 || s.vy < -8.25) return 'sketchy'
  if (execution.launch > 0.84 && execution.alignment < 0.21 && s.vy > -7.3) return 'perfect'
  return 'clean'
}

/**
 * A low powered pass competes with height. A high kite and a big drop
 * alone cannot outscore a clean technical combination at the same height.
 */
function score(s: RideState, styleTime: number): number {
  const amplitude = s.unhooked ? 110 + 118 * s.peak + 6 * s.speed : 38 * s.peak + 8 * s.airTime
  const loops = 250 * s.loops + 225 * s.megaloops + 90 * s.helis
  const rolls = s.frontRolls + s.backRolls
  const rotations = Math.min(rolls, 3) * (s.unhooked ? 242 : 142) + Math.max(0, rolls - 3) * 55
  const timing = 265 * s.boogies + 180 * s.lateBackRolls
  const passes = 425 * s.passes + (s.passRoll && s.passes ? 225 : 0)
  const style = (s.grabbed ? 110 : 0) + (s.boardRemoved ? 270 : 0) + Math.min(2, styleTime) * 52
  const categories = [loops, rotations, passes, style].filter(points => points > 0).length
  const difficulty = 1 + Math.max(0, categories - 1) * 0.12
  return (amplitude + loops + rotations + timing + passes + style) * difficulty
}

export function judge(s: RideState, execution: Execution): Landing {
  const name = trickName(s)
  const quality = grade(s, execution)
  const control = { perfect: 1.2, clean: 1, sketchy: 0.55, crash: 0 }[quality]
  const repetition = execution.lastTricks.filter(trick => trick === name).length
  const variety = 1 - 0.16 * repetition
  const combo = quality === 'sketchy' || quality === 'crash' ? 1 : s.combo
  const points = Math.round(score(s, execution.styleTime) * control * variety * combo)
  return {
    type: quality === 'crash' ? 'crash' : 'land',
    name, points, quality, combo,
    reason: execution.error,
    peak: s.peak,
    airTime: s.airTime,
    speed: s.speed,
    impact: -s.vy,
    unhooked: s.unhooked,
    loops: s.loops,
    megaloops: s.megaloops,
    helis: s.helis,
    backRolls: s.backRolls,
    frontRolls: s.frontRolls,
    boogies: s.boogies,
    lateBackRolls: s.lateBackRolls,
    passes: s.passes,
    passRoll: s.passRoll,
    grabbed: s.grabbed,
    boardRemoved: s.boardRemoved,
  }
}
