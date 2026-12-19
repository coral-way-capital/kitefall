import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { FollowCamera } from '../src/camera'
import { gearKeys, spots, tricks } from '../src/catalog'
import { demonstrate, fps, type Frame } from '../src/film'
import { Fleet } from '../src/fleet'
import { canopyRim, Kite } from '../src/kite'
import { Ocean } from '../src/ocean'
import { Rider } from '../src/rider'
import { Spray } from '../src/spray'

const size = spots.progreso.size
const demo = (id: string) => demonstrate(tricks.find(t => t.id === id)!, 'progreso')
const ocean = new Ocean(new THREE.Scene(), 'mobile')
ocean.configure('progreso', 'mobile')

test('steering lines stay attached through a slack pass and pull straight again on the catch', () => {
  const { frames } = demo('313')
  const rig = new Rider(null)
  const kite = new Kite(new THREE.Scene())
  const wire = kite.lines.geometry.attributes.position
  const point = (i: number) => new THREE.Vector3().fromBufferAttribute(wire, i)
  const stride = wire.count / 5
  let peak = 0
  let caught = false
  for (const { state: s } of frames) {
    rig.update(s, 0)
    kite.update(s, rig, size)
    assert.ok(point(0).distanceTo(rig.barLeft) < .0001)
    assert.ok(point(stride).distanceTo(rig.barRight) < .0001)
    assert.ok(point(4 * stride).distanceTo(rig.depower) < .0001)
    const fork = point(wire.count - 1)
    assert.ok(Math.abs(fork.distanceTo(rig.depower) - 1.03) < .0001)
    for (const start of [2, 3]) assert.deepEqual(point(start * stride), fork)
    const mid = point(0).lerp(point(stride - 1), .5)
    const bow = point(stride / 2).distanceTo(mid)
    if (s.phase === 'air' && s.slack > .8) peak = Math.max(peak, bow)
    if (peak && s.slack < .015 && s.tension > .7) {
      assert.ok(bow < .11)
      caught = true
    }
  }
  assert.ok(peak > 1.1 && peak < 2.1)
  assert.ok(caught)
})

test('Chase separates feet from hands and Helmet keeps the bar clear on both tacks', () => {
  const { frames } = demo('313')
  for (const aspect of [390 / 844, 16 / 9]) for (const tack of [1, -1] as const) {
    const rig = new Rider(null)
    const chase = new FollowCamera(), eyes = new FollowCamera()
    const previous = new THREE.Quaternion()
    chase.camera.aspect = eyes.camera.aspect = aspect
    chase.touchFraming = eyes.touchFraming = aspect < 1
    let extended = 0
    for (const { state } of frames) {
      const s = tack > 0 ? state : {
        ...state, tack, heading: Math.PI - state.heading, x: -state.x, vx: -state.vx, kx: -state.kx,
      }
      rig.update(s, 0)
      chase.position(s, rig, 'Chase', true, ocean, false, size)
      eyes.position(s, rig, 'Helmet', true, ocean, false, size)
      if (s.compression > 0) assert.ok(previous.angleTo(chase.camera.quaternion) < .07)
      previous.copy(chase.camera.quaternion)
      if (s.phase !== 'air') continue
      assert.ok(eyes.camera.position.distanceTo(rig.barCenter) > .19)
      if (s.raley < .9) continue
      const bar = rig.barCenter.clone().project(chase.camera)
      const board = rig.board.clone().project(chase.camera)
      assert.ok(Math.abs(bar.x - board.x) * Math.min(1, aspect) > .32)
      extended++
    }
    assert.ok(extended > 3)
  }
})

test('sheeting trims the wing about its span without stretching the airframe', () => {
  const { state } = demo('mega').frames[0]
  const rig = new Rider(null)
  const kite = new Kite(new THREE.Scene())
  rig.update(state, 0)
  const position = (sheet: number) => {
    kite.update({ ...state, sheet }, rig, size)
    return kite.rig.matrixWorld.clone()
  }
  const off = position(0), pulled = position(1)
  const front = new THREE.Vector3(0, -1, 0)
  const rear = new THREE.Vector3(0, 1, 0)
  const center = new THREE.Vector3().setFromMatrixPosition(off)
  assert.ok(center.distanceTo(new THREE.Vector3().setFromMatrixPosition(pulled)) < 1e-6)
  const range = (v: THREE.Vector3, m: THREE.Matrix4) => v.clone().applyMatrix4(m).distanceTo(rig.harness)
  assert.ok(range(rear, off) - range(rear, pulled) > .1)
  assert.ok(range(front, pulled) - range(front, off) > .1)
  assert.ok(Math.abs(off.determinant() - pulled.determinant()) < 1e-6)
})

test('the full sail and slack lines fit Wide and Canopy on a phone and desktop', () => {
  const rig = new Rider(null)
  const kite = new Kite(new THREE.Scene())
  const p = new THREE.Vector3()
  const cable = kite.lines.geometry.attributes.position
  for (const id of ['313', 'mega']) {
    const { frames } = demo(id)
    for (const mode of ['Wide', 'Canopy'] as const) for (const aspect of [390 / 844, 16 / 9]) {
      const follow = new FollowCamera()
      follow.camera.aspect = aspect
      follow.touchFraming = aspect < 1
      let previousZoom = 1
      for (let i = 0; i < frames.length; i += 3) {
        const s = frames[i].state
        rig.update(s, 0)
        kite.update(s, rig, size)
        follow.position(s, rig, mode, true, ocean, false, size)
        if (mode === 'Wide' && id === '313' && s.phase === 'ride' && i > 0 && i < fps) {
          assert.ok(Math.abs(follow.camera.zoom / previousZoom - 1) < .09)
        }
        previousZoom = follow.camera.zoom
        const check = (part: THREE.Vector3) => {
          const { x, y, z } = part.project(follow.camera)
          assert.ok(Math.abs(z) < 1 && Math.max(Math.abs(x), Math.abs(y)) < .99, [id, mode, aspect, i].join(' '))
        }
        for (const tip of canopyRim) check(p.copy(tip).applyMatrix4(kite.rig.matrixWorld))
        for (let j = 0; j < cable.count; j += 2) check(p.fromBufferAttribute(cable, j))
      }
    }
  }
})

