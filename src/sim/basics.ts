import { grab, lesson, linked, roll, spin, took, type Trick } from './lesson'
import { grabKinds, grabNames, type GrabKind } from './style'

const grips: Record<GrabKind, string> = {
  tail: 'Pull in the back knee and catch the tail with your back hand. Hold through the top and release on the way down.',
  nose: 'Bend the front knee and extend your back leg. Reach to the nose with your front hand, then let go before touchdown.',
  indy: 'Bring both knees up. Take your back hand off the bar and grab the toe edge between the straps.',
  mute: 'Use the front hand on the toe edge between your feet. Keep the grip until the board kicks out.',
  melon: 'Reach behind your front leg for the heel edge. Hold to push the board forward, then open up for the landing.',
  method: 'Catch the heel rail with the front hand and hold. Let the board swing up behind you as you arch through the apex.',
  seatbelt: 'Reach across your body with the front hand to grab the tail. Hold to extend the pose and release before the water.',
  stalefish: 'Reach behind the rear leg with your back hand and catch the heel edge between the bindings.',
}

const grabs: Trick[] = grabKinds.map((kind, index) =>
  lesson('Grabs', index < 3 ? 1 : 2, kind === 'tail' ? 'grab' : kind, grabNames[kind] + ' grab',
    grips[kind], l => took(l, kind) && (kind !== 'method' || l.tweaked), grab(kind)))

const spins: Trick[] = []
for (const n of [1, 2, 3, 4]) {
  for (const sign of [1, -1]) {
    const side = sign > 0 ? 'Frontside' : 'Backside'
    const degrees = n * 180
    const how = [
      'Tap once. The board turns half a turn and stays there on the way out. Another half turn on the next jump brings it back.',
      'Hold past the first 180°, then release as the second half starts. Let the board come all the way round.',
      'Hold through a full turn and start a third half turn. Release for a toeside ride-out.',
      'Carry the spin through three half turns. Release just after the fourth begins and spot the landing.',
    ][n - 1]
    spins.push(lesson('Rotations', n === 1 ? 1 : n < 4 ? 2 : 3,
      (sign > 0 ? 'fs' : 'bs') + degrees, side + ' ' + degrees, how,
      l => l.frontSpins === (sign > 0 ? n : 0) && l.backSpins === (sign < 0 ? n : 0), spin(0.38, n * sign)))
  }
}

export const basics: Trick[] = [
  lesson('Foundations', 1, 'boost', 'Boost',
    'Hold the edge until the meter lights up, then release. Assist sends the kite to twelve. At Big Bay, release on a cyan kicker cue for extra lift.',
    l => l.peak >= 3),
  lesson('Foundations', 1, 'back', 'Back roll',
    'Pop, then tap back roll once. Hold to keep rotating. Give the board time to come back under you.',
    l => l.backRolls > 0, roll(0.38, 'back')),
  lesson('Foundations', 1, 'front', 'Front roll',
    'Send a jump and tuck forward over your leading shoulder. One tap starts a single rotation.',
    l => l.frontRolls > 0, roll(0.45, 'front')),

  ...grabs,
  lesson('Grabs', 2, 'double-grab', 'Tail + nose grab',
    'Catch the tail early. Let go completely before changing hands to grab the nose near the top.',
    l => took(l, 'tail') && took(l, 'nose'), grab('tail', 0.32, 1.1), grab('nose', 1.55, 2.6)),
  lesson('Grabs', 2, 'indy-back', 'Indy back roll',
    'Start the back roll and catch the toe rail with your back hand. Keep the grab while upside down.',
    l => l.backRolls > 0 && took(l, 'indy') && linked(l, 'grabRoll'),
    roll(0.32, 'back'), grab('indy', 0.42, 1.8)),
  lesson('Grabs', 2, 'mute-front', 'Mute front roll',
    'Roll forward with the board pulled in. Grip the toe rail with your front hand through the inversion.',
    l => l.frontRolls > 0 && took(l, 'mute') && linked(l, 'grabRoll'),
    roll(0.4, 'front'), grab('mute', 0.5, 1.6)),
  lesson('Grabs', 3, 'method-360', 'Method 360',
    'Start the method and hold the heel edge. Keep the board high through a full frontside spin.',
    l => l.frontSpins === 2 && took(l, 'method') && linked(l, 'grabSpin'),
    grab('method', 0.42, 2.35), spin(1.1, 2)),

  ...spins,
  lesson('Rotations', 2, 'double-back', 'Double back roll',
    'Hold back roll through the first turn. Let go as the next inversion starts.',
    l => l.backRolls === 2, roll(0.3, 'back', 2)),
  lesson('Rotations', 2, 'double-front', 'Double front roll',
    'Tuck over the front shoulder and keep rolling. Release during the second turn.',
    l => l.frontRolls === 2, roll(0.3, 'front', 2)),
  lesson('Rotations', 3, 'triple-back', 'Triple back roll',
    'Get a strong release and start the first back roll early. Keep rotating through two turns and release during the third.',
    l => l.backRolls === 3, roll(0.22, 'back', 3)),
  lesson('Rotations', 3, 'triple-front', 'Triple front roll',
    'Hold a tight tuck over the front shoulder. Release just after the second roll comes around.',
    l => l.frontRolls === 3, roll(0.22, 'front', 3)),
  lesson('Rotations', 2, 'back-to-toe', 'Back roll to toeside',
    'As the back roll comes around, tap a frontside half turn. Ride away on the toe edge.',
    l => l.backRolls === 1 && l.frontSpins === 1, roll(0.35, 'back'), spin(1.09, 1)),
  lesson('Rotations', 2, 'front-to-toe', 'Front roll to toeside',
    'Throw the front roll first. Add a frontside 180° just as the board drops back below you.',
    l => l.frontRolls === 1 && l.frontSpins === 1, roll(0.35, 'front'), spin(1.09, 1)),
  lesson('Rotations', 3, 'rewind', 'Frontside rewind',
    'Tap a frontside half turn, pause at toeside, then unwind with a backside half turn before landing.',
    l => l.frontSpins === 1 && l.backSpins === 1, spin(0.45, 1), spin(1.9, -1)),
]
