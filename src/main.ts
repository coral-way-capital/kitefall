import './style.css'
import './instruments.css'
import './responsive.css'
import { Soundscape } from './audio'
import { Recording, savePhoto, videoType } from './capture'
import { cameras, spots, tricks } from './catalog'
import type { CameraName, Device, Mode, Trick } from './catalog'
import { Controls } from './controls'
import { demonstrate, fps, frameOf, isLanding, Recorder, step } from './film'
import type { Clip } from './film'
import { Instruments, showDemo } from './hud'
import { icon, installIcons } from './icons'
import {
  controlsPanel, createMenu, cycleSetting, el, highlight, label, panel, pausePanel, recordsPanel,
  refreshOptions, resultsPanel, savePanel, settingsPanel, spotPanel, toast, visible,
} from './menu'
import { cycleMode, loadRecords, loadSettings, saveSettings, Session } from './session'
import type { Settings } from './session'
import { Simulation } from './sim'
import { World } from './world'

type Page = 'home' | 'ride' | 'school' | 'replay'
type Dialog = 'pause' | 'settings' | 'results' | 'controls' | 'spot' | 'records' | 'save' | 'error'
type Location = { page: Page; dialogs: Dialog[] }

installIcons()
createMenu()
const settings = loadSettings()
const records = loadRecords()
const hud = new Instruments()
const controls = new Controls(el('touch'))
const audio = new Soundscape()
const recording = new Recording()
const canvas = el<HTMLCanvasElement>('world')
const seek = el<HTMLInputElement>('film-seek')
const lessonSeek = el<HTMLInputElement>('demo-seek')

let selectedMode: Mode = 'free'
let page: Page = 'home'
let dialogs: Dialog[] = []
let returnTo: Location = { page: 'home', dialogs: [] }
let device = controls.device
let world: World
let sim: Simulation
let session: Session
let recorder: Recorder
let practice: Trick | undefined
let lesson = tricks[0]
let clip: Clip
let clipPosition = 0
let clipSpeed = 0.5
let playing = true
let clipCamera: CameraName = 'Chase'
let cleanScreen = false
let dirty = false
let accumulated = 0
let lastTime = performance.now()
let finishDelay = 0
let inputDevice = controls.device
let lost = false

function ensureWorld() {
  if (world && !lost) return true
  try {
    if (lost) throw new Error('The graphics context was lost')
    world = new World(canvas)
    return true
  } catch (error) {
    console.error(error)
    if (dialogs.at(-1) !== 'error') openDialog('error')
    return false
  }
}

function setSound() {
  audio.set(settings.sound, settings.music)
  refreshOptions(settings)
}

function refreshView() {
  if (page !== 'ride') sim?.cancelCharge()
  controls.release()
  cleanScreen = false
  accumulated = 0
  visible('toast', false)
  el('game').dataset.page = page
  el('game').classList.toggle('touch', page === 'ride' && controls.device === 'touch')
  visible('home', page === 'home')
  visible('hud', page === 'ride')
  visible('replay', page === 'replay')
  visible('school', page === 'school')
  visible('touch', page === 'ride' && controls.device === 'touch')
  if (page !== 'home') {
    const place = spots[settings.spot]
    const size = page === 'school' ? place.size : settings.kiteSize || place.size
    world.configure(settings.spot, settings.quality, size, settings.gear)
    world.course.visible = page !== 'school' && session?.mode === 'cross'
    world.showGhost = page === 'ride' && settings.ghost
    world.camera.reset()
    dirty = true
  }
  renderDialog()
  lastTime = performance.now()
}

function renderDialog() {
  const dialog = dialogs.at(-1)
  for (const id of ['home', 'hud', 'touch', 'replay', 'school']) el(id).inert = Boolean(dialog)
  visible('overlay', Boolean(dialog))
  if (!dialog) {
    el('panel').replaceChildren()
    return
  }
  if (dialog === 'settings') settingsPanel(settings, page === 'home')
  if (dialog === 'controls') controlsPanel(device)
  if (dialog === 'spot') spotPanel(settings.spot, settings.kiteSize)
  if (dialog === 'records') recordsPanel(records, tricks.length)
  if (dialog === 'save') savePanel(videoType(), clipSpeed, clip.frames.length / fps / clipSpeed)
  if (dialog === 'pause') pausePanel(session, !!recorder.last)
  if (dialog === 'results') resultsPanel(session, !!recorder.last, world.course)
  if (dialog === 'error') panel('Graphics unavailable',
    '<p>Kitefall needs WebGL 2. Enable hardware acceleration in your browser and reload the page.</p>')
}

