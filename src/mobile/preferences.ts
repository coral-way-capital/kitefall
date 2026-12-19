import { button, el, panel } from '../menu'
import { icon } from '../icons'

export const touchKey = 'kitefall.touch.v1'
const sizes = ['Compact','Regular','Large'] as const
export type TouchOptions = {
  left: boolean
  size: typeof sizes[number]
  slides: boolean
  vibration: boolean
  battery: boolean
  awake: boolean
}

export function touchOptions(): TouchOptions {
  const defaults: TouchOptions = {
    left:false, size:'Regular', slides:true, vibration:true, battery:false, awake:true,
  }
  try {
    const raw = JSON.parse(localStorage.getItem(touchKey) || '{}')
    if (sizes.includes(raw.size)) defaults.size = raw.size
    for (const key of ['left','slides','vibration','battery','awake'] as const) {
      if (typeof raw[key] === 'boolean') defaults[key] = raw[key]
    }
  } catch { /* A private session can use the defaults. */ }
  return defaults
}

export function changeTouch(options: TouchOptions, key: string, value?: string) {
  switch (key) {
    case 'left': options.left = value === 'left'; break
    case 'size':
      if (sizes.some(name => name === value)) options.size = value as TouchOptions['size']
      break
    case 'vibration':
    case 'battery':
    case 'slides':
    case 'awake': options[key] = !options[key]; break
    default: return
  }
  try { localStorage.setItem(touchKey, JSON.stringify(options)) } catch { /* In-memory options. */ }
}

export function touchPanel(options: TouchOptions) {
  const group = (name: string, id: string, labels: readonly string[], choice: string) =>
    `<div role="group" aria-label="${name}" class="thumb-group"><span>${name}</span>
      <div>${labels.map(item => `<button data-do="finger-option" data-pref="${id}" data-value="${id === 'left' ? item.toLowerCase() : item}" aria-pressed="${choice === item}">${item}</button>`).join('')}</div>
    </div>`
  const switcher = (id: Exclude<keyof TouchOptions, 'size'|'left'>, title: string, detail: string) =>
    `<button class="setting" data-do="finger-option" data-pref="${id}" role="switch" aria-checked="${options[id]}">
      <span>${title}<small>${detail}</small></span><span class="switch"></span></button>`
  panel('Touch controls', `<div class="thumb-options">
    <div class="thumb-preview" aria-hidden="true">
      <div class="preview-stick"></div><div class="preview-buttons">${['Back','Grab','Front','BS','Off','FS','Loop','Edge'].map(k=>`<i>${k}</i>`).join('')}</div>
    </div>
    ${group('Trick buttons','left',['Left','Right'],options.left ? 'Left' : 'Right')}
    ${group('Button size','size',sizes,options.size)}
    ${switcher('slides', 'Slide combos', 'Slide Edge to Loop. Hold Off and slide to Front to keep the board off as you roll.')}
    ${typeof navigator.vibrate === 'function' ? switcher('vibration','Vibration','Feel full power, takeoff and landing.') : ''}
    ${switcher('battery','Battery saver', 'Limit drawing to 30 fps. Timing and scores stay the same.')}
    ${'wakeLock' in navigator ? switcher('awake','Keep screen on','While riding or watching a trick. Your device may override this.') : ''}
    <div class="panel-bottom">${button('close','Done','check','primary')}</div>
  </div>`)
}

export function touchButton() {
  return `<button class="setting touch-prefs-link" data-do="thumb">
    <span>Touch controls<small>Layout, slides and battery</small></span>${icon('controls')}</button>`
}

export function configureLayout(options: TouchOptions) {
  const game = el('game')
  game.dataset.hand = options.left ? 'left' : 'right'
  game.dataset.buttons = options.size.toLowerCase()
  game.classList.toggle('slide-combos',options.slides)
}
