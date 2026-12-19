import { actions, type Device, type LessonStep, type Trick } from '../catalog'
import { fps, type Clip, type Frame } from '../film'
import type { Landing, RideInput, RideState } from '../sim'

type Press = { start: number; held: number; before: RideState; input: RideInput }
type Beat = LessonStep & { action: string; label: string; press?: Press; repeat: boolean }
type Key = (action: string) => string

function chord(beat: LessonStep, device: Device, key: Key): string {
  if (device !== 'keys' && beat.actions.length === 3) {
    const [v, h, button] = beat.actions
    const diagonal = v === 'up' ? (h === 'left' ? '↖' : '↗') : (h === 'left' ? '↙' : '↘')
    return (device === 'pad' ? 'L stick ' : 'Stick ') + diagonal + '+' + key(button)
  }
  return beat.actions.map(key).join('+')
}

function pressed(input: RideInput, action: string): boolean {
  switch (action) {
    case 'back': return (input.roll ?? 0) < 0
    case 'front': return (input.roll ?? 0) > 0
    case 'spinBack': return (input.spin ?? 0) < -0.4
    case 'spinFront': return (input.spin ?? 0) > 0.4
    default: return !!input[action as keyof RideInput]
  }
}

/** Only the current jump counts. A short turnaround can leave the previous
 * touchdown in the pre-roll, and replay clips have frames after contact. */
function airFrames(clip: Clip) {
  const frames = clip.frames
  const end = Math.min(clip.contact, frames.length - 1)
  let pop = end
  while (pop >= 0 && !frames[pop].events.some(e => e.type === 'jump')) pop--
  if (pop < 0) pop = Math.max(0, end - Math.round(clip.landing.airTime * fps) + 1)
  return { before: frames[pop - 1]?.state, air: frames.slice(pop, end + 1) }
}

function missedPass(air: Frame[], before: RideState | undefined, key: Key) {
  if (!air.some(f => f.state.passMissed) || !air.some(f => f.input.pass)) return ''
  if (air.some(f => f.state.kiteAngle > 58 && (f.state.passQueued || f.input.pass || f.state.passProgress))) {
    return 'Lower the kite with ' + key('down') + ' before the pop to get slack'
  }
  if (before && before.load < .55) return 'Set a firmer edge before the pop so the lines can go slack'
  if (air.some(f => f.state.barLost && f.state.loopProgress)) return 'Wait until the kite climbs out of the loop to pass'
  if (air.some(f => f.state.barLost && f.state.passProgress)) return 'Keep the kite still as the bar changes hands'
  if (air.some(f => f.state.passQueued && (f.input.sheet ?? 0) < -.45)) return 'Pull the bar in with ' + key('pull') + ' before tapping ' + key('pass')
  if (!air.some(f => f.state.passWindow > 0)) return 'Keep the kite low and still through the pop to unload the lines'
  return 'Tap ' + key('pass') + ' when the lines go slack, before the bar pulls away'
}

export function passTip(clip: Clip, device: Device) {
  if (!clip.landing.unhooked || clip.landing.passes) return ''
  const { air, before } = airFrames(clip)
  return missedPass(air,before,a=>actions[a][device])
}

function read(air: Frame[], action: string) {
  const presses: Press[] = []
  for (let i = 0; i < air.length; i++) {
    if (!pressed(air[i].input, action)) continue
    const at = i
    while (i + 1 < air.length && pressed(air[i + 1].input, action)) i++
    const held = air[i].state.time - air[at].state.time + 1 / fps
    const start = air[at].state.time - air[0].state.time
    // The rider can reach with a button and settle the stick a few frames later.
    let input = air[at].input
    if (action === 'grab' || action === 'boardOff') {
      for (let j = at; j <= Math.min(i, at + 4); j++) {
        if (air[j].input.steer || air[j].input.kite) input = air[j].input
      }
    }
    presses.push({ start, held, before: air[Math.max(0, at - 1)].state, input })
  }
  return presses
}

