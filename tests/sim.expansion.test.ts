import assert from 'node:assert/strict'
import test from 'node:test'
import { actions, spotKeys, spots, trickFamilies, tricks, type Spot } from '../src/catalog'
import { demonstrate, isLanding } from '../src/film'
import { Simulation, type Landing, type RideInput, type RideState } from '../src/sim'
import { grabBits, grabKinds } from '../src/sim/style'

const byId = (id: string) => tricks.find(t => t.id === id)!
const hz = 60

function create(spot: Spot = 'lagoon') {
  const preset = spots[spot]
  return new Simulation({ spot, ...preset, kiteSize: preset.size, assist: true })
}

function jump(
  sim: Simulation, input: (t: number, s: RideState) => RideInput, unhook = false,
): Landing {
  for (let i = -84; i < 900; i++) {
    sim.step(1 / hz, i < 0
      ? { unhook: unhook && i === -80, edge: i >= (unhook ? -34 : -50) }
      : input(i / hz, sim.state))
    const event = sim.events.find(isLanding)
    if (event) return event
  }
  throw new Error('Jump did not land')
}

test('all lessons have playable controls and distinct judged landings at 60 and 120 Hz on every coast', () => {
  assert.ok(tricks.length >= 100)
  assert.equal(new Set(tricks.map(t => t.id)).size, tricks.length)
  assert.equal(new Set(tricks.map(t => t.name)).size, tricks.length)
  assert.deepEqual(new Set(tricks.map(t => t.family)), new Set(trickFamilies))
  for (const lesson of tricks) {
    assert.ok(lesson.demo && lesson.instructions.length > 30)
    assert.deepEqual(lesson.sequence.flatMap(s => s.actions), lesson.actions)
    assert.ok(lesson.actions.every(key => actions[key]?.keys && actions[key].pad && actions[key].touch))
    let last = -Infinity
    for (const step of lesson.sequence) {
      assert.ok(step.cue && step.end > step.start && step.start >= last, lesson.id)
      last = step.start
    }
  }

  for (const spot of spotKeys) {
    const signatures = new Set<string>()
    for (const lesson of tricks) {
      const reference = demonstrate(lesson, spot).landing
      const label = spot + ' / ' + lesson.id
      assert.ok(lesson.match(reference), label)
      assert.ok(!signatures.has(reference.name), label + ' duplicated ' + reference.name)
      signatures.add(reference.name)
      const sim = create(spot)
      let event: Landing | undefined
      for (let i = -168; i < 1800; i++) {
        sim.step(1 / 120, lesson.demo!(i / 120))
        const s = sim.state
        assert.ok(Number.isFinite(s.y + s.vy + s.roll + s.spinYaw + s.passYaw + s.boardRotation), label)
        assert.ok(Math.abs(Math.hypot(s.kx, s.ky, s.kz) - 1) < 1e-8, label)
        assert.ok(!s.grab || !(s.boardOff || s.oneFoot || s.deadman || s.passProgress), label)
        event = sim.events.find(isLanding)
        if (event) break
      }
      assert.ok(event && lesson.match(event), label + ' / ' + event?.reason)
      assert.equal(event.name, reference.name, label)
      assert.ok(event.points > 0 && event.type === 'land', label)
    }
  }
})

test('frontside and backside tap directions, held chains and persistent toeside stance on either tack', () => {
  for (const tack of [1, -1]) {
    const sim = create()
    const s = sim.state
    const turn = () => {
      for (let i = 0; i < 95; i++) sim.step(1 / hz, { tack: i === 0 })
    }
    if (tack < 0) turn()
    const fs = jump(sim, t => ({ spin: t < 0.12 ? 1 : 0 }))
    assert.equal(fs.frontSpins, 1)
    assert.equal(s.spinYaw, -tack * Math.PI)
    assert.equal(s.tack, tack)
    jump(sim, () => ({}))
    assert.equal(s.spinYaw, -tack * Math.PI)
    const bs = jump(sim, t => ({ spin: t < 0.8 ? -1 : 0 }))
    assert.equal(bs.backSpins, 2)
    assert.equal(s.spinYaw, tack * Math.PI)
    turn()
    assert.ok(!s.spinYaw)
    assert.equal(s.tack, -tack)
    const late = jump(sim, (_, r) => ({ spin: r.y < 1 && r.vy < 0 ? 1 : 0 }))
    assert.equal(late.type, 'crash')
    assert.equal(late.reason, 'Unfinished spin')
  }
})

test('holding a spin carries angular momentum through intermediate half turns', () => {
  const yaw = demonstrate(byId('fs720'), 'progreso').frames.map(f => f.state.spinYaw)
  for (const turn of [1, 2, 3]) {
    const i = yaw.findIndex(y => Math.abs(y + turn * Math.PI) < 1e-7)
    assert.ok(i > 0)
    assert.ok(yaw[i - 1] - yaw[i + 1] > 0.17)
  }
})

