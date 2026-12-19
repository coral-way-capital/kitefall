import assert from 'node:assert/strict'
import test from 'node:test'
import { gearKeys, spotKeys } from '../src/catalog'
import { Run } from '../src/online/run'
import { Rival } from '../src/tour/opponents'

const modes = ['big', 'style', 'cross'] as const
const levels = [1, 2, 3, 4] as const
const slots = [0, 1, 2]
const seeds = [358, 699, 1040]

function finish(ai: Rival) {
  for (let i = 0; i < 9000 && !ai.run.done; i++) ai.step()
  assert.ok(ai.run.done)
  assert.ok(!ai.run.dnf)
  return ai.run.snapshot(ai.player.id)
}

test('seeded competitors have distinct names, kit and opening tracks, reproducible to the last frame', () => {
  for (const mode of modes) {
    const choice = { mode, spot: 'progreso' } as const
    const fleet = slots.map(slot => new Rival(choice, 3, slot, 2026))
    assert.equal(new Set(fleet.map(a => a.player.name)).size, 3)
    assert.equal(new Set(fleet.map(a => a.player.gear)).size, 3)
    assert.equal(new Set(fleet.map(a => a.player.id)).size, 3)
    assert.ok(fleet.every(a => a.player.connected && a.player.ready && gearKeys.includes(a.player.gear)))
    for (let i = 0; i < 90; i++) for (const ai of fleet) ai.step()
    assert.equal(new Set(fleet.map(a => a.run.sim.state.z)).size, 3)
    const end = finish(fleet[0])
    const same = new Rival(choice, 3, 0, 2026)
    assert.deepEqual(end, finish(same))
    const different = new Rival(choice, 3, 0, 73)
    assert.notDeepEqual(end.state, finish(different).state)
    const tick = fleet[0].run.tick
    fleet[0].step()
    assert.equal(fleet[0].run.tick, tick)
  }
})

test('an independent player run can reproduce the rival using only its controller inputs', () => {
  for (const mode of modes) {
    const choice = { mode, spot: 'cape' } as const
    const ai = new Rival(choice, 4, 1, 999)
    const player = new Run(choice)
    const advance = ai.run.advance.bind(ai.run)
    let calls = 0
    let transitions = 0
    ai.run.advance = input => {
      calls++
      for (const x of [input.kite, input.steer, input.roll, input.spin]) {
        assert.ok(x === undefined || (x >= -1 && x <= 1))
      }
      if (input.tack) transitions++
      player.advance({ ...input })
      advance(input)
    }
    const result = finish(ai)
    assert.equal(calls, ai.run.tick)
    assert.deepEqual(player.snapshot(ai.player.id), result)
    if (mode !== 'cross') {
      assert.ok(transitions > 0)
      assert.ok(player.session.counting.every(e => e.unhooked === (mode === 'style')))
    }
  }
})

test('across locations and seeds, higher divisions score more, race faster and make fewer mistakes', () => {
  for (const mode of modes) {
    const scores: number[] = []
    const errors: number[] = []
    const moves = new Set<string>()
    for (const level of levels) {
      let points = 0
      let faults = 0
      let count = 0
      for (const spot of spotKeys) {
        for (const seed of seeds) {
          for (const i of slots) {
            const ai = new Rival({ mode, spot }, level, i, seed)
            const frame = finish(ai)
            assert.ok(frame.score > 0 && Number.isFinite(frame.score))
            if (mode === 'cross') {
              assert.equal(frame.passed, 12)
              assert.equal(frame.score, ai.run.session.elapsed + frame.penalty)
              assert.equal(frame.penalty % 5, 0)
            } else {
              assert.ok(frame.landed >= 1)
              moves.add(frame.best)
            }
            points += frame.score
            faults += mode === 'cross' ? frame.penalty / 5 : frame.crashes
            count++
          }
        }
      }
      scores.push(points / count)
      errors.push(faults / count)
    }
    for (let i = 1; i < levels.length; i++) {
      const improvement = (scores[i] - scores[i - 1]) * (mode === 'cross' ? -1 : 1)
      assert.ok(improvement > (mode === 'cross' ? 1 : 500), mode + ' / ' + scores)
    }
    assert.ok(errors[0] > 0 && errors[0] > errors[3], mode + ' / ' + errors)
    if (mode === 'cross') {
      assert.ok(scores[0] > 75 && scores[0] < 105)
      assert.ok(scores[3] > 55 && scores[3] < 74)
    } else {
      assert.ok(scores[0] > 1500 && scores[0] < 4000)
      assert.ok(scores[3] > 7500 && scores[3] < 14500)
      assert.ok(moves.size > 12)
    }
  }
})
