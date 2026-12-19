import type { Room, RiderFrame, ServerMessage, Player } from '../../server/protocol'
import { sheetStep } from '../../server/protocol'
import type { RemoteRider } from '../fleet'
import { fps } from '../film'
import { spots } from '../catalog'
import type { Course } from '../cross'
import type { RideInput, RideState } from '../sim'
import type { Connection } from './socket'
import { Run } from './run'

type Packet<T> = Extract<ServerMessage, {type: T}>
type Snapshot = Packet<'frame'>
const angles = new Set(['heading', 'kiteBank'])
const continuous = [
  'time','x','y','z','vx','vy','vz','heading','speed','kx','ky','kz','kiteAngle',
  'hookBlend','armLoad','trim','sheet','send','load','slack','passWindow','barLost','barPull','barReach',
  'kiteBank','tension','steer','edge','charge','tuck','raley','grab','tweak','boardOff',
  'boardRotation','oneFoot','deadman','superman','spinProgress','spinYaw','passProgress',
  'passYaw','roll','compression','crash','loopProgress','airTime',
] as const

export function between(a: RideState, b: RideState, f: number) {
  if (f <= 0) return { ...a }
  if (f >= 1) return { ...b }
  const state = { ...f < .5 ? a : b }
  for (const key of continuous) {
    const diff = b[key] - a[key]
    if (key === 'passProgress' && diff < -.5) {
      // The outgoing hand returns at 1. The idle pose resets to 0, and
      // a linked pass starts another cycle without rewinding the arms.
      state.passProgress = (a.passProgress + f * (1 + diff)) % 1
    } else if (angles.has(key) || ['roll', 'spinYaw', 'passYaw', 'boardRotation'].includes(key)) {
      state[key] = a[key] + f * Math.atan2(Math.sin(diff), Math.cos(diff))
    } else state[key] = a[key] + f * diff
  }
  return state
}

/** Position identical lines side by side. Cross offsets fade after the start
 * so the real course and judging planes line up at each gate. */
export function stageRival(s: RideState, local: RideState, lane: number, cross: boolean) {
  const offset = cross ? 2.6 * Math.max(0, 1 - Math.abs(s.x) / 47) : 6.1
  const z = s.z + offset * lane
  const isNear = Math.max(0, 1 - Math.hypot(local.x - s.x, local.y - s.y, local.z - z) / 2.6)
  return { ...s, z: z + isNear * Math.sign(lane) * (1.65 + .78 * (Math.abs(lane) - 1)) }
}

export function laneAt(index: number, mine: number) {
  if (index === mine) return 0
  const n = index > mine ? index : index + 1
  return n % 2 ? -(n + 1) / 2 : n / 2
}

export function lineup(players: Player[], localId: string, poses: RiderFrame[],
  local: RideState, cross: boolean, size: number): RemoteRider[] {
  const rivals = []
  const mine = players.findIndex(p => p.id === localId)
  for (const [i,p] of players.entries()) {
    if (p.id === localId || !p.connected) continue
    const rider = poses.find(other => other.id === p.id)
    if (rider?.dnf) continue
    const state = stageRival(rider?.state ?? local, local, laneAt(i, mine), cross)
    rivals.push({ id: p.id, gear: p.gear, name: p.name, size, state })
  }
  return rivals
}

export function compact(input: RideInput): RideInput {
  const trimmed: RideInput = {}
  if (input.steer) trimmed.steer = Math.round(input.steer * 1000) / 1000
  if (input.kite) trimmed.kite = Math.round(input.kite * 1000) / 1000
  const bar = sheetStep(input.sheet || 0)
  if (bar) trimmed.sheet = bar / 15
  if (input.spin) trimmed.spin = input.spin
  if (input.roll) trimmed.roll = input.roll
  for (const key of ['edge', 'loop', 'grab', 'boardOff', 'unhook', 'pass', 'tack'] as const) {
    if (input[key]) trimmed[key] = true
  }
  return trimmed
}

/** Local controls take effect this frame. The judges get the identical input stream.
 * Reconstruct physics from accepted inputs if the server ever disagrees. */
export class Heat {
  run: Run
  synced = true
  readonly frames: Snapshot[] = []
  private replay: RideInput[] = []
  private pending: RideInput[] = []
  private lastSync = -Infinity
  private drift = 0
  private delayed = false
  private sent = 0

