import assert from 'node:assert/strict'
import test from 'node:test'
import { spotKeys, spots, tricks } from '../src/catalog'
import { demonstrate } from '../src/film'
import { Simulation } from '../src/sim'
import type { Landing, RideInput, RideState } from '../src/sim'

const dt = 1 / 120

function create(spot: keyof typeof spots = 'lagoon', assist = true) {
  const { wind, gust, size } = spots[spot]
  return new Simulation({ wind, gust, kiteSize: size, assist })
}

function hold(sim: Simulation, frames: number, input: RideInput) {
  for (let i = 0; i < frames; i++) sim.step(dt, input)
}

// The same input path as a live session, including the release-to-pop transition.
function finish(
  sim: Simulation,
  controls: (time: number, state: RideState) => RideInput = () => ({}),
  step = dt,
): Landing {
  for (let i = 0; i < 12 / step; i++) {
    sim.step(step, controls(i * step, sim.state))
    const { kx, ky, kz, y } = sim.state
    assert.ok(Math.abs(Math.hypot(kx, ky, kz) - 1) < 1e-8, 'line length changed')
    assert.ok(y >= 0, 'negative height')
    for (const event of sim.events) {
      if (event.type === 'land' || event.type === 'crash') return event
    }
  }
  throw new Error('Jump never landed')
}

test('every trick book demonstration lands the named move in all three spots', () => {
  for (const spot of spotKeys) {
    for (const trick of tricks) {
      const { landing: result } = demonstrate(trick, spot)
      const message = [spot, trick.id, result.name, result.reason].join(' / ')
      assert.equal(result.type, 'land', message)
      assert.ok(result.points > 0 && trick.match(result), message)
      if (trick.id === 'loop') assert.equal(result.megaloops, 0, message)
    }
  }
})

test('timing determines whether the kite dives below the rider, powers through, or catches overhead', () => {
  const loop = (at: number) => {
    const sim = create()
    hold(sim, 100, { edge: true })
    let lowest = 90
    const result = finish(sim, (t, s) => {
      lowest = Math.min(lowest, s.kiteAngle)
      return { loop: t >= at && t < at + 0.1 }
    })
    return { lowest, result }
  }
  const mega = loop(0.23)
  const powered = loop(1.15)
  const heli = loop(3.4)
  assert.equal(mega.result.megaloops, 1)
  assert.ok(mega.lowest < 0)
  assert.equal(powered.result.name, 'Kiteloop')
  assert.ok(powered.lowest > 0 && powered.lowest < 30)
  assert.equal(heli.result.helis, 1)
  assert.ok(heli.lowest > 45)
  assert.ok(mega.result.speed > powered.result.speed && powered.result.speed > heli.result.speed)
})

test('manual timing and a snap into the wind reward a powered approach', () => {
  const basic = create('cape', false)
  hold(basic, 100, { edge: true })
  const flat = finish(basic)
  const assisted = create('cape')
  hold(assisted, 100, { edge: true })
  const boost = finish(assisted)
  const expert = create('cape', false)
  hold(expert, 120, { steer: -1 })
  hold(expert, 50, { edge: true })
  hold(expert, 25, { edge: true, kite: 1 })
  hold(expert, 25, { edge: true, kite: 1, steer: 1 })
  const big = finish(expert, (_, s) => s.vy < 0 && s.y < 8
    ? { kite: s.kiteAngle > 61 ? -1 : 0, steer: -0.37 }
    : {})
  assert.ok(flat.peak < 5)
  assert.ok(boost.peak > 20 && boost.peak < 29)
  assert.equal(big.type, 'land')
  assert.ok(big.peak > 30 && big.peak < 37)
})

test('an early unhooked pass buffers until line slack, a late pass wipes out', () => {
  const sim = create()
  hold(sim, 65, { edge: true, unhook: true })
  const kgb = finish(sim, t => ({ pass: t < 0.1, roll: t < 0.1 ? -1 : 0 }))
  assert.equal(kgb.name, 'KGB')
  assert.equal(kgb.type, 'land')
  assert.ok(kgb.airTime > 1.2 && kgb.airTime < 1.8)
  assert.ok(sim.state.combo > 1)
  hold(sim, 65, { edge: true })
  const missed = finish(sim, (_, s) => ({ pass: s.vy < 0 && s.y < 1 }))
  assert.equal(missed.type, 'crash')
  assert.equal(missed.points, 0)
  assert.equal(sim.state.combo, 1)
  hold(sim, 200, {})
  assert.equal(sim.state.phase, 'ride')
  assert.ok(sim.state.speed > 4)
  assert.equal(sim.state.passYaw, 0)
})

