import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { spotKeys, spots, tricks } from '../src/catalog'
import { Controls } from '../src/controls'
import { isLanding } from '../src/film'
import { Simulation, type RideInput } from '../src/sim'

/** Small hit-testing surface for the production pointer handlers. The
 * Off and Pass controls occupy the same slot on opposite hook states. */
class Target extends EventTarget {
  dataset: Record<string, string> = {}
  classList = new class extends Set<string> {
    remove(key: string) { this.delete(key) }
  }()
  firstElementChild = { style: { transform: '' } }
  hidden = false
  captureFails = false
  constructor(readonly x: number, readonly y: number, readonly width = 50, readonly height = 50) { super() }
  getBoundingClientRect() {
    return { left: this.x - this.width / 2, top: this.y - this.height / 2, width: this.width, height: this.height }
  }
  closest() { return this }
  setPointerCapture() { if (this.captureFails) throw new Error('Pointer is already gone') }
  hasPointerCapture() { return false }
}

function fixture(t: TestContext) {
  const events = new EventTarget()
  const stick = new Target(60, 110, 100, 100)
  const keys: Record<string, Target> = {}
  function key(action: string, x: number, y: number, width?: number) {
    const button = new Target(x, y, width)
    button.dataset.hold = action
    keys[action] = button
  }
  key('tack', 140, 70)
  key('unhook', 140, 130)
  key('back', 240, 30)
  key('grab', 300, 30)
  key('front', 360, 30)
  key('spinBack', 240, 90)
  key('boardOff', 300, 90)
  key('pass', 300, 90)
  key('spinFront', 360, 90)
  key('loop', 240, 150)
  key('edge', 330, 150, 110)
  keys.pass.hidden = true
  const grid = { contains: (el: Target) => el.x > 180 }
  const root = {
    querySelector: (selector: string) => selector === '#stick' ? stick : grid,
    querySelectorAll: () => Object.values(keys),
  } as unknown as HTMLElement
  const globals = {
    document: {
      elementFromPoint: (x: number, y: number) => Object.values(keys).find(el => !el.hidden &&
        Math.abs(el.x - x) <= el.width / 2 && Math.abs(el.y - y) <= el.height / 2),
    },
    window: events,
    matchMedia: () => ({ matches: true }),
    navigator: { getGamepads: (): Gamepad[] => [] },
  }
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  let time = 0
  t.mock.method(performance, 'now', () => time)
  const controls = new Controls(root)
  const visits: string[] = []
  controls.onTouch = action => visits.push(action)
  function point(action: string, pointerId: number, type: string, dx = 0, dy = 0) {
    const el = action === 'stick' ? stick : keys[action]
    assert.ok(!el.hidden, action)
    const event = Object.assign(new Event('pointer' + type, { cancelable: true }), {
      pointerId, clientX: el.x + dx, clientY: el.y + dy, pointerType: 'touch', buttons: 1, button: 0,
    })
    const target = type === 'down' ? el : events
    target.dispatchEvent(event)
  }
  function read() {
    time += 1000 / 60
    return controls.read()
  }
  const down = (action: string, id = 2, dx = 0, dy = 0) => point(action, id, 'down', dx, dy)
  const move = (action: string, id = 2, dx = 0, dy = 0) => point(action, id, 'move', dx, dy)
  const up = (action: string, id = 2) => point(action, id, 'up')
  const cancel = (action: string, id = 2) => point(action, id, 'cancel')
  return { controls, keys, stick, point, read, down, move, up, cancel, visits, globals }
}

