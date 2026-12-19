import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { spots, tricks } from '../src/catalog'
import { demonstrate, step } from '../src/film'
import { Rider } from '../src/rider'
import { depowerLength, loopLength } from '../src/rider/equipment'
import { lengths } from '../src/rider/limb'
import { Simulation, type RideState } from '../src/sim'

const lesson = (id: string) => demonstrate(tricks.find(t => t.id === id)!, 'lagoon')
const simulation = () => new Simulation({ wind: 26, gust: 0, kiteSize: 9, assist: true })
const bones = () => Array.from({ length: 19 }, () => new THREE.Matrix4())
const at = (matrix: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(matrix)
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)

function mirror(s: RideState): RideState {
  return { ...s, tack: -1, x: -s.x, vx: -s.vx, kx: -s.kx, heading: Math.PI - s.heading,
    passYaw: -s.passYaw, spinYaw: -s.spinYaw, steer: -s.steer }
}

// Measure the palms against the actual shaft, independently of the IK targets.
function contact(pose: THREE.Matrix4[], sign: number) {
  const hand = at(pose[sign > 0 ? 11 : 5]).applyMatrix4(pose[3].clone().invert())
  return Math.hypot(Math.max(0, Math.abs(hand.x) - .269), hand.y, hand.z)
}

function leashCenter(cable: THREE.Mesh, ring: number) {
  const vertices = cable.geometry.attributes.position
  const point = new THREE.Vector3()
  for (let i = 0; i < 6; i++) point.add(new THREE.Vector3().fromBufferAttribute(vertices, ring * 6 + i))
  return point.divideScalar(6).applyMatrix4(cable.matrixWorld)
}

test('sheeting slides the bar on the center line without stretching the loop or release', () => {
  const rig = new Rider(null)
  const pose = bones()
  const s = simulation().state
  const axis = new THREE.Vector3(s.kx, s.ky, s.kz)
  let previous = Infinity
  for (const sheet of [0, .56, 1]) {
    rig.update({ ...s, sheet }, .11)
    rig.writeMatrices(pose)
    const ray = rig.barCenter.clone().sub(rig.harness)
    assert.ok(ray.length() < previous - .025)
    previous = ray.length()
    near(ray.normalize().dot(axis), 1)
    near(rig.harness.distanceTo(at(pose[4])), 0)
    near(rig.harness.distanceTo(rig.depower), loopLength + depowerLength)
    near(at(pose[17]).distanceTo(rig.harness), loopLength)
    for (const hand of [-1, 1]) near(contact(pose, hand), 0)
  }
})

test('hook out and hook in follow the same physical loop path on the compact and full rigs', () => {
  const sim = simulation()
  const scene = new THREE.Scene()
  const full = new Rider(scene)
  const compact = new Rider(null)
  const a = bones(), b = bones()
  const cable = scene.getObjectByName('Safety leash') as THREE.Mesh
  const vertices = cable.geometry.attributes.position
  let moving = 0
  for (let n = 0; n < 90; n++) {
    sim.step(step, { unhook: n === 3 || n === 52 })
    const s = sim.state
    full.update(s, -.18)
    compact.update(s, -.18)
    full.writeMatrices(a)
    compact.writeMatrices(b)
    for (let i = 0; i < a.length; i++) assert.ok(a[i].equals(b[i]))
    near(full.depower.distanceTo(compact.depower), 0)
    near(full.barCenter.distanceTo(at(a[3])), 0)
    near(at(a[4]).distanceTo(at(a[17])), loopLength)
    const gap = at(a[4]).distanceTo(full.harness)
    if (s.hookBlend === 0) near(gap, 0)
    else if (s.hookBlend === 1) {
      near(at(a[4]).distanceTo(full.barCenter), loopLength)
      if (s.barReach > .65) assert.ok(gap > .3)
    } else moving++
    // Last section of the leash closes on the metal safety eye.
    const tip = leashCenter(cable, vertices.count / 6 - 1)
    near(tip.distanceTo(new THREE.Vector3(-.037, .111, .004).applyMatrix4(a[4])), 0)
  }
  assert.ok(moving > 15)
  near(sim.state.hookBlend, 0)
})

test('manual hook release stays seated under load until the rider bears away', () => {
  const sim = new Simulation({ wind: 26, gust: 0, kiteSize: 9, assist: false })
  const pose = bones()
  const rider = new Rider(null)
  for (let n = 0; n < 36; n++) sim.step(step, { edge: true })
  for (let n = 0; n < 24; n++) {
    sim.step(step, { unhook: n === 0 })
    assert.ok(sim.state.unhooked && sim.state.hookBlocked)
    rider.update(sim.state, 0)
    rider.writeMatrices(pose)
    near(at(pose[4]).distanceTo(rider.harness), 0)
  }
  for (let n = 0; n < 42; n++) sim.step(step, { steer: -1 })
  rider.update(sim.state, 0)
  rider.writeMatrices(pose)
  assert.ok(!sim.state.hookBlocked)
  assert.ok(at(pose[4]).distanceTo(rider.harness) > .22)
})

