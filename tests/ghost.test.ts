import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { Scene } from 'three'
import { spots, type Spot } from '../src/catalog'
import { Course } from '../src/cross'
import { PaceGhost } from '../src/cross/ghost'
import { gates } from '../src/cross/layout'
import { Simulation, type RideInput, type RideState } from '../src/sim'

function storage(t: TestContext, blocked = false) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const files = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem(key: string) {
        if (blocked) throw new Error('Storage unavailable')
        return files.get(key) ?? null
      },
      setItem(key: string, value: string) {
        if (blocked) throw new Error('Full')
        files.set(key, value)
      },
    },
  })
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  return files
}

function race(ghost: PaceGhost, spot: Spot, size: number, observe?: (s: RideState) => void) {
  const course = new Course()
  const sim = new Simulation({ ...spots[spot], kiteSize: size, assist: true })
  const s = sim.state
  const queue: RideInput[] = Array(10).fill({})
  ghost.reset(spot)
  sim.step(1 / 60, {})
  let time = 0
  while (time < 120 && !course.finished) {
    const cue = course.cue(s)
    queue.push({ steer: cue.includes('Left') ? -1 : cue.includes('Right') ? 1 : 0, edge: cue.includes('Hold') })
    sim.step(1 / 60, queue.shift()!)
    time += 1 / 60
    course.step(s)
    ghost.step(s, course.penalty)
    observe?.(s)
  }
  assert.equal(course.cleared, 12)
  // The finish camera continues to move, but the recording is closed.
  ghost.step({ ...s, x: s.x + 12, time: s.time + 1 }, 0)
  ghost.finish(time)
  return time
}

test('only a faster complete race replaces the local best for its spot', t => {
  const files = storage(t)
  const ghost = new PaceGhost()
  const first = race(ghost, 'lagoon', 10)
  assert.equal(ghost.delta, undefined)
  assert.equal(ghost.bestTime, first)
  assert.ok([...files.values()][0].length < 75_000)
  const reloaded = new PaceGhost()
  race(reloaded, 'lagoon', 10, () => assert.equal(reloaded.delta, 0))
  const slower = race(reloaded, 'lagoon', 7)
  assert.ok(slower > first)
  assert.equal(reloaded.bestTime, first)
  assert.ok(Math.abs(reloaded.delta! - (slower - first)) < 0.001)
  const faster = race(reloaded, 'lagoon', 12)
  assert.ok(faster < first)
  assert.ok(reloaded.delta! < 0)
  assert.equal(reloaded.bestTime, faster)
  reloaded.reset('cape')
  assert.equal(reloaded.bestTime, 0)
  race(reloaded, 'cape', 8)
  reloaded.reset('lagoon')
  reloaded.finish(1)
  assert.equal(reloaded.bestTime, faster)
  assert.equal(files.size, 2)
})

test('splits reflect each gate penalty at the line, without moving the other rider', t => {
  storage(t)
  const ghost = new PaceGhost()
  const s = new Simulation({ ...spots.cape, kiteSize: 8, assist: true }).state
  const state = (i: number) => ({ ...s, time: i / 60, x: i / 6 })
  ghost.reset('cape')
  const count = gates[gates.length - 1].x * 6
  for (let i = 1; i <= count; i++) ghost.step(state(i), i >= gates[0].x * 6 ? 5 : 0)
  ghost.finish(count / 60 + 5)
  ghost.reset('cape')
  for (let i = 1; i <= gates[1].x * 6; i++) {
    const now = state(i)
    ghost.step(now, now.x >= gates[1].x ? 5 : 0)
    const expected = now.x >= gates[0].x && now.x < gates[1].x ? -5 : 0
    assert.ok(Math.abs(ghost.delta! - expected) < 0.005)
  }
})

test('storage denial preserves a session best, tracks the surface and fades on overlap', t => {
  storage(t, true)
  const ghost = new PaceGhost()
  const scene = new Scene()
  const ocean = { height: () => 0.25 }
  ghost.attach(scene, ocean)
  ghost.attach(scene, ocean)
  assert.equal(scene.children.length, 1)
  const group = scene.children[0]
  const figure = group.getObjectByName('Pace rider')!
  const first = race(ghost, 'sunset', 9)
  let ground = false
  let air = false
  race(ghost, 'sunset', 9, s => {
    if ((ground || s.y > 0) && (air || s.y < 6)) return
    ghost.draw(s, true)
    assert.equal(group.visible, false)
    ghost.draw({ ...s, z: s.z - 5 }, true)
    assert.equal(group.visible, true)
    const base = s.y > 0 ? s.y : 0.25
    assert.ok(Math.abs(figure.position.y - base - 0.83) < 0.03)
    ghost.draw(s, false)
    assert.equal(group.visible, false)
    if (s.y > 0) air = true
    else ground = true
  })
  assert.ok(ground && air)
  assert.equal(ghost.bestTime, first)
})

test('damaged or implausible offline paths are ignored', t => {
  const files = storage(t)
  race(new PaceGhost(), 'sunset', 9)
  const [[key, json]] = files
  const valid = JSON.parse(json)
  const samples = [...valid.data]
  samples[10] = -1
  for (const bad of [
    '{', 'null', ' '.repeat(200_000), JSON.stringify({ ...valid, score: -1 }),
    JSON.stringify({ ...valid, data: samples }), JSON.stringify({ ...valid, penalties: [] }),
    JSON.stringify({ ...valid, data: valid.data.slice(0, -10) }),
  ]) {
    files.set(key, bad)
    const ghost = new PaceGhost()
    ghost.reset('sunset')
    assert.equal(ghost.bestTime, 0)
    assert.equal(ghost.delta, undefined)
  }
})