test('only the roll entering a handle pass determines its name and unlock', () => {
  const names = ['blind', 'kgb', 'smobe']
  for (const hz of [60, 120]) {
    const perform = (entry: number, exit: number, passAt = 0) => {
      const sim = create('cape')
      for (let i = 0; i < hz * 0.6; i++) sim.step(1 / hz, { edge: true, unhook: true })
      const result = finish(sim, t => ({
        pass: t >= passAt && t < passAt + 0.15,
        roll: t < 0.15 ? entry : t > 0.95 && t < 1.12 ? exit : 0,
      }), 1 / hz)
      assert.equal(result.type, 'land')
      assert.equal(result.passRoll, entry)
      const matches = tricks.filter(t => names.includes(t.id) && t.match(result)).map(t => t.id)
      assert.deepEqual(matches, [entry < 0 ? 'kgb' : entry > 0 ? 'smobe' : 'blind'])
      return result
    }
    const after = perform(0, -1)
    const through = perform(-1, 0)
    assert.equal(after.name, 'Blind Judge 3 + Back Roll')
    assert.equal(through.name, 'KGB')
    assert.ok(through.points > after.points)
    assert.equal(perform(-1, 1).name, 'KGB + Front Roll')
    assert.equal(perform(1, -1).name, 'S-Mobe + Back Roll')
    assert.equal(perform(1, 0, 0.75).name, 'S-Mobe')
  }
})

test('a pass in progress occupies the second transfer slot', () => {
  for (const hz of [60, 120]) {
    const attempt = (thirdTap: boolean) => {
      const sim = create('cape')
      for (let i = 0; i < hz * 0.6; i++) sim.step(1 / hz, { edge: true, kite: 1, unhook: true })
      return finish(sim, (t, s) => {
        if (t >= 1.05 && t < 1.16) assert.ok(s.passes === 1 && s.passProgress > 0)
        return { pass: t < 0.1 || (t >= 0.5 && t < 0.65) || (thirdTap && t >= 1.05 && t < 1.16) }
      }, 1 / hz)
    }
    const two = attempt(false)
    const extra = attempt(true)
    assert.equal(two.type, 'land')
    assert.equal(two.passes, 2)
    assert.equal(two.name, 'Blind Judge 3 + Double Pass')
    assert.deepEqual(extra, two)
  }
})

test('mistimed board, roll, kite, or redirect lose the landing', () => {
  const cases = [
    (s: RideState) => ({ boardOff: s.airTime > 0.5 }),
    (s: RideState) => ({ roll: s.y < 2 && s.vy < 0 ? 1 : 0 }),
    (s: RideState) => ({ loop: s.y < 2 && s.vy < 0 }),
    () => ({ kite: -1 }),
  ]
  for (const input of cases) {
    const sim = create()
    hold(sim, 100, { edge: true })
    const landing = finish(sim, (_, s) => input(s))
    assert.equal(landing.type, 'crash')
    assert.ok(landing.reason.length > 0)
    assert.equal(landing.points, 0)
  }
})

test('switching tack reverses the ride and kite without snapping board yaw', () => {
  const sim = create()
  let yaw = 0
  for (let i = 0; i < 180; i++) {
    sim.step(dt, { tack: true })
    const s = sim.state
    const next = s.heading - (s.tack === 1 ? 0 : Math.PI)
    assert.ok(Math.abs(next - yaw) < 0.05)
    yaw = next
  }
  assert.equal(sim.state.tack, -1)
  assert.ok(sim.state.vx < 0 && sim.state.kx < 0)
  hold(sim, 98, { edge: true })
  const result = finish(sim, t => ({ loop: t > 0.1 && t < 0.25 }))
  assert.equal(result.type, 'land')
  assert.equal(result.megaloops, 1)
})

