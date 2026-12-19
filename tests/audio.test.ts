import assert from 'node:assert/strict'
import test from 'node:test'
import { Soundscape } from '../src/audio'
import { beachCrowd } from '../src/audio/crowd'

test('the sound engine stays inert before a browser or audio context is available', () => {
  const audio = new Soundscape()
  audio.set(false, true)
  audio.start()
  audio.competition(true)
  audio.countIn(3)
  audio.countIn(0)
  audio.event({ type: 'jump', name: 'Straight Air' }, 1)
  audio.podium(1)
  audio.competition(false)
  audio.ui()
  audio.update(null)
  assert.equal(audio.capture(), undefined)
  audio.stopCapture()
})

test('the synthetic shoreline crowd is stereo, bounded, repeatable and has no abrupt edges', () => {
  const ctx = {
    createBuffer(count: number, size: number, sampleRate: number) {
      const channels = Array.from({ length: count }, () => new Float32Array(size))
      return { sampleRate, getChannelData: (c: number) => channels[c] }
    },
  } as unknown as BaseAudioContext
  const a = beachCrowd(ctx)
  const b = beachCrowd(ctx)
  const rms: number[] = []
  for (const c of [0, 1]) {
    const samples = a.getChannelData(c)
    assert.deepEqual(samples, b.getChannelData(c))
    assert.equal(samples[0], 0)
    assert.equal(samples.at(-1), 0)
    assert.ok(samples.length <= a.sampleRate * 2)
    assert.ok(samples.every(x => Math.abs(x) <= 1))
    rms.push(Math.sqrt(samples.reduce((sum, v) => sum + v ** 2, 0) / samples.length))
  }
  assert.notDeepEqual(a.getChannelData(0), a.getChannelData(1))
  assert.ok(rms[0] > 0.055 && rms[0] < 0.23)
  assert.ok(Math.abs(rms[1] - rms[0]) < 0.035)
})