function missing(b: Beat, key: Key) {
  const duration = b.end - b.start
  const button = key(b.action)
  if (b.repeat) {
    if (b.action === 'loop') {
      if (b.start > 3) return 'Tap ' + b.label + ' again just after the apex'
      if (b.cue === 'Reverse loop') return 'Tap ' + b.label + ' halfway through the first dive'
      return 'Release ' + button + ' then tap ' + b.label + ' again on the climb out'
    }
    if (b.action === 'pass') return 'Tap ' + button + ' again during the first handoff'
    if (b.action === 'grab') return 'Let go of ' + button + ' before the next grab with ' + b.label
    if (b.action === 'boardOff') return 'Put the board back on, then hold ' + b.label + ' again'
    return 'Tap ' + button + ' again as the first roll finishes'
  }
  if (b.action === 'loop' && b.start > 3) return 'Tap ' + b.label + ' as you start to descend'
  if (b.action === 'pass') return 'Tap ' + b.label + (b.start < 0.3 ? ' just after the pop' : ' near the top of the pop')
  if (b.action.startsWith('spin') && duration > 0.3) {
    return 'Hold ' + b.label + ' for about ' + duration.toFixed(1) + ' s'
  }
  const verb = duration > 0.3 ? 'Hold ' : 'Tap '
  const when = b.start < 0.22 ? ' just after takeoff' : ' about ' + b.start.toFixed(1) + ' s after takeoff'
  return verb + b.label + when
}

function recovery(l: Landing, air: Frame[], before: RideState | undefined, key: Key) {
  const board = key('boardOff')
  const pass = key('pass')
  const end = air.at(-1)?.state
  switch (l.reason) {
    case 'Board still off':
      return 'Release ' + board + (end?.boardKind === 'superman' ? ' 0.8 s' : ' 0.4 s') + ' before landing to restrap'
    case 'Missed the board catch':
      return 'Keep holding ' + board + ' until the board finishes turning'
    case 'Foot out of the strap': return 'Release ' + board + ' sooner to get your front foot back in'
    case 'Still inverted': return 'Let go of ' + board + ' half a second before touchdown'
    case 'Held the grab too long': return 'Release ' + key('grab') + ' as you start to descend'
    case 'Caught an edge': return 'Ease off ' + key('steer') + ' and align with your landing track'
    case 'Hard impact': return l.unhooked ? 'Ride out downwind with the bar close'
      : 'Redirect with ' + key('down') + ' on the way down to soften the landing'
    case 'Missed the handle pass':
      if (air.length && air.every(f => f.state.kiteAngle >= 62)) return 'Lower the kite with ' + key('down') + ' before the pass'
      if (l.passes) return 'Tap ' + pass + ' again while the first pass is in progress'
      if (before && before.charge < 0.55) return 'Hold ' + key('edge') + ' until full for more time to pass'
      return 'Tap ' + pass + ' sooner so the handoff finishes before landing'
    case 'Kite missed the catch':
      if (before && before.charge < 0.65) return 'Load ' + key('edge') + ' to full for more height on the loop'
      return 'Start ' + key('loop') + ' earlier to give the kite time to catch'
    case 'Unfinished spin': {
      const front = read(air, 'spinFront').at(-1)
      const back = read(air, 'spinBack').at(-1)
      const button = key((front?.start ?? -1) > (back?.start ?? -1) ? 'spinFront' : 'spinBack')
      return 'Start ' + button + ' earlier so the board finishes the turn'
    }
    case 'Under-rotated': {
      if (before && before.charge < 0.6) return 'Hold ' + key('edge') + ' to full power for more time to roll'
      const front = read(air, 'front').at(-1)
      const back = read(air, 'back').at(-1)
      const button = key((front?.start ?? -1) > (back?.start ?? -1) ? 'front' : 'back')
      return 'Start ' + button + ' earlier with at least ' + (l.unhooked ? '0.7' : '1.1') + ' s left to roll'
    }
  }
  return ''
}