function openDialog(dialog: Dialog) {
  if (dialogs.at(-1) === dialog) return
  if (dialog === 'pause' && finishDelay > 0) return finish()
  if (dialog === 'controls') device = controls.device
  if (page === 'ride') sim.cancelCharge()
  dialogs.push(dialog)
  controls.release()
  audio.update(null)
  renderDialog()
}

function close() {
  if (dialogs.length) {
    controls.release()
    if (dialogs.at(-1) === 'results') {
      home()
      return
    }
    dialogs.pop()
    renderDialog()
    lastTime = performance.now()
    dirty = true
    return
  }
  if (page === 'ride') {
    openDialog('pause')
  } else if (page === 'replay' || page === 'school') {
    page = returnTo.page
    dialogs = returnTo.dialogs
    refreshView()
  }
}

function home() {
  page = 'home'
  dialogs = []
  practice = undefined
  audio.update(null)
  highlight(selectedMode)
  refreshView()
}

function select(mode: Mode) {
  selectedMode = mode
  highlight(mode)
}

function ride(mode: Mode, target?: Trick) {
  if (!ensureWorld()) return
  const preset = spots[settings.spot]
  const size = settings.kiteSize || preset.size
  sim = new Simulation({ spot: settings.spot, wind: preset.wind, gust: preset.gust, kiteSize: size, assist: settings.assist })
  session = new Session(mode, records)
  recorder = new Recorder()
  world.course.reset()
  if (mode === 'cross') world.ghost.reset(settings.spot)
  finishDelay = 0
  practice = target
  select(mode)
  page = 'ride'
  dialogs = []
  const unhook = mode === 'style' || target?.group === 'Freestyle'
  sim.step(step, { unhook })
  recorder.record(frameOf(sim, { unhook }), null)
  hud.start(session, size, practice)
  refreshView()
}

function finish() {
  finishDelay = 0
  dialogs = []
  openDialog('results')
}

function openBook() {
  if (!ensureWorld()) return
  if (page === 'school') {
    close()
    return
  }
  returnTo = { page, dialogs: dialogs.filter(d => d !== 'records') }
  dialogs = []
  page = 'school'
  audio.update(null)
  const initial = practice || (selectedMode === 'style' ? tricks.find(t => t.id === 'raley') :
    selectedMode === 'big' ? tricks.find(t => t.id === 'loop') : undefined)
  selectLesson(initial || lesson)
  refreshView()
}

function selectLesson(trick: Trick) {
  lesson = trick
  clip = demonstrate(lesson, settings.spot)
  lessonSeek.max = String(clip.frames.length - 1)
  clipPosition = 0
  clipSpeed = 0.5
  playing = true
  clipCamera = ['loop', 'mega', 'double', 'heli'].includes(trick.id) ? 'Wide' :
    ['board', 'grab', 'back', 'front'].includes(trick.id) ? 'Rail' : 'Chase'
  world.camera.reset()
  label('learned', records.learned.length + ' / ' + tricks.length)
  el('groups').innerHTML = ['Basics', 'Big air', 'Freestyle'].map(group =>
    `<button class="${group === trick.group ? 'selected' : ''}" data-do="group" data-group="${group}">${group}</button>`
  ).join('')
  el('lessons').innerHTML = tricks.filter(t => t.group === trick.group).map(t =>
    `<button class="lesson ${t.id === trick.id ? 'active' : ''}" data-do="lesson" data-id="${t.id}">
      ${t.name}${records.learned.includes(t.id) ? icon('check') : ''}</button>`
  ).join('')
  label('lesson-name', lesson.name)
  label('instruction', lesson.instructions)
  const currentRide = returnTo.page === 'ride' && !returnTo.dialogs.includes('results')
  el('practice').innerHTML = (currentRide && session.mode !== 'free' ? 'Resume' : 'Practice') + icon('right')
  showDemo(clip.frames[0], lesson, controls.device, 0)
  updatePlaybackUI()
  keepLessonVisible()
}

function keepLessonVisible() {
  if (page !== 'school') return
  const list = el('lessons')
  const active = list.querySelector('.active')
  if (!active) return
  const bounds = list.getBoundingClientRect()
  const rect = active.getBoundingClientRect()
  if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom + 2
  else if (rect.top < bounds.top) list.scrollTop -= bounds.top - rect.top
}

