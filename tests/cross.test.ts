import assert from 'node:assert/strict'
import test from 'node:test'
import { modes, spots } from '../src/catalog'
import { Course } from '../src/cross'
import { centerAt, gates } from '../src/cross/layout'
import { Simulation } from '../src/sim'
import type { RideInput } from '../src/sim'

test('Kitecross can be cleared on each coast using the steering and jump cues', () => {
  for (const spot of Object.values(spots)) {
    for (const riding of ['assisted', 'manual', 'unhooked']) {
      const course = new Course()
      const unhooked = riding === 'unhooked'
      const sim = new Simulation({ ...spot, kiteSize: unhooked ? 7 : spot.size, assist: riding !== 'manual' })
      const s = sim.state
      // React 200–250 ms after each prompt, without kite steering or analog controls.
      const queue: RideInput[] = Array(unhooked ? 15 : 12).fill({})
      const jumps: number[] = []
      const message = spot.name + ' ' + riding
      let landings = 0
      while (!course.finished && s.time < modes.cross.seconds) {
        const cue = course.cue(s)
        queue.push({
          steer: cue.includes('Left') ? -1 : cue.includes('Right') ? 1 : 0,
          edge: cue.includes('Hold edge'),
        })
        sim.step(1 / 60, { ...queue.shift(), unhook: unhooked && !s.time })
        for (const event of sim.events) {
          assert.notEqual(event.type, 'crash', message)
          if (event.type === 'land') {
            assert.notEqual(event.quality, 'sketchy', message)
            landings++
          }
        }
        const passed = course.passed
        course.step(s)
        if (course.passed !== passed && course.feedback === 'Jump clear') jumps.push(course.passed)
      }
      assert.equal(landings, 3, message)
      assert.equal(course.cleared, 12, message)
      assert.deepEqual(jumps, [4, 7, 10], message)
      assert.equal(course.penalty, 0, message)
      assert.equal(course.cue(s), 'Finish', message)
      assert.ok(s.time < modes.cross.seconds, message)
    }
  }
})

test('a forward crossing counts once, including lateral and height interpolation', () => {
  const course = new Course()
  const s = new Simulation({ ...spots.cape, kiteSize: 8, assist: true }).state
  const [first, second, third, jump] = gates
  course.step({ ...s, x: first.x - 1, z: -12 })
  course.step({ ...s, x: first.x + 1, z: 12 })
  assert.equal(course.cleared, 1)
  assert.equal(course.passed, 1)
  assert.equal(course.cue({ ...s, vx: -10, tack: -1 }), 'Turn around')
  course.step({ ...s, x: 0, vx: -10, tack: -1 })
  course.step({ ...s, x: first.x })
  assert.equal(course.passed, 1)
  course.step({ ...s, x: second.x, z: second.z })
  course.step({ ...s, x: third.x, z: third.z })
  course.step({ ...s, x: jump.x - 1, z: jump.z, y: 1.4 })
  course.step({ ...s, x: jump.x + 1, z: jump.z, y: 0.7 })
  assert.equal(course.cleared, 4)
  assert.equal(course.feedback, 'Jump clear')
})

test('outside, wipeout and clipped tube penalties accumulate, then reset for a fresh race', () => {
  const course = new Course()
  const s = new Simulation({ ...spots.lagoon, kiteSize: 10, assist: true }).state
  const start = course.cue(s)
  for (const [index, gate] of gates.entries()) {
    const time = gate.x / 11
    const z = centerAt(gate, time) + (index === 1 ? gate.width : 0)
    course.step({ ...s, time, z, x: gate.x, phase: index === 2 ? 'crash' : 'ride' })
    if (index === 1) assert.match(course.feedback, /Outside flags/)
    if (index === 2) assert.match(course.feedback, /Wipeout/)
    if (gate.jump) assert.match(course.feedback, /Clipped the tube/)
  }
  assert.equal(course.finished, true)
  assert.equal(course.cleared, 7)
  assert.equal(course.penalty, 25)
  course.reset()
  assert.equal(course.cue(s), start)
  assert.equal(course.finished, false)
  assert.equal(course.passed, 0)
  assert.equal(course.cleared, 0)
  assert.equal(course.feedback, '')
  assert.equal(course.penalty, 0)
})
