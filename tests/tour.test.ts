import assert from 'node:assert/strict'
import test, { after, beforeEach } from 'node:test'
import type { HeatMode, RankedReplay, Result } from '../server/protocol'
import { gearKeys, spotKeys, tricks } from '../src/catalog'
import { Course } from '../src/cross'
import { centerAt, gates } from '../src/cross/layout'
import { isLanding } from '../src/film'
import { compact } from '../src/online/heat'
import { VerifiedRival, viewRecording } from '../src/online/ghost'
import { mergeRecords, Run } from '../src/online/run'
import { emptyRecords } from '../src/session'
import type { RideInput } from '../src/sim'
import { Circuit, goalText, Passport, series, type Stop } from '../src/tour/circuit'

const initialStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const stored = new Map<string, string>()
const modes: HeatMode[] = ['big', 'style', 'cross']

beforeEach(() => {
  stored.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, data: string) => stored.set(key, data),
    },
  })
})
after(() => {
  if (initialStorage) Object.defineProperty(globalThis, 'localStorage', initialStorage)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

type Driver = (run: Run) => RideInput

/** Short unhooked pops preserve course speed. Aim at the inside flag
 * using only the discrete steering, edge and unhook controls. */
function raceLine(event: Stop): Driver {
  let previous = -1
  let hold = 0
  let steer = 0
  const tight = event.level === 4
  return run => {
    const s = run.sim.state
    const n = run.course.passed
    const gate = gates[n]
    if (!gate || s.phase !== 'ride') return {}
    const dx = gate.x - s.x
    if (previous !== n || run.tick % (tight ? 3 : 6) === 0) {
      if (previous !== n) hold = 0
      previous = n
      const bends = (gates[n - 1]?.z ?? 0) + (gates[n + 1]?.z ?? 0) - 2 * gate.z
      const target = centerAt(gate, s.time + dx / s.vx) + Math.sign(bends) * (gate.width / 2 - (tight ? 2.5 : 3))
      const angle = Math.atan2(target - s.z - 0.23 * s.vz, Math.max(4, dx - 0.23 * s.vx))
      const trim = Math.max(-1, Math.min(1, angle / (angle > 0 ? 0.58 : 0.88)))
      steer = trim > 0.06 && s.steer < trim ? 1 : trim < -0.06 && s.steer > trim ? -1 : 0
    }
    if (gate.jump && dx < s.vx * 0.93 && hold === 0) hold = 19
    const edge = hold > 0
    if (edge && --hold === 0) hold = -1
    return { unhook: run.tick === 0, edge, steer: edge ? 0 : steer }
  }
}

function controller(event: Stop): Driver {
  if (event.mode === 'cross') return raceLine(event)
  const sequence = event.mode === 'style'
    ? [event.move, 'kgb', 'smobe', '313', 'sbend', 'double-pass']
    : [event.move, 'mega', 'doobie', 'board', 'boogie', 'fs360']
  const moves = sequence.map(id => tricks.find(t => t.id === id)!)
  return run => {
    const lesson = moves[Math.floor(run.tick / 600) % moves.length]
    const input = lesson.demo!((run.tick % 600 - 84) / 60)
    // Run has already unhooked the rider in a freestyle heat.
    delete input.unhook
    return compact(input)
  }
}

function checkRanking(circuit: Circuit) {
  const result = circuit.results
  assert.equal(result.length, circuit.players.length)
  assert.deepEqual(new Set(result.map(r => r.id)), new Set(circuit.players.map(p => p.id)))
  const higher = circuit.choice.mode !== 'cross'
  for (const row of result) {
    assert.equal(row.done, true)
    const better = result.filter(other => !other.dnf && other.score > 0 &&
      (higher ? 1 : -1) * (Math.round(100 * other.score) - Math.round(100 * row.score)) > 0)
    assert.equal(row.place, row.dnf || row.score === 0 ? 0 : better.length + 1)
  }
  const places = result.filter(r => r.place).map(r => r.place)
  assert.deepEqual(places, places.slice().sort((a, b) => a - b))
}

test('the 12 seeded tour stops cover every coast and discipline, with valid objectives', () => {
  assert.equal(series.length, 12)
  assert.equal(new Set(series.map(s => s.id)).size, 12)
  assert.equal(new Set(series.map(s => s.name)).size, 12)
  for (const spot of spotKeys) {
    for (const mode of modes) {
      const stops = series.filter(s => s.mode === mode && s.spot === spot)
      assert.equal(stops.length, 1)
      const event = stops[0]
      assert.equal(event.id, spot + '-' + mode)
      assert.ok(Number.isInteger(event.seed))
      if (mode === 'cross') {
        assert.equal(event.move, undefined)
        assert.ok(event.gates && event.gates > 0 && event.gates <= gates.length)
        assert.equal(goalText(event), 'Clear ' + event.gates + ' gates')
      } else {
        assert.equal(event.gates, undefined)
        const trick = tricks.find(t => t.id === event.move)
        assert.ok(trick)
        assert.equal(trick.group, mode === 'style' ? 'Freestyle' : 'Big air')
        assert.equal(goalText(event), 'Land a ' + trick.name)
      }
    }
  }
})

test('all 12 tournaments can be won with real player inputs, including every bonus, against the full CPU roster', () => {
  const passport = new Passport()
  const course = new Course()
  const log = emptyRecords()
  let unfinished = 0
  for (const [index, event] of series.entries()) {
    assert.equal(passport.next, index)
    const circuit = new Circuit(event, course, gearKeys[index % gearKeys.length])
    const { run, rivals, players } = circuit
    assert.equal(circuit.event, event)
    assert.equal(run.course, course)
    assert.equal(course.passed, 0)
    assert.equal(circuit.me, players[0].id)
    assert.equal(players.length, 4)
    assert.equal(rivals.length, 3)
    assert.equal(new Set(players.map(p => p.id)).size, 4)
    assert.equal(new Set(players.map(p => p.gear)).size, 4)
    assert.equal(new Set(players.map(p => p.name)).size, 4)
    assert.equal(new Set(circuit.poses().map(p => p.state.z)).size, 3)
    assert.ok(circuit.poses().every(p => p.id !== circuit.me && p.state !== run.sim.state))
    assert.equal(circuit.bonus, false)

    const drive = controller(event)
    const target = tricks.find(t => t.id === event.move)
    let earned = false
    for (let i = 0; i < 8400 && !run.done; i++) {
      circuit.step(drive(run))
      if (target) earned ||= run.sim.events.some(e => isLanding(e) && e.type === 'land' && target.match(e))
      else earned ||= course.cleared >= event.gates!
      assert.equal(circuit.bonus, earned, event.id + ' / objective at tick ' + run.tick)
    }
    assert.ok(run.done && !run.dnf && earned, event.name)
    assert.equal(circuit.elapsed, run.tick)
    assert.ok(circuit.ending > 0)
    if (event.mode === 'cross') {
      assert.equal(course.cleared, course.count)
      assert.equal(course.penalty, 0)
    } else {
      assert.equal(run.session.counting.length, 3)
      assert.ok(run.camera?.best && run.session.best)
      assert.equal(run.camera.best.landing, run.session.best)
      if (event.mode === 'style') assert.equal(new Set(run.session.counting.map(t => t.name)).size, 3)
    }
    unfinished += rivals.filter(r => !r.run.done).length
    const tick = run.tick
    const mine = circuit.finish()
    checkRanking(circuit)
    assert.ok(rivals.every(ai => ai.run.done && !ai.run.dnf && ai.run.session.score > 0))
    assert.equal(mine.place, 1, event.name)
    assert.equal(mine.id, circuit.me)
    assert.equal(mine.score, run.session.score)
    assert.deepEqual(circuit.finish(), mine)
    assert.equal(run.tick, tick)
    mergeRecords(log, run)
    assert.ok(log.sessions[event.mode] > 0)
    passport.update(event, mine, circuit.bonus)
    assert.equal(passport.wins, index + 1)
    assert.equal(passport.seals, index + 1)
    assert.equal(passport.points, 12 * (index + 1))
    const reloaded = new Passport()
    assert.deepEqual(reloaded.history, passport.history)
    assert.equal(reloaded.next, index === series.length - 1 ? -1 : index + 1)
  }
  assert.ok(unfinished > 0, 'No race exercised the finish fast-forward')
  assert.equal(passport.points, 144)
  assert.equal(passport.next, -1)
  assert.ok(log.landed > 10 && log.learned.length > 8)
  assert.equal(stored.size, 1, 'Tour simulations must not save independent rider stats')
})

test('a failed target cannot award its move seal, and a DNF cannot earn a place or passport entry', () => {
  const event = series.find(s => s.move === 'mega')!
  const heat = new Circuit(event, new Course(), 'Mint')
  let crashed = false
  for (let i = 0; i < 600 && !crashed; i++) {
    heat.step({ edge: i < 50, loop: i === 63, boardOff: i >= 85 })
    const e = heat.run.sim.events.find(isLanding)
    if (e) {
      assert.equal(e.type, 'crash')
      assert.equal(e.megaloops, 1)
      crashed = true
    }
  }
  assert.ok(crashed && !heat.bonus)
  const race = new Circuit(series.find(s => s.mode === 'cross')!, new Course(), 'Cobalt')
  for (let i = 0; i < 8400 && !race.run.done; i++) race.step({ tack: i === 0 })
  const mine = race.finish()
  checkRanking(race)
  assert.ok(mine.dnf && !mine.place && !race.bonus)
  assert.equal(race.results.at(-1)?.id, race.me)
  const passport = new Passport()
  passport.update(race.event!, mine, true)
  assert.equal(passport.history.size, 0)
  assert.equal(stored.size, 0)
})

/** The public tape contains just compact control runs and a rounded result. */
function record(event: Stop, drive = controller(event)) {
  const run = new Run(event)
  const runs: RankedReplay['runs'] = []
  let previous = ''
  while (!run.done && run.tick < 8400) {
    const sample = compact(drive(run))
    const key = JSON.stringify(sample)
    if (key === previous) runs.at(-1)![0]++
    else runs.push([1, sample])
    previous = key
    run.advance(sample)
  }
  assert.ok(run.done && !run.dnf)
  const tape: RankedReplay = {
    type: 'replay', replayId: 'offline-fixture', name: 'Marina', gear: 'Orchid',
    mode: event.mode, spot: event.spot, tick: run.tick, runs,
    score: Math.round(run.session.score * 100) / 100,
  }
  return { tape, run }
}

test('replaying or racing a recorded heat reproduces the moves, gates and rounded standings in every discipline', () => {
  for (const mode of modes) {
    const event = series.find(s => s.mode === mode && s.spot === 'cape')!
    const { run: source, tape } = record(event)
    const untouched = structuredClone(tape)
    const { frames, chapters } = viewRecording(tape)
    assert.equal(frames.length, tape.tick + 1)
    assert.equal(frames[0].state.unhooked, mode === 'style')
    assert.equal(frames[0].state.phase, 'ride')
    assert.notEqual(frames[0].state, frames[1].state)
    assert.equal(chapters[0], 0)
    assert.ok(chapters.length > 2)
    assert.ok(chapters.every((at, i) => at < frames.length && (!i || at - chapters[i - 1] > 50)))
    assert.deepEqual(frames.at(-1)?.state, source.sim.state)
    const landings = frames.flatMap(f => f.events.filter(isLanding))
    assert.equal(landings.filter(l => l.type === 'land').length, source.session.landed)
    assert.equal(landings.filter(l => l.type === 'crash').length, source.session.crashes)
    if (source.session.best) assert.ok(landings.some(l => l.points === source.session.best!.points))

    const ghost = new VerifiedRival(tape)
    const duel = new Circuit(tape, new Course(), 'Glacier', ghost)
    assert.equal(duel.event, undefined)
    assert.equal(duel.rivals.length, 1)
    assert.equal(ghost.player.gear, tape.gear)
    assert.equal(ghost.player.name, tape.name)
    assert.notEqual(ghost.player.id, duel.me)
    for (const [count, sample] of tape.runs) {
      for (let i = 0; i < count; i++) duel.step(sample)
      const frame = frames[ghost.run.tick]
      assert.deepEqual(ghost.run.sim.state, frame.state)
      assert.deepEqual(ghost.run.sim.events, frame.events)
    }
    assert.equal(duel.bonus, false)
    const mine = duel.finish()
    checkRanking(duel)
    assert.deepEqual(duel.results.map(r => r.place), [1, 1])
    assert.ok(Math.abs(mine.score - tape.score) <= 0.005001)
    assert.deepEqual(ghost.run.snapshot('source'), source.snapshot('source'))
    assert.equal(ghost.run.tick, source.tick)
    ghost.step()
    assert.equal(ghost.run.tick, tape.tick)
    assert.deepEqual(tape, untouched)
  }
  assert.equal(stored.size, 0)
})

test('a raw first finish can lose to a slower ghost after missed gates are charged', () => {
  const event = series.find(s => s.spot === 'cape' && s.mode === 'cross')!
  const { tape, run } = record(event)
  const ghost = new VerifiedRival(tape)
  const duel = new Circuit(tape, new Course(), 'Glacier', ghost)
  while (!duel.run.done) duel.step({})
  assert.ok(duel.run.session.elapsed < run.session.elapsed && !ghost.run.done)
  const mine = duel.finish()
  assert.equal(mine.passed, gates.length)
  assert.equal(mine.penalty, 5 * (gates.length - duel.run.course.cleared))
  assert.equal(mine.score, duel.run.session.elapsed + mine.penalty)
  assert.equal(mine.place, 2)
  assert.equal(duel.results[0].id, ghost.player.id)
  assert.equal(duel.results[0].score, run.session.score)
  checkRanking(duel)

  const straight = record(event, () => ({}))
  assert.equal(straight.run.session.score, mine.score)
  const penalized = new VerifiedRival(straight.tape)
  while (!penalized.run.done) penalized.step()
  assert.deepEqual(penalized.run.snapshot(duel.me), duel.run.snapshot(duel.me))
})

test('a powered jump started before the horn can land after it and retain full replay credit', () => {
  const stop = series.find(s => s.spot === 'cape' && s.mode === 'big')!
  const { run, tape } = record(stop, r => ({ edge: r.tick >= 7148 && r.tick < 7198, loop: r.tick === 7210 }))
  assert.ok(tape.tick > 7200 && tape.tick < 8400)
  assert.equal(run.session.landed, 1)
  assert.ok(run.session.score > 0)
  const { frames } = viewRecording(tape)
  assert.equal(frames[7200].state.phase, 'air')
  assert.equal(frames.at(-1)!.events.find(isLanding)?.points, tape.score)
  const ghost = new VerifiedRival(tape)
  for (let i = 0; i < tape.tick; i++) ghost.step()
  assert.deepEqual(ghost.run.snapshot('overtime'), run.snapshot('overtime'))
})

test('viewing and racing reject changed scores, impossible controls and inconsistent frame counts', () => {
  const { tape } = record(series[0])
  const first = tape.runs[0]
  const badSample = (input: RideInput): RankedReplay['runs'] => [[first[0], input], ...tape.runs.slice(1)]
  const patches: Partial<RankedReplay>[] = [
    { score: tape.score + 0.01 }, { score: NaN }, { score: Infinity }, { score: -1 },
    { tick: tape.tick + 1 }, { tick: tape.tick - 1 }, { tick: 8401 }, { tick: 0 },
    { runs: [] }, { runs: tape.runs.slice(0, -1) },
    { tick: tape.tick + 1, runs: [...tape.runs, [1, {}]] },
    { runs: [[first[0] - 0.5, first[1]], ...tape.runs.slice(1)] },
    { runs: [[0, {}], ...tape.runs] },
    { runs: badSample({ steer: 2 }) }, { runs: badSample({ kite: NaN }) },
    { runs: badSample({ spin: 0.5 }) }, { runs: badSample({ roll: -2 }) },
    { runs: badSample({ edge: 1 } as unknown as RideInput) },
    { runs: badSample({ boost: true } as RideInput) },
    { runs: badSample([] as unknown as RideInput) }, { runs: badSample(5 as unknown as RideInput) },
    { runs: badSample(null as unknown as RideInput) },
    { mode: 'free' as HeatMode }, { gear: 'unknown' as RankedReplay['gear'] },
    { spot: 'unknown' as RankedReplay['spot'] },
  ]
  for (const patch of patches) {
    const invalid = { ...tape, ...patch }
    assert.throws(() => viewRecording(invalid), /Invalid|changed/)
    assert.throws(() => new VerifiedRival(invalid), /Invalid|changed/)
  }
  assert.equal(stored.size, 0)
})

test('passport keeps best placing, best time or points and the seal independently across retries', () => {
  const p = new Passport()
  const [trick, , race] = series
  const result = (score: number, place: number): Result => ({
    ...new Run(trick).snapshot('local'), score, place, done: true,
  })
  assert.equal(p.next, 0)
  for (const invalid of [result(0, 1), result(-10, 1), result(34, 0), result(78, 5),
    result(NaN, 1), result(Infinity, 1), { ...result(42, 1), dnf: true }]) p.update(trick, invalid, true)
  assert.equal(p.history.size, 0)
  p.update(trick, result(2600, 3), false)
  assert.equal(p.points, 4)
  assert.equal(p.next, 1)
  p.update(trick, result(2450, 2), true)
  assert.equal(p.points, 8)
  p.update(trick, result(4100, 4), false)
  assert.deepEqual(p.history.get(trick.id), { score: 4100, place: 2, bonus: true })
  p.update(race, result(88, 4), true)
  p.update(race, result(93, 1), false)
  p.update(race, result(73.21, 2), false)
  assert.deepEqual(p.history.get(race.id), { score: 73.21, place: 1, bonus: true })
  assert.equal(p.points, 20)
  assert.equal(p.wins, 1)
  assert.equal(p.seals, 2)
  assert.equal(p.next, 1)
  assert.deepEqual(new Passport().history, p.history)

  const key = [...stored.keys()][0]
  stored.set(key, JSON.stringify({
    alien: { place: 1, score: 9000, bonus: true },
    [trick.id]: { place: 0, score: 80, bonus: true },
    [series[1].id]: { place: 1, score: -5, bonus: true },
    [race.id]: p.history.get(race.id),
  }))
  assert.deepEqual([...new Passport().history.keys()], [race.id])
  stored.set(key, '{invalid')
  assert.equal(new Passport().points, 0)
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('Private browser') },
  })
  const offline = new Passport()
  offline.update(trick, result(3456, 1), true)
  assert.equal(offline.points, 12)
  assert.equal(new Passport().points, 0)
})