function tryTrick() {
  if (returnTo.page !== 'ride' || returnTo.dialogs.includes('results')) {
    ride('free', lesson)
    return
  }
  if (session.mode === 'free') {
    practice = lesson
    hud.start(session, sim.options.kiteSize, practice)
  }
  returnTo.dialogs = []
  close()
}

function openReplay(best = false) {
  const saved = (best && recorder.best) || recorder.last
  if (!saved) {
    toast('Land a jump to watch the replay')
    return
  }
  returnTo = { page, dialogs }
  page = 'replay'
  dialogs = []
  clip = saved
  clipPosition = 0
  clipSpeed = 0.5
  clipCamera = clip.landing.loops ? 'Wide' : 'Chase'
  playing = true
  label('film-name', clip.landing.name + ' · ' + clip.landing.peak.toFixed(1) + ' m')
  el('replay').querySelector('.replay-hint')!.textContent = controls.device === 'touch'
    ? 'Drag to orbit · Pinch to zoom' : 'Drag to orbit · Scroll to zoom · H to hide controls'
  seek.max = String(clip.frames.length - 1)
  updatePlaybackUI()
  refreshView()
}

function updatePlaybackUI() {
  el('film-play').innerHTML = icon(playing ? 'pause' : 'play')
  el('demo-play').innerHTML = icon(playing ? 'pause' : 'play')
  label('film-speed', clipSpeed + '×')
  label('demo-speed', clipSpeed + '×')
}

function saveFrame() {
  close()
  playing = false
  updatePlaybackUI()
  drawClip(0)
  void world.photo(screen => savePhoto(screen, clip.landing.name))
    .then(() => toast('Photo saved'), () => toast('Could not save photo'))
}

function saveVideo() {
  close()
  playing = true
  clipPosition = 0
  visible('replay', false)
  visible('recording', true)
  label('record-progress', 'Recording')
  recording.start(canvas, audio, clip.landing.name, result => {
    playing = false
    audio.update(null)
    visible('recording', false)
    visible('replay', true)
    updatePlaybackUI()
    toast(result)
  })
  drawClip(0)
  lastTime = performance.now()
}

function togglePlayback() {
  playing = !playing
  if (!playing) audio.update(null)
  if (playing && clipPosition >= clip.frames.length - 1) clipPosition = 0
  updatePlaybackUI()
}

function scrub(position: number) {
  clipPosition = Math.min(clip.frames.length - 1, Math.max(0, position))
  playing = false
  audio.update(null)
  dirty = true
  updatePlaybackUI()
}

function moveCamera() {
  if (page === 'replay' || page === 'school') {
    clipCamera = cameras[(cameras.indexOf(clipCamera) + 1) % cameras.length]
    world.camera.reset()
    toast(clipCamera)
  } else {
    cycleSetting(settings, 'camera')
    saveSettings(settings)
    toast(settings.camera)
  }
  dirty = true
}

function changeOption(key: keyof Settings, direction = 1) {
  cycleSetting(settings, key, direction)
  saveSettings(settings)
  setSound()
  if (page === 'ride') {
    sim.options.assist = settings.assist
    world.showGhost = settings.ghost
    world.configure(settings.spot, settings.quality, settings.kiteSize || spots[settings.spot].size, settings.gear)
    dirty = true
  }
  if (dialogs.length) {
    const pos = el('panel').scrollTop
    renderDialog()
    el('panel').scrollTop = pos
    if (controls.device !== 'touch') el('panel').querySelector<HTMLElement>('[data-key="' + key + '"]')?.focus({ preventScroll: true })
  }
}

