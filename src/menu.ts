import { actions, cameras, formatTime, gear, gearKeys, modeKeys, modes, number, spots, spotKeys } from './catalog'
import type { Device, Spot } from './catalog'
import { icon } from './icons'
import type { MenuMode, Records, Session, Settings } from './session'

export const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const visible = (id: string, show: boolean) => { el(id).hidden = !show }

export function label(id: string, text: string) {
  const node = el(id)
  if (node.textContent !== text) node.textContent = text
}

export function caps(action: string, device: Device, active = false) {
  const text = actions[action][device]
  const buttons = device === 'keys' ? text.split(' ') : [text]
  return buttons.map(b => `<kbd class="${active ? 'active' : ''}">${b}</kbd>`).join('')
}

let toastId = 0
export function toast(text: string, duration = 1650) {
  clearTimeout(toastId)
  label('toast', text)
  visible('toast', true)
  toastId = window.setTimeout(() => visible('toast', false), duration)
}

export function createMenu() {
  el('disciplines').innerHTML = modeKeys.map(mode => {
    const m = modes[mode]
    return `<button class="discipline" data-do="start" data-mode="${mode}" aria-label="Start ${m.name}">
      ${icon(m.icon)}<span class="mode-label">${m.name}</span>
      <span class="time-label">${m.seconds ? formatTime(m.seconds) : ''}</span>
      ${icon('next')}</button>`
  }).join('') + '<button class="discipline online-entry" data-do="online" aria-label="Multiplayer">' +
    icon('people') + '<span class="mode-label">Multiplayer</span><span class="time-label">Online</span>' + icon('next') + '</button>'
}

export function highlight(mode: MenuMode) {
  for (const button of document.querySelectorAll<HTMLButtonElement>('.discipline')) {
    button.classList.toggle('active', (button.dataset.mode || button.dataset.do) === mode)
  }
}

export function refreshOptions(settings: Settings) {
  const preset = spots[settings.spot]
  label('spot-name', preset.name)
  label('spot-wind', preset.wind + ' KN')
  const mute = document.querySelector<HTMLButtonElement>('[data-do="sound"]')!
  mute.innerHTML = icon(settings.sound ? 'sound' : 'muted')
  mute.title = (settings.sound ? 'Mute' : 'Enable') + ' audio (M)'
  mute.setAttribute('aria-label', mute.title)
  const fullscreen = document.querySelector<HTMLButtonElement>('[data-do="fullscreen"]')!
  fullscreen.hidden = !document.fullscreenEnabled
  fullscreen.innerHTML = icon(document.fullscreenElement ? 'exit' : 'fullscreen')
  fullscreen.title = document.fullscreenElement ? 'Exit full screen' : 'Full screen'
  fullscreen.setAttribute('aria-label', fullscreen.title)
}

export function displaySpeed(speed: number, knots: boolean) {
  return Math.round(speed * (knots ? 1.94384 : 3.6))
}

export function button(id: string, text: string, glyph: string, css = 'secondary') {
  return `<button data-do="${id}" class="${css}">${icon(glyph)} ${text}</button>`
}

export function panel(title: string, body: string, wide = false, canClose = true) {
  visible('overlay', true)
  const element = el('panel')
  element.classList.toggle('wide', wide)
  element.innerHTML = `<div class="panel-top"><h2 id="panel-heading">${title}</h2>
    ${canClose ? '<button data-do="close" class="square" aria-label="Close">' + icon('close') + '</button>' : ''}</div>${body}`
  element.scrollTop = 0
}

function trimSetting(trim: Settings['trim'], wait = false) {
  const name = trim > 0 ? 'Power' : trim < 0 ? 'Depower' : 'Balanced'
  const effect = trim > 0 ? 'More drive and lift. Heavier pull at the bar.'
    : trim < 0 ? 'Lighter on your arms. Less speed and lift.' : 'Standard bar pressure for your kite size.'
  return `<button class="setting" data-do="option" data-key="trim">
    <span>Kite trim<small>${effect}${wait ? ' Changes apply when you ride hooked in.' : ''}</small></span>
    <span class="setting-value">${name}${icon('next')}</span>
  </button>`
}