test('direction selects a grip on reach and a deliberate release allows a different grip', () => {
  for (const kind of grabKinds) {
    const lesson = byId(kind === 'tail' ? 'grab' : kind)
    const { frames, landing } = demonstrate(lesson, 'lagoon')
    assert.equal(landing.grabMask, grabBits[kind])
    assert.ok(frames.some(f => f.state.grabKind === kind && f.state.tweak === 1))
  }
  const held = jump(create(), t => ({ grab: t > 0.3 && t < 2, steer: t < 0.85 ? -1 : 1 }))
  assert.equal(held.grabMask, grabBits.nose)
  assert.equal(held.tweaked, true)
  const swapped = jump(create(), t => ({
    grab: (t > 0.3 && t < 0.8) || (t > 1.1 && t < 2), steer: t < 0.85 ? -1 : 1,
  }))
  assert.equal(swapped.grabMask, grabBits.nose | grabBits.indy)
  assert.ok(swapped.points > held.points)
})

test('loose board requires a catch, and holding an extended body position into touchdown wipes out', () => {
  const flip = (recover: boolean) => jump(create(), t => ({
    boardOff: t < 0.8 || (recover && t > 1.2 && t < 2.5), kite: t < 0.8 ? 1 : 0,
  }))
  const drop = flip(false)
  assert.equal(drop.reason, 'Missed the board catch')
  assert.equal(drop.points, 0)
  assert.equal(drop.boardFlips, 0)
  const caught = flip(true)
  assert.equal(caught.name, 'Board Flip')
  assert.equal(caught.type, 'land')
  for (const direction of [{ steer: -1 }, { kite: -1 }, { steer: -1, kite: 1 }]) {
    const crash = jump(create(), () => ({ boardOff: true, ...direction }))
    assert.equal(crash.type, 'crash')
    assert.equal(crash.points, 0)
  }
})

test('linked skills require the board or grip in the right phase of a loop or roll', () => {
  const separate = jump(create(), t => ({
    roll: t < 0.15 ? -1 : 0, boardOff: t > 1.6 && t < 3.6, kite: t > 1.6 && t < 3.6 ? 1 : 0,
  }))
  assert.equal(separate.boardFlips, 1)
  assert.equal(separate.backRolls, 1)
  assert.ok(!byId('back-flip').match(separate))
  const late = jump(create(), t => ({ loop: t < 0.12, boardOff: t > 2 && t < 3 }))
  assert.equal(late.megaloops, 1)
  assert.equal(late.boardRemoved, true)
  assert.ok(!byId('mega-board').match(late))
})

test('a contra reverses the initial arc and an S-loop reverses it during the power dive', () => {
  const path = (id: string) => demonstrate(byId(id), 'lagoon').frames.map(f => f.state)
    .filter(s => s.loopProgress > 0.04 && s.loopProgress < 0.94)
  const ordinary = path('mega')
  const contra = path('contra')
  assert.ok(ordinary[8].kx < 0 && contra[8].kx > 0)
  const sLoop = path('s-loop')
  const max = Math.max(...sLoop.map(s => s.kiteBank))
  assert.ok(max > 2 && sLoop[0].kiteBank < 1 && sLoop.at(-1)!.kiteBank < 1)
  assert.ok(Math.min(...sLoop.map(s => s.kiteAngle)) < 0)
  const early = jump(create(), t => ({ loop: t < 0.1 || (t > 0.28 && t < 0.4), steer: t > 0.28 && t < 0.4 ? -1 : 0 }))
  assert.equal(early.sLoops, 0)
  assert.equal(early.loops, 2)
})

test('Doobie holds two inversions during one dive, even on the smallest kite', () => {
  for (const spot of spotKeys) {
    const { frames, landing } = demonstrate(byId('doobie'), spot)
    assert.equal(landing.doobies, 1)
    assert.equal(landing.frontRolls, 2)
    for (const n of [1, 3]) {
      assert.ok(frames.some(({ state: s }) =>
        Math.abs(s.roll - n * Math.PI) < 0.18 && s.loopProgress > 0 && s.loopProgress < 0.93))
    }
    const single = jump(create(spot), t => ({ loop: t < 0.1, roll: t < 0.1 ? 1 : 0 }))
    assert.equal(single.doobies, 0)
    assert.equal(single.frontRolls, 1)
  }
})

test('transfer direction and inversion distinguish mobes and a buffered 180° extends the pass', () => {
  const run = (roll: number, passAt: number, side: number, spin = 0) => jump(create(), t => ({
    roll: t < 0.12 ? roll : 0,
    pass: t > passAt && t < passAt + 0.1,
    steer: t > passAt && t < passAt + 0.1 ? side : 0,
    spin: t > 0.8 && t < 0.93 ? spin : 0,
  }), true)
  assert.equal(run(1, 0.16, 1).name, 'Slim Chance')
  assert.equal(run(1, 0.42, 1).name, 'S-Mobe')
  assert.equal(run(1, 0.42, -1).name, 'Front Mobe')
  assert.equal(run(-1, 0.42, 1).name, 'Back Mobe')
  assert.equal(run(-1, 0.42, 0, -1).name, 'KGB 5')
  assert.equal(run(0, 0.42, 1, 1).name, 'Frontside 315')
  const { frames } = demonstrate(byId('slim'), 'progreso')
  assert.ok(frames.some(({ state: s }) => s.passProgress > 0.45 && s.passProgress < 0.55 && Math.cos(s.roll) < -0.97))
})