test('under sustained pull both arms stretch, then flex when the rider bears away', () => {
  const sim = new Simulation({ wind: 36, gust: 0, kiteSize: 12, assist: false })
  const pose = bones()
  const rider = new Rider(null)
  for (let n = 0; n < 900; n++) sim.step(step, { unhook: true })
  for (const released of [false, true]) {
    if (released) for (let n = 0; n < 55; n++) sim.step(step, { steer: -1 })
    rider.update(sim.state, 0)
    rider.writeMatrices(pose)
    for (const hand of [5, 11]) {
      const reach = at(pose[hand]).distanceTo(at(pose[hand + 2]))
      assert.ok(released ? reach < .60 : reach > .64 && reach < .659)
    }
    for (const side of [-1, 1]) near(contact(pose, side), 0)
  }
})

test('the rider releases, catches with both hands behind the harness, then changes hands on both tacks', () => {
  const pose = bones()
  for (const id of ['blind', '313', 'kgb', 'smobe', 'slim', 'double-pass', '313-double']) {
    const clip = lesson(id)
    for (const reversed of [false, true]) {
      const rig = new Rider(null)
      let first = 0, together = 0, second = 0
      for (const { state } of clip.frames) {
        const s = reversed ? mirror(state) : state
        rig.update(s, 0)
        rig.writeMatrices(pose)
        const leading = s.tack * s.passSide
        const giver = contact(pose, leading)
        const catcher = contact(pose, -leading)
        near(Math.min(giver, catcher), 0)
        for (const hand of [5, 11]) {
          const reach = at(pose[hand]).distanceTo(at(pose[hand + 2]))
          assert.ok(reach < .659, id)
        }
        const p = s.passProgress
        if (p > .36 && p < .64) {
          // A flat bar can put both forearms through each other, even
          // when the palm targets and both arm lengths are correct.
          const [left, right] = [5, 11].map(i => new THREE.Line3(at(pose[i]),
            new THREE.Vector3(0, lengths.arm[0], 0).applyMatrix4(pose[i + 2])))
          const point = new THREE.Vector3(), nearest = new THREE.Vector3()
          for (let n = 0; n <= 12; n++) {
            left.at(n / 12, point)
            assert.ok(right.closestPointToPoint(point, true, nearest).distanceTo(point) > .072, id)
          }
        }
        if (p > .21 && p < .31) {
          near(giver, 0)
          assert.ok(catcher > .38, id)
          first++
        } else if (Math.abs(p - .5) <= .021) {
          assert.ok(giver < .001 && catcher < .001)
          const behind = rig.barCenter.clone().applyMatrix4(pose[0].clone().invert())
          assert.ok(behind.z > .21 && behind.y < .18, id)
          together++
        } else if (p > .69 && p < .79) {
          near(catcher, 0)
          assert.ok(giver > .38, id)
          second++
        }
      }
      assert.ok(Math.min(first, together, second) >= clip.landing.passes && together > 0, id)
    }
  }
})

test('the safety leash bends around the tucked knees in powered and inverted transfers', () => {
  const scene = new THREE.Scene()
  const rider = new Rider(scene)
  const cable = scene.getObjectByName('Safety leash') as THREE.Mesh
  const count = cable.geometry.attributes.position.count / 6
  const pose = bones()
  const nearest = new THREE.Vector3()
  for (const id of ['smobe-double', 'powered-back', 'kgb-double']) {
    const clip = demonstrate(tricks.find(t => t.id === id)!, 'cape')
    for (const { state } of clip.frames) {
      if (state.phase !== 'air') continue
      rider.update(mirror(state), 0)
      rider.writeMatrices(pose)
      const thighs = [9, 15].map(i => new THREE.Line3(at(pose[i]),
        new THREE.Vector3(0, lengths.leg[0], 0).applyMatrix4(pose[i])))
      let previous = leashCenter(cable, 0)
      for (let i = 1; i < count - 1; i++) {
        const point = leashCenter(cable, i)
        assert.ok(previous.distanceTo(point) < .125, id)
        for (const thigh of thighs) {
          assert.ok(thigh.closestPointToPoint(point, true, nearest).distanceTo(point) > .079, id)
        }
        previous = point
      }
    }
  }
})

function poweredPop(assist: boolean) {
  const { wind, gust, size } = spots.lagoon
  const sim = new Simulation({ spot: 'lagoon', wind, gust, kiteSize: size, assist })
  for (let i = -82; i < 0; i++) sim.step(step, { unhook: i === -82, edge: i >= -34 })
  return sim
}