export function settingsPanel(settings: Settings, home: boolean, competition = false, mobile = '', waiting = false) {
  const row = (setting: keyof Settings, name: string, value: string | boolean, caption = '') => {
    const toggle = typeof value === 'boolean'
    const control = toggle ? '<span class="switch"></span>' : `<span class="setting-value">${value}${icon('next')}</span>`
    return `<button class="setting" data-do="option" data-key="${setting}"
      ${toggle ? 'role="switch" aria-checked="' + value + '"' : ''}>
      <span>${name}${caption ? '<small>' + caption + '</small>' : ''}</span>${control}</button>`
  }
  const preset = settings.quality
  const qualityLabel = { auto: 'Adaptive', low: 'Performance', high: 'High' }[preset]
  panel('Settings', [
    mobile,
    row('sound', 'Audio', settings.sound),
    row('music', 'Music', settings.music),
    row('quality', 'Graphics', qualityLabel),
    row('camera', 'Ride camera', settings.camera),
    row('gear', 'Kit color', `<span class="swatch" style="background:${gear[settings.gear][0]}"></span>${settings.gear}`),
    row('motion', 'Camera motion', settings.motion),
    row('hints', 'Riding hints', settings.hints),
    competition ? '' : row('ghost', 'Kitecross ghost', settings.ghost, 'Race your best time at each spot.'),
    row('knots', 'Board speed', settings.knots ? 'Knots' : 'km/h'),
    competition ? '' : trimSetting(settings.trim,waiting),
    competition ? '<p>Kite assist, size and trim are fixed for competition.</p>' : row('assist', 'Kite assist', settings.assist, settings.assist
      ? 'Helps with unhooking, the send and landing.' : 'You control the send, release and redirect.'),
    `<div class="panel-bottom">
      ${button('controls', 'Controls', 'controls')}
      ${button('close', home ? 'Done' : 'Back', 'check', 'primary')}
    </div>`,
  ].join(''))
}

export function cycleSetting(settings: Settings, key: keyof Settings, delta = 1) {
  const next = <T,>(collection: readonly T[], value: T): T => {
    const i = collection.indexOf(value)
    return collection[(i + delta + collection.length) % collection.length]
  }
  switch (key) {
    case 'camera': settings.camera = next(cameras, settings.camera); break
    case 'gear': settings.gear = next(gearKeys, settings.gear); break
    case 'quality': settings.quality = next(['auto', 'high', 'low'] as const, settings.quality); break
    case 'spot': settings.spot = next(spotKeys, settings.spot); settings.kiteSize = 0; break
    case 'trim': settings.trim = next([-1,0,1] as const, settings.trim); break
    case 'kiteSize': settings.kiteSize = next([0, 7, 8, 9, 10, 12], settings.kiteSize); break
    case 'music':
      settings.music = !settings.music
      if (settings.music) settings.sound = true
      break
    default: settings[key] = !settings[key]
  }
}

export function spotPanel(spot: Spot, size: number, trim: Settings['trim']) {
  const list = spotKeys.map(key => {
    const place = spots[key]
    return `<button class="choice ${key} ${spot === key ? 'selected' : ''}" data-do="location" data-location="${key}" aria-pressed="${spot === key}">
      <span><b>${place.name} ${spot === key ? icon('check') : ''}</b>
      <small>${place.region} · ${place.water}</small></span>
      <span class="setting-value">${icon('wind')} ${place.wind} kn</span>
    </button>`
  }).join('')
  panel('Choose a spot', list + `
    <button class="setting" data-do="option" data-key="kiteSize">
      <span>Kite size<small>Smaller kites loop faster. Larger kites add lift.</small></span>
      <span class="setting-value">${size ? size + ' m²' : 'Auto · ' + spots[spot].size + ' m²'} ${icon('next')}</span>
    </button>
    ${trimSetting(trim)}
    <div class="panel-bottom">${button('close', 'Done', 'check', 'primary')}</div>`)
}

