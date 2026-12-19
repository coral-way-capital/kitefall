import type { Landing, RideState, TrickStats } from '../sim'
import { grabBits, grabKinds, grabNames, links } from './style'

function multiple(count: number, name: string): string {
  if (count === 1) return name
  if (count === 2) return 'Double ' + name
  if (count === 3) return 'Triple ' + name
  return count + '× ' + name
}

function passName(t: TrickStats, five: boolean): string {
  const frontside = t.passSide === -1
  if (!t.passRoll) {
    if (frontside) return five ? 'Frontside 315' : 'Frontside 313'
    return five ? 'Blind Judge 5' : 'Blind Judge 3'
  }
  const name = t.passRoll < 0
    ? (frontside ? 'Back Mobe' : 'KGB')
    : (frontside ? (t.slim ? 'Slim Chance' : 'S-Mobe') : 'Front Mobe')
  return five ? name + ' 5' : name
}

function loopName(t: TrickStats): string {
  const regular = t.loops - t.contras - t.sLoops
  const loops: string[] = []
  if (regular) loops.push(multiple(regular, t.megaloops === t.loops ? 'Megaloop' : 'Kiteloop'))
  if (t.contras) loops.push(multiple(t.contras, 'Contra Loop'))
  if (t.sLoops) loops.push(multiple(t.sLoops, 'S-Loop'))
  let name = loops.join(' + ')
  if (t.doobies) name += ' ' + multiple(t.doobies, 'Doobie')
  if (t.boogies) name += ' ' + multiple(t.boogies, 'Boogie')
  if (t.lateBackRolls) name += (t.boogies || t.doobies ? ' + ' : ' ') + multiple(t.lateBackRolls, 'Late Back Roll')
  if (t.lateFrontRolls) name += (t.boogies || t.doobies || t.lateBackRolls ? ' + ' : ' ') + multiple(t.lateFrontRolls, 'Late Front Roll')
  return name
}

/** Judge the manoeuvre that actually finished, including the handle-pass
 * direction and exit stance. Inputs alone never award a trick. */
