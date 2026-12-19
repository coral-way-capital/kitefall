// Shared JSON contract for /ws. Times are Unix milliseconds. A heat runs at
// 60 physics steps per second, beginning at tick 1 immediately after its seed.
import type { Gear, Spot } from '../src/catalog'
import type { RideInput, RideState } from '../src/sim'

// Clients and the remote judge must run the same line and passage model.
export const protocolVersion = 2

/** Five spare bits in each 60 Hz replay sample. Neutral stays zero so
 * controls recorded before manual sheeting decode at normal trim. */
export function sheetStep(value: number) {
  return Math.round(Math.min(1, Math.max(-1, value)) * 15)
}

export type HeatMode = 'big' | 'style' | 'cross'
export type Period = 'week' | 'all'
export type Phase = 'lobby' | 'countdown' | 'racing' | 'results'

export interface RiderProfile {
  name: string
  gear: Gear
  /** Optional private profile token from an earlier joined message. */
  profile?: string
  /** Publish this heat's verified winning inputs if this rider ranks. Off by default. */
  shareReplay?: boolean
}

export interface CourseChoice {
  mode: HeatMode
  spot: Spot
}

export type ClientMessage =
  | ({ type: 'create'; series?: boolean } & RiderProfile & CourseChoice)
  | ({ type: 'quick' } & RiderProfile & CourseChoice)
  | ({ type: 'join'; code: string } & RiderProfile)
  | { type: 'resume'; token: string }
  | { type: 'replay'; replayId: string }
  | { type: 'unshare'; profile: string }
  | { type: 'sync'; round: number }
  | { type: 'start' | 'rematch' | 'leave' | 'browse' }
  | { type: 'ping'; at: number }
  | ({ type: 'leaders'; period?: Period } & CourseChoice)
  /** 1–18 consecutive fixed-step inputs. First tick is 1. */
  | { type: 'input'; round: number; from: number; inputs: RideInput[] }

export interface Cup extends CourseChoice {
  from: number
  until: number
}

export interface Player {
  id: string
  name: string
  gear: Gear
  connected: boolean
  ready: boolean
}

/** Private Triple Crown. Each competition stays at one spot. */
export interface Series {
  /** One-based, including during the initial lobby. */
  stage: 1 | 2 | 3
  /** All three disciplines, starting with the host's choice. */
  events: HeatMode[]
  /** Cumulative points by room player ID, updated before each results packet. */
  totals: Record<string, number>
  /** Only present after stage three. Empty if no qualifying points were earned. */
  champions?: string[]
}

export interface Room extends CourseChoice {
  code: string
  public: boolean
  host: string
  phase: Phase
  round: number
  /** Zero unless the lobby has a scheduled automatic countdown. */
  autoAt: number
  /** Zero in a lobby. Otherwise first instant the riders can move. */
  startsAt: number
  players: Player[]
  series?: Series
}

export interface OpenRoom extends CourseChoice {
  code: string
  count: number
  autoAt: number
}

export interface RiderFrame {
  id: string
  state: RideState
  /** Points in trick heats or total seconds with penalties at the cross finish. */
  score: number
  peak: number
  landed: number
  crashes: number
  best: string
  passed: number
  penalty: number
  done: boolean
  dnf: boolean
}

export interface Result extends RiderFrame {
  /** Shared places for equal scores, zero for a DNF. */
  place: number
}

export interface Leader {
  name: string
  gear: Gear
  score: number
  peak: number
  best: string
  date: number
  place: number
  replayId?: string
}

export interface RankedReplay extends CourseChoice {
  type: 'replay'
  replayId: string
  name: string
  gear: Gear
  score: number
  tick: number
  runs: [count: number, input: RideInput][]
}

export type ServerMessage =
  | { type: 'hello'; version: typeof protocolVersion; now: number; maxPlayers: number; cup: Cup }
  | { type: 'pong'; now: number; at: number }
  | { type: 'joined'; id: string; token: string; profile: string; resumed: boolean }
  | { type: 'room'; now: number; room: Room }
  | { type: 'frame'; now: number; round: number; tick: number; riders: RiderFrame[] }
  | { type: 'results'; now: number; round: number; riders: Result[] }
  /** After resume, replay only these own inputs from the seed through tick inclusive. */
  | { type: 'history'; round: number; tick: number; runs: [count: number, input: RideInput][] }
  | { type: 'browse'; now: number; online: number; rooms: OpenRoom[]; cup: Cup }
  | ({ type: 'leaders'; period: Period; entries: Leader[]; cup: Cup } & CourseChoice)
  | RankedReplay
  | { type: 'unshared' }
  | { type: 'left' }
  | { type: 'error'; code: string; message: string }