function turns(l: Landing, beat: Beat) {
  const { action, label } = beat
  const spin = action.startsWith('spin')
  const count = spin ? (action === 'spinFront' ? l.frontSpins : l.backSpins)
    : (action === 'front' ? l.frontRolls : l.backRolls)
  const duration = beat.end - beat.start
  const wanted = Math.max(1, Math.round(duration / (spin ? 0.48 : 1.08) + 0.5))
  if (count > wanted) return wanted === 1 ? 'Tap ' + label + ' once and release before the next turn'
    : 'Release ' + label + ' after about ' + duration.toFixed(1) + ' s to avoid an extra turn'
  if (count < wanted && wanted > 1) return 'Hold ' + label + ' for about ' + duration.toFixed(1) + ' s to finish the rotation'
  return ''
}

function gripAdvice(b: Beat, key: Key) {
  if (!b.press) return ''
  const { held, input } = b.press
  const board = b.action === 'boardOff'
  const actualX = Math.abs(input.steer ?? 0) > 0.4 ? Math.sign(input.steer!) : 0
  const actualY = Math.abs(input.kite ?? 0) > 0.4 ? Math.sign(input.kite!) : 0
  const targetX = Number(b.actions.includes('right')) - Number(b.actions.includes('left'))
  const targetY = Number(b.actions.includes('up')) - Number(b.actions.includes('down'))
  if (actualX !== targetX || actualY !== targetY) {
    return b.actions.length > 1 ? 'Press ' + b.label + ' together as you reach for the board'
      : 'Centre the steering before pressing ' + b.label
  }
  let need = 0.19
  if (!board) {
    if (targetX < 0 && targetY > 0) need = 0.74
  } else if (targetY < 0) need = 0.61
  else if (targetX < 0) need = targetY ? 1.02 : 0.39
  else if (targetY) need = 1.29
  else need = targetX ? 1.15 : 0.48
  if (held < need - 0.02) {
    const target = (Math.ceil(need * 10) / 10).toFixed(1)
    return 'Hold ' + key(b.action) + ' for at least ' + target + ' s. You held ' + held.toFixed(2) + ' s'
  }
  return ''
}

/** Return one adjustment per attempt. The judge accepts valid variations
 * even when a rider takes a different line from the demo. */
