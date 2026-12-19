import './style.css'
import './instruments.css'
import './responsive.css'
import './front.css'
import './locker.css'
import { Locker } from './locker'
import { passReady, releaseReady } from './school/lines'
import { diagnosis, passTip } from './school/analysis'
import { Book } from './school/book'
import { firstRide, lessonLink, type FirstStep } from './school/first'
import { editShot } from './director'
import './online/desk.css'
import './online/display.css'
import './school/book.css'
import './tour/tour.css'
import './mobile/layout.css'
import './mobile/deck.css'
import './mobile/options.css'
import './online/mobile.css'
import './school/lines.css'
import { barResults } from './school/barResults'
import { BarSchool } from './school/bar'
import { LineReview } from './school/review'
import { configureLayout, touchButton, touchOptions, touchPanel, changeTouch } from './mobile/preferences'
import { prepareLesson, rigging } from './mobile/launch'
import { RideScreen, fitKeyboard } from './mobile/screen'
import { cameraHold, cameraPanel } from './mobile/cameras'
import { replayShare } from './mobile/share'
import { installGame, installLine, installPanel, phonePanel, refreshInstall, shareLesson, shareLink, supportsTouch } from './mobile/phone'
import { setupInstall } from './mobile/install'
import { Postcard } from './tour/post'
import { Circuit, goalText, Passport, series } from './tour/circuit'
import { tourPanel, tourResults } from './tour/menu'
import { VerifiedRival, viewRecording } from './online/ghost'
import type { RankedReplay } from '../server/protocol'
import { scoreText, titleFor } from './online/cards'
import { Desk } from './online/desk'
import { Field } from './online/display'
import { mergeRecords } from './online/run'
import type { Run } from './online/run'
import { partnerPanel } from './partner'
import { prepareInk } from './brand/ink'
import { transferPanel } from './transfer'
import { Soundscape } from './audio'
import { Recording, savePhoto, videoType } from './capture'
import { cameras, modes, spots, tricks } from './catalog'
import type { CameraName, Device, Mode, Trick } from './catalog'
import { Controls } from './controls'
import { demonstrate, fps, frameOf, isLanding, Recorder, step } from './film'
import type { Clip, Frame } from './film'
import { Instruments, showDemo } from './hud'
import { icon, installIcons } from './icons'
import {
  button, controlsPanel, createMenu, cycleSetting, el, highlight, label, panel, pausePanel, recordsPanel,
  refreshOptions, resultsPanel, savePanel, settingsPanel, spotPanel, toast, visible,
} from './menu'
import { cycleMode, loadRecords, loadSettings, saveRecords, saveSettings, Session } from './session'
import type { MenuMode, Settings } from './session'
import { Simulation } from './sim'
import { World } from './world'

type Page = 'kit' | 'home' | 'ride' | 'school' | 'replay'
type Dialog = 'bar-results' | 'share' | 'cameras' | 'phone' | 'thumb' | 'install' | 'card' | 'pause' | 'settings' | 'results' | 'controls' | 'spot' | 'records' | 'progress' | 'save' | 'error' | 'online' | 'sponsor' | 'tour'
type Location = { page: Page; dialogs: Dialog[] }

installIcons()
createMenu()
const artwork = prepareInk()
const launch = el('launch')
const settings = loadSettings()
const records = loadRecords()
const book = new Book(records,selectLesson)
const hud = new Instruments()
const controls = new Controls(el('touch'))
const fingers = touchOptions()
const screen = new RideScreen()
const stopHold = cameraHold(() => {
  if (dialogs.length || recording.active) return
  vibrate(16)
  openDialog('cameras')
})
let cameraHint = true
const handheld = supportsTouch()
el('game').classList.toggle('fingers', handheld)
fitKeyboard(el('game'))
setupInstall(refreshInstall)
configureLayout(fingers)
controls.touchSlides = fingers.slides
const audio = new Soundscape()
const recording = new Recording()
const canvas = el<HTMLCanvasElement>('world')
const lineReview = new LineReview(scrub,()=>{ dirty = true })
const seek = el<HTMLInputElement>('film-seek')
const lessonSeek = el<HTMLInputElement>('demo-seek')

let selectedMode: MenuMode = 'free'
let page: Page = 'home'
let dialogs: Dialog[] = []
let returnTo: Location = { page: 'home', dialogs: [] }
let device = controls.device
let world: World
let sim: Simulation
let session: Session
let recorder: Recorder
let clinic: BarSchool | undefined
let practice: Trick | undefined
let guided: FirstStep | undefined
let lesson = tricks[0]
let clip: Clip
let clipPosition = 0
let clipSpeed = 0.5
let director = false
let cut = -1
let playing = true
let clipCamera: CameraName = 'Chase'
let cleanScreen = false
let dirty = false
let accumulated = 0
let lastTime = performance.now()
let finishDelay = 0
let inputDevice = controls.device
let lost = false
let practiceSpeed = 1
let locker: Locker | undefined
const passport = new Passport()
const card = new Postcard()
let eventStop = series[Math.max(0, passport.next)]
let circuit: Circuit | undefined
let tourGain = 0
let duel: RankedReplay | undefined
let broadcast: ReturnType<typeof viewRecording> | undefined
const field = new Field()
const desk = new Desk({
  visible: () => dialogs.at(-1) === 'online',
  surface: () => {
    if (!desk.heat) {
      page = 'home'
      practice = clinic = undefined
      field.reset()
      if (world) world.rivals = []
    }
    dialogs = ['online']
    audio.update(null)
    refreshView()
  },
  begin: heat => beginCompetition(heat.run, true),
  rebuild(run) {
    sim = run.sim
    session = run.session
    recorder = run.camera!
    hud.start(session, sim.options.kiteSize)
    world.camera.reset()
    dirty = true
  },
  complete(heat) {
    const mine = desk.results?.find(r => r.id === desk.me)
    if (mine && !mine.dnf && Math.abs(heat.run.session.score - mine.score) <= .01) {
      mergeRecords(records, heat.run)
      saveRecords(records)
    }
    field.reset()
    world.rivals = []
    controls.release()
    audio.podium(mine?.place || 4)
  },
  replay: () => openReplay(true),
  view: (tape, race) => {
    if (race) {
      startCircuit(tape)
    } else openRun(tape)
  },
  course: () => ensureWorld() ? world.course : undefined,
  exit: () => home(),
}, settings.gear, settings.spot)