test('touch pulses survive short taps, repeat with a release, and clear on cancellation', t => {
  const { keys, down, up, cancel, read, controls, visits } = fixture(t)
  keys.loop.captureFails = true
  down('loop')
  up('loop')
  down('loop')
  up('loop')
  assert.deepEqual([read().loop, read().loop, read().loop, read().loop], [true, false, true, false])
  assert.deepEqual(visits, ['loop', 'loop'])
  down('back')
  cancel('back')
  assert.equal(read().roll, 0)
  down('edge', 1)
  down('edge', 2)
  assert.equal(read().edge, true)
  let cancelled = 0
  controls.onCancelCharge = () => cancelled++
  up('edge', 1)
  assert.ok(keys.edge.classList.has('held') && read().edge)
  cancel('edge', 2)
  assert.equal(cancelled, 1)
  assert.ok(!keys.edge.classList.has('held') && !read().edge)
  down('edge')
  controls.release()
  up('edge')
  assert.equal(read().edge, false)
  down('edge', 1)
  down('edge', 2)
  cancel('edge', 1)
  cancel('edge', 2)
  assert.equal(cancelled, 2)
  assert.equal(read().edge, false)
})

test('stick respects its first thumb, dead zone, straight carves and short diagonal chords', t => {
  const { down, up, move, read, stick, controls } = fixture(t)
  down('stick', 1, 2, 3)
  assert.equal(read().steer, 0)
  down('stick', 3, 37, 0)
  assert.equal(read().steer, 0)
  move('stick', 1, -24, 5)
  const carved = read()
  assert.ok(carved.steer! < -.5 && carved.steer! > -1)
  assert.equal(carved.kite, 0)
  move('stick', 1, -12, -11)
  assert.equal(stick.dataset.direction, 'nw')
  down('boardOff')
  up('boardOff')
  up('stick', 1)
  const pulse = read()
  assert.deepEqual([pulse.steer, pulse.kite, pulse.boardOff], [-1, 1, true])
  assert.equal(read().steer, 0)
  assert.equal(stick.firstElementChild.style.transform, '')
  assert.equal(stick.dataset.direction, undefined)
  controls.release()
})

test('slides add a second move to a hold, skip crossed buttons and respect the preference', t => {
  const { controls, read, keys, down, move, up, visits } = fixture(t)
  down('edge')
  assert.ok(read().edge)
  move('boardOff')
  move('front')
  const pop = read()
  assert.deepEqual([pop.edge, pop.roll, pop.boardOff], [false, 1, false])
  up('front')
  read()
  down('boardOff')
  move('spinFront')
  assert.equal(read().spin, 1)
  assert.ok(keys.boardOff.classList.has('held') && keys.spinFront.classList.has('held'))
  move('boardOff')
  const returned = read()
  assert.ok(returned.boardOff && !returned.spin)
  up('boardOff')
  read()
  controls.touchSlides = false
  down('grab')
  move('front')
  assert.equal(read().roll, 0)
  up('front')
  assert.deepEqual(visits, ['edge', 'front', 'boardOff', 'spinFront', 'grab'])
  assert.ok(Object.values(keys).every(key => !key.classList.size))
})

test('directional taps work in either thumb order and ignore a cancelled stick', t => {
  const { down, move, up, cancel, read } = fixture(t)
  down('loop')
  down('stick', 1, -25)
  up('stick', 1)
  up('loop')
  const contra = read()
  assert.deepEqual([contra.loop, contra.steer], [true, -1])
  read()
  down('stick', 1)
  down('loop')
  move('stick', 1, -25)
  cancel('stick', 1)
  up('loop')
  assert.equal(read().steer, 0)
})

test('middle-row slides wait for intent, commit at lift and cancel without a pop', t => {
  const { down, move, up, cancel, read, controls } = fixture(t)
  let cancelled = 0
  controls.onCancelCharge = () => cancelled++
  down('edge')
  read()
  move('spinFront')
  assert.equal(read().spin, 0)
  cancel('spinFront')
  assert.equal(cancelled, 1)
  assert.equal(read().spin, 0)
  down('edge')
  read()
  move('spinFront')
  up('spinFront')
  assert.equal(read().spin, 1)
  assert.equal(read().spin, 0)
  down('edge')
  read()
  move('boardOff')
  assert.ok(read().edge)
  assert.ok(read().boardOff)
  up('boardOff')
  assert.ok(!read().boardOff)
})

