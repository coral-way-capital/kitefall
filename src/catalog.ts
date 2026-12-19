import type { Trick } from './sim/lesson'
import { basics } from './sim/basics'
import { airstyle } from './sim/airstyle'
import { loops } from './sim/loops'
import { passes, powered } from './sim/powered'

export { trickFamilies } from './sim/lesson'
export type { Trick, TrickFamily, LessonStep } from './sim/lesson'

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
  progreso: {
    name: 'Progreso', region: 'Mexico', wind: 26, gust: 5, size: 10,
    water: 'Gulf chop', description: 'Ride the sea breeze off El Playón on the Yucatán coast.',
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
export const cameras = ['Chase', 'Waterline', 'Wide', 'Rail', 'Helmet', 'Lines', 'Wingtip', 'Canopy', 'Drone'] as const
export type CameraName = typeof cameras[number]
export const gear = {
  Coral: ['#ff4821', '#ff651b', '#e62415'],
  Citrus: ['#d7ff29', '#fff73e', '#70d622'],
  Glacier: ['#18dfff', '#97faff', '#0076f5'],
  Orchid: ['#ca65ff', '#ff59da', '#873aff'],
  Solar: ['#ffab19', '#ffe651', '#f58312'],
  Mint: ['#00dfaa', '#64ffcc', '#00a790'],
  Cobalt: ['#275eff', '#499fff', '#1428ab'],
  Blaze: ['#df163f', '#ff3f68', '#a11146'],
} as const
export type Gear = keyof typeof gear
export const gearKeys = Object.keys(gear) as Gear[]
export type Quality = 'auto' | 'high' | 'low'
export type Device = 'keys' | 'pad' | 'touch'
export const tricks: Trick[] = [...basics, ...airstyle, ...loops, ...powered, ...passes]
export const actions: Record<string, { label: string; keys: string; pad: string; touch: string }> = {
  steer: { label: 'Carve left / right', keys: 'A D', pad: 'L stick ↔', touch: 'Stick ↔' },
  kite: { label: 'Raise / dive kite', keys: 'W S', pad: 'L stick ↕', touch: 'Stick ↕' },
  left: { label: 'Left modifier', keys: 'A', pad: 'L stick ←', touch: 'Stick ←' },
  right: { label: 'Right modifier', keys: 'D', pad: 'L stick →', touch: 'Stick →' },
  up: { label: 'Up modifier', keys: 'W', pad: 'L stick ↑', touch: 'Stick ↑' },
  down: { label: 'Down modifier', keys: 'S', pad: 'L stick ↓', touch: 'Stick ↓' },
  edge: { label: 'Hold edge, release to pop', keys: 'Space', pad: 'A', touch: 'Edge' },
  sheet: { label: 'Pull bar in / ease out', keys: 'I O', pad: 'R stick ↓ ↑', touch: 'Edge ↓ ↑' },
  pull: { label: 'Pull to hip', keys: 'I', pad: 'R stick ↓', touch: 'Pull' },
  ease: { label: 'Extend', keys: 'O', pad: 'R stick ↑', touch: 'Pull ↑' },
  tack: { label: 'Switch tack', keys: 'T', pad: 'D-pad ←', touch: 'Turn' },
  loop: { label: 'Kiteloop', keys: 'Shift', pad: 'RT', touch: 'Loop' },
  back: { label: 'Back roll', keys: 'Q', pad: 'LB', touch: 'Back' },
  front: { label: 'Front roll', keys: 'E', pad: 'RB', touch: 'Front' },
  spinBack: { label: 'Backside 180°', keys: 'Z', pad: 'R stick ←', touch: 'BS' },
  spinFront: { label: 'Frontside 180°', keys: 'X', pad: 'R stick →', touch: 'FS' },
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
