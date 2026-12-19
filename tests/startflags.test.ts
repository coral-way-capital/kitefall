import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { start } from '../src/cross/layout'
import { Ocean } from '../src/ocean'
import { Simulation } from '../src/sim'
import { StartFlags } from '../src/startflags'

test('competition flags share two draws, follow the water and stay clear of the start arch', () => {
  const scene = new THREE.Scene()
  const ocean = new Ocean(scene)
  const state = Object.freeze(new Simulation({ wind: 22, gust: 4, assist: true, kiteSize: 9 }).state)
  const flags = new StartFlags(scene, ocean)
  const group = scene.getObjectByName('Launch flags')!
  flags.update(state, 'lagoon', false)
  assert.equal(group.visible, false)
  assert.equal(group.children.length, 0)
  flags.update(state, 'lagoon', true)
  assert.equal(group.visible, true)
  assert.equal(group.children.length, 2)
  const [poles, banners] = group.children as THREE.InstancedMesh[]
  assert.equal(poles.count, 2)
  const pose = new THREE.Matrix4()
  const other = new THREE.Matrix4()
  const p = new THREE.Vector3()
  for (const spot of ['cape', 'progreso', 'sunset'] as const) {
    const time = 1.67
    ocean.configure(spot, 'low')
    flags.update({ ...state, time }, spot, true)
    assert.equal(group.children[0], poles)
    assert.equal(group.children[1], banners)
    assert.equal(poles.count, spot === 'progreso' ? 4 : 2)
    assert.equal(banners.count, poles.count)
    for (let i = 0; i < poles.count; i++) {
      poles.getMatrixAt(i, pose)
      banners.getMatrixAt(i, other)
      assert.ok(pose.equals(other))
      p.setFromMatrixPosition(pose)
      assert.ok(Math.abs(p.z) > start.width * .5 + 3)
      assert.ok(Math.abs(p.y - ocean.height(p.x, p.z, time)) < .0001)
    }
  }
  flags.update({ ...state, x: start.x + 54 }, 'sunset', true)
  const material = poles.material as THREE.MeshStandardMaterial
  assert.ok(material.opacity > 0 && material.opacity < 1)
  flags.update({ ...state, x: start.x + 80 }, 'sunset', true)
  assert.equal(group.visible, false)
  flags.update(state, 'lagoon', true)
  flags.clear()
  assert.equal(group.visible, false)
})
