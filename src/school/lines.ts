import type { RideState } from '../sim'

/** The same cues drive the dial, the thumb controls and slow-motion review.
 * A charged button alone cannot make a flat rail or a loose line ready. */
export function releaseReady(s: RideState, boost = false, cross = false) {
  if (s.phase !== 'ride' || s.stalling || s.hookBlocked || s.charge < .93 || s.load < .78) return false
  if (cross) return true
  if (s.unhooked) return !boost && s.kiteAngle <= 55
  return boost ? s.kiteAngle >= 70 && s.send >= .5 && s.sheet >= .84 : s.kiteAngle >= 68
}

export function hookName(s: RideState) {
  if (s.hookBlocked) return 'Under load'
  if (s.hookBlend > 0 && s.hookBlend < 1) return s.unhooked ? 'Unhooking' : 'Hooking in'
  return s.hookBlend >= .5 ? 'Unhooked' : 'Hooked in'
}

export function passReady(s: RideState) {
  if (s.phase !== 'air' || !s.unhooked || s.airTime < .1 || !s.passWindow ||
      s.passQueued || s.passProgress || s.passes >= 2 || s.grab || s.spinProgress) return false

  // The rig checks whether the exchange can begin this instant. A cue
  // must leave time for input, drawing the bar in, then the handoff.
  const exiting = s.loopProgress > .65 || s.loops > 0
  const slack = exiting ? Math.max(s.slack, .85 * s.load) : s.slack
  const pull = Math.max(0, s.barPull - .10) // allow a thumb to leave Pull for Pass
  const draw = Math.max(0, 1 - pull / .65, (s.barReach - .44) / .56)
  const delay = .025 + (.18 - .08 * slack) * draw
  const left = (s.vy + Math.sqrt(s.vy * s.vy + 18.1 * s.y)) / 9.05
  if (left < delay + (s.passes ? .40 : .54)) return false

  // A low loop unloads on exit. A loop climbing back to a high kite
  // can produce a brief false opening before the lines tighten again.
  if (exiting) {
    const exitAngle = s.kiteAngle + (s.loopProgress ? 100 * (1 - s.loopProgress) : 0)
    const pressureLimit = Math.max(.42, .60 - .09 * Math.max(0, exitAngle - 45))
    return s.slack > .45 && s.tension < pressureLimit
  }
  // Reserve more slack as the board falls away from the kite. The
  // second pass is quicker and can finish a little later on descent.
  const down = 9.05 * delay - s.vy
  const high = Math.max(0, s.kiteAngle - 45) * .28
  if (down + high > (s.passes ? 2.9 : 2.3)) return false
  return s.passWindow > .025 && s.slack > Math.max(.28, .36 + (down + .45) * (.05 + .7 * delay))
}

export function level(s: RideState) {
  // During a pass the useful information is how close the bar is.
  if (s.phase === 'air' && s.unhooked) {
    if (s.passMissed && !s.passWindow) return 0
    if (s.passQueued || s.passProgress) return 1 - s.barReach
    if (s.passes) return s.tension
    return s.slack
  }
  return s.phase === 'ride' && s.charge ? s.load : s.tension
}

export function blindLanding(s: RideState) {
  return s.unhooked && s.backSpins > 0 && s.spinYaw * s.tack > 0 && !s.passProgress && !s.grab &&
    (s.phase === 'air' || (s.phase === 'ride' && s.compression > 0))
}

export function flightLabel(s: RideState) {
  if (s.unhooked) {
    if (s.barLost) return 'Bar lost'
    if (s.passMissed && !s.passWindow) return 'Missed pass'
    if (s.passProgress > 0) return s.passProgress < .6 ? 'At the hip' : 'Regrip'
    if (s.passQueued) return s.tension > .64 ? 'Under load' : 'Pulling in'
    if (blindLanding(s)) return 'Land blind'
    if (s.passes) return s.passes > 1 ? 'Two passes' : 'Bar caught'
    if (passReady(s)) return s.barReach < .44 ? 'At the hip' : 'Slack'
    if (s.loopProgress) return s.tension > .78 ? 'Powered' : 'Unloading'
    if (s.vy < -1.4) return 'Ride out'
    if (s.kiteAngle > 58) return 'High kite'
    return s.slack > .26 ? 'Unloading' : 'Arms loaded'
  }
  if (s.loopProgress) return s.loopProgress < .55 ? 'Power stroke' : 'Climbing'
  if (s.sheet < .34) return 'Bar out'
  if (s.sheet > .91) return 'Sheeted in'
  if (s.vy < 0 && s.kiteAngle < 72) return 'Redirect'
  return s.kicker >= .2 ? 'Wave kicker' : 'Harness'
}

export function edgeLabel(s: RideState, cross: boolean, boost = false) {
  if (s.stalling) return s.sheet > .92 && !s.unhooked ? 'Ease the bar' : 'Power fading'
  if (cross && releaseReady(s, false, true)) return 'Loaded'
  if (s.unhooked && s.kiteAngle > 55) return 'Lower kite'
  if (!s.unhooked && s.charge > .66 && s.kiteAngle < 68 && !cross) return 'Send high'
  if (boost && !s.unhooked && s.charge > .66) {
    if (s.kiteAngle < 70) return 'Send high'
    if (s.send < .5) return 'Start lower'
    if (s.sheet < .84) return 'Pull in'
  }
  if (releaseReady(s,boost)) return s.kicker >= .25 ? 'Kicker · Release' : s.unhooked ? 'Release · Pop' : 'Release · Boost'
  if (s.charge >= .93 && s.load < .65) {
    return s.sheet < .35 ? 'Sheet in' : 'Set the edge'
  }
  return (s.unhooked ? 'Pop ' : 'Load ') + Math.round(s.load * 100) + '%'
}
