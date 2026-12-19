import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { FollowCamera } from '../src/camera'
import { Fleet } from '../src/fleet'
import { Ocean } from '../src/ocean'
import { Rider } from '../src/rider'
import { Simulation, type RideState } from '../src/sim'

const ocean = new Ocean(new THREE.Scene())
const airborne: RideState = {
  ...new Simulation({ wind: 26, gust: 4, kiteSize: 9, assist: true }).state,
  phase: 'air', time: 3, y: 18, airTime: 1.6, tuck: .41,
}

// Shift a real, fixed pose through a camera pass without changing any joint
// rotations. Keeping it aloft also removes wave offsets from the comparison.
function setup(mode: 'Waterline' | 'Chase' | 'Helmet', aspect: number) {
  const scene = new THREE.Scene()
  const rider = new Rider(null)
  rider.update(airborne, 0)
  const follow = new FollowCamera()
  const camera = follow.camera
  camera.aspect = aspect
  follow.position(airborne, rider, mode, true, ocean, false)
  const fleet = new Fleet(scene, ocean, rider)
  const atScreen = (x: number, y: number) => {
    const m = camera.projectionMatrix.elements
    return new THREE.Vector3(8 * x / m[0], 8 * y / m[5], -8).applyMatrix4(camera.matrixWorld)
  }
  const labelAnchor = rider.harness.clone()
  labelAnchor.y = Math.max(rider.head.y + .27, rider.board.y + .25, rider.harness.y + .68)
  const place = (anchor: THREE.Vector3, target: THREE.Vector3) => {
    const offset = target.clone().sub(anchor)
    const state = Object.freeze({
      ...airborne, x: airborne.x + offset.x, y: airborne.y + offset.y, z: airborne.z + offset.z,
    })
    fleet.update([{ id: 'blue', name: 'Blue', gear: 'Cobalt', size: 9, state }], airborne, camera, false)
    const group = scene.getObjectByName('Competitor')!
    return {
      skin: group.getObjectByName('Race athlete') as THREE.Mesh,
      wing: group.getObjectByName('Kite')!,
      lines: group.getObjectByName('Flying lines')!,
      label: group.getObjectByName('Competitor name') as THREE.Sprite,
    }
  }
  return { rider, camera, atScreen, labelAnchor, place }
}

for (const mode of ['Waterline', 'Chase', 'Helmet'] as const) {
  test(mode + ' clears a passing board or body and restores the same racer mesh', () => {
    for (const aspect of [390 / 844, 16 / 9]) {
      const { rider, camera, place, atScreen, labelAnchor } = setup(mode, aspect)
      const clear = atScreen(.60, .16)
      const first = place(labelAnchor, clear)
      assert.ok(first.skin.visible && first.label.visible)
      for (const joint of [rider.board, rider.tip, rider.tail, rider.harness, rider.head]) {
        const close = place(joint, camera.position)
        assert.equal(close.skin.visible, false)
        assert.equal(close.lines.visible, false)
        assert.equal(close.label.visible, false)
        assert.equal(close.wing.visible, true)
      }
      const returned = place(labelAnchor, clear)
      assert.equal(first.skin, returned.skin)
      assert.ok(returned.skin.visible && returned.lines.visible && returned.label.visible)
    }
  })
}

test('overlapping opponent names clear the local rider’s face in both follow views', () => {
  for (const mode of ['Waterline', 'Chase'] as const) for (const aspect of [390 / 844, 16 / 9]) {
    const { rider, camera, place, atScreen, labelAnchor } = setup(mode, aspect)
    const head = rider.head.clone().project(camera)
    const { label, skin } = place(labelAnchor, atScreen(head.x, head.y - .04))
    assert.equal(skin.visible, true)
    assert.equal(label.visible, true)
    const depth = -rider.head.clone().applyMatrix4(camera.matrixWorldInverse).z
    const crown = head.y + .17 * camera.projectionMatrix.elements[5] / depth
    const bottom = label.position.clone().project(camera).y - .046
    assert.ok(bottom > crown, mode + ' at aspect ' + aspect)
  }
})