function beginCompetition(run: Run, online: boolean) {
  guided = clinic = undefined
  practice = undefined
  finishDelay = 0
  cleanScreen = false
  sim = run.sim
  session = run.session
  recorder = run.camera!
  page = 'ride'
  dialogs = []
  select(session.mode)
  field.begin(online)
  hud.start(session, sim.options.kiteSize)
  refreshView()
}

function rideSettings(): Settings {
  if (page === 'school' && returnTo.dialogs.includes('tour')) return { ...settings, spot:eventStop.spot }
  if (broadcast) return { ...settings, spot:broadcast.tape.spot, gear:broadcast.tape.gear, trim:0, kiteSize:0, ghost:false }
  if (circuit) return { ...settings, spot:circuit.choice.spot, assist:true, trim:0, kiteSize:0, ghost:false }
  if (desk.heat) return {
    ...settings, spot: desk.heat.room.spot, gear: desk.gear, assist: true, trim: 0, kiteSize: 0, ghost: false,
  }
  return settings
}

function ensureWorld() {
  if (world && !lost) return true
  try {
    if (lost) throw new Error('The graphics context was lost')
    world = new World(canvas, settings.quality)
    return true
  } catch (error) {
    console.error(error)
    if (dialogs.at(-1) !== 'error') openDialog('error')
    return false
  }
}

function wake() {
  const watching = (page === 'school' || page === 'replay') && playing
  void screen.keep((handheld || controls.device === 'touch') && fingers.awake && !dialogs.length && !lost &&
    (page === 'ride' || watching))
}

function vibrate(duration: number) {
  if (fingers.vibration && controls.device === 'touch' && !document.hidden && !dialogs.length) {
    try { navigator.vibrate?.(duration) } catch { /* Browser policy */ }
  }
}

controls.onTouch = action => { if (action !== 'edge') vibrate(8) }
controls.onCancelCharge = () => {
  // A live competition is judged remotely from the input history. Never
  // rewrite its local prediction with a change the judge cannot see.
  if (page === 'ride' && !desk.active) sim.cancelCharge()
}

/** Compare fixed steps, including during a slow frame. Rebuilding a heat
 * or scrubbing through a replay must never pulse the controller. */
function feel(current: Simulation, previous?: Frame) {
  const a = previous?.state
  const b = current.state
  const pulse = (ms: number, strength: number, duration: number) => {
    vibrate(ms)
    controls.rumble(strength,duration)
  }
  if (a && b.barLost >= .86 && a.barLost < .86) pulse(26,.58,91)
  if (a && b.phase === 'ride' && (a.hookBlend < .5) !== (b.hookBlend < .5)) {
    pulse(10,b.unhooked ? .18 : .36,38)
  }
  const boost = clinic?.index === 0
  const racing = session.mode === 'cross'
  if (a && !releaseReady(a,boost,racing) && releaseReady(b,boost,racing)) pulse(19,.29,54)
  if (a && b.unhooked && b.phase === 'air' && !b.passes) {
    const ready = (s: typeof b) => passReady(s) && (clinic ? clinic.index === 2 && s.barPull >= .37 && s.vy >= -2
      : !practice || practice.actions.includes('pass'))
    if (ready(b) && !ready(a)) pulse(13,.22,34)
  }
  for (const e of current.events) {
    audio.event(e,b.tack,b)
    if (e.type === 'land') pulse(22,.32,120)
    if (e.type === 'crash') pulse(42,.86,305)
    if (e.type === 'pass') pulse(15,.34,57)
    if (e.type === 'loop') controls.rumble(.29,100)
    if (e.type === 'jump') {
      const load = .5 + .5 * b.load
      if (b.unhooked) pulse(14,.48 * load,58)
      else pulse(12,.30 * load,111)
    }
  }
}

function setSound() {
  audio.set(settings.sound, settings.music)
  refreshOptions(settings)
}

function refreshView() {
  audio.competition(page === 'ride' && (desk.active || !!circuit && !circuit.results.length))
  if (page !== 'ride') { sim?.cancelCharge(); visible('count-in', false) }
  controls.release()
  cleanScreen = false
  accumulated = 0
  visible('toast', false)
  el('game').dataset.page = page
  el('game').classList.toggle('touch', page === 'ride' && controls.device === 'touch')
  visible('home', page === 'home')
  visible('kit', page === 'kit')
  visible('hud', page === 'ride')
  visible('replay', page === 'replay')
  visible('school', page === 'school')
  visible('touch', page === 'ride' && controls.device === 'touch')
  if (page !== 'home' && page !== 'kit') {
    const current = rideSettings()
    const place = spots[current.spot]
    const size = page === 'school' ? place.size : current.kiteSize || place.size
    world.configure(current.spot, settings.quality, size, current.gear)
    if (page !== 'ride') world.rivals = []
    world.competition = page === 'ride' && !!(desk.active || circuit)
    world.racing = page !== 'school' && (broadcast ? broadcast.tape.mode === 'cross' : session?.mode === 'cross')
    world.showGhost = page === 'ride' && current.ghost
    world.camera.reset()
    dirty = true
  }
  visible('practice-speed', page === 'ride' && !!(practice || clinic))
  renderDialog()
  lastTime = performance.now()
}

function previewCard(next = false) {
  const mine = desk.results?.find(r=>r.id===desk.me) || circuit?.results.find(r=>r.id===circuit!.me)
  const event = circuit?.event?.name || (circuit ? 'Replay challenge' :
    desk.room?.series ? titleFor(desk.room) : desk.results ? 'Ranked heat' : modes[session.mode].name)
  void card.preview(world,recorder,{
    event, mode:session.mode, spot:rideSettings().spot, place:mine?.place,
    score:mine?.score ?? session.score, peak:mine?.peak ?? session.peak,
    best:mine?.best ?? session.best?.name ?? '', penalty:mine?.penalty ?? world.course.penalty,
    cleared:mine ? mine.passed - mine.penalty / 5 : world.course.cleared,
  },next)
}

