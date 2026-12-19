import { cameras } from '../catalog'
import type { CameraName } from '../catalog'
import { icon } from '../icons'
import { panel } from '../menu'
import './cameras.css'

/** Images are stills from the nine in-game views, ordered as in the catalog. */
export function cameraPanel(current: CameraName, live: boolean) {
  const cells = cameras.map((name, i) =>
    `<button class="camera-view" data-do="view" data-view="${name}" aria-pressed="${name === current}"
      style="background-position:${(i % 3) * 50}% ${Math.floor(i / 3) * 50}%">
      <span>${name}</span>${name === current ? icon('check') : ''}
    </button>`).join('')
  panel(live ? 'Camera · Heat in progress' : 'Choose camera',`<div class="camera-grid">${cells}</div>`,true)
}

/** A tap still cycles the view. Keep a stationary touch separate from
 * swipes, interruptions and the compatibility click sent on release. */
export function cameraHold(show: () => void) {
  const threshold = 390
  let pending = 0
  let started = 0
  let held: HTMLButtonElement | undefined
  let pointer = -1
  let x = 0
  let y = 0
  let opened = false
  const clear = () => {
    window.clearTimeout(pending)
    pointer = -1
    held = undefined
  }
  const reveal = () => {
    if (opened || !held?.offsetWidth || held.closest('[inert]')) return
    opened = true
    show()
  }
  document.addEventListener('pointerdown', event => {
    if (pointer === -1) opened = false
    if (event.pointerType !== 'touch' || !(event.target instanceof Element)) return
    const target = event.target.closest<HTMLButtonElement>('button[data-do="camera"]')
    if (!target || target.disabled || target.closest('[inert]')) return
    clear()
    held = target
    started = event.timeStamp
    pointer = event.pointerId
    x = event.clientX
    y = event.clientY
    pending = window.setTimeout(reveal,threshold)
  },true)
  document.addEventListener('pointermove', event => {
    if (event.pointerId === pointer && Math.hypot(event.clientX - x,event.clientY - y) > 14) clear()
  },{capture:true,passive:true})
  for (const type of ['pointerup','pointercancel'] as const) {
    document.addEventListener(type, event => {
      if (event.pointerId !== pointer) return
      // A busy frame can queue touchend ahead of the timer. The input
      // timestamps preserve the physical hold even in that order.
      if (type === 'pointerup' && event.timeStamp - started >= threshold &&
          Math.hypot(event.clientX - x,event.clientY - y) <= 14) reveal()
      clear()
    },true)
  }
  document.addEventListener('contextmenu', event => {
    if (pointer !== -1 || opened) event.preventDefault()
  })
  document.addEventListener('click', event => {
    if (!opened || !event.detail) return
    opened = false
    event.preventDefault()
    event.stopImmediatePropagation()
  },true)
  return clear
}
