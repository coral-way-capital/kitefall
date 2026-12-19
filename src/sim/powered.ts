import type { Landing } from '../sim'
import { grab, lesson, linked, loop, pass, roll, spin, took, type LessonStep, type Trick } from './lesson'

const front = roll(0.06, 'front')
const back = roll(0.06, 'back')
const lateSpin = spin(0.78, 1)
const blindSpin = spin(0.78, -1)
const unhookedLoop = loop(0.02)
const straight = (l: Landing) => linked(l, 'extension') && !l.passes && !l.backRolls && !l.frontRolls
const bend = (l: Landing) => linked(l, 'extension') && l.frontRolls > 0 && linked(l, 'firstBend')
const cleanExit = (l: Landing) => !l.frontSpins && !l.backSpins

export const powered: Trick[] = [
  lesson('Powered', 1, 'raley', 'Raley',
    'Bear off, unhook and cut back upwind with the kite low. Release off the rail and let your arms extend until the board trails behind you. Ride out downwind.',
    l => straight(l) && cleanExit(l)),
  lesson('Powered', 2, 'sbend', 'S-bend',
    'Pop hard with the kite low. Start a front roll right after takeoff to spin through a stretched raley.',
    l => bend(l) && !l.slim, front),
  lesson('Powered', 2, 'powered-back', 'Unhooked back roll',
    'Load against the kite and tip backwards straight off the water. Keep both hands on the bar and bring your feet under you.',
    l => l.backRolls === 1 && !l.passes && cleanExit(l), back),
  lesson('Powered', 2, 'krypt', 'Krypt',
    'Extend into a raley. As your legs come down, turn frontside through 180° and land toeside.',
    l => straight(l) && l.frontSpins === 1, lateSpin),
  lesson('Powered', 2, 'raley-blind', 'Raley to blind',
    'Keep the kite low through the raley. Pull the bar to the hip and turn backside through 180° for a blind landing.',
    l => straight(l) && l.backSpins === 1, blindSpin),
  lesson('Powered', 2, 'indy-raley', 'Indy raley',
    'Pop into the extension and use the rear hand to grab the toe edge. Release as your legs come back under you.',
    l => straight(l) && took(l, 'indy') && linked(l, 'raleyIndy'), grab('indy', 0.18, 0.85)),
  lesson('Powered', 3, 'hoochie', 'Hoochie Glide',
    'Reach behind the front leg into a method as the raley stretches out. Release the heel edge for a clean landing.',
    l => straight(l) && took(l, 'method') && linked(l, 'raleyMethod'), grab('method', 0.12, 0.97)),
  lesson('Powered', 3, 'back-blind', 'Back to blind',
    'Throw a powered back roll. As the roll finishes, pull into a backside half turn and keep the bar low.',
    l => !l.passes && l.backRolls === 1 && l.backSpins === 1, back, blindSpin),
  lesson('Powered', 3, 'revert', 'Roll to revert',
    'Initiate the back roll at takeoff. Turn your hips frontside on the way down for a toeside ride-out.',
    l => !l.passes && l.backRolls === 1 && l.frontSpins === 1, back, lateSpin),
  lesson('Powered', 3, 'sbend-blind', 'S-bend to blind',
    'Throw the S-bend as you release. Let the board come around, then finish with a backside half turn.',
    l => bend(l) && !l.passes && l.frontRolls === 1 && l.backSpins === 1, front, blindSpin),
  lesson('Powered', 3, 'sbend-toe', 'S-bend to toeside',
    'Start the S-bend early. Open up to face the kite and turn frontside through 180° at the exit.',
    l => bend(l) && !l.passes && l.frontRolls === 1 && l.frontSpins === 1, front, lateSpin),
  lesson('Powered', 4, 'double-sbend', 'Double S-bend',
    'Unhook with speed. Tap front roll as you pop, let go and tap again as soon as the first S-bend finishes.',
    l => bend(l) && linked(l, 'secondBend') && l.frontRolls === 2 && !l.passes, roll(0.01, 'front'), roll(0.73, 'front')),
  lesson('Powered', 3, 'loop-raley', 'Kiteloop raley',
    'Loop straight off the water with the kite low. Extend through the pull and bring your feet back under you.',
    l => l.loops > 0 && straight(l) && linked(l, 'raleyLoop'), unhookedLoop),
  lesson('Powered', 3, 'f16', 'F-16',
    'Start the unhooked loop the moment you pop. Throw a back roll into the pull and unwind before the board touches down.',
    l => l.loops > 0 && !l.contras && l.backRolls > 0 && !l.passes && linked(l, 'backLoop'),
    unhookedLoop, roll(0.12, 'back')),
]

type PassLine = {
  id: string
  name: string
  five: string
  description: string
  base: LessonStep[]
  side: -1 | 1
  match: (l: Landing) => boolean
}

