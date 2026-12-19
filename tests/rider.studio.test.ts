import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { gearKeys } from '../src/catalog'
import { GearStudio, type StudioView } from '../src/studio'

test('studio turntable frames each kit at wide and narrow aspects on the supplied renderer', () => {
  let view: StudioView
  let renders = 0
  const seen = new Set<THREE.BufferGeometry>()
  const projection = new THREE.Matrix4()
  const transform = new THREE.Matrix4()
  const point = new THREE.Vector3()
  const renderer = {
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      renders++
      scene.updateMatrixWorld()
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      let visible = 0
      scene.traverseVisible(node => {
        if (!(node instanceof THREE.Mesh) || (!node.name && node.parent?.name !== 'Kite')) return
        visible++
        if (!seen.has(node.geometry)) {
          seen.add(node.geometry)
          node.geometry.addEventListener('dispose', () => seen.delete(node.geometry))
        }
        transform.multiplyMatrices(projection, node.matrixWorld)
        const attr = node.geometry.attributes.position
        for (let i = 0; i < attr.count; i += 9) {
          point.fromBufferAttribute(attr, i).applyMatrix4(transform)
          assert.ok(Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && point.z < 1, view)
        }
      })
      assert.ok(visible > 0)
    },
  }
  const studio = new GearStudio(renderer as THREE.WebGLRenderer)
  for (const mode of ['rider', 'air', 'kite', 'board'] as const) {
    view = mode
    for (const ratio of [.46, .94, 16 / 9, 2.28]) {
      for (let i = 0; i < gearKeys.length; i++) {
        studio.draw(gearKeys[i], view, i * .53, Math.PI * 2 * i / gearKeys.length, ratio)
      }
    }
  }
  assert.equal(renders, 16 * gearKeys.length)
  studio.dispose()
  assert.equal(seen.size, 0)
})
