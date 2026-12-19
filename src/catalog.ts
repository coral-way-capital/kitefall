import type { Landing, RideInput } from './sim'

export const spots = {
  lagoon: {
    name: 'Taíba Lagoon', region: 'Brazil', wind: 24, gust: 4, size: 10,
    water: 'Flat water', description: 'Shallow water and steady wind for powered freestyle.',
  },
  cape: {
    name: 'Big Bay', region: 'South Africa', wind: 36, gust: 7, size: 8,
    water: 'Heavy chop', description: 'Strong gusts and rolling kickers for the biggest sends.',
  },
  sunset: {
    name: 'Los Lances', region: 'Spain', wind: 29, gust: 6, size: 9,
    water: 'Small swell', description: 'Warm evening light and long, fast reaches off Tarifa.',
  },
} as const
export type Spot = keyof typeof spots
export const spotKeys = Object.keys(spots) as Spot[]

export const modes = {
  free: {
    name: 'Free ride', seconds: 0, target: 0, icon: 'wave',
    description: 'Open water. Ride as long as you like.',
  },
  big: {
    name: 'Big air', seconds: 120, target: 7500, icon: 'air',
    description: 'Three best hooked jumps · Aim for 7,500 pts',
  },
  style: {
    name: 'Freestyle', seconds: 90, target: 5500, icon: 'loop',
    description: 'Three different unhooked tricks · Aim for 5,500 pts',
  },
  cross: {
    name: 'Kitecross', seconds: 120, target: 0, icon: 'flag',
    description: 'Clear 12 gates · Jump the tubes · +5 s per miss',
  },
} as const
export type Mode = keyof typeof modes
export const modeKeys = Object.keys(modes) as Mode[]
export const cameras = ['Chase', 'Wide', 'Rail', 'Helmet', 'Lines'] as const
export type CameraName = typeof cameras[number]
export const gear = {
  Coral: ['#ff4821', '#ff651b', '#e62415'],
  Citrus: ['#d7ff29', '#fff73e', '#70d622'],
  Glacier: ['#18dfff', '#97faff', '#0076f5'],
  Orchid: ['#ca65ff', '#ff59da', '#873aff'],
} as const
export type Gear = keyof typeof gear
export const gearKeys = Object.keys(gear) as Gear[]
export type Quality = 'auto' | 'high' | 'low'
export type Device = 'keys' | 'pad' | 'touch'
export type Trick = {
  id: string
  name: string
  group: 'Basics' | 'Big air' | 'Freestyle'
  instructions: string
  actions: string[]
  match: (landing: Landing) => boolean
  // Seconds from takeoff, or negative while loading.
  demo?: (t: number) => RideInput
}

