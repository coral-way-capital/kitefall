import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { FollowCamera } from '../src/camera'
import { cameras, tricks } from '../src/catalog'
import { demonstrate } from '../src/film'
import { canopyGeometry, kiteAxes, lineLength } from '../src/kite'
import { Ocean } from '../src/ocean'
import { gameAddress, inviteBase } from '../src/online/links'
import { Rider } from '../src/rider'
import { buildTorso } from '../src/rider/athlete'
import { racerGeometry } from '../src/rider/racer'

test('public invites converge on the game host and independent servers keep their own paths', () => {
  assert.equal(gameAddress, 'https://kitefall.coralwaycapital.com/')
  for (const url of [null, new URL(gameAddress), new URL('https://coralwaycapital.com/kitefall/'),
    new URL('https://www.coralwaycapital.com/kitefall/')]) {
    assert.equal(inviteBase(url), gameAddress)
  }
  for (const base of ['http://localhost:3000/', 'https://example.org/kitefall/', 'https://coralwaycapital.com/custom/']) {
    assert.equal(inviteBase(new URL(base)), base)
  }
})

test('full and compact jerseys keep both prints on the cloth without UV folds', () => {
  for (const compact of [false, true]) {
    const { geometry, material } = buildTorso(compact)
    const uv = geometry.attributes.uv
    const index = geometry.index!
    let mapped = 0
    let direction = 0
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2)
      const vertices = [a,b,c]
      if (vertices.every(j => uv.getY(j) === 0)) continue
      for (const j of vertices) {
        assert.ok(uv.getX(j) >= 0 && uv.getX(j) <= 1)
        assert.ok(uv.getY(j) > 0 && uv.getY(j) <= 1)
      }
      const det = (uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) -
        (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a))
      assert.ok(Math.abs(det) > 1e-10)
      if (direction === 0) direction = Math.sign(det)
      assert.equal(Math.sign(det),direction)
      mapped++
    }
    assert.ok(mapped >= 480)
    if (compact) {
      const racer = racerGeometry()
      const { rig, color } = racer.attributes
      for (let i = 0; i < uv.count; i++) if (uv.getY(i) > 0) {
        assert.equal(rig.getW(i), 3)
        assert.equal(color.getX(i), uv.getX(i))
        assert.equal(color.getY(i), uv.getY(i))
      }
      racer.dispose()
    }
    material.dispose()
    geometry.dispose()
  }
})

test('Waterline keeps released feet and hands in frame on both tacks and tall phones', () => {
  assert.equal(cameras[1], 'Waterline')
  const ocean = new Ocean(new THREE.Scene())
  const rig = new Rider(null)
  const follow = new FollowCamera()
  const projection = new THREE.Vector3()
  const bones = Array.from({ length: 17 }, () => new THREE.Matrix4())
  for (const name of ['back-flip', 'back-board', 'deadman', 'superman', 'slim', 'front-board-spin']) {
    const clip = demonstrate(tricks.find(t => t.id === name)!, 'cape')
    for (const aspect of [16 / 9, 390 / 844, .36]) for (const tack of [1,-1] as const) {
      follow.reset()
      follow.camera.aspect = aspect
      for (let n = 0; n < clip.frames.length; n += 3) {
        const { state } = clip.frames[n]
        const s = tack > 0 ? state : {
          ...state, tack, x: -state.x, vx: -state.vx, heading: Math.PI - state.heading, kx: -state.kx,
        }
        rig.update(s, 0)
        rig.writeMatrices(bones)
        follow.position(s,rig,'Waterline',true,ocean,name === 'deadman')
        for (const i of [5,11]) {
          for (const part of [i,i+1]) {
            projection.set(0,.017,part === i ? 0 : -.145).applyMatrix4(bones[part]).project(follow.camera)
            const limit = Math.max(Math.abs(projection.x), Math.abs(projection.y), projection.z)
            assert.ok(limit < 1, [name,aspect,tack,n,part].join(' '))
          }
        }
      }
    }
  }
})

test('Canopy keeps the rider below the wing with the entire sail visible through double loops', () => {
  assert.ok(cameras.includes('Canopy'))
  const ocean = new Ocean(new THREE.Scene())
  const rig = new Rider(null)
  const follow = new FollowCamera()
  const mesh = canopyGeometry(32, 4)
  const wing = mesh.attributes.position
  const axis = new THREE.Vector3(), side = axis.clone(), up = axis.clone()
  const sail = axis.clone(), p = sail.clone(), harness = sail.clone()
  for (const id of ['double-board', 'doobie-board', 'double-contra', 'kgb']) {
    const clip = demonstrate(tricks.find(t => t.id === id)!, 'progreso')
    for (const aspect of [2.2, .41]) for (const size of [7,12]) for (const motion of [true,false]) {
      const lens = follow.camera
      follow.reset()
      lens.aspect = aspect
      const scale = Math.sqrt(size / 9)
      for (let n = 0; n < clip.frames.length; n += 5) {
        const { state } = clip.frames[n]
        rig.update(state, 0)
        follow.position(state,rig,'Canopy',motion,ocean,false,size)
        kiteAxes(state, axis, side, up)
        sail.copy(rig.harness).addScaledVector(axis, lineLength(size))
        const check = (v: THREE.Vector3) => {
          v.project(lens)
          if (!(Math.max(Math.abs(v.x), Math.abs(v.y)) < .96 && Math.abs(v.z) < 1)) {
            assert.fail([id,aspect,size,motion,n,v.toArray()].join(' '))
          }
        }
        check(harness.copy(rig.harness))
        check(p.copy(rig.head))
        check(p.copy(rig.board))
        check(p.copy(sail))
        assert.ok(harness.y < p.y, id + ' at ' + n)
        for (let i = 0; i < wing.count; i++) {
          check(p.copy(sail).addScaledVector(side, wing.getX(i)*scale)
            .addScaledVector(up, wing.getY(i)*scale).addScaledVector(axis, wing.getZ(i)*scale))
        }
      }
    }
  }
  mesh.dispose()
})
