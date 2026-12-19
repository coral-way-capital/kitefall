import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { FollowCamera } from '../src/camera'
import { cameras, gearKeys, tricks } from '../src/catalog'
import { demonstrate } from '../src/film'
import { Fleet, type RemoteRider } from '../src/fleet'
import { Kite, kiteAxes, lineLength } from '../src/kite'
import { Ocean } from '../src/ocean'
import { Rider } from '../src/rider'
import { deckHandle, stance } from '../src/rider/equipment'
import { grabs } from '../src/rider/grabs'
import { Simulation, type RideState } from '../src/sim'
import { grabKinds } from '../src/sim/style'

const base = new Simulation({ wind: 26, gust: 4, kiteSize: 9, assist: true }).state
const air: RideState = { ...base, phase: 'air', time: 2, airTime: 1.1, y: 5, tuck: .48, kx: 0, ky: 1, kz: 0 }
const matrixSet = () => Array.from({ length: 17 }, () => new THREE.Matrix4())
const position = (matrix: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(matrix)
const body = (side: number) => side > 0 ? 11 : 5

test('all eight grabs put the correct hand on the rail, also tweaked and mirrored', () => {
  const full = new Rider(new THREE.Scene())
  const remote = new Rider(null)
  const a = matrixSet()
  const b = matrixSet()
  for (const tack of [-1, 1] as const) for (const grabKind of grabKinds) for (const tweak of [0, 1]) {
    const s = Object.freeze({ ...air, tack, heading: tack < 0 ? Math.PI : 0,
      grab: 1, grabKind, tweak, roll: 1.12, spinYaw: .32 })
    full.update(s, .13)
    remote.update(s, .13)
    full.writeMatrices(a)
    remote.writeMatrices(b)
    const { rail, hand } = grabs[grabKind]
    const anchor = new THREE.Vector3(rail[0] * tack, rail[1], rail[2]).applyMatrix4(a[2])
    assert.ok(position(a[body(tack * hand)]).distanceTo(anchor) < .001, grabKind)
    for (let i = 0; i < a.length; i++) {
      assert.ok(a[i].elements.every(Number.isFinite))
      assert.ok(a[i].equals(b[i]), 'online pose matches full rig')
    }
  }
})

test('the front foot clears the strap, tossed boards are caught, Superman hangs by the tail', () => {
  for (const tack of [-1, 1] as const) {
    const rider = new Rider(null)
    const bones = matrixSet()
    const pose = (fields: Partial<RideState>) => {
      rider.update({ ...air, ...fields, tack, heading: tack < 0 ? Math.PI : 0 }, 0)
      rider.writeMatrices(bones)
    }
    const gripDistance = () => position(bones[body(tack)]).distanceTo(
      new THREE.Vector3(0, deckHandle, 0).applyMatrix4(bones[2]))
    pose({ boardKind: 'oneFoot', oneFoot: 1 })
    for (const sign of [-1, 1]) {
      const pad = new THREE.Vector3(stance * sign, .058, 0).applyMatrix4(bones[2])
      const gap = pad.distanceTo(position(bones[body(sign) + 1]))
      assert.ok(sign === tack ? gap > .45 : gap < .001)
    }
    for (const boardKind of ['flip', 'spin'] as const) {
      pose({ boardKind, boardOff: 1, boardRotation: Math.PI })
      assert.ok(gripDistance() > .2)
      pose({ boardKind, boardOff: 1, boardRotation: Math.PI * 2 })
      assert.ok(gripDistance() < .001)
    }
    pose({ boardKind: 'superman', boardOff: 1, superman: 1 })
    const tail = new THREE.Vector3(-.66 * tack, .063, .03).applyMatrix4(bones[2])
    assert.ok(tail.distanceTo(position(bones[body(-tack)])) < .001)
    assert.ok(rider.head.y < rider.harness.y)
    pose({ boardKind: 'deadman', deadman: 1 })
    assert.ok(rider.board.y > rider.head.y + 1)
    for (const sign of [-1, 1]) assert.ok(position(bones[body(sign)]).distanceTo(rider.barCenter) > .5)
  }
})

test('banked wings cross twelve without a pole, and the lines follow the control bar', () => {
  const scene = new THREE.Scene()
  const rider = new Rider(null)
  const kite = new Kite(scene)
  const x = new THREE.Vector3()
  const y = new THREE.Vector3()
  const axis = new THREE.Vector3()
  const previous = new THREE.Vector3()
  for (let i = -40; i <= 40; i++) {
    const s = { ...air, kx: Math.sin(i / 40), ky: Math.cos(i / 40), kiteBank: i * .02 }
    kiteAxes(s, axis, x, y)
    assert.ok(Math.abs(x.dot(y)) + Math.abs(x.dot(axis)) + Math.abs(y.dot(axis)) < 1e-8)
    if (i > -40) assert.ok(previous.dot(x) > .99)
    previous.copy(x)
    rider.update(s, 0)
    kite.update(s, rider, 11)
    assert.ok(Math.abs(kite.rig.position.distanceTo(rider.harness) - lineLength(11)) < 1e-6)
    const line = scene.getObjectByName('Flying lines') as THREE.LineSegments
    const start = new THREE.Vector3().fromBufferAttribute(line.geometry.attributes.position, 0)
    assert.ok(start.distanceTo(rider.barLeft) < .00001)
  }
})

test('a wingtip camera stays attached through a tack change', () => {
  const rider = new Rider(null)
  rider.update(air, 0)
  const ocean = new Ocean(new THREE.Scene())
  const view = new FollowCamera()
  view.position(air, rider, 'Wingtip', true, ocean, false)
  const before = view.camera.position.clone()
  view.position({ ...air, time: air.time + 1 / 60, tack: -1, heading: Math.PI }, rider, 'Wingtip', true, ocean, false)
  assert.ok(before.distanceTo(view.camera.position) < .04)
})

test('the feet move around the hips through powered passes and tight grab transitions', () => {
  const rider = new Rider(null)
  const bones = matrixSet()
  for (const id of ['front-mobe', 'double-pass', 'hoochie', 'mute', 'kiteloop-one-foot', 'superman', 's-loop-back']) {
    const clip = demonstrate(tricks.find(t => t.id === id)!, 'cape')
    for (const { state } of clip.frames) {
      rider.update(state, 0)
      rider.writeMatrices(bones)
      for (const side of [-1, 1]) {
        const base = body(side)
        const ankle = new THREE.Vector3(0, .064, .059).applyMatrix4(bones[base + 1])
        const leg = ankle.distanceTo(position(bones[base + 4]))
        const arm = position(bones[base]).distanceTo(position(bones[base + 2]))
        assert.ok(leg >= .19 && leg < .884, id)
        assert.ok(arm < .659, id)
      }
    }
  }
})

test('immersive and broadcast cameras keep long board moves in frame on phones and desktop', () => {
  const ocean = new Ocean(new THREE.Scene())
  const rider = new Rider(null)
  for (const id of ['superman', 'front-board-spin', 'slim', 'indy-back']) {
    const clip = demonstrate(tricks.find(t => t.id === id)!, 'lagoon')
    for (const mode of cameras) for (const aspect of [16 / 9, .51]) {
      const follow = new FollowCamera()
      const camera = follow.camera
      camera.aspect = aspect
      for (let i = 0; i < clip.frames.length; i += 4) {
        const { state } = clip.frames[i]
        rider.update(state, 0)
        follow.position(state, rider, mode, true, ocean, false)
        assert.ok(camera.projectionMatrix.elements.every(Number.isFinite))
        assert.ok(camera.matrixWorld.elements.every(Number.isFinite))
        if (mode === 'Helmet') continue
        for (const part of [rider.head, rider.tip, rider.tail]) {
          const p = part.clone().project(camera)
          assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1, [id, mode, aspect, i].join(' '))
        }
      }
    }
  }
})