export const tricks: Trick[] = [
  {
    id: 'boost', name: 'Boost', group: 'Basics',
    instructions: 'Hold the edge until the meter lights up, then release. Assist sends the kite to twelve. At Big Bay, release on a cyan kicker cue for extra lift.',
    actions: ['edge'], match: l => !l.unhooked && l.peak >= 3,
  },
  {
    id: 'grab', name: 'Tail grab', group: 'Basics',
    instructions: 'Boost, pull your knees in and hold the grab through the top of the jump. Release as you descend.',
    actions: ['edge', 'grab'], match: l => l.grabbed,
    demo: t => ({ grab: t > 0.4 && t < 2.2 }),
  },
  {
    id: 'back', name: 'Back roll', group: 'Basics',
    instructions: 'Pop, then tap back roll once. Hold to keep rotating. Give the board time to come back under you.',
    actions: ['edge', 'back'], match: l => l.backRolls > 0,
    demo: t => ({ roll: t > 0.38 && t < 0.52 ? -1 : 0 }),
  },
  {
    id: 'front', name: 'Front roll', group: 'Basics',
    instructions: 'Send a jump and tuck forward over your leading shoulder. One tap starts a single rotation.',
    actions: ['edge', 'front'], match: l => !l.unhooked && l.frontRolls > 0,
    demo: t => ({ roll: t > 0.45 && t < 0.58 ? 1 : 0 }),
  },
  {
    id: 'loop', name: 'Kiteloop', group: 'Big air',
    instructions: 'Build speed and boost. Tap loop on the way up. Let the kite pull you forward, climb and catch you before landing.',
    actions: ['edge', 'loop'], match: l => l.loops > 0,
    demo: t => ({ loop: t > 0.8 && t < 1 }),
  },
  {
    id: 'mega', name: 'Megaloop', group: 'Big air',
    instructions: 'Time a strong takeoff in high wind. Commit to a loop early in the climb so the kite dives below you. Save height for the catch.',
    actions: ['edge', 'loop'], match: l => l.megaloops > 0,
    demo: t => ({ loop: t > 0.18 && t < 0.4 }),
  },
  {
    id: 'heli', name: 'Heliloop', group: 'Big air',
    instructions: 'Keep the kite overhead. Just after the apex, loop to regain line tension and slow your descent.',
    actions: ['edge', 'loop'], match: l => l.helis > 0,
    demo: t => ({ loop: t > 3.55 && t < 3.8 }),
  },
  {
    id: 'double', name: 'Double loop', group: 'Big air',
    instructions: 'Go high. Initiate the first loop as soon as you leave the water, then loop again as the kite climbs out of the first dive.',
    actions: ['edge', 'loop', 'loop'], match: l => l.loops >= 2,
    demo: t => ({ loop: (t > 0.11 && t < 0.3) || (t > 1.52 && t < 1.75) }),
  },
  {
    id: 'board', name: 'Board off', group: 'Big air',
    instructions: 'Hold board off to pull your feet out of the straps. Let go well before touchdown to put the board back on.',
    actions: ['edge', 'boardOff'], match: l => l.boardRemoved,
    demo: t => ({ boardOff: t > 0.55 && t < 2.65 }),
  },
  {
    id: 'combo', name: 'Loop + roll', group: 'Big air',
    instructions: 'Boost and initiate a loop. Throw a back roll while the lines are pulling. Finish the rotation before the water comes up.',
    actions: ['edge', 'loop', 'back'], match: l => l.loops > 0 && l.backRolls > 0,
    demo: t => ({ loop: t > 0.42 && t < 0.7, roll: t > 0.6 && t < 0.75 ? -1 : 0 }),
  },
  {
    id: 'boogie', name: 'Megaloop Boogie', group: 'Big air',
    instructions: 'Loop just after a big takeoff. Start a front roll a beat later. You need to be upside down when the kite dives below you.',
    actions: ['edge', 'loop', 'front'], match: l => l.boogies > 0,
    demo: t => ({ loop: t > 0.18 && t < 0.4, roll: t > 0.37 && t < 0.52 ? 1 : 0 }),
  },
  {
    id: 'late', name: 'Late Back Roll', group: 'Big air',
    instructions: 'Loop on the way up. Wait through the pull. As the kite catches you, tap back roll and give the board time to come around.',
    actions: ['edge', 'loop', 'back'], match: l => l.lateBackRolls > 0,
    demo: t => ({ loop: t > 0.18 && t < 0.4, roll: t > 1.95 && t < 2.12 ? -1 : 0 }),
  },
  {
    id: 'raley', name: 'Raley', group: 'Freestyle',
    instructions: 'Unhook on the water. Keep the kite low, load the rail and release to extend the board behind you. Bring your feet back down for the landing.',
    actions: ['unhook', 'edge'], match: l => l.unhooked && !l.passes && !l.frontRolls && !l.backRolls,
  },
  {
    id: 'blind', name: 'Blind Judge 3', group: 'Freestyle',
    instructions: 'Pop a raley, then tap pass near the top. Pull the bar to your hip, turn and take it behind your back with the other hand.',
    actions: ['unhook', 'edge', 'pass'], match: l => l.unhooked && l.passes > 0 && l.passRoll === 0,
    demo: t => ({ pass: t > 0.43 && t < 0.59 }),
  },
  {
    id: 'sbend', name: 'S-bend', group: 'Freestyle',
    instructions: 'Pop hard with the kite low. Start a front roll right after takeoff to spin through a stretched raley.',
    actions: ['unhook', 'edge', 'front'], match: l => l.unhooked && l.frontRolls > 0,
    demo: t => ({ roll: t > 0.08 && t < 0.23 ? 1 : 0 }),
  },
  {
    id: 'kgb', name: 'KGB', group: 'Freestyle',
    instructions: 'Throw a back roll straight off the pop, then pass the bar mid-rotation. Timing matters in the short unhooked flight.',
    actions: ['unhook', 'edge', 'back', 'pass'], match: l => l.unhooked && l.passes > 0 && l.passRoll === -1,
    demo: t => ({ roll: t > 0.06 && t < 0.2 ? -1 : 0, pass: t > 0.45 && t < 0.56 }),
  },
  {
    id: 'smobe', name: 'S-mobe', group: 'Freestyle',
    instructions: 'Start an S-bend on takeoff. Pass the bar behind your back as your board comes around, and bend into the landing.',
    actions: ['unhook', 'edge', 'front', 'pass'], match: l => l.unhooked && l.passes > 0 && l.passRoll === 1,
    demo: t => ({ roll: t > 0.06 && t < 0.2 ? 1 : 0, pass: t > 0.43 && t < 0.54 }),
  },
  {
    id: 'double-pass', name: 'Double pass', group: 'Freestyle',
    instructions: 'Pop with speed. Tap pass just after takeoff, then tap again as the bar comes around your back. Get both transfers in before touchdown.',
    actions: ['unhook', 'edge', 'pass', 'pass'], match: l => l.unhooked && l.passes === 2,
    demo: t => ({ pass: (t > 0.05 && t < 0.22) || (t > 0.57 && t < 0.7) }),
  },
]

