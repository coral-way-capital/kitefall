export type Direction = { x: number; y: number }
type Pulse = { source: string; direction?: Direction }

const repeated = new Set(['loop', 'pass', 'unhook', 'tack', 'spinBack', 'spinFront', 'back', 'front'])

/** Sample physical sources at the simulation rate. A sub-frame tap lasts
 * one step, and two quick taps still have a release between their edges. */
export class Buttons {
  private readonly down = new Map<string, string>()
  private readonly pulses = new Map<string, Pulse[]>()
  private current = new Set<string>()
  private previous = new Set<string>()

  holding(action: string) {
    for (const held of this.down.values()) if (held === action) return true
    return false
  }

  press(source: string, action: string, direction?: Direction) {
    if (!this.holding(action)) {
      let queue = this.pulses.get(action)
      if (!queue) this.pulses.set(action, queue = [])
      if (repeated.has(action) || !queue.length) queue.push({ source, direction })
    }
    this.down.set(source, action)
  }

  point(source: string, action: string, direction?: Direction) {
    // Either thumb can land first. Update only the current contact's
    // pending tap, never a completed tap on the same button.
    const pulse = this.pulses.get(action)?.at(-1)
    if (pulse?.source === source) pulse.direction = direction
  }

  release(source: string, cancel = false) {
    const action = this.down.get(source)
    this.down.delete(source)
    if (!action || !cancel) return
    const queue = this.pulses.get(action)
    const pulse = queue?.at(-1)
    if (!queue || pulse?.source !== source) return
    // Two fingers may hit the same button. Transfer the pending tap to
    // the remaining finger, so cancelling *both* cannot fire it later.
    for (const [other, held] of this.down) {
      if (held !== action) continue
      pulse.source = other
      return
    }
    queue.pop()
    if (!queue.length) this.pulses.delete(action)
  }

  sample() {
    const next = this.previous
    this.previous = this.current
    this.current = next
    next.clear()
    for (const action of this.down.values()) next.add(action)
    let direction: Direction | undefined
    for (const [action, queue] of this.pulses) {
      if (this.previous.has(action) && repeated.has(action)) {
        next.delete(action)
        continue
      }
      next.add(action)
      direction ??= queue[0].direction
      queue.shift()
      if (!queue.length) this.pulses.delete(action)
    }
    return direction
  }

  has(action: string) { return this.current.has(action) }

  clear() {
    this.down.clear()
    this.pulses.clear()
    this.current.clear()
    this.previous.clear()
  }
}