export function controlsPanel(device: Device, home = false) {
  const devices = { keys: 'Keyboard', pad: 'Gamepad', touch: 'Touch' }
  const tabs = Object.entries(devices).map(([key, text]) =>
    `<button class="${device === key ? 'selected' : ''}" data-do="device" data-device="${key}">${text}</button>`)
  const table = Object.entries(actions).filter(([id]) => !['up', 'down', 'left', 'right', 'pull', 'ease'].includes(id)).map(([id, item]) =>
    `<div class="key-row">${item.label}<span>${caps(id, device)}</span></div>`)
  panel('Controls', `
    <div class="tabs">${tabs.join('')}</div>
    ${device === 'touch' ? `<div class="touch-intro">
      <p><b>Hold Edge.</b> Release when it turns white. Slide down a little as it fills to sheet in. In the air hold Pull or slide it up to ease out.${home ? ' Try four guided tricks in First ride.' : ''}</p>
      <div class="touch-tools">
        ${home ? button('first-ride','First ride','play','primary') : ''}
        ${button('thumb','Touch controls','controls')}
      </div>
    </div>` : ''}
    ${home ? `<button class="setting bar-entry" data-do="bar-school">
      <span>Bar control<small>Boost, unhook, pass and hook back in on one run.</small></span>
      <span class="setting-value">Ride ${icon('right')}</span>
    </button>` : ''}
    <div class="key-list">${table.join('')}</div>
    <p class="key-note"><b>Hooked in.</b> The harness carries the load. In Settings, choose the trim for your next run. Start with the bar at neutral, then pull in just before you release the edge. Loop early for a megaloop, or on descent for a heliloop.</p>
    <p class="key-note"><b>Unhooked.</b> Bear downwind and tap ${caps('unhook',device)} on the water. Leave the kite low and pop off a short, hard edge. The bar stays sheeted in. Pull with ${caps('pull',device)} to bring your hips to the bar. Tap ${caps('pass',device)} when the lines go slack. A tap also starts the pull.</p>
    <p class="key-note">In the air, combine a direction with a grab, a board off, a loop or a pass. Tap a spin to turn 180° or hold it to keep spinning. The Trick book shows the exact timing.</p>
    <p class="key-note">With kite assist off, send a hooked jump up to twelve and steer the kite forward again for landing. To free a loaded hook, turn downwind until the lines ease.</p>
    ${device === 'keys' ? '<p class="key-note">Arrows also steer. L loops, M toggles sound and H hides the display. In practice, V changes air speed and Y starts the next trick. Use D for replay edits, G for the line graph and N to watch rivals after finishing Kitecross.</p>' : ''}
    ${device === 'pad' ? '<p class="key-note">At the menu, use the D-pad and A to choose. X opens the trick book, Y opens the gear studio, LB opens World Tour, RB opens Settings and Select opens multiplayer. Press X in a replay for the line graph.</p>' : ''}
    ${device === 'touch' ? '<p class="key-note">During a jump the buttons beside the stick become Loop or Pass, plus Grab. Use them while holding another move. In practice, tap the speed label to slow down in the air. Tap Lines in a replay to study a jump. Tap the camera to change views, or hold to see all nine.</p>' : ''}
    <div class="panel-bottom">${button('close', 'Got it', 'check', 'primary')}</div>`, true)
}

function stat(name: string, value: string) {
  return `<div><b>${value}</b><span>${name}</span></div>`
}

function log(name: string, value: string) {
  return `<div class="log-row"><span>${name}</span><b>${value}</b></div>`
}