function act(command: string, data: DOMStringMap = {}) {
  if (recording.active) {
    if (command === 'cancel') recording.stop(true)
    return
  }
  if (command !== 'sound' && command !== 'film-play') audio.ui(command === 'start' || command === 'practice')
  switch (command) {
    case 'start': ride(data.mode as Mode || selectedMode); break
    case 'pause': openDialog('pause'); break
    case 'resume':
    case 'close': close(); break
    case 'home': home(); break
    case 'restart': ride(session.mode, practice); break
    case 'finish': finish(); break
    case 'camera': moveCamera(); break
    case 'book': openBook(); break
    case 'save': openDialog('save'); break
    case 'photo': saveFrame(); break
    case 'record': saveVideo(); break
    case 'spot':
    case 'controls':
    case 'records':
    case 'settings': openDialog(command); break
    case 'location':
      settings.spot = data.location as Settings['spot']
      settings.kiteSize = 0
      saveSettings(settings)
      refreshOptions(settings)
      renderDialog()
      break
    case 'device':
      device = data.device as Device
      controlsPanel(device)
      break
    case 'option': changeOption(data.key as keyof Settings); break
    case 'sound':
      changeOption('sound')
      audio.ui()
      break
    case 'fullscreen':
      if (document.fullscreenElement) void document.exitFullscreen()
      else void document.documentElement.requestFullscreen().catch(() => toast('Full screen unavailable'))
      break
    case 'group': selectLesson(tricks.find(t => t.group === data.group)!); break
    case 'lesson': selectLesson(tricks.find(t => t.id === data.id)!); break
    case 'practice': tryTrick(); break
    case 'replay': openReplay(); break
    case 'best-replay': openReplay(true); break
    case 'film-play': togglePlayback(); break
    case 'film-speed':
    case 'demo-speed':
      clipSpeed = clipSpeed === 1 ? 0.25 : clipSpeed * 2
      updatePlaybackUI()
      break
    case 'recenter': world.camera.reset(); dirty = true; break
  }
}

function physicsStep() {
  const input = finishDelay > 0 ? {} : controls.read()
  sim.step(step, input)
  const s = sim.state
  if (finishDelay <= 0) session.tick(step, s)
  if (session.mode === 'cross') {
    const course = world.course
    const gate = course.passed
    if (!finishDelay && !session.overtime) {
      course.step(s)
      world.ghost.step(s, course.penalty)
    }
    if (gate !== course.passed) {
      if (course.finished) {
        session.finishRace(course.penalty, world.ghost.bestTime)
        world.ghost.finish(session.score)
      }
      hud.announcement(course.feedback, session.elapsed + 1.7)
      audio.ui(course.feedback.includes('clear'))
    }
  }
  for (const e of sim.events) {
    audio.event(e, s.tack)
    if (isLanding(e)) {
      if (finishDelay > 0) continue
      if (!session.eligible(e)) s.combo = 1
      const note = session.land(e)
      hud.landing(e, note, session, practice)
      controls.rumble(e.type === 'land' ? 0.3 : 0.86, e.type === 'land' ? 120 : 305)
    } else if (e.type === 'jump' || e.type === 'loop') controls.rumble(0.28, 98)
    else if (e.type === 'unhook' || e.type === 'tack') hud.announcement(e.name, session.elapsed + 1.15)
  }
  recorder.record(frameOf(sim, input), session.best)
  if (finishDelay > 0) {
    finishDelay -= step
    if (finishDelay <= 0) finish()
  } else if (session.mode === 'cross' ? world.course.finished || session.overtime : session.overtime && s.phase !== 'air') {
    sim.cancelCharge()
    finishDelay = 0.9
  }
}

function drawRide() {
  const frames = recorder.live
  world.draw(frames, frames.length - 1, settings.camera, settings.motion)
  if (!cleanScreen) hud.update(sim.state, session, settings, controls.device, !!recorder.last, world.course, world.ghost, practice)
  if (!dialogs.length) audio.update(sim.state)
}

function drawClip(dt: number) {
  const frames = clip.frames
  const from = Math.floor(clipPosition)
  if (playing) clipPosition += dt * fps * clipSpeed
  const completed = recording.active && clipPosition >= frames.length
  if (completed) clipPosition = frames.length - 1
  if (clipPosition >= frames.length) {
    clipPosition = 0
    world.camera.reset()
  }
  const index = Math.floor(clipPosition)
  const frame = frames[index]
  if (index === from && !dirty && !completed) return
  world.draw(frames, index, clipCamera, settings.motion)
  if (page === 'school') {
    lessonSeek.value = String(index)
    showDemo(frame, lesson, controls.device, index / (frames.length - 1))
  } else {
    seek.value = String(index)
    if (recording.active) {
      label('record-progress', 'Recording ' + Math.round(100 * index / (frames.length - 1)) + '%')
      if (completed) {
        playing = false
        recording.stop()
      }
    }
    label('film-time', (index / fps).toFixed(2))
    if (playing && !dialogs.length) {
      for (let i = from + 1; i <= index; i++) {
        for (const event of frames[i].events) audio.event(event, frame.state.tack)
      }
      audio.update(frame.state)
    }
  }
}

