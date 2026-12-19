import type { Device } from './catalog'
import type { RideInput } from './sim'
import { Buttons } from './input/buttons'
import { Touch } from './input/touch'

const keyMap: Record<string, string> = {
  KeyI: 'sheetIn', KeyO: 'sheetOut',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  Space: 'edge', ShiftLeft: 'loop', ShiftRight: 'loop', KeyL: 'loop',
  KeyQ: 'back', KeyE: 'front', KeyG: 'grab', KeyB: 'boardOff',
  KeyZ: 'spinBack', KeyX: 'spinFront', KeyT: 'tack', KeyF: 'pass', KeyU: 'unhook',
}

const padMap = ['edge', 'pass', 'grab', 'boardOff', 'back', 'front', 'unhook', 'loop',
  'select', 'pause', '', '', 'camera', 'book', 'tack', 'replay']

function axis(value: number) {
  return Math.sign(value) * Math.min(1, Math.max(0, (Math.abs(value) - 0.16) / 0.84))
}

function initialDevice(): Device {
  return matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'
}

export class Controls {
  device: Device = initialDevice()
  onTouch?: (action: string) => void
  onCancelCharge?: () => void
  private readonly buttons = new Buttons()
  private readonly touch: Touch
  private readonly keys = new Set<string>()
  private pad: Gamepad | null = null
  private previousButtons: boolean[] = []
  private canPoll = true
  private analogX = 0
  private analogY = 0
  private spin = 0
  private bar = 0

  constructor(root: HTMLElement) {
    this.touch = new Touch(root, this.buttons, action => {
      this.device = 'touch'
      if (action) this.onTouch?.(action)
    }, () => this.onCancelCharge?.())

    window.addEventListener('keyup', event => {
      this.keys.delete(event.code)
      this.buttons.release(event.code)
    })
    window.addEventListener('pagehide', () => this.release())
  }

  get touchSlides() { return this.touch.slides }
  set touchSlides(enabled: boolean) { this.touch.slides = enabled }

  keyDown(event: KeyboardEvent) {
    this.device = 'keys'
    if (this.keys.has(event.code)) return
    this.keys.add(event.code)
    if (keyMap[event.code]) this.buttons.press(event.code, keyMap[event.code])
  }

  private disconnect() {
    if (!this.pad) return
    // A cable disconnect must leave any active fingers or keys intact.
    const wasCharging = this.previousButtons[0]
    for (let i = 0; i < padMap.length; i++) this.buttons.release('pad' + i, true)
    if (wasCharging && !this.buttons.holding('edge')) this.onCancelCharge?.()
    this.previousButtons = []
    this.pad = null
    this.analogX = this.analogY = this.spin = this.bar = 0
    if (this.device === 'pad') this.device = initialDevice()
  }

  pollPad(onPress: (action: string) => void) {
    if (!this.canPoll) return
    let pad: Gamepad | null | undefined
    try {
      pad = navigator.getGamepads?.().find(p => p?.connected)
    } catch {
      // Embedded players may deny gamepad access through Permissions Policy.
      this.canPoll = false
      return this.disconnect()
    }
    if (!pad) return this.disconnect()
    if (this.pad && (this.pad.index !== pad.index || this.pad.id !== pad.id)) this.disconnect()
    this.pad = pad
    const previousMotion = this.padMoving()
    this.analogX = axis(pad.axes[0] || 0)
    this.analogY = axis(pad.axes[1] || 0)
    this.spin = Math.abs(pad.axes[2] || 0) > .52 ? Math.sign(pad.axes[2]) : 0
    // Pull the right stick towards the rider to sheet in. Leave some
    // room around the horizontal so a spin doesn't tug on the bar.
    const bar = pad.axes[3] || 0
    this.bar = Math.abs(bar) < Math.abs(pad.axes[2] || 0) * .4 ? 0 : axis(bar)
    // Stick drift on a paired pad must not hide the phone's controls.
    if (!previousMotion && this.padMoving() &&
        !this.touch.active && !this.keys.size) this.device = 'pad'
    for (let i = 0; i < padMap.length; i++) {
      const down = pad.buttons[i]?.pressed ?? false
      const name = padMap[i]
      if (down && !this.previousButtons[i] && name) {
        if (!this.touch.active) this.device = 'pad'
        this.buttons.press('pad' + i, name)
        onPress(name)
      }
      if (!down) this.buttons.release('pad' + i)
      this.previousButtons[i] = down
    }
  }

  private padMoving() {
    return !!this.spin || Math.abs(this.bar) > .16 || Math.hypot(this.analogX, this.analogY) > .16
  }

  rumble(strength: number, duration: number) {
    if (this.device !== 'pad') return
    this.pad?.vibrationActuator?.playEffect('dual-rumble', {
      duration, strongMagnitude: strength, weakMagnitude: strength * 0.45,
    }).catch(() => {})
  }

  read(): RideInput {
    this.touch.advance()
    const buttons = this.buttons
    const pulse = buttons.sample()
    const { stick } = this.touch
    const modifier = buttons.has('grab') || buttons.has('boardOff') || buttons.has('loop') || buttons.has('pass')
    const direction = (modifier && stick.direction) || pulse
    const active = stick.pointer !== undefined || !!direction
    const pad = this.device === 'pad'
    const x = Number(buttons.has('right')) - Number(buttons.has('left'))
    const y = Number(buttons.has('up')) - Number(buttons.has('down'))
    return {
      steer: x || (active ? direction?.x ?? stick.x : pad ? this.analogX : 0),
      kite: y || (active ? direction?.y ?? stick.y : pad ? -this.analogY : 0),
      sheet: Number(buttons.has('sheetIn')) - Number(buttons.has('sheetOut')) ||
        (pad ? this.bar : this.touch.sheet),
      edge: buttons.has('edge'), loop: buttons.has('loop'), grab: buttons.has('grab'),
      spin: Number(buttons.has('spinFront')) - Number(buttons.has('spinBack')) || (pad ? this.spin : 0),
      roll: Number(buttons.has('front')) - Number(buttons.has('back')),
      boardOff: buttons.has('boardOff'), unhook: buttons.has('unhook'),
      pass: buttons.has('pass'), tack: buttons.has('tack'),
    }
  }

  release() {
    this.keys.clear()
    this.buttons.clear()
    this.analogX = this.analogY = this.spin = this.bar = 0
    this.touch.clear()
  }
}
