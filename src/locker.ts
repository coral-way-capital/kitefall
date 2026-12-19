import { gear, gearKeys, type Gear } from './catalog'
import { icon } from './icons'
import { el } from './menu'
import { kitLink } from './partner'
import { onInkReady } from './brand/ink'
import { GearStudio, type StudioInsets, type StudioView } from './studio'
import type { World } from './world'

const views: [StudioView, string][] = [
  ['rider','Rider'], ['jersey','Jersey'], ['air','Air'], ['kite','Kite'], ['board','Board'],
]
const order = <T>(list: T[], current: T, dir: number) =>
  list[(list.indexOf(current) + dir + list.length) % list.length]

export class Locker {
  private scene: GearStudio
  private angle = 0
  private target = 0
  private elapsed = 0
  private next = 0
  private sinceDraw = 0
  private width = 0
  private height = 0
  private insets?: StudioInsets
  private view: StudioView = 'rider'
  private drag?: { id:number; x:number; width:number }
  chosen: Gear

  constructor(private world: World, private equipped: Gear, private motion: boolean) {
    this.chosen = equipped
    this.scene = new GearStudio(world.renderer)
    el('kit').innerHTML = `<div id="kit-frame" aria-hidden="true"></div>
    <div class="kit-panel">
      <div class="kit-heading">
        <button data-do="close" class="square" title="Back to menu" aria-label="Back to menu">${icon('back')}</button>
        <span>Gear studio</span>
      </div>
      <div class="kit-center">
        <div class="eyebrow">Your kit · <span id="kit-number"></span> / ${String(gearKeys.length).padStart(2,'0')}</div>
        <h2 id="kit-title"></h2>
        <div class="kit-swatches" role="group" aria-label="Kit color">
          ${gearKeys.map(k=>`<button data-do="kit-color" data-kit="${k}" title="${k}" aria-label="${k}" style="--color:${gear[k][0]}"><i></i></button>`).join('')}
        </div>
        <div class="kit-views" role="group" aria-label="Studio view">
          ${views.map(([k,name])=>`<button data-do="kit-view" data-view="${k}">${name}</button>`).join('')}
        </div>
      </div>
      <div class="kit-apply">
        <p>One kit for solo rides, World Tour and multiplayer.</p>
        <button data-do="kit-apply" class="primary">${icon('check')} <span id="kit-equip"></span></button>
      </div>
    </div>
    <div class="kit-drag">
      <button data-do="kit-flip" title="Rotate 180°" aria-label="Rotate 180°">${icon('loop')} Flip</button>
      <span>Drag to turn</span>
      ${kitLink()}
    </div>`
    this.touchPreview()
    this.update()
    onInkReady(() => { this.next = 0 })
  }

  private touchPreview() {
    const colors = el('kit').querySelector<HTMLElement>('.kit-swatches')!
    const buttonAt = (event: PointerEvent | Touch) =>
      document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLButtonElement>('#kit button')
    // Slide across the palette to compare kits without lifting a finger.
    let finger: number | undefined
    colors.onpointerdown = event => {
      if (!event.isPrimary || event.pointerType !== 'touch') return
      const button = buttonAt(event)
      if (!button?.dataset.kit) return
      finger = event.pointerId
      this.preview(button.dataset)
    }
    colors.onpointermove = event => {
      if (event.pointerId !== finger) return
      const button = buttonAt(event)
      if (!button?.dataset.kit || button.dataset.kit === this.chosen) return
      // Keep the original button from reclaiming the color on release.
      colors.setPointerCapture(event.pointerId)
      this.preview(button.dataset)
    }
    colors.onpointerup = colors.onpointercancel = () => { finger = undefined }
    // A fast canvas swipe can suppress the browser's next compatibility
    // click. Submit a tap ending on its original button exactly once.
    for (const button of el('kit').querySelectorAll('button')) {
      button.addEventListener('touchend', event => {
        if (!event.cancelable || event.touches.length || event.changedTouches.length !== 1) return
        if (buttonAt(event.changedTouches[0]) !== button) return
        event.preventDefault()
        button.click()
      }, { passive: false })
    }
  }

  private update() {
    const root = el('kit')
    el('kit-title').textContent = this.chosen
    el('kit-number').textContent = String(gearKeys.indexOf(this.chosen)+1).padStart(2,'0')
    el('kit-equip').textContent = this.chosen === this.equipped ? 'Equipped · Done' : 'Equip ' + this.chosen
    root.style.setProperty('--tone',gear[this.chosen][0])
    root.style.setProperty('--tint',gear[this.chosen][1])
    for (const b of root.querySelectorAll<HTMLElement>('button[data-kit],button[data-view]')) {
      b.setAttribute('aria-pressed',String(b.dataset.kit === this.chosen || b.dataset.view === this.view))
    }
    this.next = 0
  }

  preview(data: DOMStringMap) {
    if (data.kit) this.chosen = data.kit as Gear
    if (data.view) {
      this.view = data.view as StudioView
      this.target = this.angle = 0
    }
    this.update()
  }

  flip() {
    this.target += Math.PI
    if (!this.motion) this.angle = this.target
    this.next = 0
  }

  key(key: string) {
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      this.preview({kit:order(gearKeys,this.chosen,key === 'ArrowLeft' ? -1 : 1)})
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      this.preview({view:order(views.map(([v])=>v),this.view,key === 'ArrowUp' ? -1 : 1)})
    }
  }

  start(event: PointerEvent) {
    if (this.drag || !event.isPrimary || event.button !== 0) return
    this.target = this.angle
    this.drag = { id:event.pointerId, x:event.clientX, width:Math.max(1, this.world.canvas.clientWidth) }
    this.world.canvas.setPointerCapture(event.pointerId)
  }
  move(event: PointerEvent) {
    if (this.drag?.id !== event.pointerId) return
    this.target = this.angle += (event.clientX - this.drag.x) * 2 * Math.PI / this.drag.width
    this.drag.x = event.clientX
    this.next = 0
  }
  release(id: number) {
    if (this.drag?.id === id) this.drag = undefined
  }

  draw(dt: number, force: boolean) {
    this.next -= dt
    this.elapsed += dt
    this.sinceDraw += dt
    if (!force && this.next > .00075) return
    if (this.angle !== this.target) {
      const gap = this.target - this.angle
      this.angle = Math.abs(gap) < .002 ? this.target : this.angle + gap * (1 - Math.exp(-10 * this.sinceDraw))
    }
    this.sinceDraw = 0
    // Turn immediately with a finger or a flip. Idle motion only needs 30 Hz.
    this.next = !this.motion ? Infinity : this.angle !== this.target ? 0 : 1/30
    this.world.resize()
    const canvas = this.world.canvas
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    if (force || w !== this.width || h !== this.height) {
      this.width = w
      this.height = h
      const full = canvas.getBoundingClientRect()
      const frame = el('kit-frame').getBoundingClientRect()
      this.insets = frame.width && frame.height ? {
        left: (frame.left - full.left) / full.width, right: (full.right - frame.right) / full.width,
        top: (frame.top - full.top) / full.height, bottom: (full.bottom - frame.bottom) / full.height,
      } : undefined
    }
    this.scene.draw(this.chosen, this.view, this.motion ? this.elapsed : 0, this.angle, w / h, this.insets)
  }
  dispose() {
    this.scene.dispose()
    el('kit').replaceChildren()
  }
}