export function recordsPanel(r: Records, total: number) {
  const scores = modeKeys.map(m => {
    const score = r.sessions[m]
    const name = m === 'cross' ? 'Kitecross · All spots' : modes[m].name
    return log(name, score ? (m === 'cross' ? score.toFixed(2) + ' s' : number.format(score)) : '—')
  }).join('')
  panel('Records', `
    <div class="stats">
      ${stat('Height', r.highest.toFixed(1) + ' m')}
      ${stat('Hang time', r.longest.toFixed(1) + ' s')}
      ${stat('Landings', number.format(r.landed))}
    </div>
    ${log('Best trick', '<span id="record-name"></span>')}
    ${scores}
    ${log('Tricks landed', r.learned.length + ' / ' + total)}
    <div class="panel-bottom">${button('book', 'Trick book', 'book', 'primary')}${button('ranks', 'Leaderboards', 'rank')}</div>
    ${button('progress', 'Transfer progress', 'download', 'text-btn transfer-btn')}`)
  label('record-name', r.mostPoints ? r.bestMove + ' · ' + number.format(r.mostPoints) : '—')
}

export function pausePanel(session: Session, replay: boolean, finish = 'End session', bar = '') {
  panel('Paused', `
    <p>${modes[session.mode].name} · ${formatTime(session.elapsed)} on the water</p>
    <div class="action-stack">
      ${button('resume', 'Resume', 'play', 'primary')}
      ${replay ? button('replay', 'Replay last jump', 'replay') : ''}
      ${button('restart', 'Restart', 'restart')}
      ${button('book', 'Trick book', 'book')}
      ${bar ? button('bar-toggle',bar,'chart') : ''}
      ${button('controls', 'Controls', 'controls')}
      ${button('settings', 'Settings', 'settings')}
      ${button('finish', finish, 'flag')}
      ${button('home', 'Main menu', 'home', 'text-btn')}
    </div>`)
}

export function savePanel(mime: string, speed: number, seconds: number, extra = '') {
  const format = mime.includes('mp4') ? 'MP4' : 'WebM'
  panel('Save replay', `
    <p>Save a clean frame from this angle.${mime
      ? ' You can also record the full jump at ' + (speed ? speed + '× speed' : 'automatic speed') + '. Keep this tab open for ' + Math.ceil(seconds) + ' seconds.'
      : ' Your browser supports still images only.'}</p>
    <div class="panel-bottom">
      ${button('photo', 'Photo · PNG', 'camera', mime ? 'secondary' : 'primary')}
      ${mime ? button('record', (speed ? 'Video · ' : 'Auto edit · ') + format, 'video', 'primary') : ''}
    </div>${extra}`)
}

export function resultsPanel(session: Session, hasClip: boolean, race: { cleared: number; count: number; penalty: number }) {
  const { mode, elapsed, landed, peak, longest, previousBest, counting, score, best } = session
  const free = mode === 'free'
  const cross = mode === 'cross'
  const improved = cross ? score > 0 && (!previousBest || score < previousBest) : score > previousBest
  const title = free ? 'Session recap' : cross ? score ? 'Finish line' : 'Course ended' : 'Heat results'
  let sub = modes[mode].name + ' · ' + formatTime(elapsed) + ' on the water'
  if (cross) sub = `${race.cleared} / ${race.count} gates cleared · ${race.penalty} s penalty`
  else if (!free) sub = session.heatWon ? 'Heat target beaten' : `${counting.length} / 3 tricks · Target ${number.format(modes[mode].target)} pts`
  if (improved) sub += cross ? ' · Overall best' : ' · Personal best'
  else if (cross && session.spotBest) sub += ' · Spot best'
  panel(title, `
    <div class="finish-score">${cross ? score ? score.toFixed(2) : 'DNF' : number.format(score)}
      <small>${cross ? score ? 'seconds' : '' : 'pts'}</small>
    </div>
    <p class="score-note">${sub}</p>
    <div class="stats">
      ${stat('Top height', peak.toFixed(1) + ' m')}
      ${stat('Hang time', longest.toFixed(1) + ' s')}
      ${stat('Landings', String(landed))}
    </div>
    ${(free && best ? [best] : counting).map(l => log(l.name, number.format(l.points))).join('')}
    <div class="action-stack panel-bottom">
      ${button('restart', 'Ride again', 'restart', 'primary')}
      ${hasClip ? button('best-replay', 'Replay', 'replay') : ''}
      ${button('home', 'Menu', 'home')}
    </div>
    ${score ? button('card','Ride card','camera','text-btn recap-card') : ''}`, false, false)
}
