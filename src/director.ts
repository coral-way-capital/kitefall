import type { CameraName } from './catalog'
import { fps, type Clip, type Frame } from './film'

interface Shot {
  camera: CameraName
  cut: number
  speed: number
}

interface Edit {
  shots: Shot[]
  first: Frame
  last: Frame
  contact: number
}

const edits = new WeakMap<Clip, Edit>()
const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(x, max))

// A localized speed ramp. The flat top keeps the critical moment legible, and
// the ease on either side avoids snapping between normal and half speed.
function ramp(distance: number, plateau: number, feather: number) {
  const t = clamp((Math.abs(distance) - plateau) / feather, 0, 1)
  return 1 - t * t * (3 - 2 * t)
}

class Action {
  start = Infinity
  end = -Infinity
  peak = -1
  strength = 0

  mark(frame: number, strength: number) {
    if (strength < .03) return
    this.start = Math.min(frame, this.start)
    this.end = frame
    if (strength > this.strength) {
      this.peak = frame
      this.strength = strength
    }
  }

  get present() { return this.peak >= 0 }
}

/** Find action in the recorded poses, including freestyled combinations that
 * have no matching book lesson. All edit points are on the original timeline. */
function compose(clip: Clip): Edit {
  const frames = clip.frames
  const n = frames.length
  const contact = clamp(clip.contact, 0, n - 1)
  let launch = contact
  while (launch > 0 && frames[launch - 1].state.phase === 'air') launch--
  const loop = new Action()
  const pass = new Action()
  const board = new Action()
  const body = new Action()
  const apex = new Action()
  const emphasis = new Float32Array(n)
  for (let i = launch; i < contact; i++) {
    const s = frames[i].state
    const transfer = Math.sin(s.passProgress * Math.PI)
    const dive = Math.sin(s.loopProgress * Math.PI)
    const toss = Math.abs(Math.sin(s.boardRotation * .5))
    const inverted = Math.abs(Math.sin(s.roll * .5))
    loop.mark(i, dive)
    pass.mark(i, transfer)
    board.mark(i, Math.max(s.boardOff, s.oneFoot, s.deadman, s.superman, s.grab))
    body.mark(i, Math.max(inverted, s.raley, Math.sin(s.spinProgress * Math.PI)))
    apex.mark(i, s.y)
    emphasis[i] = Math.max(ramp(transfer - 1, .12, .60), ramp(toss - 1, .06, .74) * .8,
      ramp(dive - 1, .06, .35) * .67, ramp(inverted - 1, .03, .38) * .44)
  }
  const hero = pass.present ? pass : board.present ? board : body.present ? body : apex
  const opener = loop.present && apex.strength > 12 ? 'Canopy' : 'Waterline'
  const cuts: { start: number; camera: CameraName }[] = [{ start: 0, camera: opener }]
  function cut(frame: number, camera: CameraName) {
    const previous = cuts[cuts.length - 1]
    const start = Math.max(0, Math.round(frame))
    const minimum = Math.round(fps * .58)
    if (previous.camera === camera || n - start < minimum) return
    if (start - previous.start >= minimum) cuts.push({ start, camera })
    else if (start < minimum) previous.camera = camera
  }

  // Let the first loop develop in a wide view. In mixed tricks cut to the
  // hands after the dive, early enough to see the transfer and the catch.
  let exit = contact - 30
  if (loop.present) {
    if (loop.start - launch > 1.65 * fps) cut(launch - 6, 'Rail')
    cut(loop.start - 15, 'Wide')
    const secondAct = pass.present || board.present || body.end > loop.end + 20
    const turn = pass.present ? pass.start - 10 : board.present ? loop.peak + 13 : loop.end + 5
    if (secondAct) cut(Math.max(loop.start + 23, turn), 'Rail')
    else if (contact - loop.end > 1.55 * fps) cut(loop.end + 12, 'Lines')
    exit = Math.max(exit, Math.min(contact - 3, loop.end + 10))
  } else if (hero.present && hero !== apex) {
    cut(Math.max(launch - 8, hero.start - 22), 'Rail')
    if (contact - hero.end > 1.86 * fps) cut(hero.end + 16, board.present ? 'Lines' : 'Wide')
  } else if (apex.present) {
    cut(launch - 3, 'Wide')
    if (contact - apex.peak > 1.65 * fps) cut(apex.peak + 8, 'Wingtip')
  }
  if (pass.present) exit = Math.max(exit, pass.end + 4)
  if (board.present) exit = Math.max(exit, board.end + 9)
  cut(exit, 'Chase')

  // Weight in extra playback frames. Budget the entire edit including roll-in
  // and run-out. The original frame sequence is never truncated or reordered.
  const focus = hero === apex && loop.present ? loop.peak :
    hero === board ? (board.start + board.end) * .5 : hero.peak
  for (let i = 0; i < n; i++) {
    const hold = focus >= 0 ? ramp(i - focus, pass.present ? 17 : 25, 21) : 0
    const power = loop.present ? ramp(i - loop.peak, 16, 21) : 0
    const weight = Math.max(hold, power, ramp(i - contact, 3, 15) * .55,
      ramp(i - launch, 3, 12) * .45)
    emphasis[i] = Math.max(weight, 3 * emphasis[i])
  }
  // Fast double passes can reset their progress between adjacent frames.
  // Bridge these gaps at a bounded playback-rate change in both directions.
  const ease = (a: number, b: number) => Math.max(a, 1 / (.04 + 1 / (1 + b)) - 1)
  for (let i = 1; i < n; i++) emphasis[i] = ease(emphasis[i], emphasis[i - 1])
  for (let i = n - 2; i >= 0; i--) emphasis[i] = ease(emphasis[i], emphasis[i + 1])
  const extra = emphasis.reduce((total, x) => total + x, 0)
  const limit = 11.85 * fps
  const normal = Math.min(1, limit / n)
  const stretch = clamp((limit - n) / Math.max(1, extra), 0, 1)
  let current = 0
  const shots = frames.map((_, index) => {
    if (current + 1 < cuts.length && index >= cuts[current + 1].start) current++
    return { camera: cuts[current].camera, cut: current, speed: 1 / (normal + stretch * emphasis[index]) }
  })
  return { shots, first: frames[0], last: frames[n - 1], contact: clip.contact }
}

/** Zero-based cuts, stable across pausing, rewinding and looping. */
export function editShot(clip: Clip, index: number): Shot {
  const frames = clip.frames
  if (!frames.length) return { camera: 'Chase', speed: 1, cut: 0 }
  let edit = edits.get(clip)
  if (!edit || edit.shots.length !== frames.length || edit.first !== frames[0] ||
    edit.last !== frames[frames.length - 1] || edit.contact !== clip.contact) {
    edit = compose(clip)
    edits.set(clip, edit)
  }
  return { ...edit.shots[clamp(Math.floor(index) || 0, 0, frames.length - 1)] }
}