function frameLoop(now: number) {
  requestAnimationFrame(frameLoop)
  const dt = Math.max(0, Math.min(0.2, (now - lastTime) / 1000))
  lastTime = now
  controls.pollPad(gamepadButton)
  if (inputDevice !== controls.device) {
    inputDevice = controls.device
    dirty = true
  }
  if (lost || document.hidden || page === 'home' || dialogs.length && !dirty) return
  const delta = dialogs.length ? 0 : dt
  if (page === 'ride') {
    accumulated += delta
    let count = 0
    while (accumulated >= step && !dialogs.length) {
      physicsStep()
      accumulated -= step
      count++
    }
    if (count || dirty) {
      drawRide()
      world.adjust(delta)
    }
  } else if (playing || dirty) drawClip(delta)
  dirty = false
}

function moveFocus(delta: number) {
  const container = dialogs.length ? el('panel') : el(page)
  const items = [...container.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(b => b.offsetWidth)
  if (!items.length) return
  const current = items.indexOf(document.activeElement as HTMLButtonElement)
  const index = current < 0 ? (delta > 0 ? 0 : items.length - 1) : (current + delta + items.length) % items.length
  items[index].focus()
}

function menuPress(key: string) {
  const active = document.activeElement
  const ok = key === 'Enter' || key === 'Space'
  if (key === 'Escape') return close()
  if (dialogs.length) {
    if (key === 'ArrowUp' || key === 'ArrowDown') return moveFocus(key === 'ArrowUp' ? -1 : 1)
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      if (active instanceof HTMLButtonElement && active.dataset.key) {
        return changeOption(active.dataset.key as keyof Settings, key === 'ArrowLeft' ? -1 : 1)
      }
      return moveFocus(key === 'ArrowLeft' ? -1 : 1)
    }
    if (ok) {
      if (active instanceof HTMLButtonElement && el('panel').contains(active)) active.click()
      else if (dialogs.at(-1) === 'results') act('restart')
      else close()
    }
    return
  }
  if (ok && active instanceof HTMLButtonElement && active.offsetWidth) {
    active.click()
    return
  }
  if (page === 'home') {
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      if (active instanceof HTMLElement) active.blur()
      select(cycleMode(selectedMode, key === 'ArrowDown' ? 1 : -1))
      audio.ui()
    }
    if (key === 'ArrowLeft' || key === 'ArrowRight') changeOption('spot', key === 'ArrowRight' ? 1 : -1)
    if (ok) act('start')
    if (key === 'KeyK') act('book')
    if (key === 'KeyM') act('sound')
    if (key === 'KeyC') act('controls')
    return
  }
  if (key === 'KeyC') moveCamera()
  if (page === 'school') {
    if (key === 'KeyK') close()
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'ArrowRight' || key === 'ArrowLeft') {
      const direction = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
      selectLesson(tricks[(tricks.indexOf(lesson) + direction + tricks.length) % tricks.length])
    }
    if (key === 'Enter') tryTrick()
    if (key === 'Space') togglePlayback()
  }
  if (page === 'replay') {
    if (key === 'ArrowLeft' || key === 'ArrowRight') scrub(clipPosition + (key === 'ArrowRight' ? 1 : -1))
    if (key === 'KeyR') close()
    if (ok) togglePlayback()
    if (key === 'KeyH') toggleDisplay()
  }
}

function toggleDisplay() {
  cleanScreen = !cleanScreen
  visible(page === 'ride' ? 'hud' : 'replay', !cleanScreen)
  if (page === 'ride') visible('touch', !cleanScreen && controls.device === 'touch')
  dirty = true
}

function gamepadButton(action: string) {
  if (recording.active) {
    if (action === 'pass' || action === 'pause') recording.stop(true)
    return
  }
  if (page === 'ride' && !dialogs.length) {
    if (['pause', 'camera', 'replay', 'book'].includes(action)) act(action)
    return
  }
  // Menu confirmation and navigation share physical buttons with riding.
  // Consume the press here so resuming doesn't launch a jump or a pass.
  controls.release()
  const keys: Record<string, string> = {
    book: 'ArrowDown', camera: 'ArrowUp', tack: 'ArrowLeft', replay: 'ArrowRight',
    pass: 'Escape', edge: 'Enter', pause: 'Escape',
  }
  if (action === 'grab' && page === 'home' && !dialogs.length) return openBook()
  if (keys[action]) menuPress(keys[action])
}

