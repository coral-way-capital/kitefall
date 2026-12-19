import { cameras, gearKeys, modeKeys, modes, spotKeys, tricks } from './catalog'
import type { CameraName, Gear, Mode, Quality, Spot } from './catalog'
import type { Landing, RideState } from './sim'

export interface Settings {
  spot: Spot
  gear: Gear
  quality: Quality
  assist: boolean
  sound: boolean
  music: boolean
  hints: boolean
  ghost: boolean
  motion: boolean
  camera: CameraName
  knots: boolean
  kiteSize: number
  trim: -1 | 0 | 1
}

export interface Records {
  highest: number
  longest: number
  mostPoints: number
  landed: number
  crashes: number
  bestMove: string
  sessions: Record<Mode, number>
  learned: string[]
}

const settingsKey = 'kitefall.settings.v1'
export const recordsKey = 'kitefall.logbook.v1'

function readObject(key: string) {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}')
    return data && typeof data === 'object' ? data : {}
  } catch {
    return {}
  }
}

function saveObject(key: string, value: Settings | Records) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // A private file:// tab may allow only in-memory records.
  }
}

function validNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

export function loadSettings(): Settings {
  const data = readObject(settingsKey)
  return {
    spot: spotKeys.includes(data.spot) ? data.spot : 'lagoon',
    gear: gearKeys.includes(data.gear) ? data.gear : 'Coral',
    quality: ['high', 'low'].includes(data.quality) ? data.quality : 'auto',
    assist: data.assist !== false,
    sound: data.sound !== false,
    music: data.music === true,
    hints: data.hints !== false,
    ghost: data.ghost !== false,
    motion: data.motion !== false,
    camera: cameras.includes(data.camera) ? data.camera : 'Chase',
    knots: data.knots === true,
    trim: data.trim === -1 || data.trim === 1 ? data.trim : 0,
    kiteSize: [7, 8, 9, 10, 12].includes(data.kiteSize) ? data.kiteSize : 0,
  }
}

export function saveSettings(settings: Settings) {
  saveObject(settingsKey, settings)
}

export function loadRecords(): Records {
  const data = readObject(recordsKey)
  return {
    highest: validNumber(data.highest),
    longest: validNumber(data.longest),
    mostPoints: validNumber(data.mostPoints),
    bestMove: typeof data.bestMove === 'string' ? data.bestMove.slice(0, 80) : '',
    landed: validNumber(data.landed),
    crashes: validNumber(data.crashes),
    sessions: {
      free: validNumber(data.sessions?.free),
      big: validNumber(data.sessions?.big),
      style: validNumber(data.sessions?.style),
      cross: validNumber(data.sessions?.cross),
    },
    learned: tricks.map(t => t.id).filter(id => Array.isArray(data.learned) && data.learned.includes(id)),
  }
}

export function saveRecords(records: Records) {
  saveObject(recordsKey, records)
}

export function emptyRecords(): Records {
  return {
    highest: 0, longest: 0, mostPoints: 0, landed: 0, crashes: 0,
    bestMove: '', sessions: { free: 0, big: 0, style: 0, cross: 0 }, learned: [],
  }
}

export class Session {
  elapsed = 0
  score = 0
  landed = 0
  crashes = 0
  peak = 0
  longest = 0
  fastest = 0
  best: Landing | null = null
  counting: Landing[] = []
  spotBest = false
  previousBest: number
  private newRecords: Set<string> = new Set()

  constructor(readonly mode: Mode, readonly records: Records, private readonly persistent = true) {
    this.previousBest = records.sessions[mode]
  }

  get remaining() {
    const left = modes[this.mode].seconds - this.elapsed
    return left < 1e-8 ? 0 : left
  }

  get overtime() {
    return this.mode !== 'free' && this.remaining <= 0
  }

  get heatWon() {
    return this.counting.length === 3 && this.score >= modes[this.mode].target
  }

  tick(dt: number, state: RideState) {
    this.elapsed += dt
    this.fastest = Math.max(this.fastest, state.speed)
  }

  /** Returns the text on the landing stamp. A jump begun before the horn still counts. */
  land(event: Landing) {
    const records = this.records
    this.newRecords.clear()
    if (event.type === 'crash') {
      this.crashes++
      records.crashes++
      if (this.persistent) saveObject(recordsKey, records)
      return event.reason || 'Try again'
    }

    this.landed++
    this.peak = Math.max(this.peak, event.peak)
    this.longest = Math.max(this.longest, event.airTime)
    if (event.peak > records.highest + 0.05) this.newRecords.add('Height record')
    if (event.points > records.mostPoints) {
      this.newRecords.add('Best trick')
      records.mostPoints = event.points
      records.bestMove = event.name
    }
    records.highest = Math.max(records.highest, event.peak)
    records.longest = Math.max(records.longest, event.airTime)
    records.landed++
    for (const trick of tricks) {
      if (!records.learned.includes(trick.id) && trick.match(event)) {
        this.newRecords.add('Learned ' + trick.name)
        records.learned.push(trick.id)
      }
    }
    const note = this.mode === 'cross' ? '' : this.addScore(event)
    if (this.mode !== 'cross') records.sessions[this.mode] = Math.max(records.sessions[this.mode], this.score)
    if (this.persistent) saveObject(recordsKey, records)
    return note || [...this.newRecords].at(-1) || ''
  }

  finishRace(penalty: number, spotTime: number) {
    this.score = this.elapsed + penalty
    this.spotBest = !spotTime || this.score < spotTime
    if (!this.previousBest || this.score < this.previousBest) {
      this.records.sessions.cross = this.score
      if (this.persistent) saveObject(recordsKey, this.records)
    }
  }

  eligible(event: Landing) {
    if (this.mode === 'big') return !event.unhooked
    if (this.mode === 'style') return event.unhooked
    return true
  }

  private addScore(event: Landing) {
    if (!this.eligible(event)) return this.mode === 'big' ? 'Hook in to score' : 'Unhook to score'
    if (event.points > (this.best?.points ?? 0)) this.best = event
    if (this.mode === 'free') {
      this.score += event.points
      return ''
    }
    let previous: Landing | undefined
    if (this.mode === 'style') {
      previous = this.counting.find(l => l.name === event.name)
      if (previous && previous.points >= event.points) return 'Repeat · try a new move'
      if (previous) this.counting.splice(this.counting.indexOf(previous), 1)
    }
    this.counting.push(event)
    this.counting.sort((a, b) => b.points - a.points)
    this.counting.length = Math.min(3, this.counting.length)
    this.score = this.counting.reduce((total, landing) => total + landing.points, 0)
    if (!this.counting.includes(event)) return 'Outside top three'
    if (previous) return 'Improved score'
    return ''
  }
}

export type MenuMode = Mode | 'online'
const menuModes: MenuMode[] = [...modeKeys, 'online']

export function cycleMode(current: MenuMode, step: number): MenuMode {
  return menuModes[(menuModes.indexOf(current) + step + menuModes.length) % menuModes.length]
}