test('air buttons latch their action, while pad disconnects leave touch and keys intact', t => {
  const { globals, keys, controls, read, down, up } = fixture(t)
  keys.tack.dataset.alt = 'loop'
  down('tack')
  delete keys.tack.dataset.alt
  const input = read()
  assert.ok(input.loop && !input.tack)
  up('tack')
  const pad = { id: 'test', index: 0, connected: true, axes: [.8, 0, -1], buttons: [{ pressed: true }] }
  globals.navigator.getGamepads = () => [pad as unknown as Gamepad]
  controls.pollPad(() => {})
  const sample = read()
  assert.ok(sample.edge && sample.steer! > .5 && sample.spin === -1)
  down('grab')
  controls.keyDown({ code: 'KeyQ' } as KeyboardEvent)
  globals.navigator.getGamepads = () => []
  controls.pollPad(() => {})
  const mixed = read()
  assert.ok(mixed.grab && mixed.roll === -1 && !mixed.edge && !mixed.steer)
  globals.window.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyQ' }))
  assert.equal(read().roll, 0)
})

test('overlapping keyboard aliases release independently and idle gamepad drift cannot hide touch', t => {
  const { controls, read, globals } = fixture(t)
  const pad = { id: 'pad', index: 0, connected: true, axes: [.21, 0, 0], buttons: [] }
  globals.navigator.getGamepads = () => [pad as unknown as Gamepad]
  controls.pollPad(() => {})
  assert.equal(controls.device, 'touch')
  assert.equal(read().steer, 0)
  pad.axes[0] = .7
  controls.pollPad(() => {})
  assert.equal(controls.device, 'pad')
  assert.ok(read().steer! > .5)
  const keyUp = (code: string) => globals.window.dispatchEvent(Object.assign(new Event('keyup'), { code }))
  controls.keyDown({ code: 'ArrowRight' } as KeyboardEvent)
  controls.keyDown({ code: 'KeyD' } as KeyboardEvent)
  assert.equal(read().steer, 1)
  keyUp('KeyD')
  assert.equal(read().steer, 1)
  keyUp('ArrowRight')
  assert.equal(read().steer, 0)
  controls.keyDown({ code: 'ShiftLeft' } as KeyboardEvent)
  keyUp('ShiftLeft')
  controls.keyDown({ code: 'KeyL' } as KeyboardEvent)
  keyUp('KeyL')
  assert.deepEqual([read().loop, read().loop, read().loop], [true, false, true])
})

test('the Edge drag changes trim, recentres and gives up control on a slide or cancellation', t => {
  const { down, move, cancel, up, read, controls, keys } = fixture(t)
  down('edge',1,4,3)
  move('edge',1,10,10)
  assert.equal(read().sheet,0)
  move('edge',1,5,19)
  const partial = read()
  assert.ok(partial.edge && partial.sheet! > .3 && partial.sheet! < .7)
  move('edge',1,5,30)
  assert.equal(read().sheet,1)
  move('loop',1,4,-7)
  const loop = read()
  assert.ok(loop.loop && !loop.edge && !loop.sheet)
  up('loop',1)
  controls.touchSlides = false
  down('edge')
  move('edge',2,1,-25)
  assert.equal(read().sheet,-1)
  cancel('edge')
  assert.equal(read().sheet,0)

  keys.edge.dataset.grip = 'arms'
  down('edge')
  move('edge',2,0,25)
  assert.equal(read().sheet,0)
  up('edge')
  keys.edge.dataset.alt = 'bar'
  controls.touchSlides = true
  down('edge')
  const pulling = read()
  assert.ok(pulling.sheet === 1 && !pulling.edge)
  move('boardOff')
  const out = read()
  assert.ok(out.sheet === -1 && !out.edge && !out.boardOff)
  delete keys.edge.dataset.alt
  move('edge',2,0,1)
  const landing = read()
  assert.ok(landing.sheet === 1 && !landing.edge)
  up('edge')
  assert.equal(read().sheet,0)
  assert.ok(!read().edge)
})