test('rail spray follows a single arc per droplet on replay and splits at a fast landing', () => {
  const clip = demo('313')
  const scene = new THREE.Scene()
  const spray = new Spray(scene, ocean)
  const cloud = (scene.getObjectByName('Sea spray') as THREE.Points).geometry
  const launch = clip.frames.find(f => f.events.some(e => e.type === 'jump'))!
  // Isolate one burst, with no newer wake. +X travel throws heel spray to +Z.
  const state = { ...launch.state, x: 0, z: 0, heading: 0, speed: 14, tack: 1 as const }
  const frames: Frame[] = Array.from({ length: 24 }, (_, i) => ({
    state: { ...state, time: state.time + i / fps }, events: i ? [] : launch.events, input: {},
  }))
  function read(i: number) {
    spray.update(frames, i, 800, false, true)
    assert.ok(cloud.drawRange.count > 150 && cloud.drawRange.count < 650)
    const p = cloud.attributes.position
    const drops = new Map<number, THREE.Vector3>()
    for (let j = 0; j < cloud.drawRange.count; j++) {
      drops.set(cloud.attributes.drop.getZ(j), new THREE.Vector3().fromBufferAttribute(p, j))
    }
    return drops
  }
  const early = read(11)
  const late = read(12)
  assert.deepEqual(read(11), early)
  for (const [grain, p] of late) {
    assert.ok(p.z > 0)
    assert.ok(early.has(grain) && early.get(grain)!.distanceTo(p) < .25)
  }
  const landing = (speed: number) => {
    frames[0].events = [{ ...clip.landing, type: 'land', speed }]
    const fan = [...read(12).values()]
    assert.ok(fan.filter(p => p.z < 0).length > fan.length * .2)
    return Math.max(...fan.map(p => p.x))
  }
  assert.ok(landing(16) > landing(7) + 1)
})

test('a six-rider heat leaves remote spray behind the pop and brings it back at contact', () => {
  const clip = demo('raley')
  const frames = clip.frames
  const jump = frames.findIndex(f => f.events.some(e => e.type === 'jump'))
  const scene = new THREE.Scene()
  const fleet = new Fleet(scene, ocean)
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, .06, 4000)
  camera.position.set(0, 2, 17)
  camera.updateMatrixWorld()
  const local = { ...frames[jump].state, x: 0, z: 0 }
  const riders = [jump - 2, jump + 12, jump + 43, clip.contact + 2, clip.contact + 26].map((i, j) => ({
    id: String(j), name: gearKeys[j], gear: gearKeys[j], size,
    state: Object.freeze({ ...frames[i].state, x: (j - 2) * 3, z: -3, heading: 0, vx: 12, vz: 0 }),
  }))
  for (const low of [true, false]) {
    fleet.update(riders, local, camera, low)
    const group = scene.getObjectByName('Online fleet')!
    const wakes = group.children.map(c => c.getObjectByName('Race wake') as THREE.Points)
    assert.deepEqual(wakes.map(w => w.visible), [true, true, false, true, true])
    const extent = (i: number, axis: number) => {
      const { attributes, drawRange } = wakes[i].geometry
      assert.equal(drawRange.count, low ? 160 : 320)
      const values = Array.from({ length: drawRange.count }, (_, j) => attributes.position.getComponent(j, axis))
      return { max: Math.max(...values), width: Math.max(...values) - Math.min(...values) }
    }
    assert.ok(extent(1, 0).max < riders[1].state.x - 1.8)
    assert.ok(extent(3, 2).width > extent(4, 2).width * 1.5)
  }
})

test('the replay graph clears hands and board on a paused frame, a reverse seek and a loop', () => {
  const rig = new Rider(null), point = new THREE.Vector3()
  const bones = Array.from({ length: 18 }, () => new THREE.Matrix4())
  for (const move of ['kgb', 'mega']) {
    const { frames } = demo(move)
    for (const [aspect, inset] of [[650 / 280, .51], [390 / 844, .25], [16 / 9, .29]]) {
      for (const mode of ['Waterline', 'Chase', 'Rail', 'Wide', 'Canopy', 'Lines', 'Drone', 'Wingtip'] as const) {
        const follow = new FollowCamera()
        follow.camera.aspect = aspect
        for (const i of [90, 109, 129, 139, 153, 120, 91]) {
          const { state } = frames[i]
          rig.update(state, 0)
          rig.writeMatrices(bones)
          follow.position(state, rig, mode, true, ocean, false, size)
          follow.reviewInset = inset
          follow.position(state, rig, mode, true, ocean, false, size)
          for (const part of [rig.tip, rig.tail, rig.barLeft, rig.barRight, rig.head,
            new THREE.Vector3().setFromMatrixPosition(bones[5]), new THREE.Vector3().setFromMatrixPosition(bones[11])]) {
            const { x, y } = point.copy(part).project(follow.camera)
            assert.ok(Math.abs(x) < 1 && y < 1 && y > 2 * inset - 1, [move, mode, i, aspect].join(' '))
          }
          follow.reviewInset = 0
          follow.position(state, rig, mode, true, ocean, false, size)
          assert.ok(!follow.camera.view?.enabled)
        }
      }
    }
  }
})