/** The first actual transfer fixes the family, even with a buffered pass. */
const lines: PassLine[] = [
  {
    id: 'blind', name: 'Blind Judge 3', five: 'Blind Judge 5', side: 1,
    description: 'Pop with the kite low. As the lines go slack, tap Pass to pull in to your hip. Turn and catch the bar behind your back.',
    base: [pass(0.43)], match: l => !l.passRoll,
  },
  {
    id: '313', name: 'Frontside 313', five: 'Frontside 315', side: -1,
    description: 'Start from a raley. Pull the bar to the opposite hip and make a frontside pass for a full 360°.',
    base: [pass(0.41, 'right')], match: l => !l.passRoll,
  },
  {
    id: 'kgb', name: 'KGB', five: 'KGB 5', side: 1,
    description: 'Throw a back roll straight off the pop, then pass the bar mid-rotation. Timing matters in the short unhooked flight.',
    base: [back, pass(0.45)], match: l => l.passRoll === -1,
  },
  {
    id: 'back-mobe', name: 'Back Mobe', five: 'Back Mobe 5', side: -1,
    description: 'Drive the back roll off the rail. Turn frontside into the handle pass as your hips come up.',
    base: [back, pass(0.41, 'right')], match: l => l.passRoll === -1,
  },
  {
    id: 'smobe', name: 'S-mobe', five: 'S-Mobe 5', side: -1,
    description: 'Start an S-bend on takeoff. Pass the bar behind your back as your board comes around, and bend into the landing.',
    base: [front, pass(0.43)], match: l => l.passRoll === 1 && !l.slim,
  },
  {
    id: 'front-mobe', name: 'Front Mobe', five: 'Front Mobe 5', side: 1,
    description: 'Rotate forward on release. Pull into the backside pass as the board comes around to finish the front mobe.',
    base: [front, pass(0.4, 'left')], match: l => l.passRoll === 1 && !l.slim,
  },
  {
    id: 'slim', name: 'Slim Chance', five: 'Slim Chance 5', side: -1,
    description: 'Pop into a front roll. Call the frontside pass almost immediately to hold the inversion through the transfer.',
    base: [front, pass(0.21, 'right')], match: l => l.passRoll === 1 && l.slim,
  },
]

function transfer(l: Landing, line: PassLine) {
  return l.passes > 0 && l.passSide === line.side && line.match(l)
}

export const passes: Trick[] = [
  ...lines.map(line =>
    lesson('Handle passes', line.base.length === 1 ? 2 : 3, line.id, line.name,
      line.description, l => transfer(l, line), ...line.base)),
  ...lines.map(line => {
    const side = line.side > 0 ? 'backside' : 'frontside'
    return lesson('Handle passes', 4, line.id === '313' ? '315' : line.id + '-5', line.five,
      'Start a ' + line.name + '. As the bar changes hands, tap a ' + side + ' half turn to carry the same rotation through 540°.',
      l => transfer(l, line) && l.passes === 1 && (line.side > 0 ? l.backSpins : l.frontSpins) === 1,
      ...line.base, line.side > 0 ? blindSpin : lateSpin)
  }),
  lesson('Handle passes', 3, 'double-pass', 'Double pass',
    'Pop with speed. Tap pass just after takeoff, then tap again as the bar comes around your back. Get both transfers in before touchdown.',
    l => l.passes === 2, pass(0.05), pass(0.57)),
  lesson('Handle passes', 4, '313-double', 'Frontside double pass',
    'Reach for the opposite hip early in a raley. Tap pass again during the transfer to continue the frontside rotation.',
    l => l.passes === 2 && !l.passRoll && l.passSide === -1, pass(0.13, 'right'), pass(0.6)),
  lesson('Handle passes', 4, 'kgb-double', 'KGB double pass',
    'Start the back roll tight to the pop. Queue the first transfer early, then reach around a second time.',
    l => l.passes === 2 && l.passRoll === -1 && l.passSide === 1, back, pass(0.24), pass(0.67)),
  lesson('Handle passes', 4, 'smobe-double', 'S-Mobe double pass',
    'Start the S-bend straight off the water. Tap pass on the way up and again while the bar changes hands.',
    l => l.passes === 2 && l.passRoll === 1 && l.passSide === -1 && !l.slim,
    front, pass(0.25), pass(0.67)),
  lesson('Handle passes', 4, 'loop-blind', 'Kiteloop backside pass',
    'Pop and loop immediately. Call the backside pass through the pull so it starts as the kite releases line tension.',
    l => l.loops > 0 && !l.passRoll && l.passes > 0 && l.passSide === 1, unhookedLoop, pass(0.55)),
  lesson('Handle passes', 4, 'loop-313', 'Kiteloop frontside pass',
    'Loop straight off the water. Pull to the opposite hip and call the frontside transfer before the kite climbs.',
    l => l.loops > 0 && !l.passRoll && l.passes > 0 && l.passSide === -1, unhookedLoop, pass(0.55, 'right')),
  lesson('Handle passes', 4, 'loop-kgb', 'Kiteloop KGB',
    'Pop into an unhooked loop and invert backwards. Tap pass through the roll so the handle transfers on the catch.',
    l => l.loops > 0 && l.passRoll === -1 && l.passes > 0 && l.passSide === 1,
    unhookedLoop, roll(0.12, 'back'), pass(0.52)),
]