function renderDialog() {
  wake()
  const dialog = dialogs.at(-1)
  if (dialog !== 'card') card.clear()
  if (dialog !== 'share') replayShare.clear()
  for (const id of ['home', 'kit', 'hud', 'touch', 'replay', 'school']) el(id).inert = Boolean(dialog)
  visible('overlay', Boolean(dialog))
  if (!dialog) {
    el('panel').replaceChildren()
    return
  }
  if (dialog === 'bar-results' && clinic) {
    barResults(clinic,world)
    dirty = true
  }
  if (dialog === 'online') desk.draw()
  if (dialog === 'phone') phonePanel()
  if (dialog === 'cameras') cameraPanel(currentCamera(), !!desk.active)
  if (dialog === 'install') installPanel()
  if (dialog === 'thumb') touchPanel(fingers)
  if (dialog === 'card') previewCard()
  if (dialog === 'share') replayShare.draw()
  if (dialog === 'sponsor') partnerPanel()
  if (dialog === 'tour') tourPanel(passport,eventStop)
  if (dialog === 'settings') {
    const touch = handheld || controls.device === 'touch'
    settingsPanel(settings, page === 'home', !!circuit || !!desk.heat, (touch ? touchButton() : '') +
      (page === 'home' ? installLine() : ''),page === 'ride' && (sim.state.phase !== 'ride' || sim.state.unhooked))
    refreshInstall()
  }
  if (dialog === 'controls') controlsPanel(device, page === 'home')
  if (dialog === 'spot') spotPanel(settings.spot, settings.kiteSize, settings.trim)
  if (dialog === 'records') recordsPanel(records, tricks.length)
  if (dialog === 'progress') transferPanel(records, passport, book, () => {
    eventStop = series[Math.max(0, passport.next)]
    close()
  })
  if (dialog === 'save') {
    const seconds = director ? clip.frames.reduce((total, _, i) => total + 1 / fps / editShot(clip, i).speed, 0) :
      clip.frames.length / fps / clipSpeed
    savePanel(videoType(), director ? 0 : clipSpeed, seconds, handheld ? replayShare.buttons() : '')
  }
  if (dialog === 'pause') {
    visible('count-in',false)
    if (desk.active) panel('Heat in progress', `<p>The competition clock keeps running while this menu is open.</p>
      <div class="action-stack">
        ${button('resume', 'Return to heat', 'play', 'primary')}
        ${button('controls', 'Controls', 'controls')}
        ${button('net-back', 'Leave heat', 'back')}
      </div>`)
    else {
      const bar = clinic ? 'Leave Bar control' : session.mode === 'free' && !practice && sim.state.phase === 'ride' ? 'Bar control' : ''
      pausePanel(session, !!recorder.last, duel ? 'Return to rankings' : circuit ? 'Leave event' : undefined,bar)
    }
  }
  if (dialog === 'results') {
    if (circuit) tourResults(circuit, passport, tourGain)
    else resultsPanel(session, !!recorder.last, world.course)
  }
  if (dialog === 'error') panel('Graphics unavailable',
    '<p>Kitefall needs WebGL 2. Enable hardware acceleration in your browser and reload the page.</p>')
}

function openDialog(dialog: Dialog) {
  if (dialogs.at(-1) === dialog) return
  if (dialog === 'pause' && finishDelay > 0) return finish()
  visible('toast',false)
  if (dialog === 'controls') device = controls.device
  if (page === 'ride' && !desk.active) sim.cancelCharge()
  dialogs.push(dialog)
  controls.release()
  audio.update(null)
  renderDialog()
}

function close() {
  if (dialogs.length) {
    controls.release()
    if (dialogs.at(-1) === 'online') return desk.back()
    if (dialogs.at(-1) === 'bar-results') {
      clinic = undefined
      practiceSpeed = 1
      visible('practice-speed', false)
      hud.start(session,sim.options.kiteSize)
    }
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
  if (page === 'kit') { home(); return }
  if (page === 'ride') {
    openDialog('pause')
  } else if (page === 'replay' || page === 'school') {
    if (broadcast) {
      broadcast = undefined
      desk.open('ranks')
      return
    }
    page = returnTo.page
    dialogs = returnTo.dialogs
    refreshView()
  }
}

function home() {
  locker?.dispose()
  locker = undefined
  circuit = undefined
  duel = undefined
  broadcast = undefined
  field.reset()
  if (world) world.rivals = []
  page = 'home'
  dialogs = []
  practice = clinic = undefined
  audio.update(null)
  guided = undefined
  highlight(selectedMode)
  refreshView()
}

function select(mode: MenuMode) {
  selectedMode = mode
  highlight(mode)
}

function learn(index: number) {
  const stage = firstRide[index]
  ride('free', stage?.lesson, stage)
}

function ride(mode: Mode, target?: Trick, stage?: FirstStep, school?: BarSchool) {
  const unhook = mode === 'style' || target?.group === 'Freestyle'
  if (!world && launch.hidden) {
    const tip = unhook ? 'Keep the kite low and pop off a short edge.' :
      school ? 'Sheet in just before releasing the edge.' : 'Load your edge and release to jump.'
    rigging(settings.spot, settings.kiteSize, unhook, tip)
  }
  if (!ensureWorld()) return
  circuit = undefined
  duel = undefined
  field.reset()
  world.rivals = []
  guided = stage
  clinic = school
  practiceSpeed = school ? .5 : stage?.speed || 1
  label('practice-speed', 'Practice · ' + practiceSpeed + '×')
  const preset = spots[settings.spot]
  const size = settings.kiteSize || preset.size
  sim = new Simulation({ spot: settings.spot, wind: preset.wind, gust: preset.gust, kiteSize: size, assist: settings.assist, trim: settings.trim })
  session = new Session(mode, records)
  recorder = new Recorder()
  world.course.reset()
  if (mode === 'cross') world.ghost.reset(settings.spot)
  finishDelay = 0
  practice = target
  select(mode)
  page = 'ride'
  dialogs = []
  sim.step(step, { unhook })
  recorder.record(frameOf(sim, { unhook }), null)
  hud.start(session, size, practice, guided, clinic)
  refreshView()
}

function finish() {
  audio.competition(false)
  finishDelay = 0
  dialogs = []
  openDialog('results')
}

function openBook() {
  if (desk.active) return
  if (!ensureWorld()) return
  if (page === 'school') {
    close()
    return
  }
  returnTo = { page, dialogs: dialogs.filter(d => d !== 'records') }
  dialogs = []
  page = 'school'
  audio.update(null)
  const focus = clinic ? ['boost','raley','blind','raley'][clinic.index] : ''
  const initial = tricks.find(t=>t.id===focus) || practice || (selectedMode === 'style' ? tricks.find(t => t.id === 'raley') :
    selectedMode === 'big' ? tricks.find(t => t.id === 'loop') : undefined)
  book.open(initial || lesson)
  refreshView()
}

function selectLesson(trick: Trick) {
  lesson = trick
  director = false
  clip = demonstrate(lesson, rideSettings().spot)
  lessonSeek.max = String(clip.frames.length - 1)
  clipPosition = 0
  clipSpeed = 0.5
  playing = true
  clipCamera = ['Kiteloops', 'Megaloops'].includes(trick.family) ? 'Wide' :
    ['Board offs', 'Old school','Grabs','Rotations','Handle passes'].includes(trick.family) ? 'Rail' : 'Chase'
  world.camera.reset()
  book.markers(lesson, clip.frames.length)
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
    if (returnTo.dialogs.includes('tour')) {
      settings.spot = eventStop.spot
      settings.kiteSize = 0
      saveSettings(settings)
      refreshOptions(settings)
    }
    ride('free', lesson)
    return
  }
  if (session.mode === 'free') {
    if (practice !== lesson) guided = undefined
    clinic = undefined
    practice = lesson
    hud.start(session, sim.options.kiteSize, practice, guided)
  }
  returnTo.dialogs = []
  close()
}