export function diagnosis(lesson: Trick, clip: Clip, device: Device): string {
  const l = clip.landing
  if (l.type === 'land' && lesson.match(l)) return ''
  const key: Key = action => actions[action][device]
  const unhook = lesson.group === 'Freestyle'
  if (l.unhooked !== unhook) {
    const button = device === 'touch' && !unhook ? 'Hook' : key('unhook')
    return 'Tap ' + button + (unhook ? ' on the water to unhook' : ' on the water to hook back in')
  }

  const { air, before } = airFrames(clip)
  if (unhook && !l.passes) {
    const tip = missedPass(air,before,key)
    if (tip) return tip
  }
  if (l.type === 'crash') {
    const hint = recovery(l, air, before, key)
    if (hint) return hint
  }
  if (unhook && lesson.family === 'Powered' && !l.passes &&
      ['Unhooked Pop','Unhooked Front Roll'].includes(l.name) && before?.charge && before.charge >= .84) {
    if (before.kiteAngle > 55) return 'Lower the kite with ' + key('down') + ' to let the board extend'
    if (air.some(f => (f.input.sheet ?? 0) > .5)) return 'Let your arms extend before pulling in to your hip'
    return 'Cut harder upwind and release before the edge fades'
  }
  const edge = key('edge')
  const high = lesson.family === 'Megaloops' || lesson.id === 'boost'
  const short = unhook ? l.airTime < 1.2 : l.airTime < 2.5 || (high && l.peak < 8)
  if (short && before?.stalling) return 'Release ' + edge + ' as the meter fills, before power fades'
  if (short && before && before.charge < 0.84) return 'Hold ' + edge + ' until the meter fills before releasing'
  if (!unhook && short && before && before.kiteAngle < 65) return 'Send the kite up with ' + key('up') + ' just before the pop'
  if (lesson.id === 'boost') return 'Build more speed before loading ' + edge

  const seen = new Map<string, number>()
  const beats: Beat[] = lesson.sequence.filter(s => s.start >= 0).map(s => {
    const action = s.actions.at(-1)!
    const index = seen.get(action) ?? 0
    seen.set(action, index + 1)
    return { ...s, action, label: chord(s, device, key), press: read(air, action)[index], repeat: index > 0 }
  })
  const beat = (action: string) => beats.find(b => b.action === action)
  const loop = beat('loop')
  const pass = beat('pass')
  const roll = beat('back') ?? beat('front')
  const grip = beat('grab') ?? beat('boardOff')
  const spin = beat('spinFront') ?? beat('spinBack')
  const id = lesson.id

  for (const b of beats) {
    if (b.press) continue
    if (id.includes('late') && b.start > 1.5) return 'Tap ' + b.label + ' just as the kite catches you'
    if (id.includes('doobie') && (b.action === 'front' || b.action === 'loop')) {
      return 'Hold ' + key('front') + ' as you tap ' + key('loop') + ' just off the water'
    }
    if (id.includes('boogie') && b.action === 'front' && loop) return 'Tap ' + b.label + ' about 0.2 s after ' + loop.label
    if (b.action.startsWith('spin') && pass) return 'Tap ' + b.label + ' as the bar changes hands'
    return missing(b, key)
  }
  if (unhook && !pass && l.passes) return 'Skip ' + key('pass') + ' and ride out without a handle pass'
  if (unhook && !roll && !pass && (l.frontRolls || l.backRolls)) {
    return 'Skip ' + key(l.frontRolls ? 'front' : 'back') + ' and let the raley extend without rolling'
  }
  if (unhook && !spin && !pass && (l.frontSpins || l.backSpins)) {
    return 'Skip ' + key(l.frontSpins ? 'spinFront' : 'spinBack') + ' and land with the same foot forward'
  }
  if (id === 'double-sbend') return 'Tap ' + key('front') + ' again just as the first S-bend finishes'
  if (pass?.press) {
    if (roll && l.passRoll !== (roll.action === 'front' ? 1 : -1)) {
      return 'Start ' + roll.label + ' before the first ' + key('pass') + ' to pass out of the roll'
    }
    if (!roll && l.passRoll) return 'Pop a straight raley before ' + pass.label + ', without rolling'
    if (id.startsWith('slim') && !l.slim) return 'Tap ' + pass.label + ' within 0.3 s of starting the front roll'
    if (!id.startsWith('slim') && l.slim) return 'Tap ' + pass.label + ' later, as the front roll comes around'
    const frontside = pass.actions.includes('right') || (roll?.action === 'front' && !pass.actions.includes('left'))
    if (l.passSide !== (frontside ? -1 : 1)) {
      return pass.actions.length > 1 ? 'Tap ' + pass.label + ' together for the correct passing side'
        : 'Centre the steering before tapping ' + pass.label
    }
    if (seen.get('pass') === 2 && l.passes < 2) {
      return 'Tap ' + key('pass') + ' again during the first transfer'
    }
    if (spin && l.passes === 2) return 'Use one ' + key('pass') + ' then ' + spin.label + ' for the extra half turn'
  }
  if (loop?.press) {
    const reverse = beats.find(b => b.cue === 'Reverse loop')
    if (reverse?.press && !l.sLoops) {
      if ((loop.press.input.steer ?? 0) < -0.4) return 'Centre the steering before the first ' + loop.label
      const p = reverse.press.before.loopProgress
      if ((reverse.press.input.steer ?? 0) >= -0.4) return 'Tap ' + reverse.label + ' together to reverse the dive'
      return p > 0 && p < 0.31 ? 'Wait for a third of the dive before ' + reverse.label
        : 'Tap ' + reverse.label + ' sooner, just before halfway through the dive'
    }
    if (loop.actions.includes('left') && !l.contras) return 'Tap ' + loop.label + ' together to reverse the steering hand'
    if (id === 'heli' || id === 'loop-heli') {
      if (!l.helis) return 'Wait until you start descending to tap ' + key('loop')
      if (id === 'loop-heli' && !l.loops) return 'Start the first ' + key('loop') + ' on the climb'
    }
    if ((id === 'double' || id === 'double-board') && l.loops < 2) {
      return l.sLoops ? 'Centre the steering before tapping ' + key('loop') + ' again'
        : 'Tap ' + key('loop') + ' again sooner, as the kite climbs out'
    }
    if (loop.start > 0.75 && loop.start < 3 && l.megaloops) return 'Wait about 1 s after takeoff before tapping ' + loop.label
    if (loop.start < 3 && !l.loops) return 'Tap ' + loop.label + ' on the climb, before the apex'
    if (high && !l.megaloops && id !== 'combo' && !id.startsWith('late') && id !== 'double-board') {
      if (loop.press.start >= 0.73) {
        return 'Tap ' + loop.label + ' earlier, before 0.7 s. Yours was at ' + loop.press.start.toFixed(2) + ' s'
      }
      return 'Build speed and pop at full power with ' + edge
    }
    if (id.includes('late')) {
      const late = beats.find(b => b.start > 1.5)
      const caught = air.find(f => f.events.some(e => e.type === 'catch'))
      if (late?.press && !l.lateBackRolls && !l.lateFrontRolls) {
        return !caught || late.press.start < caught.state.time - air[0].state.time ? 'Wait for the kite to catch before tapping ' + late.label
          : 'Tap ' + late.label + ' within a second of the kite catching'
      }
    }
    if (id.includes('doobie') && !l.doobies) return 'Start ' + key('front') + ' and ' + loop.label + ' together and hold ' + key('front') + ' into the dive'
    if (id.includes('boogie') && !l.boogies) return 'Tap ' + key('front') + ' about 0.2 s after ' + loop.label + ' to invert in the dive'
    if (id === 'contra-front' && l.boogies) return 'Start ' + key('front') + ' just before pulling ' + loop.label
    if (id === 'double-contra' && l.contras < 2) return 'Use ' + loop.label + ' again as the kite climbs out'
    if (!loop.actions.includes('left') && l.contras && !l.sLoops) return 'Centre the steering before the first ' + loop.label
    if (!reverse && l.sLoops) return 'Tap ' + loop.label + ' once and let the kite complete its dive'
  }

  for (const b of beats) {
    if (b.action === 'grab' || b.action === 'boardOff') {
      const hint = gripAdvice(b, key)
      if (hint) return hint
    }
    if (b.action.startsWith('spin') || (b.action === 'front' || b.action === 'back') && !unhook) {
      const hint = turns(l, b)
      if (hint) return hint
    }
  }
  if (grip) {
    if (seen.get(grip.action) === 2) return 'Let go of ' + key(grip.action) + ' completely between the two moves'
    if (loop) return 'Keep ' + key(grip.action) + ' held through the pull of the loop'
    if (roll) return 'Keep ' + key(grip.action) + ' held through the inversion of the roll'
    if (spin) return 'Start ' + key(grip.action) + ' before ' + spin.label + ' and hold through the turn'
    if (unhook) return 'Start ' + grip.label + ' while the raley is still extended'
    return 'Hold ' + grip.label + ' together until the pose is fully extended'
  }
  if (spin && l.frontSpins && l.backSpins) return 'Use ' + spin.label + ' alone without reversing the spin'
  if (loop && roll) return 'Start ' + roll.label + ' as ' + loop.label + ' dives to invert through the pull'
  if (loop && spin) return 'Start ' + spin.label + ' just as the kite begins to dive'
  if (roll) return 'Tap ' + roll.label + ' as you leave the water to start the roll'
  if (spin) return 'Tap ' + spin.label + ' as your legs swing back under you'
  if (pass) return 'Tap ' + pass.label + ' at the top of the pop to transfer the bar'
  if (loop) return 'Tap ' + loop.label + ' early and give the kite time to catch'
  return 'Load ' + edge + ' and ride out a straight raley'
}