export function trickName(t: TrickStats): string {
  const parts: string[] = []
  const extended = !!(t.links & links.extension)
  const f16 = t.unhooked && t.loops === 1 && !t.contras && t.backRolls > 0 && !t.passes && !!(t.links & links.backLoop)
  if (t.loops) parts.push(f16 ? 'F-16' : loopName(t))
  const passRoll = t.passes ? t.passRoll : 0
  let fs = t.frontSpins
  let bs = t.backSpins
  let back = t.backRolls - t.lateBackRolls - Number(passRoll < 0) - Number(f16)
  let front = t.frontRolls - t.boogies - 2 * t.doobies - t.lateFrontRolls - Number(passRoll > 0)
  let bends = t.unhooked && extended && !t.passes
    ? Number(front >= 1 && !!(t.links & links.firstBend)) + Number(front >= 2 && !!(t.links & links.secondBend))
    : 0
  let grips = t.grabMask
  if (t.passes) {
    const five = t.passes === 1 && (t.passSide < 0 ? fs : bs) === 1
    parts.push(passName(t, five))
    if (five) {
      if (t.passSide < 0) fs--
      else bs--
    }
    if (t.passes > 1) parts.push('Double Pass')
  } else if (t.unhooked) {
    if ((bs || fs) && (back > 0 || bends || (!front && extended))) {
      if (back > 0) {
        parts.push(bs ? 'Back to Blind' : 'Roll to Revert')
        back--
      } else if (bends) {
        parts.push(bs ? 'S-Bend to Blind' : 'S-Bend to Toeside')
        front--
        bends--
      } else parts.push(bs ? 'Raley to Blind' : 'Krypt')
      if (bs) bs--
      else fs--
    } else if (!front && !back && !f16 && extended) {
      if ((grips & grabBits.method) && (t.links & links.raleyMethod)) {
        parts.push('Hoochie Glide')
        grips &= ~grabBits.method
      } else parts.push('Raley')
    }
  }
  if (back > 0) parts.push(multiple(back, t.unhooked && !t.passes ? 'Unhooked Back Roll' : 'Back Roll'))
  if (bends) parts.push(multiple(bends, 'S-Bend'))
  if (front > bends) parts.push(multiple(front - bends, t.unhooked && !t.passes ? 'Unhooked Front Roll' : 'Front Roll'))
  if (fs) parts.push('Frontside ' + (fs * 180))
  if (bs) parts.push('Backside ' + (bs * 180))
  for (const kind of grabKinds) {
    if (grips & grabBits[kind]) parts.push(grabNames[kind] + ' Grab')
  }
  if (t.oneFooted) parts.push('One Foot')
  if (t.deadmanHeld) parts.push('Deadman')
  if (t.supermanHeld) parts.push('Superman')
  if (t.boardFlips) parts.push(multiple(t.boardFlips, 'Board Flip'))
  if (t.boardSpins) parts.push(multiple(t.boardSpins, 'Board Spin'))
  if (t.boardRemoved && !t.supermanHeld && !t.boardFlips && !t.boardSpins) parts.push('Board Off')
  if (t.helis) parts.push(multiple(t.helis, 'Heliloop'))
  return parts.join(' + ') || (t.unhooked ? 'Unhooked Pop' : 'Straight Air')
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
  const technical = s.links & links.extension || s.passes || s.backRolls || s.loops
  const amplitude = s.unhooked
    ? (110 + 118 * s.peak + 6 * s.speed) * (.46 + .54 * s.load) * (technical ? 1 : .65)
    : 38 * s.peak + 8 * s.airTime
  const loops = 250 * s.loops + 225 * s.megaloops + 90 * s.helis + 135 * s.contras + 240 * s.sLoops
  const rolls = s.frontRolls + s.backRolls
  const rotations = Math.min(rolls, 3) * (s.unhooked ? 242 : 142) + Math.max(0, rolls - 3) * 55
  const timing = 265 * s.boogies + 395 * s.doobies + 180 * (s.lateBackRolls + s.lateFrontRolls)
  const passes = 425 * s.passes + (s.passRoll && s.passes ? 225 : 0) + (s.slim && s.passes ? 150 : 0)
  const halfTurns = s.frontSpins + s.backSpins
  const spins = s.unhooked ? halfTurns * (s.passes ? 225 : 166) : Math.min(4, halfTurns) * 90 + Math.max(0, halfTurns - 4) * 35
  const grips = grabKinds.filter(kind => s.grabMask & grabBits[kind]).length
  const board = (s.boardRemoved ? 270 : 0) + (s.oneFooted ? 185 : 0) + (s.supermanHeld ? 210 : 0) +
    (s.deadmanHeld ? 225 : 0) + Math.min(450, s.boardFlips * 220 + s.boardSpins * 180)
  const grabs = Math.min(grips, 2) * 110 + (s.tweaked ? 48 : 0)
  const style = board + grabs + Math.min(2, styleTime) * 52
  const categories = [loops, rotations + spins, passes, style].filter(points => points > 0).length
  const difficulty = 1 + Math.max(0, categories - 1) * 0.12 + (s.links & ~links.extension ? 0.045 : 0)
  return (amplitude + loops + rotations + spins + timing + passes + style) * difficulty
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
    links: s.links,
    loops: s.loops,
    megaloops: s.megaloops,
    contras: s.contras,
    sLoops: s.sLoops,
    helis: s.helis,
    backRolls: s.backRolls,
    frontRolls: s.frontRolls,
    boogies: s.boogies,
    doobies: s.doobies,
    lateBackRolls: s.lateBackRolls,
    lateFrontRolls: s.lateFrontRolls,
    backSpins: s.backSpins,
    frontSpins: s.frontSpins,
    passes: s.passes,
    passRoll: s.passRoll,
    passSide: s.passSide,
    slim: s.slim,
    grabbed: s.grabbed,
    grabMask: s.grabMask,
    tweaked: s.tweaked,
    boardRemoved: s.boardRemoved,
    boardSpins: s.boardSpins,
    boardFlips: s.boardFlips,
    oneFooted: s.oneFooted,
    deadmanHeld: s.deadmanHeld,
    supermanHeld: s.supermanHeld,
  }
}