test('bar keys oppose each other and the right stick separates trim from rotations', t => {
  const { controls, globals, read } = fixture(t)
  const press = (code:string) => controls.keyDown({ code } as KeyboardEvent)
  const release = (code:string) => globals.window.dispatchEvent(Object.assign(new Event('keyup'),{ code }))
  press('KeyI')
  assert.equal(read().sheet,1)
  press('KeyO')
  assert.equal(read().sheet,0)
  release('KeyI')
  assert.equal(read().sheet,-1)
  release('KeyO')
  assert.equal(read().sheet,0)
  const pad = { id: 'rig', index:0, connected:true, axes:[0,0,0,.6], buttons:[] }
  globals.navigator.getGamepads = () => [pad as unknown as Gamepad]
  controls.pollPad(() => {})
  assert.equal(controls.device,'pad')
  assert.ok(Math.abs(read().sheet! - .44 / .84) < 1e-6)
  pad.axes = [0,0,-1,.30]
  controls.pollPad(() => {})
  const spin = read()
  assert.equal(spin.spin,-1)
  assert.equal(spin.sheet,0)
  pad.axes = [0,0,0,-1]
  controls.pollPad(() => {})
  assert.equal(read().sheet,-1)
  globals.navigator.getGamepads = () => []
  controls.pollPad(() => {})
  assert.equal(read().sheet,0)
})

// Resolve the lesson chart to two physical contacts. A grab or board hold
// can slide to a rotation. Use the left Loop button for a simultaneous
// rotation and kite dive, or the right Loop when steering a contra.
function thumbs(input: RideInput, hooked: boolean) {
  const left = input.steer || input.kite ? 'stick' : input.unhook ? 'unhook'
    : hooked && input.loop ? 'tack' : ''
  const turn = input.roll ? input.roll < 0 ? 'back' : 'front' :
    input.spin ? input.spin < 0 ? 'spinBack' : 'spinFront' : ''
  const hold = input.boardOff ? 'boardOff' : input.grab ? 'grab' : ''
  const move = turn || (input.pass ? 'pass' : input.loop && left !== 'tack' ? 'loop' : '')
  return { left, base: input.edge ? 'edge' : hold || move, extra: hold && move }
}

test('every lesson lands on both tacks at all spots using two thumbs', t => {
  const { controls, keys, read, up, down, move } = fixture(t)
  const missed: string[] = []
  for (const spot of spotKeys) for (const reverse of [false, true]) for (const lesson of tricks) {
    const p = spots[spot]
    const sim = new Simulation({ spot, wind: p.wind, gust: p.gust, assist: true, kiteSize: p.size })
    controls.release()
    if (reverse) {
      delete keys.tack.dataset.alt
      down('tack', 1)
      up('tack', 1)
      for (let i = 0; i < 170; i++) sim.step(1 / 60, read())
      assert.equal(sim.state.tack, -1)
    }
    let left = '', base = '', extra = ''
    let landed = false
    for (let i = -84; i < 900; i++) {
      const s = sim.state
      keys.boardOff.hidden = s.unhooked
      keys.pass.hidden = !s.unhooked
      keys.tack.dataset.alt = s.phase === 'air' ? s.unhooked ? 'pass' : 'loop' : ''
      keys.unhook.dataset.alt = s.phase === 'air' ? 'grab' : ''
      const input = lesson.demo!(i / 60)
      const next = thumbs(input, !s.unhooked && s.phase === 'air')
      if (left !== next.left) {
        if (left) up(left, 1)
        left = next.left
        if (left) down(left, 1, (input.steer || 0) * 24, -(input.kite || 0) * 24)
      } else if (left === 'stick') {
        move('stick', 1, (input.steer || 0) * 24, -(input.kite || 0) * 24)
      }
      if (base !== next.base) {
        if (base) up(extra || base)
        base = next.base
        extra = ''
        if (base) down(base)
      }
      if (extra !== next.extra) {
        extra = next.extra
        move(extra || base)
      }
      sim.step(1 / 60, read())
      const result = sim.events.find(isLanding)
      if (result) {
        landed = lesson.match(result)
        break
      }
    }
    if (!landed) missed.push([spot, sim.state.tack, lesson.id].join('/'))
  }
  assert.deepEqual(missed, [])
})