  constructor(readonly room: Room, readonly who: string,
    private course: Course, private socket: Connection) {
    this.run = new Run(room, course, true)
  }

  get current() { return this.frames.at(-1)?.riders || [] }
  get me() { return this.current.find(r => r.id === this.who) }
  get readyIn() { return this.room.startsAt - this.socket.time() }
  get target() { return Math.max(0, Math.floor(-this.readyIn * fps / 1000)) }

  poll(input: () => RideInput, effect: (runner: Run) => void) {
    if (this.socket.status !== 'connected' || this.me?.done) return
    const target = this.target
    const run = this.run
    const behind = target - run.tick
    if (behind > 65 && !run.done) {
      this.requestSync()
      return
    }
    if (!this.synced) {
      if (performance.now() - this.lastSync > 3000) this.requestSync()
      return
    }
    while (!run.done && run.tick < target) {
      const keep = this.replay[run.tick]
      const controls = keep || (target - run.tick > 12 ? {} : compact(input()))
      this.replay[run.tick] = controls
      this.pending.push(controls)
      run.advance(controls)
      effect(run)
      if (this.pending.length >= 3 || run.done) this.flush()
    }
    if (this.pending.length && behind > 0 && this.delayed) this.flush()
    this.delayed = this.pending.length > 0
  }

  private flush() {
    if (this.socket.send({
      type: 'input', round: this.room.round, from: this.sent + 1, inputs: this.pending,
    })) this.sent += this.pending.length
    this.pending = []
  }

  requestSync() {
    const now = performance.now()
    if (now - this.lastSync < 2400) return
    if (this.socket.send({type: 'sync', round: this.room.round})) {
      this.synced = false
      this.lastSync = now
    }
  }

  rebuild(history: Packet<'history'>) {
    const run = new Run(this.room, this.course, true)
    for (const [count, input] of history.runs) {
      for (let j = 0; j < count && !run.done; j++) run.advance(input)
    }
    this.run = run
    this.sent = run.tick
    this.pending = []
    this.synced = true
    this.drift = 0
  }

  observe(packet: Snapshot) {
    if (this.frames.at(-1)?.tick === packet.tick) this.frames.pop()
    this.frames.push(packet)
    if (this.frames.length > 12) this.frames.shift()
    const own = this.me
    if (!own || !this.synced || own.dnf) return
    const age = this.run.tick - packet.tick
    const live = this.run.camera!.live
    const local = live[live.length - 1 - age]?.state
    if (!local) return
    const discrepancy = Math.hypot(own.state.x - local.x, own.state.y - local.y, own.state.z - local.z)
    if (discrepancy > 0.09 || own.state.phase !== local.phase || own.state.unhooked !== local.unhooked) {
      if (++this.drift >= 2) this.requestSync()
    } else this.drift = 0
  }

  /** Interpolate body pose at the buffered tick, project horizontal
   * movement to the local clock so opponents stay alongside the player. */
  positions() {
    const latest = this.frames.at(-1)
    if (!latest) return []
    const time = this.target
    const target = Math.min(latest.tick, time - (17 + .03 * this.socket.ping))
    let high = this.frames.findIndex(stamp => stamp.tick >= target)
    if (high < 0) high = this.frames.length - 1
    const a = this.frames[Math.max(0, high-1)]
    const b = this.frames[high]
    const f = (target - a.tick) / Math.max(1, b.tick - a.tick)
    const dt = Math.max(0, Math.min(.48, (time - Math.max(target, a.tick)) / fps))
    return b.riders.map(rider => {
      const before = a.riders.find(p => p.id === rider.id)
      if (!before || rider.done) return rider
      const s = between(before.state, rider.state, f)
      s.x += s.vx * dt
      s.z += s.vz * dt
      return { ...rider, state: s }
    })
  }

  rivals(room: Room, poses: RiderFrame[], watching: string) {
    const local = watching && poses.find(p => p.id === watching)
    if (local) poses = poses.map(p => p.id === this.who ? this.run.snapshot(this.who) : p)
    return lineup(room.players, watching || this.who, poses, local ? local.state : this.run.sim.state,
      room.mode === 'cross', spots[room.spot].size)
  }
}