function openReplay(best = false, chosen?: Clip) {
  if (desk.active) { toast('Replays are available after the heat'); return }
  const saved = chosen || (best && recorder.best) || recorder.last
  if (!saved) {
    toast('Land a jump to watch the replay')
    return
  }
  returnTo = { page, dialogs }
  page = 'replay'
  dialogs = []
  clip = saved
  director = settings.motion
  cut = -1
  clipPosition = 0
  clipSpeed = 0.5
  clipCamera = clip.landing.loops ? 'Wide' : 'Chase'
  playing = true
  label('film-name', clip.landing.name + ' · ' + clip.landing.peak.toFixed(1) + ' m')
  el('replay').querySelector('.replay-hint')!.textContent = controls.device === 'touch'
    ? 'Drag to orbit · Pinch to zoom' : 'Drag to orbit · Scroll to zoom · H to hide controls'
  lineReview.start(clip.frames)
  if (chosen && clinic) {
    const {index,camera} = clinic.highlight(clinic.jumps.indexOf(chosen))
    clipPosition = index
    playing = false
    director = false
    clipSpeed = .25
    clipCamera = camera
  }
  seek.max = String(clip.frames.length - 1)
  updatePlaybackUI()
  refreshView()
  if (chosen) lineReview.toggle(clip.frames,clipPosition)
}

function openRun(tape: RankedReplay) {
  broadcast = viewRecording(tape)
  desk.suspend()
  page = 'replay'
  dialogs = []
  director = false
  clipPosition = 0
  clipSpeed = 1
  clipCamera = 'Chase'
  playing = true
  world.course.reset()
  label('film-name', tape.name + ' · ' + scoreText(tape.mode, tape.score))
  el('replay').querySelector('.replay-hint')!.textContent = 'Skip between highlights · Drag to orbit'
  lineReview.start(broadcast.frames)
  seek.max = String(broadcast.frames.length - 1)
  updatePlaybackUI()
  refreshView()
}

function highlights(forward: boolean) {
  if (!broadcast) return
  const send = broadcast.chapters
  const target = forward ? send.find(n => n > clipPosition + 5) ?? 0 :
    [...send].reverse().find(n => n < clipPosition - 45) ?? 0
  scrub(target)
  world.camera.reset()
  togglePlayback()
}

function playbackFrames() { return broadcast?.frames || clip.frames }

function setDirector(enabled: boolean) {
  if (director === enabled || page !== 'replay' || broadcast) return
  if (director) clipCamera = editShot(clip, Math.floor(clipPosition)).camera
  director = enabled
  cut = -1
  dirty = true
  updatePlaybackUI()
}

function updatePlaybackUI() {
  wake()
  el('director').setAttribute('aria-pressed',String(director))
  visible('director', !broadcast)
  visible('film-save', !broadcast)
  visible('past-cue', !!broadcast)
  visible('next-cue', !!broadcast)
  label('replay-kind', broadcast ? 'Ranked replay · ' + spots[broadcast.tape.spot].name : director ? 'Director · Auto edit' : 'Instant replay')
  el('film-play').innerHTML = icon(playing ? 'pause' : 'play')
  el('demo-play').innerHTML = icon(playing ? 'pause' : 'play')
  label('film-speed', director ? 'Auto' : clipSpeed + '×')
  label('demo-speed', clipSpeed + '×')
}

function saveFrame(share = false) {
  close()
  const receive = share ? replayShare.prepare(clip.landing.name, () => openDialog('share')) : undefined
  playing = false
  updatePlaybackUI()
  dirty = true
  drawClip(0,true)
  void world.photo(screen => savePhoto(screen, clip.landing.name, receive))
    .then(() => { if (!share) toast('Photo saved') }, () => toast('Could not save photo'))
}

function saveVideo(share = false) {
  close()
  const receive = share ? replayShare.prepare(clip.landing.name, () => openDialog('share')) : undefined
  playing = true
  wake()
  clipPosition = 0
  visible('replay', false)
  visible('recording', true)
  label('record-progress', 'Recording')
  world.recording = true
  recording.start(canvas, audio, clip.landing.name, result => {
    world.recording = false
    dirty = true
    playing = false
    audio.update(null)
    visible('recording', false)
    visible('replay', true)
    updatePlaybackUI()
    if (result) toast(result)
  },receive)
  drawClip(0)
  lastTime = performance.now()
}

function togglePlayback() {
  playing = !playing
  if (!playing) audio.update(null)
  if (playing && clipPosition >= playbackFrames().length - 1) clipPosition = 0
  updatePlaybackUI()
}

function scrub(position: number) {
  visible('toast',false)
  clipPosition = Math.min(playbackFrames().length - 1, Math.max(0, position))
  playing = false
  audio.update(null)
  dirty = true
  updatePlaybackUI()
}

