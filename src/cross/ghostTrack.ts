import { MathUtils } from 'three'
import type { RideState } from '../sim'
import { gates } from './layout'

export interface Sample {
  t: number
  x: number
  y: number
  z: number
  yaw: number
  roll: number
  tack: number
  load: number
  tuck: number
  crash: number
}

export const finishX = gates[gates.length - 1].x

const { clamp, lerp } = MathUtils
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export function sample(): Sample {
  return { t: 0, x: 0, y: 0, z: 0, yaw: 0, roll: 0, tack: 1, load: 0, tuck: 0, crash: 0 }
}

export function pose(out: Sample, state: RideState, elapsed: number) {
  out.t = elapsed
  out.x = state.x
  out.y = state.y
  out.z = state.z
  out.yaw = wrap(state.heading - (state.tack < 0 ? Math.PI : 0) + state.passYaw)
  out.roll = wrap(-state.tack * state.roll)
  out.tack = state.tack
  out.load = clamp(0.75 * state.charge + 0.5 * state.edge + 0.55 * state.compression, 0, 1)
  out.tuck = clamp(state.tuck + 0.4 * state.raley, 0, 1)
  out.crash = state.crash
}

export class GhostTrack {
  // Index the earliest forward crossing, even if the rider switched tack.
  private readonly forward = [0]

  constructor(readonly score: number, readonly path: Sample[], readonly penalties: number[]) {
    let farthest = 0
    for (let i = 1; i < path.length; i++) {
      if (path[i].x <= farthest) continue
      this.forward.push(i)
      farthest = path[i].x
    }
  }

  get duration() { return this.path[this.path.length - 1].t }

  correctedAt(x: number) {
    if (x <= 0) return 0
    if (x >= finishX) return this.score
    let low = 1
    let high = this.forward.length - 1
    while (low < high) {
      const mid = (low + high) >>> 1
      if (this.path[this.forward[mid]].x < x) low = mid + 1
      else high = mid
    }
    const i = this.forward[low]
    const a = this.path[i - 1], b = this.path[i]
    const arrival = lerp(a.t, b.t, (x - a.x) / (b.x - a.x))
    // Penalties accrue at the actual gate plane, never smeared between samples.
    let index = gates.length - 1
    while (index >= 0 && gates[index].x > x) index--
    return arrival + (this.penalties[index] ?? 0)
  }

  at(t: number, out: Sample) {
    let low = 1
    let high = this.path.length - 1
    while (low < high) {
      const mid = (low + high) >>> 1
      if (this.path[mid].t < t) low = mid + 1
      else high = mid
    }
    const a = this.path[low - 1], b = this.path[low]
    const alpha = clamp((t - a.t) / (b.t - a.t), 0, 1)
    out.t = t
    out.x = lerp(a.x, b.x, alpha)
    out.y = lerp(a.y, b.y, alpha)
    out.z = lerp(a.z, b.z, alpha)
    out.yaw = a.yaw + wrap(b.yaw - a.yaw) * alpha
    out.roll = a.roll + wrap(b.roll - a.roll) * alpha
    out.tack = alpha < 0.5 ? a.tack : b.tack
    out.load = lerp(a.load, b.load, alpha)
    out.tuck = lerp(a.tuck, b.tuck, alpha)
    out.crash = lerp(a.crash, b.crash, alpha)
  }

  // Quantized centimetres and milliseconds keep a run well under 100 KB.
  encode() {
    const data: number[] = []
    const int = Math.round
    for (const s of this.path) {
      data.push(int(s.t * 1000), int(s.x * 100), int(s.y * 100), int(s.z * 100),
        int(s.yaw * 1000), int(s.roll * 1000), s.tack, int(s.load * 100), int(s.tuck * 100), int(s.crash * 100))
    }
    return JSON.stringify({ score: this.score, penalties: this.penalties, data })
  }

  static decode(source: string | null): GhostTrack | undefined {
    if (!source || source.length > 160_000) return
    let value
    try { value = JSON.parse(source) } catch { return }
    const { score, penalties, data } = value ?? {}
    if (!Number.isFinite(score) || score <= 0 || score > 181) return
    if (!Array.isArray(penalties) || penalties.length !== gates.length) return
    let penalty = 0
    for (const p of penalties) {
      if (p !== penalty && p !== penalty + 5) return
      penalty = p
    }
    if (!Array.isArray(data) || data.length < 20 || data.length > 32_000 || data.length % 10) return
    if (!data.every(Number.isSafeInteger)) return
    const path: Sample[] = []
    for (let i = 0; i < data.length; i += 10) {
      const item = {
        t: data[i] / 1000, x: data[i + 1] / 100, y: data[i + 2] / 100, z: data[i + 3] / 100,
        yaw: data[i + 4] / 1000, roll: data[i + 5] / 1000, tack: data[i + 6],
        load: data[i + 7] / 100, tuck: data[i + 8] / 100, crash: data[i + 9] / 100,
      }
      const { t, x, y, z, yaw, roll, tack, load, tuck, crash } = item
      if (t < 0 || t > 120.05 || x < -3000 || x > finishX + 3 || y < 0 || y > 80 || Math.abs(z) > 4000) return
      if (Math.abs(yaw) > 3.142 || Math.abs(roll) > 3.142 || Math.abs(tack) !== 1) return
      if (load < 0 || load > 1 || tuck < 0 || tuck > 1 || crash < 0 || crash > 1) return
      const last = path[path.length - 1]
      if (!last) {
        if (t !== 0 || x !== 0 || y !== 0 || z !== 0) return
      } else {
        const dt = t - last.t
        if (dt <= 0 || dt > 0.25 || Math.hypot(x - last.x, y - last.y, z - last.z) > dt * 80 + 0.1) return
      }
      path.push(item)
    }
    const end = path[path.length - 1]
    if (end.x < finishX || Math.abs(end.t + penalty - score) > 0.05) return
    return new GhostTrack(score, path, penalties)
  }
}
