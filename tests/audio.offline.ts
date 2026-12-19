/** Standalone browser probe. Run with node --import tsx tests/audio.offline.ts.
 * Nothing is served, recorded to disk or played through a speaker. */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { tricks } from '../src/catalog'
import { demonstrate } from '../src/film'

const source = await build({
  entryPoints: ['src/audio.ts'], platform: 'browser', bundle: true, write: false,
  globalName: 'AudioScene', format: 'iife',
})
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})

try {
  const page = await browser.newPage()
  const requests: string[] = []
  page.on('request', req => requests.push(req.url()))
  const clips = ['mega-flip', 'loop-kgb', 'fs720'].map(id =>
    demonstrate(tricks.find(t => t.id === id)!, 'cape').frames)
  await page.addScriptTag({ content: source.outputFiles[0].text })
  const data = await page.evaluate(async clips => {
    const scene = (window as unknown as { AudioScene: typeof import('../src/audio') }).AudioScene
    const original = window.AudioContext
    const random = Math.random
    const result = []
    for (const mode of ['free', 'heat', 'music', 'mute']) {
      const start = performance.now()
      const seconds = 29
      const sampleRate = 44100
      const ctx = new OfflineAudioContext(2, seconds * sampleRate, sampleRate)
      // Schedule a player's complete input history ahead of offline rendering.
      let time = 0
      let seed = 19
      Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
      const proxy = new Proxy(ctx, {
        get(c, key) {
          if (key === 'currentTime') return time
          if (key === 'state') return 'running'
          const v = Reflect.get(c, key)
          return typeof v === 'function' ? v.bind(c) : v
        },
      })
      window.AudioContext = function () { return proxy } as unknown as typeof AudioContext
      const sceneAudio = new scene.Soundscape()
      sceneAudio.set(mode !== 'mute', mode === 'music')
      sceneAudio.start()
      const competition = mode !== 'free'
      sceneAudio.competition?.(competition)
      for (let n = 3; n >= 0; n--) {
        time = 3 - n
        if (competition) sceneAudio.countIn?.(n)
      }
      for (const [i, clip] of clips.entries()) {
        for (const [frame, f] of clip.entries()) {
          time = [3.35, 11.4, 15.6][i] + frame / 60
          for (const e of f.events) sceneAudio.event(e, f.state.tack, f.state)
          sceneAudio.update(f.state)
        }
      }
      time = 25.1
      sceneAudio.update(null)
      if (competition) sceneAudio.podium?.(1)
      const rendered = await ctx.startRendering()
      const samples = [rendered.getChannelData(0), rendered.getChannelData(1)]
      let peak = 0
      let rms = 0
      let count = 0
      for (const channel of samples) for (const v of channel) {
        rms += v * v
        peak = Math.max(peak, Math.abs(v))
        count++
      }
      const windows: number[] = []
      for (const [begin, end] of [[0, 3], [3, 3.35], [3.5, 4.6], [5, 6.5], [6.5, 8], [9.8, 10.7],
        [12.7, 14.6], [25.1, 26.7], [28.5, 29], [10.8, 11.3]]) {
        let energy = 0
        for (const channel of samples) {
          for (let i = Math.round(begin * sampleRate); i < Math.round(end * sampleRate); i++) {
            energy += channel[i] ** 2
          }
        }
        windows.push(Math.round(100 * Math.log10(1e-12 + energy / ((end - begin) * sampleRate * 2))) / 10)
      }
      result.push({
        mode, peak, rms: Math.sqrt(rms / count), renderMs: Math.round(performance.now() - start),
        count: windows[0], go: windows[1], wake: windows[2], dive: windows[3], air: windows[4],
        splash: windows[5], powered: windows[6], podium: windows[7], tail: windows[8],
        shore: windows[9],
      })
    }
    window.AudioContext = original
    Math.random = random
    const audio = new scene.Soundscape()
    audio.start()
    const track = audio.capture()
    const live = track?.readyState === 'live'
    audio.stopCapture()
    const released = track?.readyState === 'ended'
    audio.set(false, false)
    const muted = !audio.capture()
    return { result, live, released, muted }
  }, clips)
  console.table(data.result)
  assert.equal(data.live, true)
  assert.equal(data.released, true)
  assert.equal(data.muted, true)
  assert.deepEqual(requests, [])
  assert.ok(data.result[1].shore > data.result[0].shore, 'No audible crowd')
  assert.ok(data.result[2].rms > data.result[1].rms, 'Music has no output')
  for (const mix of data.result) {
    assert.ok(Number.isFinite(mix.rms) && mix.peak < 0.98, 'Clipping in ' + mix.mode)
    if (mix.mode === 'mute') {
      assert.equal(mix.peak, 0)
      continue
    }
    assert.ok(mix.rms > 0.016 && mix.rms < 0.18)
    assert.ok(mix.dive > -37 && mix.splash > -38 && mix.tail < -58)
    assert.ok(mix.dive > mix.air + 1.5 && mix.splash > mix.air + 1.5, 'Missing aerial contrast')
    if (mix.mode === 'free') assert.equal(mix.count, -120)
    else assert.ok(mix.count > -40 && mix.go > -32 && mix.podium > -38)
  }
} finally {
  await browser.close()
}