test('the loop, roll and landing agree at 60 and 120 Hz', () => {
  const run = (hz: number) => {
    const sim = create('sunset')
    for (let i = 0; i < 0.9 * hz; i++) sim.step(1 / hz, { edge: true })
    return finish(sim, t => ({ loop: t >= 0.25 && t < 0.4, roll: t >= 0.5 && t < 0.6 ? 1 : 0 }), 1 / hz)
  }
  const a = run(60)
  const b = run(120)
  assert.equal(a.type, 'land')
  assert.equal(a.name, b.name)
  assert.equal(a.quality, b.quality)
  assert.ok(Math.abs(a.peak - b.peak) < 0.12)
  assert.ok(Math.abs(a.airTime - b.airTime) < 0.04)
})

function bigAir(spot: keyof typeof spots, hz: number, input: (t: number) => RideInput) {
  const sim = create(spot)
  for (let i = -1.4 * hz; i < 0; i++) sim.step(1 / hz, { edge: i >= -5 * hz / 6 })
  let inverted = 0
  const landing = finish(sim, (t, s) => {
    if (s.kiteAngle < 5 && Math.cos(s.roll) < -0.7) inverted += 1 / hz
    if (s.boogies) assert.ok(s.megaloops >= s.boogies && s.frontRolls >= s.boogies)
    return { loop: t > 0.18 && t < 0.4, ...input(t) }
  }, 1 / hz)
  return { landing, inverted }
}

test('a boogie requires inversion through the dive and rewards precise timing', () => {
  for (const spot of spotKeys) {
    for (const hz of [60, 120]) {
      const early = bigAir(spot, hz, t => ({ roll: t > 0.37 && t < 0.52 ? 1 : 0 }))
      const delayed = bigAir(spot, hz, t => ({ roll: t > 0.95 && t < 1.1 ? 1 : 0 }))
      assert.ok(early.inverted > 0.25)
      assert.equal(early.landing.name, 'Megaloop Boogie')
      assert.equal(early.landing.boogies, 1)
      assert.equal(early.landing.frontRolls, 1)
      assert.equal(delayed.landing.name, 'Megaloop + Front Roll')
      assert.equal(delayed.landing.boogies, 0)
      assert.ok(early.landing.points > delayed.landing.points && delayed.landing.points > 0)
    }
  }
})

test('only a deliberate post-catch back roll earns the late variation', () => {
  for (const hz of [60, 120]) {
    const rollAt = (time: number, duration = 0.15) =>
      bigAir('cape', hz, t => ({ roll: t > time && t < time + duration ? -1 : 0 })).landing
    const late = rollAt(1.95)
    assert.equal(late.name, 'Megaloop Late Back Roll')
    assert.equal(late.lateBackRolls, 1)
    assert.equal(late.backRolls, 1)
    assert.ok(late.points > rollAt(0.6).points)
    assert.equal(rollAt(1.25, 3).lateBackRolls, 0)
    assert.equal(rollAt(3.1).lateBackRolls, 0)
    const both = bigAir('lagoon', hz, t => ({
      roll: t > 0.37 && t < 0.52 ? 1 : t > 1.95 && t < 2.12 ? -1 : 0,
    })).landing
    assert.equal(both.name, 'Megaloop Boogie + Late Back Roll')
    assert.equal(both.type, 'land')
  }
})

test('after a second loop an extra late rotation needs altitude to finish', () => {
  for (const hz of [60, 120]) {
    const combo = (t: number) => ({
      loop: (t > 0.18 && t < 0.4) || (t > 1.52 && t < 1.72),
      roll: t > 3.32 && t < 3.49 ? -1 : 0,
    })
    const enough = bigAir('cape', hz, combo).landing
    const clipped = bigAir('lagoon', hz, combo).landing
    assert.equal(enough.name, 'Double Megaloop Late Back Roll')
    assert.equal(enough.type, 'land')
    assert.equal(clipped.type, 'crash')
    assert.equal(clipped.reason, 'Under-rotated')
    assert.equal(clipped.points, 0)
    assert.equal(clipped.lateBackRolls, 0)
  }
})
