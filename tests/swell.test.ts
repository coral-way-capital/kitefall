import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, type Mesh, type ShaderMaterial } from 'three'
import { spotKeys, type Spot } from '../src/catalog'
import { Ocean } from '../src/ocean'
import { kicker, swell, waveHeight, waves } from '../src/ocean/swell'

test('the renderer and sampler retain the same wave field through spot and quality changes', () => {
  const scene = new Scene()
  const ocean = new Ocean(scene)
  const water = scene.getObjectByName('Ocean') as Mesh
  const material = water.material as ShaderMaterial
  assert.equal(material.defines.WAVE_COUNT, waves.length)
  waves.forEach(({ kx, kz, omega, amplitude }, i) => {
    assert.deepEqual(material.uniforms.uWaves.value[i].toArray(), [kx, kz, omega, amplitude])
  })
  // Reference elevations from the original seven-wave surface before extraction.
  const reference = { lagoon: 0.05115368859, cape: 0.18181130283, sunset: 0.09121380616, progreso: 0.06656142612 }
  for (const quality of ['low', 'high'] as const) {
    for (const spot of spotKeys) {
      ocean.configure(spot, quality)
      assert.equal(material.uniforms.uSwell.value, swell[spot])
      const height = waveHeight(spot, -193.5, 34.8, 102.25)
      assert.ok(Math.abs(height - reference[spot]) < 1e-10)
      assert.equal(ocean.height(-193.5, 34.8, 102.25), height)
    }
  }
})

test('riding up a crest rewards speed and heading, a trough or the back of a wave does not', () => {
  assert.ok(kicker('cape', 22, 0, 0, 14, 3) > 0.9)
  assert.equal(kicker('cape', 22, 0, 0, -14, 3), 0)
  assert.equal(kicker('cape', 22, 0, 0, 0, 0), 0)
  assert.equal(kicker('cape', 32.5, 0, 0, 14, 3), 0)
  assert.ok(waveHeight('cape', -9, 0, 0) < -0.4)
  assert.equal(kicker('cape', -9, 0, 0, 14, 3), 0)
})

test('a wave travelling under the board can reverse the apparent slope', () => {
  const change = (x: number, t: number, dt: number) =>
    waveHeight('cape', x + 1.12, 0.24, t + dt) - waveHeight('cape', x - 1.12, -0.24, t - dt)
  // Same 14 m/s by 3 m/s approach, sampled with and without wave motion.
  assert.ok(change(-25, 2.6, 0) > 0 && change(-25, 2.6, 0.08) < 0)
  assert.equal(kicker('cape', -25, 0, 2.6, 14, 3), 0)
  assert.ok(change(-17, 1.8, 0) < 0 && change(-17, 1.8, 0.08) > 0)
  assert.ok(kicker('cape', -17, 0, 1.8, 14, 3) > 0.4)
})

test('all four spots offer distinct, time-limited kicker opportunities on either tack', () => {
  function reach(spot: Spot, vx: number) {
    const vz = Math.abs(vx) * 0.23
    const frames = 60 * 120
    let useful = 0
    let peak = 0
    for (let i = 0; i < frames; i++) {
      const t = i / 60
      const boost = kicker(spot, 5 + vx * t, 1 + vz * t, t, vx, vz)
      assert.ok(boost >= 0 && boost <= 1)
      if (boost > 0.1) useful++
      peak = Math.max(peak, boost)
    }
    return { peak, rate: useful / frames }
  }
  for (const tack of [-1, 1]) {
    const lagoon = reach('lagoon', tack * 11)
    const progreso = reach('progreso', tack * 11.6)
    const sunset = reach('sunset', tack * 12.3)
    const cape = reach('cape', tack * 14)
    assert.ok(lagoon.peak > 0 && lagoon.peak < 0.14 && lagoon.rate < 0.005)
    assert.ok(progreso.peak > 0.17 && progreso.peak < 0.24 && progreso.rate > 0.005 && progreso.rate < 0.02)
    assert.ok(sunset.peak > 0.3 && sunset.peak < 0.5 && sunset.rate > 0.02 && sunset.rate < 0.09)
    assert.ok(cape.peak === 1 && cape.rate > 0.1 && cape.rate < 0.23)
  }
})
