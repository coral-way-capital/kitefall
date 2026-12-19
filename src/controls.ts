import type { Device } from './catalog'
import type { RideInput } from './sim'

const keyMap: Record<string, string> = {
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

export class Controls {
  device: Device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'
  private keys = new Set<string>()
  private held = new Map<string, string>()
  private pressed = new Set<string>()
  private pad: Gamepad | null = null
  private previousButtons: boolean[] = []
  private canPoll = true
  private analogX = 0
  private analogY = 0
  private spin = 0
  private stickX = 0
  private stickY = 0
  private stickPointer = -1
  private stick: HTMLElement

  constructor(root: HTMLElement) {
    this.stick = root.querySelector<HTMLElement>('#stick')!
    const stickKnob = this.stick.firstElementChild as HTMLElement
    const move = (event: PointerEvent) => {
      if (event.pointerId !== this.stickPointer) return
      const box = this.stick.getBoundingClientRect()
      const radius = box.width * 0.37
      const x = (event.clientX - box.left - box.width / 2) / radius
      const y = (event.clientY - box.top - box.height / 2) / radius
      const scale = Math.max(1, Math.hypot(x, y))
      this.stickX = x / scale
      this.stickY = y / scale
      stickKnob.style.transform = `translate(${radius * this.stickX}px, ${radius * this.stickY}px)`
    }
    this.stick.addEventListener('pointerdown', event => {
      this.device = 'touch'
      this.stickPointer = event.pointerId
      this.stick.setPointerCapture(event.pointerId)
      move(event)
    })
    this.stick.addEventListener('pointermove', move)
    this.stick.addEventListener('lostpointercapture', event => {
      if (event.pointerId === this.stickPointer) this.centerStick()
    })

    for (const button of root.querySelectorAll<HTMLElement>('[data-hold]')) {
      button.addEventListener('pointerdown', event => {
        event.preventDefault()
        this.device = 'touch'
        button.setPointerCapture(event.pointerId)
        button.classList.add('held')
        this.press('touch' + event.pointerId, button.dataset.hold!)
      })
      button.addEventListener('lostpointercapture', event => {
        button.classList.remove('held')
        this.held.delete('touch' + event.pointerId)
      })
    }

    window.addEventListener('keyup', event => {
      this.keys.delete(event.code)
      this.held.delete(event.code)
    })
  }

  private press(source: string, action: string) {
    this.held.set(source, action)
    this.pressed.add(action)
  }

  keyDown(event: KeyboardEvent) {
    this.device = 'keys'
    if (this.keys.has(event.code)) return
    this.keys.add(event.code)
    if (keyMap[event.code]) this.press(event.code, keyMap[event.code])
  }

  pollPad(onPress: (action: string) => void) {
    if (!this.canPoll) return
    let pad: Gamepad | null | undefined
    try {
      pad = navigator.getGamepads?.().find(p => p?.connected)
    } catch {
      // Embedded players may deny gamepad access through Permissions Policy.
      this.canPoll = false
      return
    }
    if (!pad) {
      if (this.pad) {
        this.previousButtons = []
        this.pad = null
        this.release()
        this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys'
      }
      return
    }
    this.pad = pad
    this.analogX = axis(pad.axes[0] || 0)
    this.analogY = axis(pad.axes[1] || 0)
    this.spin = Math.abs(pad.axes[2] || 0) > 0.52 ? Math.sign(pad.axes[2]) : 0
    if (this.analogX || this.analogY || this.spin) this.device = 'pad'
    for (let i = 0; i < padMap.length; i++) {
      const down = pad.buttons[i]?.pressed ?? false
      const name = padMap[i]
      if (down && !this.previousButtons[i] && name) {
        this.device = 'pad'
        this.press('pad' + i, name)
        onPress(name)
      }
      if (!down) this.held.delete('pad' + i)
      this.previousButtons[i] = down
    }
  }

  rumble(strength: number, duration: number) {
    if (this.device !== 'pad') return
    this.pad?.vibrationActuator?.playEffect('dual-rumble', {
      duration, strongMagnitude: strength, weakMagnitude: strength * 0.45,
    }).catch(() => {})
  }

  read(): RideInput {
    // Keep taps shorter than a rendered frame until one physics step consumes them.
    for (const action of this.held.values()) this.pressed.add(action)
    const held = (action: string) => this.pressed.has(action)
    const x = Number(held('right')) - Number(held('left'))
    const y = Number(held('up')) - Number(held('down'))
    const state = {
      steer: x || this.stickX || this.analogX,
      kite: y || -this.stickY || -this.analogY,
      edge: held('edge'), loop: held('loop'), grab: held('grab'),
      spin: Number(held('spinFront')) - Number(held('spinBack')) || this.spin,
      roll: Number(held('front')) - Number(held('back')),
      boardOff: held('boardOff'), unhook: held('unhook'),
      pass: held('pass'), tack: held('tack'),
    }
    this.pressed.clear()
    return state
  }

  private centerStick() {
    this.stickPointer = -1
    this.stickX = this.stickY = 0
    ;(this.stick.firstElementChild as HTMLElement).style.transform = ''
  }

  release() {
    this.keys.clear()
    this.held.clear()
    this.pressed.clear()
    this.analogX = this.analogY = this.spin = 0
    this.centerStick()
    for (const node of document.querySelectorAll('.held')) node.classList.remove('held')
  }
}
