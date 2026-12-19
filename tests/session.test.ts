import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spots, tricks } from '../src/catalog'
import { demonstrate, frameOf, isLanding, Recorder, step } from '../src/film'
import { loadRecords, Session } from '../src/session'
import { Simulation } from '../src/sim'
import type { Landing, RideInput } from '../src/sim'

const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
before(() => Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem() {} }, configurable: true,
}))
after(() => {
  if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

function score(id: string, points: number): Landing {
  const move = tricks.find(t => t.id === id)!
  return { ...demonstrate(move, 'lagoon').landing, points }
}

test('big air counts three best hooked scores, including repeats, and requires all three slots', () => {
  const heat = new Session('big', loadRecords())
  heat.land(score('kgb', 9999))
  assert.equal(heat.score, 0)
  heat.land(score('boogie', 8000))
  assert.equal(heat.heatWon, false)
  heat.land(score('boogie', 4500))
  heat.land(score('mega', 900))
  heat.land(score('grab', 1500))
  assert.deepEqual(heat.counting.map(e => e.points), [8000, 4500, 1500])
  assert.equal(heat.heatWon, true)
  assert.equal(heat.score, 14000)
})

test('freestyle replaces a repeated move only if it improves, ignoring hooked tricks and falls', () => {
  const heat = new Session('style', loadRecords())
  const top = score('kgb', 2150)
  heat.land(score('kgb', 2100))
  heat.land(score('smobe', 1750))
  heat.land(score('raley', 500))
  heat.land(score('kgb', 1350))
  heat.land(score('double', 4000))
  heat.land({ ...top, type: 'crash', points: 0, reason: 'Caught an edge' })
  assert.equal(heat.score, 4350)
  assert.equal(heat.heatWon, false)
  heat.land(top)
  heat.land(score('blind', 1670))
  assert.equal(heat.score, 5570)
  assert.equal(heat.heatWon, true)
  assert.equal(heat.best, top)
  assert.equal(heat.crashes, 1)
})

test('a local course record can improve without replacing the overall best', () => {
  const log = loadRecords()
  log.sessions.cross = 72
  const race = new Session('cross', log)
  race.elapsed = 80
  race.finishRace(5, 86)
  assert.equal(race.score, 85)
  assert.equal(race.spotBest, true)
  assert.equal(log.sessions.cross, 72)
})

test('pausing a loaded edge cannot force a jump and short hops cannot farm combo', () => {
  const sim = new Simulation({ ...spots.lagoon, kiteSize: 10, assist: true })
  for (let i = 0; i < 60; i++) sim.step(step, { edge: true })
  assert.equal(sim.state.charge, 1)
  sim.cancelCharge()
  sim.step(step, {})
  assert.equal(sim.state.phase, 'ride')
  for (let i = 0; i < 5; i++) {
    sim.step(step, { edge: true })
    sim.step(step, {})
    for (let j = 0; j < 180; j++) sim.step(step, {})
    assert.equal(sim.state.phase, 'ride')
    assert.equal(sim.state.combo, 1)
  }
})

test('a Big Bay rising face affects the actual takeoff impulse, preserving flat water timing', () => {
  const settings = { ...spots.cape, kiteSize: 8, assist: true }
  const timed = new Simulation({ ...settings, spot: 'cape' })
  const baseline = new Simulation(settings)
  // The first rising face at this wind and speed passes after 0.87 seconds.
  for (let i = 0; i < 43; i++) {
    for (const run of [timed, baseline]) run.step(step, { edge: true })
  }
  assert.ok(timed.state.kicker > 0.85)
  for (let i = 0; i < 9; i++) {
    for (const run of [timed, baseline]) run.step(step, { edge: true })
  }
  timed.step(step, {})
  baseline.step(step, {})
  assert.ok(timed.state.kicker > 0.3)
  assert.ok(timed.state.vy > baseline.state.vy)
})

test('a later wipeout preserves the best replay, with independent pre-roll and landing footage', () => {
  const sim = new Simulation({ ...spots.lagoon, kiteSize: 10, assist: true })
  const session = new Session('free', loadRecords())
  const tape = new Recorder()
  const run = (input: RideInput) => {
    sim.step(step, input)
    session.tick(step, sim.state)
    const result = sim.events.find(isLanding)
    if (result) session.land(result)
    tape.record(frameOf(sim, input), session.best)
  }
  for (let i = 0; i < 100; i++) run({ edge: i >= 50 })
  for (let i = 0; i < 430; i++) run({ loop: i === 14 })
  assert.equal(tape.last?.landing.type, 'land')
  assert.equal(tape.last?.landing.name, 'Megaloop')
  const best = tape.best!
  assert.equal(tape.last, best)
  const frames = best.frames.length
  assert.ok(frames - best.contact >= 50)
  assert.ok(best.frames[0].state.phase === 'ride')
  for (let i = 0; i < 50; i++) run({ edge: true })
  for (let i = 0; i < 1200; i++) run({ boardOff: true })
  assert.equal(tape.last?.landing.type, 'crash')
  assert.equal(tape.best, best)
  assert.equal(best.frames.length, frames)
  assert.ok(tape.live.length <= 1200)
})