document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.altKey || event.metaKey) return
  const key = event.code
  if (key === 'Tab') return
  if (key === 'Space' || key === 'Enter' || key.startsWith('Arrow') || key === 'Escape') event.preventDefault()
  if (event.repeat && !(page === 'replay' && key.startsWith('Arrow'))) return
  if (recording.active) {
    if (key === 'Escape') recording.stop(true)
    return
  }
  controls.device = 'keys'
  audio.start()
  if (dialogs.length || page !== 'ride') {
    if (dialogs.at(-1) === 'pause' && key === 'KeyP') close()
    else menuPress(key)
    return
  }
  switch (key) {
    case 'Escape':
    case 'KeyP': openDialog('pause'); break
    case 'KeyR': openReplay(); break
    case 'KeyC': moveCamera(); break
    case 'KeyH': toggleDisplay(); break
    case 'KeyK': openBook(); break
    case 'KeyM': act('sound'); break
    default: controls.keyDown(event)
  }
})

document.addEventListener('pointerdown', event => {
  if (event.pointerType === 'touch') controls.device = 'touch'
  else if (controls.device === 'pad') controls.device = 'keys'
  audio.start()
}, { capture: true })

document.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return
  if (event.target === el('overlay') && dialogs.at(-1) !== 'results') return close()
  const node = event.target.closest<HTMLButtonElement>('button[data-do]')
  if (!node || node.disabled) return
  node.blur()
  act(node.dataset.do!, node.dataset)
})

el('disciplines').addEventListener('pointerover', event => {
  const target = (event.target as Element).closest<HTMLButtonElement>('[data-mode]')
  if (target && event.pointerType !== 'touch') select(target.dataset.mode as Mode)
})
el('disciplines').addEventListener('focusin', event => {
  const target = event.target as HTMLButtonElement
  if (target.dataset.mode) select(target.dataset.mode as Mode)
})

seek.addEventListener('input', () => scrub(seek.valueAsNumber))
lessonSeek.addEventListener('input', () => scrub(lessonSeek.valueAsNumber))
const orbitTouches = new Map<number, { x: number, y: number }>()
function pinchDistance() {
  const [a, b] = orbitTouches.values()
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}
canvas.addEventListener('pointerdown', event => {
  if (page !== 'replay') return
  orbitTouches.set(event.pointerId, { x: event.clientX, y: event.clientY })
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove', event => {
  const point = orbitTouches.get(event.pointerId)
  if (page !== 'replay' || !point) return
  const before = pinchDistance()
  const dx = event.clientX - point.x
  const dy = event.clientY - point.y
  point.x = event.clientX
  point.y = event.clientY
  if (orbitTouches.size === 1) world.camera.drag(dx / innerWidth, dy / innerHeight)
  else if (before > 0) world.camera.zoom(1000 * Math.log(before / Math.max(1, pinchDistance())))
  dirty = true
})
canvas.addEventListener('lostpointercapture', event => orbitTouches.delete(event.pointerId))
canvas.addEventListener('wheel', event => {
  if (page !== 'replay') return
  event.preventDefault()
  world.camera.zoom(event.deltaY)
  dirty = true
}, { passive: false })

function interrupt() {
  if (recording.active) recording.stop(true)
  controls.release()
  if (page === 'ride' && !dialogs.length) openDialog('pause')
  if (page === 'replay' && playing) togglePlayback()
  audio.update(null)
}
window.addEventListener('blur', interrupt)
window.addEventListener('resize', () => { dirty = true })
new ResizeObserver(keepLessonVisible).observe(el('lessons'))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) interrupt()
  lastTime = performance.now()
})
document.addEventListener('fullscreenchange', () => refreshOptions(settings))
canvas.addEventListener('webglcontextlost', event => {
  event.preventDefault()
  lost = true
  interrupt()
  toast('Graphics interrupted · waiting for recovery', 15000)
})
canvas.addEventListener('webglcontextrestored', () => {
  lost = false
  dirty = true
  toast('Graphics restored')
})

setSound()
home()
requestAnimationFrame(frameLoop)
document.fonts.ready.then(() => {
  if (page !== 'home' || !ensureWorld()) return
  const preset = spots[settings.spot]
  world.configure(settings.spot, settings.quality, preset.size, settings.gear)
  const preview = new Simulation({ ...preset, kiteSize: preset.size, assist: true })
  world.draw([frameOf(preview, {})], 0, 'Chase', false)
})
