import assert from 'node:assert/strict'
import test from 'node:test'
import { spotKeys, spots, tricks, type Device, type Spot } from '../src/catalog'
import { demonstrate, frameOf, Recorder, type Clip } from '../src/film'
import { diagnosis } from '../src/school/analysis'
import { Simulation, type RideInput, type RideState } from '../src/sim'

const lesson = (id: string) => tricks.find(t => t.id === id)!
const devices: Device[] = ['keys', 'pad', 'touch']
const demo = (id: string) => demonstrate(lesson(id), 'lagoon')
const hint = (id: string, clip: Clip, device: Device = 'keys') => diagnosis(lesson(id), clip, device)

type Change = (seconds: number, original: RideInput, state: RideState) => RideInput

/** Pass actual inputs through the simulation and live recorder. Pre-roll is
 * intentionally longer than the saved clip to exercise trim and pop timing. */
function attempt(id: string, change: Change, spot: Spot = 'lagoon', assist = true) {
  const move = lesson(id)
  const preset = spots[spot]
  const sim = new Simulation({ ...preset, spot, kiteSize: preset.size, assist })
  const recorder = new Recorder()
  for (let i = -260; i < 900 && !recorder.last; i++) {
    const t = i / 60
    const input = change(t, move.demo!(t), sim.state)
    sim.step(1 / 60, input)
    recorder.record(frameOf(sim, input), null)
  }
  assert.ok(recorder.last)
  return recorder.last
}

test('every lesson accepts its own demo on every coast and device', () => {
  for (const spot of spotKeys) {
    for (const trick of tricks) {
      const clip = demonstrate(trick, spot)
      for (const device of devices) assert.equal(diagnosis(trick, clip, device), '', trick.id)
    }
  }
})

test('across the entire trick book only genuine misses receive a single short plain-text cue', () => {
  const samples = tricks.map(t => demonstrate(t, 'lagoon'))
  for (const trick of tricks) {
    for (const clip of samples) {
      const success = trick.match(clip.landing)
      for (const device of devices) {
        const text = diagnosis(trick, clip, device)
        assert.equal(!text, success, trick.id + ' / ' + clip.landing.name + ' / ' + text)
        assert.ok(text.length <= 62, text)
        assert.doesNotMatch(text, /[<>\r\n]|undefined|NaN/)
      }
    }
  }
})

test('valid variants, early buffered passes and different pre-roll times need no correction', () => {
  assert.equal(hint('board', demo('mega-flip')), '')
  assert.equal(hint('back', demo('triple-back')), '')
  assert.equal(hint('loop', demo('mega')), '')
  assert.equal(hint('kgb', attempt('kgb', (t, c) => ({ ...c, pass: t >= 0 && t < 0.05 }))), '')
  const lateGrip = attempt('nose', (t, c) => ({ ...c, steer: t > 0.43 && t < 0.6 ? -1 : 0 }))
  assert.equal(hint('nose', lateGrip), '')
  const shifted = attempt('back', (t, c) => ({ ...c, roll: t > 1.2 && t < 1.38 ? -1 : 0 }))
  const original = structuredClone(shifted)
  assert.equal(hint('back', shifted), '')
  assert.match(hint('front', shifted), /Tap E/)
  assert.deepEqual(shifted, original)
})

test('setup cues distinguish the hook state, early release, a fading edge and a low kite', () => {
  assert.match(hint('sbend', demo('front')), /U.*unhook/)
  assert.match(hint('sbend', demo('front'), 'pad'), /LT.*unhook/)
  assert.match(hint('back', demo('sbend'), 'touch'), /Tap Hook/)
  const weak = attempt('boost', t => ({ edge: t >= -0.15 && t < 0 }))
  assert.match(hint('boost', weak), /Hold Space.*meter/)
  const stale = attempt('boost', t => ({ edge: t < 0 }), 'lagoon', false)
  assert.match(hint('boost', stale, 'touch'), /Release Edge.*fades/)
  const low = attempt('mega', (_, c) => c, 'lagoon', false)
  assert.match(hint('mega', low), /kite up with W/)
})

test('timing is measured from this takeoff, even with unrelated controls before or after the jump', () => {
  const shifted = attempt('mega', (t, input) => ({ ...input, loop: t >= 1.25 && t < 1.37 }))
  const previous = demo('boogie').frames
  const recorded = {
    ...shifted, contact: shifted.contact + previous.length,
    frames: [...previous, ...shifted.frames, ...demo('mega').frames],
  }
  assert.equal(hint('mega', recorded), hint('mega', shifted))
  assert.match(hint('mega', recorded), /1.25 s/)
  assert.match(hint('late', recorded), /catch/)
})