function currentCamera() {
  if (page === 'replay' || page === 'school') {
    return director ? editShot(clip,Math.floor(clipPosition)).camera : clipCamera
  }
  return settings.camera
}

function moveCamera(chosen?: CameraName) {
  const next = chosen || cameras[(cameras.indexOf(currentCamera()) + 1) % cameras.length]
  if (page === 'replay' || page === 'school') {
    setDirector(false)
    clipCamera = next
    world.camera.reset()
  } else {
    settings.camera = next
    saveSettings(settings)
    if (page === 'ride') world.camera.reset()
  }
  if (page !== 'home') {
    const hint = !chosen && cameraHint && controls.device === 'touch'
    if (hint) cameraHint = false
    toast(hint ? next + ' · Hold camera for all views' : next)
  }
  dirty = true
}

function changeOption(key: keyof Settings, direction = 1) {
  cycleSetting(settings, key, direction)
  saveSettings(settings)
  setSound()
  if (key === 'sound' || key === 'music') audio.start()
  if (key === 'gear') {
    desk.equip(settings.gear)
    circuit?.equip(settings.gear)
  }
  if (page === 'ride' && !desk.heat) {
    const current = rideSettings()
    sim.options.assist = current.assist
    sim.options.trim = current.trim
    world.showGhost = current.ghost
    world.configure(current.spot, current.quality, current.kiteSize || spots[current.spot].size, current.gear)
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
  if (command.startsWith('net-')) { audio.ui(); desk.command(command, data); return }
  if (command !== 'sound' && command !== 'film-play') audio.ui(command === 'start' || command === 'practice')
  switch (command) {
    case 'phone': openDialog('phone'); break
    case 'share-game': void shareLink(); break
    case 'share-lesson': void shareLesson(lesson); break
    case 'bar-school':
      if (page === 'home' || clinic?.complete) ride('free',undefined,undefined,new BarSchool())
      break
    case 'bar-toggle':
      if (page === 'ride' && session.mode === 'free' && !practice && dialogs.at(-1) === 'pause') {
        // Attach coaching to the live reach. Never replace the simulation,
        // best jump, last replay, combo or the rider's choice of tack.
        clinic = clinic ? undefined : new BarSchool()
        practiceSpeed = clinic ? .5 : 1
        label('practice-speed','Practice · ' + practiceSpeed + '×')
        visible('practice-speed',!!clinic)
        hud.start(session,sim.options.kiteSize,undefined,undefined,clinic)
        close()
      }
      break
    case 'bar-clip':
      if (clinic?.complete && dialogs.at(-1) === 'bar-results' && data.cut) {
        const chosen = clinic.jumps[Number(data.cut)]
        if (chosen) openReplay(false,chosen)
      }
      break
    case 'first-ride': if (page === 'home' && !desk.active) learn(0); break
    case 'install-info': void installGame(() => openDialog('install')); break
    case 'update-game': if (page === 'home') location.reload(); break
    case 'thumb': openDialog('thumb'); break
    case 'finger-option': {
      const pos = el('panel').scrollTop
      changeTouch(fingers, data.pref || '', data.value)
      controls.touchSlides = fingers.slides
      configureLayout(fingers)
      touchPanel(fingers)
      el('panel').scrollTop = pos
      if (data.pref === 'vibration' && fingers.vibration) {
        try { navigator.vibrate?.(19) } catch { /* Browser policy */ }
      }
      break
    }
    case 'kit':
      if (!ensureWorld()) return
      page = 'kit'
      locker = new Locker(world,settings.gear,settings.motion)
      refreshView()
      dirty = true
      break
    case 'kit-flip': locker?.flip(); break
    case 'kit-color':
    case 'kit-view': locker?.preview(data); break
    case 'kit-apply':
      if (locker) {
        settings.gear = locker.chosen
        desk.equip(locker.chosen)
        saveSettings(settings)
        home()
        toast(settings.gear + ' equipped')
      }
      break
    case 'card': openDialog('card'); break
    case 'card-camera': previewCard(true); break
    case 'card-save': card.save(); break
    case 'card-share': card.share(); break
    case 'online': desk.open(); break
    case 'ranks': desk.open('ranks'); break
    case 'sponsor': openDialog('sponsor'); break
    case 'tour':
      if (circuit) home()
      openDialog('tour')
      break
    case 'tour-select':
      eventStop = series[Number(data.stop)]
      tourPanel(passport,eventStop)
      break
    case 'tour-watch': {
      const trick = tricks.find(t => t.id === eventStop.move)
      if (!trick) break
      openBook()
      if (page === 'school') book.open(trick)
      break
    }
    case 'tour-start': duel = undefined; startCircuit(); break
    case 'tour-next':
      eventStop = series[(series.indexOf(eventStop)+1) % series.length]
      home()
      openDialog('tour')
      break
    case 'duel-again': startCircuit(); break
    case 'duel-back': home(); desk.open('ranks'); break
    case 'expand-field': field.toggle(); break
    case 'spectate':
      if (desk.room && desk.heat && (desk.heat.me?.done || desk.heat.run.done)) {
        field.choose(desk.room.players, desk.heat.current, desk.me)
        world.camera.reset()
      }
      break
    case 'practice-next': {
      if (!practice || sim.state.phase !== 'ride') break
      if (guided) { learn(guided.index + 1); break }
      const n = tricks.indexOf(practice)
      const order = [...tricks.slice(n+1), ...tricks.slice(0,n)]
      const next = order.find(t => !records.learned.includes(t.id) && t.group === practice!.group)
        || order.find(t => !records.learned.includes(t.id))
        || order[0]
      const pace = practiceSpeed
      ride('free', next)
      practiceSpeed = pace
      label('practice-speed', 'Practice · ' + practiceSpeed + '×')
      toast('Next · ' + next.name)
      break
    }
    case 'practice-speed':
      practiceSpeed = practiceSpeed === 1 ? .5 : practiceSpeed === .5 ? .25 : 1
      label('practice-speed', 'Practice · ' + practiceSpeed + '×')
      break
    case 'start': {
      const mode = (data.mode as MenuMode | undefined) || selectedMode
      if (mode === 'online') desk.open()
      else ride(mode)
      break
    }
    case 'pause': openDialog('pause'); break
    case 'resume':
    case 'close': close(); break
    case 'home': home(); break
    case 'restart': if (circuit) startCircuit(); else ride(session.mode, practice, guided, clinic && new BarSchool()); break
    case 'finish': if (duel) { home(); desk.open('ranks') } else if (circuit) { home(); openDialog('tour') } else finish(); break
    case 'camera': moveCamera(); break
    case 'view':
      if (dialogs.at(-1) === 'cameras' && cameras.includes(data.view as CameraName)) {
        moveCamera(data.view as CameraName)
        close()
      }
      break
    case 'book': openBook(); break
    case 'film-lines':
      if (page === 'replay') {
        visible('toast',false)
        lineReview.toggle(playbackFrames(),Math.floor(clipPosition))
        dirty = true
      }
      break
    case 'line-mark': if (page === 'replay') lineReview.jump(data.frame); break
    case 'save': if (!broadcast) openDialog('save'); break
    case 'next-cue': highlights(true); break
    case 'past-cue': highlights(false); break
    case 'photo': saveFrame(); break
    case 'record': saveVideo(); break
    case 'share-photo': saveFrame(true); break
    case 'share-video': saveVideo(true); break
    case 'share-send': void replayShare.send(); break
    case 'share-save': replayShare.save(); break
    case 'spot':
    case 'controls':
    case 'progress':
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
      controlsPanel(device, page === 'home')
      break
    case 'option':
      if (data.key === 'camera' && controls.device === 'touch') openDialog('cameras')
      else changeOption(data.key as keyof Settings)
      break
    case 'sound':
      changeOption('sound')
      audio.start()
      audio.ui()
      break
    case 'fullscreen':
      if (document.fullscreenElement) void document.exitFullscreen()
      else void document.documentElement.requestFullscreen().catch(() => toast('Full screen unavailable'))
      break
    case 'group':
    case 'pin-lesson':
    case 'show-missing':
    case 'show-pins':
    case 'clear-filter': book.change(command, data.group); break
    case 'lesson-beat': scrub(Number(data.frame)); break
    case 'lesson': selectLesson(tricks.find(t => t.id === data.id)!); break
    case 'practice': tryTrick(); break
    case 'replay': openReplay(); break
    case 'best-replay': openReplay(true); break
    case 'film-play': togglePlayback(); break
    case 'director': setDirector(!director); break
    case 'film-speed':
    case 'demo-speed':
      setDirector(false)
      clipSpeed = clipSpeed === 1 ? 0.25 : clipSpeed * 2
      updatePlaybackUI()
      break
    case 'recenter': world.camera.reset(); dirty = true; break
  }
}

function startCircuit(tape = duel) {
  if (!ensureWorld()) return
  circuit = new Circuit(tape || eventStop, world.course, settings.gear, tape ? new VerifiedRival(tape) : undefined)
  duel = tape
  beginCompetition(circuit.run, false)
  if (duel) desk.suspend()
}

function circuitFrame(dt: number) {
  const race = circuit!
  const { run, choice, event } = race
  const stop = !!dialogs.length
  if (!stop) race.countdown -= dt
  field.countdown(race.countdown * 1000, audio, event?.name ?? 'Replay challenge', stop)
  if (!stop && race.countdown <= 0) {
    accumulated += dt
    while (accumulated >= step && !race.ending) {
      race.step(controls.read())
      showEffects(run)
      accumulated -= step
    }
    if (race.ending) {
      race.ending -= dt
      if (race.ending <= 0) {
        const self = race.finish()
        const points = passport.points
        if (event) {
          passport.update(event, self, race.bonus)
          mergeRecords(records,run)
          saveRecords(records)
        }
        tourGain = passport.points - points
        audio.podium(self.place || 4)
        field.reset()
        world.rivals = []
        finish()
        return
      }
    }
  }
  const cue = race.countdown < -6 && race.countdown > -10 && event
    ? goalText(event) + ' · +2 tour points' :
    race.countdown > -4 && race.countdown < -.6
      ? (event ? 'Beat three rivals · ' + (choice.mode === 'cross' ? 'Clear 12 gates' : 'Best three tricks') : 'Chasing a recorded run') :
    run.gate
  field.update(race.me, race.players, choice.mode, race.rows, cue, event ? 'Tour' : 'Duel')
  if (!stop) audio.update(sim.state)
  const elapsed = world.renderInterval(dt, dirty, fingers.battery)
  if (elapsed === null) return
  world.rivals = race.poses()
  const frames = recorder.live
  world.draw(frames,frames.length-1,settings.camera,settings.motion)
  if (!cleanScreen) hud.update(sim.state,session,rideSettings(),controls.device,!!recorder.last,world.course,world.ghost)
  if (!stop) world.adjust(elapsed)
}

function showEffects(run: Run) {
  if (run.gate) {
    hud.announcement(run.gate, run.session.elapsed + 1.7)
    audio.ui(run.gate.includes('clear'))
  }
  feel(run.sim, run.camera?.live.at(-2))
  for (const e of run.sim.events) if (isLanding(e)) hud.landing(e, run.note, run.session)
}

function onlineFrame(dt: number) {
  const heat = desk.heat!
  const room = desk.room!
  const paused = !!dialogs.length
  if (paused) controls.release()
  heat.poll(() => paused ? {} : controls.read(), run => { if (!paused) showEffects(run) })
  const poses = heat.positions()
  const readyIn = heat.readyIn
  const waiting = heat.me?.done || heat.run.done
  field.countdown(readyIn, audio, room.series ? titleFor(room) + ' · ' + modes[room.mode].name : spots[room.spot].name, paused)
  const note = !desk.connected ? 'Reconnecting…' : !heat.synced ? 'Syncing heat…' :
    waiting ? 'Finished · Waiting for the field' : ''
  const list = poses.length ? poses : room.players.map(player => heat.run.snapshot(player.id))
  field.update(desk.me, room.players, room.mode, list, note, room.series ? 'Heat ' + room.series.stage : 'Live')
  const spectating = field.following && poses.find(p => p.id === field.following)
  const gear = room.players.find(p => p.id === (spectating ? field.following : desk.me))?.gear ?? desk.gear
  if (!paused) audio.update(spectating ? spectating.state : sim.state)
  const elapsed = world.renderInterval(dt, dirty, fingers.battery)
  if (elapsed === null) return
  world.camera.touchFraming &&= !spectating
  world.configure(room.spot, settings.quality, sim.options.kiteSize, gear)
  world.rivals = heat.rivals(room, poses, field.following)
  const frames = recorder.live
  if (spectating) {
    world.draw([{state: spectating.state, input:{},events:[]}],0,settings.camera,settings.motion)
  } else {
    world.draw(frames, frames.length-1,settings.camera,settings.motion)
  }
  if (!cleanScreen) hud.update(sim.state,session,rideSettings(),controls.device,false,world.course,world.ghost)
  if (!paused) world.adjust(elapsed)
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
  let landingNote: string | undefined
  feel(sim, recorder.live.at(-1))
  for (const e of sim.events) {
    if (isLanding(e)) {
      if (finishDelay > 0) continue
      if (!session.eligible(e)) s.combo = 1
      landingNote = session.land(e)
    } else if (e.type === 'tack') hud.announcement(e.name, session.elapsed + 1.15)
  }
  recorder.record(frameOf(sim, input), session.best)
  if (landingNote !== undefined && recorder.last) {
    const attempt = clinic?.evaluate(recorder.last,controls.device)
    const advice = practice ? diagnosis(practice, recorder.last, controls.device)
      : session.mode === 'free' && settings.hints && !attempt ? passTip(recorder.last, controls.device) : ''
    hud.landing(recorder.last.landing, attempt?.note || advice || landingNote, session, practice, attempt)
  }
  if (clinic?.finish(s)) {
    audio.ui(true)
    openDialog('bar-results')
    return
  }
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
}

function drawClip(dt: number, photo = false) {
  const frames = playbackFrames()
  const from = Math.floor(clipPosition)
  const speed = director ? editShot(clip, from).speed : clipSpeed
  if (playing) clipPosition += dt * fps * speed
  const completed = recording.active && clipPosition >= frames.length
  if (completed) clipPosition = frames.length - 1
  if (clipPosition >= frames.length) {
    clipPosition = 0
    world.camera.reset()
  }
  const index = Math.floor(clipPosition)
  const frame = frames[index]
  if (page === 'replay' && playing && !dialogs.length && index !== from) {
    for (let i = from + 1; i <= index; i++) {
      for (const event of frames[i].events) audio.event(event, frames[i].state.tack, frames[i].state)
    }
    audio.update(frame.state)
  }
  if (world.renderInterval(dt, dirty || completed, fingers.battery && !recording.active, index !== from) === null) return
  world.camera.reviewInset = page === 'replay' && !photo && !recording.active && !cleanScreen ? lineReview.inset : 0
  if (director) {
    const shot = editShot(clip,index)
    if (cut !== shot.cut) { world.camera.reset(); cut = shot.cut }
    world.draw(frames, index, shot.camera, settings.motion)
  } else world.draw(frames, index, clipCamera, settings.motion)
  world.camera.reviewInset = 0
  if (page === 'school') {
    lessonSeek.value = String(index)
    showDemo(frame, lesson, controls.device, index / (frames.length - 1))
  } else {
    seek.value = String(index)
    if (!recording.active) lineReview.update(frames,index)
    if (recording.active) {
      label('record-progress', 'Recording ' + Math.round(100 * index / (frames.length - 1)) + '%')
      if (completed) {
        playing = false
        recording.stop()
      }
    }
    label('film-time', (index / fps).toFixed(2))
  }
}

function frameLoop(now: number) {
  requestAnimationFrame(frameLoop)
  // The browser presents the new canvas and removes its cover together.
  if (!launch.hidden) {
    launch.hidden = true
    lastTime = now
  }
  const dt = Math.max(0, Math.min(0.2, (now - lastTime) / 1000))
  lastTime = now
  controls.pollPad(gamepadButton)
  if (inputDevice !== controls.device) {
    inputDevice = controls.device
    wake()
    dirty = true
  }
  desk.slowUI()
  if (lost || document.hidden || page === 'home') return
  world.camera.touchFraming = page === 'ride' && inputDevice === 'touch' && !cleanScreen
  if (page === 'kit' && locker) {
    const elapsed = world.renderInterval(dt, dirty, fingers.battery)
    if (elapsed !== null) locker.draw(elapsed,dirty)
    dirty = false
    return
  }
  if (page === 'ride' && circuit && !circuit.results.length) {
    if (!dialogs.length || dirty) circuitFrame(dt)
    dirty = false
    return
  }
  if (page === 'ride' && desk.active) {
    onlineFrame(dt)
    dirty = false
    return
  }
  if (dialogs.length && !dirty) return
  const delta = dialogs.length ? 0 : dt
  if (page === 'ride') {
    if (circuit?.results.length || desk.results) return
    accumulated += delta
    let count = 0
    while (!dialogs.length) {
      const slow = clinic ? sim.state.phase === 'air' || sim.state.charge > 0 : practice && sim.state.phase === 'air'
      const interval = slow ? step / practiceSpeed : step
      if (accumulated < interval) break
      physicsStep()
      accumulated -= interval
      count++
    }
    if (!dialogs.length && count) audio.update(sim.state)
    const elapsed = world.renderInterval(delta, dirty, fingers.battery, count > 0)
    if (elapsed !== null) {
      drawRide()
      if (!dialogs.length && !((practice || clinic) && practiceSpeed < 1 && sim.state.phase === 'air')) world.adjust(elapsed)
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
      else if (dialogs.at(-1) === 'tour') act('tour-start')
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
    if (key === 'KeyG') act('kit')
    if (key === 'KeyK') act('book')
    if (key === 'KeyM') act('sound')
    if (key === 'KeyO') act('online')
    if (key === 'KeyT') act('tour')
    if (key === 'KeyC') act('controls')
    return
  }
  if (page === 'kit') {
    if (ok) act('kit-apply')
    else locker?.key(key)
    return
  }
  if (key === 'KeyC') moveCamera()
  if (page === 'school') {
    if (key === 'KeyK') close()
    if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'ArrowRight' || key === 'ArrowLeft') {
      const direction = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
      book.advance(direction)
    }
    if (key === 'Enter') tryTrick()
    if (key === 'Space') togglePlayback()
  }
  if (page === 'replay') {
    if (key === 'ArrowLeft' || key === 'ArrowRight') scrub(clipPosition + (key === 'ArrowRight' ? 1 : -1))
    if (key === 'KeyR') close()
    if (key === 'ArrowUp' || key === 'ArrowDown') highlights(key === 'ArrowDown')
    if (key === 'KeyD') act('director')
    if (key === 'KeyG') act('film-lines')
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
  if (page === 'replay' && !dialogs.length && action === 'grab') return act('film-lines')
  // Menu confirmation and navigation share physical buttons with riding.
  // Consume the press here so resuming doesn't launch a jump or a pass.
  controls.release()
  const keys: Record<string, string> = {
    book: 'ArrowDown', camera: 'ArrowUp', tack: 'ArrowLeft', replay: 'ArrowRight',
    pass: 'Escape', edge: 'Enter', pause: 'Escape',
  }
  if (page === 'home' && !dialogs.length) {
    const shortcut: Record<string,string> = { grab:'book', boardOff:'kit',back:'tour',front:'settings',select:'online' }
    if (shortcut[action]) return act(shortcut[action])
  }
  if (keys[action]) menuPress(keys[action])
}

document.addEventListener('keydown', event => {
  if (el('game').inert) return
  if (event.ctrlKey || event.altKey || event.metaKey) return
  const key = event.code || event.key
  if (event.target instanceof HTMLInputElement && event.target.type !== 'range') {
    if (key === 'Escape') { event.preventDefault(); event.target.blur() }
    if (!event.isComposing && (key === 'Enter' || event.key === 'Enter')) {
      event.preventDefault()
      if (event.target.id === 'room-input') desk.command('net-join', {})
      else if (event.target.id === 'lesson-search') el('lessons').querySelector<HTMLButtonElement>('.lesson')?.click()
      event.target.blur()
    }
    return
  }
  if (event.target instanceof HTMLAnchorElement && key === 'Enter') return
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
    case 'KeyY': if (practice) act('practice-next'); break
    case 'KeyV': if (practice || clinic) act('practice-speed'); break
    case 'KeyN': if (desk.active) act('spectate'); break
    case 'KeyK': openBook(); break
    case 'KeyM': act('sound'); break
    default: controls.keyDown(event)
  }
})

document.addEventListener('pointerdown', event => {
  if (event.pointerType === 'touch') {
    controls.device = 'touch'
    el('game').classList.add('fingers')
  }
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
  const target = (event.target as Element).closest<HTMLButtonElement>('.discipline')
  if (target && event.pointerType !== 'touch') select(target.dataset.mode as Mode || 'online')
})
el('disciplines').addEventListener('focusin', event => {
  const target = event.target as HTMLButtonElement
  if (target.matches('.discipline')) select(target.dataset.mode as Mode || 'online')
})

seek.addEventListener('input', () => scrub(seek.valueAsNumber))
lessonSeek.addEventListener('input', () => scrub(lessonSeek.valueAsNumber))
const orbitTouches = new Map<number, { x: number, y: number }>()
function pinchDistance() {
  const [a, b] = orbitTouches.values()
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}
canvas.addEventListener('pointerdown', event => {
  if (page === 'kit') { locker?.start(event); return }
  if (page !== 'replay') return
  setDirector(false)
  orbitTouches.set(event.pointerId, { x: event.clientX, y: event.clientY })
  canvas.setPointerCapture(event.pointerId)
})
canvas.addEventListener('pointermove', event => {
  if (page === 'kit') { locker?.move(event); return }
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
canvas.addEventListener('lostpointercapture', event => { orbitTouches.delete(event.pointerId); locker?.release(event.pointerId) })
canvas.addEventListener('wheel', event => {
  if (page !== 'replay') return
  event.preventDefault()
  setDirector(false)
  world.camera.zoom(event.deltaY)
  dirty = true
}, { passive: false })

function interrupt() {
  stopHold()
  void screen.keep(false)
  orbitTouches.clear()
  if (recording.active) recording.stop(true)
  controls.release()
  if (page === 'ride' && !dialogs.length && !desk.active) openDialog('pause')
  if (page === 'replay' && playing) togglePlayback()
  audio.update(null)
}
window.addEventListener('blur', interrupt)
window.addEventListener('pagehide', interrupt)
window.addEventListener('focus', wake)
window.addEventListener('pageshow', () => {
  lastTime = performance.now()
  dirty = true
  wake()
})
let landscape = innerWidth >= innerHeight
window.addEventListener('resize', () => {
  dirty = true
  const next = innerWidth >= innerHeight
  if (landscape === next) return
  landscape = next
  if (controls.device !== 'touch') return
  stopHold()
  orbitTouches.clear()
  controls.release()
  if (page === 'ride' && !desk.active) sim.cancelCharge()
  lastTime = performance.now()
})
new ResizeObserver(keepLessonVisible).observe(el('lessons'))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) interrupt()
  wake()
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
  wake()
  dirty = true
  toast('Graphics restored')
})

setSound()
home()
desk.invited()
async function start() {
  const route = new URLSearchParams(location.search)
  const play = route.get('play')
  const target = lessonLink(location.search)
  if (!dialogs.length && !route.has('room') && (play === 'learn' || play === 'bar' || target)) {
    const tip = target ? 'Trick book · ' + target.name :
      play === 'bar' ? 'Bar control · Sheet in just before takeoff.' : 'First ride · Load your edge and release to jump.'
    rigging(settings.spot, target ? 0 : settings.kiteSize, target?.group === 'Freestyle', tip)
    await prepareLesson(artwork)
    if (play === 'learn') learn(0)
    else if (play === 'bar') ride('free',undefined,undefined,new BarSchool())
    else if (target) {
      lesson = target
      openBook()
    }
  }
  requestAnimationFrame(frameLoop)
  if (handheld || page !== 'home' || dialogs.includes('error')) return
  await document.fonts.ready
  if (page !== 'home' || !ensureWorld()) return
  const preset = spots[settings.spot]
  world.configure(settings.spot, settings.quality, preset.size, settings.gear)
  const preview = new Simulation({ ...preset, kiteSize: preset.size, assist: true })
  world.draw([frameOf(preview, {})], 0, 'Chase', false)
}
void start()