test('a ripped handle runs up the leader, loads the leash and comes back to both palms', () => {
  const scene = new THREE.Scene()
  const rider = new Rider(scene)
  const racer = new Rider(null)
  const cable = scene.getObjectByName('Safety leash') as THREE.Mesh
  const hands = scene.getObjectsByProperty('name', 'Rider / glove-free grip') as THREE.Mesh[]
  assert.equal(hands.length, 2)
  const a = bones(), b = bones()
  for (const reverse of [false, true]) {
    const sim = poweredPop(true)
    let last: THREE.Vector3 | undefined
    let flew = false, crashed = false, retrieved = false
    for (let i = 0; i < 215; i++) {
      sim.step(step, { pass: !i, kite: i >= 10 ? 1 : 0 })
      const s = reverse ? mirror(sim.state) : sim.state
      rider.update(s, .17)
      racer.update(s, .17)
      rider.writeMatrices(a)
      racer.writeMatrices(b)
      for (let j = 0; j < a.length; j++) assert.ok(a[j].equals(b[j]))
      const bar = at(a[3]).sub(new THREE.Vector3(s.x, s.y, s.z))
      if (s.barLost && last) assert.ok(bar.distanceTo(last) < .25)
      last = bar
      near(at(a[4]).distanceTo(at(a[17])), loopLength)
      near(at(a[17]).distanceTo(rider.barCenter) + rider.barCenter.distanceTo(rider.depower), depowerLength)
      if (s.barLost > 0) {
        const start = at(b[18])
        const end = new THREE.Vector3(0, 1, 0).applyMatrix4(b[18])
        near(start.distanceTo(leashCenter(cable, 0)), 0)
        near(end.distanceTo(leashCenter(cable, 16)), 0)
        if (s.barLost > .99) {
          if (s.phase === 'air') flew = true
          if (s.phase === 'crash') crashed = true
          for (const hand of hands) near(hand.morphTargetInfluences![0], 1)
          for (const sign of [-1, 1]) assert.ok(contact(a, sign) > .4)
          assert.ok(at(a[17]).distanceTo(rider.barCenter) > .3)
          assert.ok(start.distanceTo(end) > .68 && start.distanceTo(end) < .95)
        } else if (crashed) retrieved = true
      } else if (crashed && s.phase === 'ride') {
        for (const sign of [-1, 1]) near(contact(a, sign), 0)
        for (const hand of hands) near(hand.morphTargetInfluences![0], 0)
      }
    }
    assert.ok(flew && crashed && retrieved && !sim.state.barLost && sim.state.phase === 'ride')
  }
})

test('a recoverable missed pull leaves the release in the hands for a second attempt', () => {
  const sim = poweredPop(false)
  const rider = new Rider(null)
  const pose = bones()
  let retried = false
  for (let i = 0; i < 110; i++) {
    sim.step(step, { pass: i === 0 || i === 31, sheet: i < 23 ? -1 : 0 })
    const s = sim.state
    assert.equal(s.barLost, 0)
    if (s.passMissed) {
      retried = true
      rider.update(s, 0)
      rider.writeMatrices(pose)
      for (const sign of [-1, 1]) near(contact(pose, sign), 0)
      near(at(pose[17]).distanceTo(rider.barCenter), 0)
    }
  }
  assert.ok(retried && sim.state.passes === 1 && sim.state.phase === 'ride')
})

test('blind 180s hold through contact, transfer on the surface and settle into the toeside grip', () => {
  const pose = bones()
  for (const id of ['raley-blind', 'back-blind', 'krypt']) {
    const blind = id !== 'krypt'
    const clip = lesson(id)
    const rig = new Rider(null)
    const sample = (after: number) => {
      const { state } = clip.frames[clip.contact + after]
      rig.update(state, 0)
      rig.writeMatrices(pose)
      return [contact(pose, 1), contact(pose, -1)]
    }
    const [front, rear] = sample(0)
    near(front, 0)
    if (blind) assert.ok(rear > .08)
    else near(rear, 0)
    const [giving, receiving] = sample(10)
    near(receiving, 0)
    if (blind) assert.ok(giving > .08)
    else near(giving, 0)
    for (const hand of sample(26)) near(hand, 0)
  }
})

test('a toeside takeoff after the surface transfer keeps the new grip through the next raley', () => {
  const rider = new Rider(null)
  const pose = bones()
  for (const { state } of lesson('raley').frames) {
    rider.update({ ...state, spinYaw: Math.PI }, 0)
    rider.writeMatrices(pose)
    if (state.phase === 'air') for (const hand of [-1, 1]) near(contact(pose, hand), 0)
  }
})

test('inverted catches stop on the swivel and never pull the bar through the chicken loop', () => {
  const rig = new Rider(null)
  for (const id of ['front', 'contra-back', 'kiteloop-front', 'doobie-board']) {
    for (const { state } of lesson(id).frames) {
      rig.update(state, 0)
      assert.ok(rig.harness.distanceTo(rig.barCenter) >= loopLength - 1e-6, id)
    }
  }
})
