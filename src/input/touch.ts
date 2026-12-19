import { Buttons } from './buttons'
import { Thumbstick } from './stick'

type Key = { element: HTMLElement; action: string; source: string }
type Contact = {
  owner: HTMLElement
  startX: number
  startY: number
  base: Key
  bar?: { range:number; value:number }
  extra?: Key
  pending?: { target: HTMLElement; x: number; y: number; since: number }
}

const modifiers = new Set(['loop', 'pass', 'grab', 'boardOff'])
const additions = new Set(['back', 'front', 'spinBack', 'spinFront', 'loop'])

function capture(owner: HTMLElement, id: number) {
  // A system gesture or a rapid tap can end before capture is granted.
  // Window listeners also handle devices without pointer capture.
  try { owner.setPointerCapture(id) } catch { /* already ended */ }
}

function release(owner: HTMLElement, id: number) {
  try {
    if (owner.hasPointerCapture(id)) owner.releasePointerCapture(id)
  } catch { /* already detached */ }
}

export class Touch {
  slides = true
  readonly stick: Thumbstick
  private readonly contacts = new Map<number, Contact>()
  private readonly grid: HTMLElement
  private readonly pressed = new Map<HTMLElement, number>()
  private next = 0

  constructor(
    root: HTMLElement,
    private readonly buttons: Buttons,
    private readonly activate: (action?: string) => void,
    private readonly cancelEdge: () => void,
  ) {
    this.grid = root.querySelector<HTMLElement>('#touch-right')!
    const stick = root.querySelector<HTMLElement>('#stick')!
    this.stick = new Thumbstick(stick)
    stick.addEventListener('pointerdown', event => {
      event.preventDefault()
      if (event.button !== 0 || this.contacts.has(event.pointerId) || !this.stick.start(event)) return
      this.point()
      this.activate()
      capture(stick, event.pointerId)
    })
    for (const button of root.querySelectorAll<HTMLElement>('[data-hold]')) {
      button.addEventListener('pointerdown', event => {
        event.preventDefault()
        const id = event.pointerId
        if (event.button !== 0 || this.contacts.has(id) || id === this.stick.pointer) return
        capture(button, id)
        const base = this.press(button)
        const contact: Contact = { owner: button, startX: event.clientX, startY: event.clientY, base }
        if (base.action === 'bar' || (base.action === 'edge' && button.dataset.grip !== 'arms')) {
          // Anchor at the fingertip, even if it lands off-centre. Leave room
          // for the home indicator below the bottom row on small phones.
          const range = Math.max(20, Math.min(32, button.getBoundingClientRect().height * .5))
          contact.bar = { range, value: base.action === 'bar' ? 1 : 0 }
        }
        this.contacts.set(id, contact)
      })
    }

    window.addEventListener('pointermove', event => {
      const id = event.pointerId
      if (event.pointerType === 'mouse' && !(event.buttons & 1)) return this.end(event, true)
      if (id === this.stick.pointer) {
        this.stick.move(event)
        return this.point()
      }
      const contact = this.contacts.get(id)
      if (!contact) return
      if (contact.bar) {
        const { range } = contact.bar
        const dy = event.clientY - contact.startY
        const dead = Math.max(8, range * .34)
        const pull = Math.sign(dy) * Math.min(1, Math.max(0, Math.abs(dy) - dead) / (range - dead))
        if (contact.base.action === 'bar') {
          // The airborne button is a pull. Push away to ease it. It owns
          // the gesture until lift, including a touchdown under the thumb.
          contact.bar.value = Math.min(1, 1 + 2 * pull)
          return
        }
        // A sideways slide from Edge to Loop leaves the bar at trim.
        contact.bar.value = Math.abs(event.clientX - contact.startX) > 1.6 * Math.abs(dy) ? 0 : pull
      }
      if (this.slides) this.slide(contact, event, false)
    }, true)
    window.addEventListener('pointerup', event => this.end(event, false), true)
    window.addEventListener('pointercancel', event => this.end(event, true), true)
    window.addEventListener('lostpointercapture', event => {
      const owner = event.pointerId === this.stick.pointer ? stick : this.contacts.get(event.pointerId)?.owner
      if (owner && event.target === owner) this.end(event, true)
    }, true)
  }