export const actions: Record<string, { label: string; keys: string; pad: string; touch: string }> = {
  steer: { label: 'Carve left / right', keys: 'A D', pad: 'L stick ↔', touch: 'Stick ↔' },
  kite: { label: 'Raise / dive kite', keys: 'W S', pad: 'L stick ↕', touch: 'Stick ↕' },
  edge: { label: 'Hold edge, release to pop', keys: 'Space', pad: 'A', touch: 'Edge' },
  tack: { label: 'Switch tack', keys: 'T', pad: 'D-pad ←', touch: 'Turn' },
  loop: { label: 'Kiteloop', keys: 'Shift', pad: 'RT', touch: 'Loop' },
  back: { label: 'Back roll', keys: 'Q', pad: 'LB', touch: 'Back' },
  front: { label: 'Front roll', keys: 'E', pad: 'RB', touch: 'Front' },
  grab: { label: 'Hold grab', keys: 'G', pad: 'X', touch: 'Grab' },
  boardOff: { label: 'Hold board off', keys: 'B', pad: 'Y', touch: 'Off' },
  unhook: { label: 'Unhook / hook in', keys: 'U', pad: 'LT', touch: 'Unhook' },
  pass: { label: 'Pass the bar', keys: 'F', pad: 'B', touch: 'Pass' },
  camera: { label: 'Change camera', keys: 'C', pad: 'D-pad ↑', touch: 'Camera' },
  replay: { label: 'Replay last jump', keys: 'R', pad: 'D-pad →', touch: 'Replay' },
  book: { label: 'Trick book', keys: 'K', pad: 'D-pad ↓', touch: 'Book' },
  pause: { label: 'Pause', keys: 'Esc', pad: 'Start', touch: 'Pause' },
}

export function formatTime(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds))
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

export const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
