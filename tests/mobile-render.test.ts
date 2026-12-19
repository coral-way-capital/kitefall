import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { BeachView } from '../src/beach/batch'
import { FollowCamera } from '../src/camera'
import { tricks } from '../src/catalog'
import { period } from '../src/coast/land'
import { demonstrate } from '../src/film'
import { Ocean } from '../src/ocean'
import { waveHeight } from '../src/ocean/swell'
import { Rider } from '../src/rider'
import { GearStudio, type StudioInsets } from '../src/studio'

const scene = new THREE.Scene()
const ocean = new Ocean(scene, 'mobile')

test('mobile sea uses a smaller grid while retaining the exact simulation waves', () => {
  const water = scene.getObjectByName('Ocean') as THREE.Mesh
  const triangles = () => water.geometry.index!.count / 3
  const medium = triangles()
  assert.ok(medium <= 30_000)
  assert.equal(ocean.weatherMap.minFilter, THREE.LinearMipmapNearestFilter)
  for (const detail of ['low', 'high', 'mobile'] as const) {
    ocean.configure('cape', detail)
    assert.equal(ocean.height(8, -5, 12), waveHeight('cape', 8, -5, 12))
    if (detail === 'high') {
      assert.ok(triangles() > medium)
      assert.equal(ocean.weatherMap.minFilter, THREE.LinearMipmapLinearFilter)
    } else assert.ok(triangles() <= medium)
  }
})

test('the touch camera raises the rider in portrait and clears its offset for playback and landscape', () => {
  const rider = new Rider(null)
  const s = demonstrate(tricks.find(t => t.id === 'mega')!, 'cape').frames[42].state
  rider.update(s, ocean.height(s.x, s.z, s.time))
  const follow = new FollowCamera()
  function height(touch: boolean, aspect: number) {
    follow.reset()
    follow.touchFraming = touch
    follow.camera.aspect = aspect
    follow.position(s, rider, 'Chase', false, ocean, false)
    return rider.harness.clone().project(follow.camera).y
  }
  const y = height(false, 390 / 844)
  const shift = height(true, 390 / 844) - y
  assert.ok(shift > .09 && shift < .13)
  assert.equal(height(false, 390 / 844), y)
  assert.equal(height(true, 844 / 390), height(false, 844 / 390))
})

test('the released board stays in a narrow race view through a Superman', () => {
  const frames = demonstrate(tricks.find(t => t.id === 'superman')!, 'lagoon').frames
  ocean.configure('lagoon', 'mobile')
  const point = new THREE.Vector3()
  for (const mode of ['Waterline', 'Rail', 'Lines', 'Chase'] as const) {
    const rider = new Rider(null)
    const follow = new FollowCamera()
    follow.touchFraming = true
    follow.camera.aspect = 390 / 844
    for (const { state: s } of frames) {
      rider.update(s, ocean.height(s.x, s.z, s.time) * (1 - THREE.MathUtils.smoothstep(s.y, 0, 2.5)))
      follow.position(s, rider, mode, true, ocean, true)
      for (const part of [rider.head, rider.board, rider.tip, rider.tail]) {
        point.copy(part).project(follow.camera)
        assert.ok(Math.max(Math.abs(point.x), Math.abs(point.y)) < 1, mode + ' at ' + s.time)
      }
    }
  }
})

test('one indexed shore draw follows the camera through repeated shoreline sections', () => {
  const geometry = new THREE.BufferGeometry()
  const positions: number[] = [], pivots: number[] = []
  // Deliberately author the landmarks out of order.
  for (const x of [500, 0, -500]) {
    positions.push(x - 3, 0, -300, x + 3, 0, -300, x, 12, -300)
    for (let i = 0; i < 3; i++) pivots.push(x, 0, 0)
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('pivot', new THREE.Float32BufferAttribute(pivots, 3))
  geometry.setIndex([0,1,2, 3,4,5, 6,7,8])
  const mesh = new THREE.Mesh(geometry)
  const view = new BeachView(geometry)
  const camera = new THREE.PerspectiveCamera(65, .48, .06, 4000)
  for (const x of [-period, 0, period, 3 * period]) {
    camera.position.set(x, 2, 0)
    camera.lookAt(x, 2, -1)
    camera.updateMatrixWorld()
    view.clip(mesh, camera, x)
    assert.ok(mesh.visible)
    assert.equal(geometry.drawRange.count, 3)
    assert.equal(geometry.index!.getX(geometry.drawRange.start), 3)
    camera.lookAt(x, 2, 1)
    camera.updateMatrixWorld()
    view.clip(mesh, camera, x)
    assert.ok(!mesh.visible)
  }
})

test('a full turn of each product fits between the phone toolbar and the safe-area edges', () => {
  const point = new THREE.Vector3()
  const cameraSpace = new THREE.Matrix4()
  const transform = new THREE.Matrix4()
  let bounds: StudioInsets
  const studio = new GearStudio({
    render(stage: THREE.Scene, lens: THREE.PerspectiveCamera) {
      stage.updateMatrixWorld()
      cameraSpace.multiplyMatrices(lens.projectionMatrix, lens.matrixWorldInverse)
      stage.traverseVisible(node => {
        if (!(node instanceof THREE.Mesh) || (!node.name && node.parent?.name !== 'Kite')) return
        transform.multiplyMatrices(cameraSpace, node.matrixWorld)
        const positions = node.geometry.attributes.position
        for (let i = 0; i < positions.count; i += 11) {
          point.fromBufferAttribute(positions, i).applyMatrix4(transform)
          const x = (1 + point.x) / 2, y = (1 - point.y) / 2
          assert.ok(x > bounds.left && x < 1 - bounds.right, node.name + ' horizontal')
          assert.ok(y > bounds.top && y < 1 - bounds.bottom, node.name + ' vertical')
        }
      })
    },
  } as THREE.WebGLRenderer)
  for (const [w, h, top, right, bottom] of [[390,575,116,0,0], [500,390,0,57,21], [320,283,76,0,0]]) {
    bounds = { left: 0, top: top / h, right: right / w, bottom: bottom / h }
    for (const view of ['rider', 'air', 'kite', 'board'] as const) {
      for (let i = 0; i < 12; i++) studio.draw('Mint', view, i * .45, Math.PI * i / 6, w / h, bounds)
    }
  }
  studio.dispose()
})