  get active() { return this.stick.pointer !== undefined || this.contacts.size > 0 }

  get sheet() {
    for (const contact of this.contacts.values()) if (contact.bar) return contact.bar.value
    return 0
  }

  private point() {
    for (const {base, extra} of this.contacts.values()) {
      if (modifiers.has(base.action)) this.buttons.point(base.source, base.action, this.stick.direction)
      if (extra && modifiers.has(extra.action)) this.buttons.point(extra.source, extra.action, this.stick.direction)
    }
  }

  private press(element: HTMLElement): Key {
    // Turn and Hook can become air actions. Latch only the label that was
    // present when this contact started, even if the HUD changes mid-touch.
    const action = element.dataset.alt || element.dataset.hold!
    const source = 'touch' + ++this.next
    this.buttons.press(source, action, modifiers.has(action) ? this.stick.direction : undefined)
    this.pressed.set(element, (this.pressed.get(element) || 0) + 1)
    element.classList.add('held')
    this.activate(action)
    return { element, action, source }
  }

  private lift(key: Key, cancel = false) {
    const { element, action, source } = key
    const count = (this.pressed.get(element) || 1) - 1
    if (count) this.pressed.set(element, count)
    else {
      this.pressed.delete(element)
      element.classList.remove('held')
    }
    this.buttons.release(source, cancel)
    if (cancel && action === 'edge' && !this.buttons.holding('edge')) this.cancelEdge()
  }

  private slide(contact: Contact, event: PointerEvent, final: boolean) {
    if (contact.base.action === 'bar' || !this.grid.contains(contact.owner)) return
    const { clientX: x, clientY: y } = event
    if (contact.base.element === contact.owner && !contact.extra &&
        Math.hypot(x - contact.startX, y - contact.startY) < 9) {
      contact.pending = undefined
      return
    }
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-hold]')
    const pending = contact.pending
    contact.pending = undefined
    if (!target || !this.grid.contains(target) || target === (contact.extra || contact.base).element) return
    const action = target.dataset.hold
    if (!action || action === 'edge') return

    // Leave the current button only after the thumb is well inside another.
    // The gaps and the outer rim are safe places to rest a drifting thumb.
    const b = target.getBoundingClientRect()
    if (Math.abs(x - b.left - b.width / 2) > b.width * .35 ||
        Math.abs(y - b.top - b.height / 2) > b.height * .35) return

    const held = contact.base.action
    if (held === 'grab' || held === 'boardOff') {
      if (target !== contact.base.element && !additions.has(action)) return
      if (contact.extra) this.lift(contact.extra)
      contact.extra = target === contact.base.element ? undefined : this.press(target)
      return
    }
    // A swipe from Edge to the top row crosses another control. Wait
    // for a short pause in the middle row or commit immediately on lift.
    if (!final && (action === 'spinFront' || action === 'spinBack' || action === 'boardOff' || action === 'pass')) {
      contact.pending = pending?.target === target && Math.hypot(x - pending.x, y - pending.y) < 6
        ? pending : { target, x, y, since: performance.now() }
      return
    }
    this.switch(contact, target)
  }

  private switch(contact: Contact, target: HTMLElement) {
    this.lift(contact.base)
    contact.bar = undefined
    contact.base = this.press(target)
    contact.pending = undefined
  }

  advance() {
    if (!this.slides) return
    for (const c of this.contacts.values()) {
      if (c.pending && performance.now() - c.pending.since >= 26) this.switch(c, c.pending.target)
    }
  }

  private end(event: PointerEvent, cancel: boolean) {
    const id = event.pointerId
    if (id === this.stick.pointer) {
      this.stick.clear()
      if (cancel) this.point()
      return
    }
    const contact = this.contacts.get(id)
    if (!contact) return
    if (this.slides && !cancel) this.slide(contact, event, true)
    this.contacts.delete(id)
    if (contact.extra) this.lift(contact.extra, cancel)
    this.lift(contact.base, cancel)
  }

  clear() {
    const stick = this.stick.pointer
    this.stick.clear()
    if (stick !== undefined) release(this.stick.element, stick)
    for (const node of this.pressed.keys()) node.classList.remove('held')
    this.pressed.clear()
    for (const [id, contact] of this.contacts) {
      this.contacts.delete(id)
      release(contact.owner, id)
    }
  }
}