test('online opponents reuse one mesh, cull distant riders and clear without altering simulation state', () => {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, .05, 1000)
  camera.position.set(0, 2, 14)
  camera.updateMatrixWorld()
  const fleet = new Fleet(scene, new Ocean(scene))
  const group = scene.getObjectByName('Online fleet')!
  assert.equal(group.children.length, 0)
  const riders: RemoteRider[] = gearKeys.map((gear, i) => ({
    id: String(i), name: gear, gear, size: 9, state: Object.freeze({ ...base, x: (i - 3) * 2.2 }),
  }))
  fleet.update(riders, base, camera, false)
  const skins = group.children.map(p => p.getObjectByName('Race athlete') as THREE.Mesh)
  assert.equal(skins.length, riders.length)
  assert.equal(new Set(skins.map(s => s.geometry)).size, 1)
  assert.ok(skins[0].geometry.index!.count < 3 * 9000)
  for (const attr of Object.values(skins[0].geometry.attributes)) assert.ok(attr.array.every(Number.isFinite))
  fleet.update([{ ...riders[0], id: 'replacement', gear: 'Mint' }], base, camera, true)
  assert.equal(group.children.filter(p => p.visible).length, 1)
  assert.equal(group.children.length, riders.length)
  fleet.update([{ ...riders[0], state: { ...base, x: 700 } }], base, camera, true)
  assert.equal(group.visible, false)
  fleet.update(riders, base, camera, true)
  fleet.clear()
  assert.equal(group.visible, false)
  assert.ok(group.children.every(p => !p.visible))
})
