import type { Direction } from './buttons'

const names = ['e', 'ne', 'n', 'nw', 'w', 'sw', 's', 'se']
const sectors = names.map((_, i) => ({
  x: Math.round(Math.cos(i * Math.PI / 4)),
  y: Math.round(Math.sin(i * Math.PI / 4)),
}))

/** The riding axes stay proportional. Trick choices use eight directions
 * with a little hysteresis, so a short diagonal still selects both axes. */
export class Thumbstick {
  pointer?: number
  x = 0
  y = 0
  private sector = -1
  private knob: HTMLElement
  private cx = 0
  private cy = 0
  private radius = 1

  constructor(readonly element: HTMLElement) {
    this.knob = element.firstElementChild as HTMLElement
  }

  get direction(): Direction | undefined { return sectors[this.sector] }

  start(event: PointerEvent) {
    if (this.pointer !== undefined) return false
    const box = this.element.getBoundingClientRect()
    if (!box.width || !box.height) return false
    this.cx = box.left + box.width / 2
    this.cy = box.top + box.height / 2
    this.radius = Math.min(box.width, box.height) * .37
    this.pointer = event.pointerId
    this.move(event)
    return true
  }

  move({ clientX, clientY }: PointerEvent) {
    const dx = (clientX - this.cx) / this.radius
    const dy = (this.cy - clientY) / this.radius
    const distance = Math.hypot(dx, dy)
    const travel = Math.max(0, Math.min(1, (distance - .16) / .78))
    // Cut out small vertical errors during a carve and vice versa.
    const x = Math.abs(dx) < Math.abs(dy) * .29 ? 0 : dx
    const y = Math.abs(dy) < Math.abs(dx) * .29 ? 0 : dy
    const scale = travel / Math.max(.001, Math.hypot(x, y))
    this.x = x * scale || 0
    this.y = y * scale || 0
    this.knob.style.transform = `translate(${this.radius * this.x}px,${-this.radius * this.y}px)`

    if (distance < (this.sector < 0 ? .31 : .23)) {
      this.sector = -1
      delete this.element.dataset.direction
      return
    }
    const angle = Math.atan2(dy, dx) / (Math.PI / 4) + 8
    const delta = Math.abs((angle - this.sector + 4) % 8 - 4)
    if (this.sector < 0 || delta > .59) {
      this.sector = Math.round(angle) % 8
      this.element.dataset.direction = names[this.sector]
    }
  }

  clear() {
    this.pointer = undefined
    this.x = this.y = 0
    this.sector = -1
    delete this.element.dataset.direction
    this.knob.style.transform = ''
  }
}
