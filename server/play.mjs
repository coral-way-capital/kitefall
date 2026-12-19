import { deflateRawSync, inflateRawSync } from 'node:zlib'
import { fps, modes, Run, sheetStep } from './game.bundle.mjs'

export const heatModes = ['big', 'style', 'cross']
export const inputDelay = 200
export const maxBatch = 18
const buttons = ['edge', 'loop', 'grab', 'boardOff', 'unhook', 'pass', 'tack']
const neutral = Object.freeze({})
const limit = fps * (Math.max(...heatModes.map(mode => modes[mode].seconds)) + 20)

export class ClientError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function isObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function invalidInput() {
  throw new ClientError('invalid-input', 'Use consecutive control samples at 60 Hz.')
}

// Only control data is ever accepted. Drop neutral fields to make runs compact.
// Reject the entire batch before adding any part of it to the simulation.
function control(value) {
  if (!isObject(value)) invalidInput()
  const result = {}
  for (const key of Object.keys(value)) {
    let item = value[key]
    if (key === 'steer' || key === 'kite' || key === 'sheet') {
      if (!Number.isFinite(item) || Math.abs(item) > 1) invalidInput()
      if (key === 'sheet') item = sheetStep(item) / 15
    } else if (key === 'roll' || key === 'spin') {
      if (!Number.isInteger(item) || Math.abs(item) > 1) invalidInput()
    } else if (!buttons.includes(key) || typeof item !== 'boolean') invalidInput()
    if (item) result[key] = item
  }
  return result
}

// Two floats, a 5-bit signed bar axis and 11 control bits per tick fit even
// for a gamepad that changes on every step. Only its owner can request it.
export class InputLog {
  axes = new Float64Array(limit * 2)
  flags = new Uint16Array(limit)
  count = 0

  append(input) {
    const i = this.count++
    this.axes[2 * i] = input.steer || 0
    this.axes[2 * i + 1] = input.kite || 0
    let flags = (input.roll || 0) + 1 | ((input.spin || 0) + 1) << 2
    for (let bit = 0; bit < buttons.length; bit++) {
      if (input[buttons[bit]]) flags |= 1 << (bit + 4)
    }
    this.flags[i] = flags | (sheetStep(input.sheet || 0) << 11)
  }

  // 18 bytes per step before compression, even for continuously changing
  // analog controls. Explicit little-endian fields make files portable.
  pack() {
    const bytes = Buffer.alloc(18 * this.count)
    for (let i = 0; i < this.count; i++) {
      bytes.writeDoubleLE(this.axes[2 * i], 18 * i)
      bytes.writeDoubleLE(this.axes[2 * i + 1], 18 * i + 8)
      bytes.writeUInt16LE(this.flags[i], 18 * i + 16)
    }
    return deflateRawSync(bytes, { level: 3, maxOutputLength: 180 * 1024 })
  }

  static unpack(data) {
    const bytes = inflateRawSync(data, { maxOutputLength: limit * 18 })
    if (!bytes.length || bytes.length % 18) throw new Error('Invalid input log length')
    const log = new InputLog()
    log.count = bytes.length / 18
    for (let i = 0; i < log.count; i++) {
      log.axes[2 * i] = bytes.readDoubleLE(18 * i)
      log.axes[2 * i + 1] = bytes.readDoubleLE(18 * i + 8)
      log.flags[i] = bytes.readUInt16LE(18 * i + 16)
    }
    return log
  }

  runs() {
    const runs = []
    for (let i = 0; i < this.count; i++) {
      const flags = this.flags[i]
      const steer = this.axes[2 * i]
      const kite = this.axes[2 * i + 1]
      if (i && flags === this.flags[i - 1] && steer === this.axes[2 * i - 2] && kite === this.axes[2 * i - 1]) {
        runs.at(-1)[0]++
        continue
      }
      const input = {}
      if (steer) input.steer = steer
      if (kite) input.kite = kite
      // Sign extend the top five bits of the unsigned 16-bit word.
      const bar = (flags << 16) >> 27
      if (bar < -15) throw new Error('Invalid bar position')
      if (bar) input.sheet = bar / 15
      const roll = (flags & 3) - 1
      const spin = ((flags >> 2) & 3) - 1
      if (roll) input.roll = roll
      if (spin) input.spin = spin
      for (let bit = 0; bit < buttons.length; bit++) {
        if (flags & (1 << (bit + 4))) input[buttons[bit]] = true
      }
      runs.push([1, input])
    }
    return runs
  }
}

export class Ride extends Run {
  pending = new Map()
  log = new InputLog()
  last = neutral
  lastTick = 0
  engaged = false

  constructor(mode, spot) {
    super({ mode, spot })
  }

  enqueue(from, inputs, wallTick) {
    if (this.done) return
    if (!Number.isSafeInteger(from) || from < 1 || !Array.isArray(inputs)
        || !inputs.length || inputs.length > maxBatch) invalidInput()
    const end = from + inputs.length - 1
    // The server owns its clock. Do not let inputs run the heat in fast
    // forward, overwrite a buffered turn, or edit an already judged landing.
    if (end > wallTick + 12 || end > this.log.count + 60) {
      throw new ClientError('future-input', 'Riding ahead of the heat clock. Synchronize your clock.')
    }
    if (end <= this.log.count) return
    const samples = inputs.map(control)
    for (let i = 0; i < samples.length; i++) {
      const tick = from + i
      if (tick > this.log.count && !this.pending.has(tick)) this.pending.set(tick, samples[i])
    }
  }

  retire() {
    this.done = this.dnf = true
    this.pending.clear()
  }

  advance() {
    if (this.done) return
    const tick = this.log.count + 1
    const input = this.pending.get(tick)
    if (input) {
      this.pending.delete(tick)
      this.last = input
      this.lastTick = tick
      if (!this.engaged && Object.keys(input).length) this.engaged = true
    } else if (tick - this.lastTick > 12) {
      this.last = neutral
    }
    this.log.append(this.last)
    super.advance(this.last)
    // Bound the log even if a future physics change leaves a rider aloft.
    if (!this.done && tick >= limit) this.retire()
  }

  snapshot(id) {
    const row = super.snapshot(id)
    // Quantize only the outbound transforms. The judge keeps full precision.
    row.state = { ...row.state }
    for (const key in row.state) {
      const value = row.state[key]
      if (typeof value === 'number') row.state[key] = Math.round(value * 1000) / 1000
    }
    row.score = Math.round(row.score * 100) / 100
    row.peak = Math.round(row.peak * 100) / 100
    return row
  }
}