test('missing actions and wrong grip directions use the actual device labels', () => {
  assert.match(hint('back', demo('boost')), /Tap Q/)
  assert.match(hint('front', demo('back'), 'pad'), /Tap RB/)
  assert.match(hint('bs180', demo('fs180'), 'touch'), /Tap BS/)
  assert.match(hint('indy', demo('grab')), /D\+G/)
  assert.match(hint('method', demo('grab'), 'pad'), /L stick ↖\+X/)
  assert.match(hint('superman', demo('board'), 'touch'), /Stick ↖\+Off/)
  assert.match(hint('mute', demo('nose'), 'pad'), /L stick ↑\+X/)
  assert.match(hint('contra', demo('mega')), /A\+Shift/)
  assert.match(hint('board-spin', demo('board')), /D\+B/)
  assert.match(hint('double-grab', demo('grab')), /Let go.*A\+G/)
  assert.match(hint('method', attempt('method', (t, c) => ({ ...c, grab: !!c.grab && t < 0.75 }))), /Hold G.*0.8 s/)
})

test('the coach separates too few or too many turns and a late unfinished rotation', () => {
  assert.match(hint('fs360', demo('fs180')), /Hold X.*0.7 s/)
  assert.match(hint('fs180', demo('fs360')), /Tap X once/)
  assert.match(hint('fs720', demo('fs360'), 'pad'), /R stick →.*1.7 s/)
  assert.match(hint('double-back', demo('back')), /Hold Q.*1.6 s/)
  assert.match(hint('double-back', demo('triple-back')), /Release Q.*1.6 s/)
  const late = (spin: boolean) => attempt('boost', (_, input, s) => {
    if (s.vy >= 0 || s.y > 1) return input
    return spin ? { spin: -1 } : { roll: 1 }
  })
  assert.match(hint('front', late(false)), /Start E earlier/)
  assert.match(hint('bs180', late(true), 'pad'), /Start R stick ← earlier/)
})

test('loop advice tracks the power dive, catch, hand change, inversion and descent', () => {
  assert.match(hint('mega', demo('loop')), /Shift earlier/)
  assert.match(hint('heli', demo('mega')), /descending.*Shift/)
  assert.match(hint('loop-heli', demo('loop'), 'pad'), /RT again.*apex/)
  assert.match(hint('double', demo('loop-heli')), /Shift again sooner/)
  assert.match(hint('late', demo('combo')), /catch before tapping Q/)
  const missedWindow = attempt('late', (t, c) => ({ ...c, roll: t > 3.1 && t < 3.25 ? -1 : 0 }), 'cape')
  assert.match(hint('late', missedWindow), /Q within a second/)
  assert.match(hint('boogie', demo('doobie')), /Tap E.*after Shift/)
  assert.match(hint('doobie', demo('boogie')), /E and Shift together/)
  const changeHand = (at: number) => attempt('s-loop', (t, c) => ({
    ...c, loop: t > 0.2 && t < 0.36 || t > at && t < at + 0.15, steer: t > at && t < at + 0.15 ? -1 : 0,
  }))
  assert.match(hint('s-loop', changeHand(0.55)), /Wait.*third.*A\+Shift/)
  assert.match(hint('s-loop', changeHand(1.2)), /A\+Shift sooner/)
})

test('powered transfer feedback distinguishes entry, hand, inversion, slack and the second tap', () => {
  const early = attempt('kgb', (t, c) => ({
    ...c, pass: t > 0.25 && t < 0.4, roll: t > 0.53 && t < 0.68 ? -1 : 0,
  }))
  assert.match(hint('kgb', early), /Q before the first F/)
  assert.match(hint('back-mobe', demo('kgb')), /D\+F/)
  assert.match(hint('front-mobe', demo('smobe'), 'pad'), /L stick ←\+B/)
  assert.match(hint('slim', demo('smobe')), /D\+F within 0.3 s/)
  assert.match(hint('smobe', demo('slim')), /Tap F later/)
  const high = attempt('blind', (_, c) => ({ ...c, kite: 1 }))
  assert.match(hint('blind', high), /Lower the kite with S/)
  const held = attempt('double-pass', (t, c) => ({ ...c, pass: t > 0.05 && t < 0.72 }))
  assert.match(hint('double-pass', held), /F again during/)
  assert.match(hint('raley', demo('blind')), /Skip F/)
})

test('landing hazards and mistimed linked moves receive distinct corrections', () => {
  const held = (id: string) => attempt(id, (t, c) => ({ ...c, boardOff: t > 0.6 }))
  assert.match(hint('board', held('board')), /Release B.*restrap/)
  assert.match(hint('one-foot', held('one-foot')), /Release B.*front foot/)
  assert.match(hint('superman', held('superman'), 'pad'), /Release Y 0.8 s/)
  assert.match(hint('deadman', held('deadman')), /Let go of B.*half a second/)
  const loose = attempt('board-flip', (t, c) => ({ ...c, boardOff: !!c.boardOff && t < 1.3 }))
  assert.match(hint('board-flip', loose), /holding B.*finishes turning/)
  const grab = attempt('grab', (t, c) => ({ ...c, grab: t > 0.4 }), 'lagoon', false)
  assert.match(hint('grab', grab, 'touch'), /Release Grab/)
  const separate = attempt('back-board', (t, c) => ({
    ...c, roll: t > 0.3 && t < 0.45 ? -1 : 0, boardOff: t > 2 && t < 3.4,
  }))
  assert.equal(separate.landing.type, 'land')
  assert.match(hint('back-board', separate), /B held through the inversion/)
})
