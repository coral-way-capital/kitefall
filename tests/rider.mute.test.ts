import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { tricks } from '../src/catalog'
import { demonstrate } from '../src/film'
import { Rider } from '../src/rider'
import { boardSkin, stance } from '../src/rider/equipment'
import { grabs } from '../src/rider/grabs'
import { lengths } from '../src/rider/limb'

test('Mute grab keeps both shins above the board through the reach, tweak and release', () => {
  const clip = demonstrate(tricks.find(t => t.id === 'mute')!, 'progreso')
  const surface = boardSkin()
  surface.computeBoundingBox()
  const maxDeckY = surface.boundingBox!.max.y
  surface.dispose()
  const point = new THREE.Vector3()
  const inverse = new THREE.Matrix4()
  const transform = new THREE.Matrix4()
  const bones = Array.from({ length: 17 }, () => new THREE.Matrix4())
  const local = (index: number) => new THREE.Vector3().setFromMatrixPosition(bones[index]).applyMatrix4(inverse)
  for (const tack of [1, -1] as const) {
    const rider = new Rider(new THREE.Scene())
    const legs: THREE.Mesh[] = []
    rider.group.traverse(part => {
      if (part instanceof THREE.Mesh && part.name === 'Rider / leg') legs.push(part)
    })
    assert.equal(legs.length, 2)
    let lowest = Infinity
    let tweaked = false
    for (const { state } of clip.frames) {
      if (!state.grab) continue
      rider.update(tack === 1 ? state : {
        ...state, tack, heading: Math.PI - state.heading, x: -state.x, vx: -state.vx, kx: -state.kx,
      }, 0)
      rider.writeMatrices(bones)
      inverse.copy(bones[2]).invert()
      // A calf can pass through the toe edge while both feet stay in
      // their straps. Test the actual suit surface in board coordinates.
      for (const leg of legs) {
        transform.multiplyMatrices(inverse, leg.matrixWorld)
        const vertices = leg.geometry.attributes.position
        for (let i = 0; i < vertices.count; i++) {
          lowest = Math.min(lowest, point.fromBufferAttribute(vertices, i).applyMatrix4(transform).y)
        }
      }
      for (const side of [-1, 1]) {
        const i = side > 0 ? 11 : 5
        assert.ok(local(i + 1).distanceTo(point.set(side * stance, .058, 0)) < .001)
        assert.ok(local(i).distanceTo(local(i + 2)) <= lengths.arm[0] + lengths.arm[1] + .001)
        if (state.grab === 1 && side === tack) {
          const [x, y, z] = grabs.mute.rail
          assert.ok(local(i).distanceTo(point.set(x * tack, y, z)) < .001)
          tweaked ||= state.tweak === 1
        }
      }
    }
    assert.ok(tweaked)
    assert.ok(lowest > maxDeckY, `leg at ${lowest} m, board top ${maxDeckY} m, tack ${tack}`)
  }
})
