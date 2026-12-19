import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Build a standalone page in memory. The test advances real fixed steps
// independently of GPU speed. Only browser touch events can send commands.
const probe = `
  let elapsed = 0
  performance.now = () => elapsed
  window.deckTest = {
    start(left, size) {
      fingers.left = left
      fingers.size = size
      configureLayout(fingers)
      ride('free')
    },
    step(count) {
      for (let i = 0; i < count; ++i) {
        elapsed += 1000 / 60
        physicsStep()
      }
      const s = sim.state
      hud.update(s, session, settings, controls.device, !!recorder.last, world.course, world.ghost)
      return { phase:s.phase, charge:s.charge, tack:s.tack, off:s.boardKind, unhooked:s.unhooked,
        held:[...el('touch').querySelectorAll('.held')].map(k=>k.dataset.hold) }
    },
    result(id) {
      const event = recorder.last?.landing
      return { name:event?.name, ok:!!event && tricks.find(t=>t.id === id).match(event) }
    }
  }
`
const bundle = await build({
  configFile: false, publicDir: false, base: './', logLevel: 'error',
  build: { target: 'es2022', write: false, emptyOutDir: false },
  plugins: [{
    name: 'test-riding-clock', enforce: 'pre',
    transform(code, id) {
      if (id.endsWith('/src/main.ts')) return code + probe
    },
  }, viteSingleFile()],
})
const html = [bundle].flat()[0].output.find(file => file.fileName === 'index.html').source
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.context().setOffline(true)
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({ contentType: 'text/html', body: html }) : route.abort())
  await page.addInitScript(() => {
    const frame = requestAnimationFrame.bind(window)
    window.requestAnimationFrame = () => 0
    // Chromium coalesces touch moves until the next screen refresh.
    window.afterMove = () => new Promise(resolve => frame(() => frame(resolve)))
    window.addEventListener('pointerdown', e => { window.lastPointer = e.pointerId }, true)
  })
  await page.goto('https://kitefall.invalid/')
  await page.evaluate(() => document.fonts.ready)
  const cdp = await page.context().newCDPSession(page)
  const tick = n => page.evaluate(n => window.deckTest.step(n), n)
  const contacts = new Map()
  const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...contacts.values()] })
  async function finger(id, action, dx = 0, dy = 0) {
    const moved = contacts.has(id)
    const p = await page.evaluate(({ action, dx, dy }) => {
      const node = document.querySelector(action === 'stick' ? '#stick' : '[data-hold="' + action + '"]')
      const b = node.getBoundingClientRect()
      const x = b.left + b.width * (.5 + dx * .37)
      const y = b.top + b.height * (.5 - dy * .37)
      if (!node.contains(document.elementFromPoint(x, y))) throw Error('Unreachable ' + action)
      return { x, y }
    }, { action, dx, dy })
    contacts.set(id, { id, ...p })
    await send(moved ? 'touchMove' : 'touchStart')
    if (moved) await page.evaluate(() => window.afterMove())
  }
  async function release(cancel = false) {
    contacts.clear()
    await send(cancel ? 'touchCancel' : 'touchEnd')
  }
  const tap = async action => { await finger(1, action); await release() }
  async function check(id) {
    const s = await tick(540)
    const result = await page.evaluate(id => window.deckTest.result(id), id)
    assert.ok(result.ok, id + ' landed as ' + result.name)
    assert.deepEqual(s.held, [])
    console.log('Tack', s.tack, result.name)
  }

  for (const left of [false, true]) {
    await page.setViewportSize(left ? { width: 844, height: 390 } : { width: 390, height: 844 })
    async function charge(unhook = false) {
      await page.evaluate(left => window.deckTest.start(left, left ? 'Compact' : 'Large'), left)
      await tick(20)
      if (left) {
        await tap('tack')
        assert.equal((await tick(170)).tack, -1)
      }
      if (unhook) await tap('unhook')
      assert.equal((await tick(1)).unhooked, unhook)
      await finger(2, 'edge')
      assert.ok((await tick(unhook ? 34 : 50)).charge > .95)
    }

    // Browser cancellation or losing pointer capture must never launch.
    await charge()
    if (left) {
      await finger(2, 'edge', .3)
      await page.evaluate(() => document.getElementById('touch-edge').releasePointerCapture(window.lastPointer))
      await finger(2, 'edge', -.3)
    }
    await release(!left)
    const idle = await tick(3)
    assert.deepEqual([idle.phase, idle.charge, idle.held], ['ride', 0, []])

    await charge()
    await finger(2, 'loop')
    assert.equal((await tick(26)).phase, 'air')
    await release()
    await check('mega')

    await charge()
    await release()
    await tick(21)
    await finger(1, 'stick', -.68, .8)
    await finger(2, 'boardOff')
    assert.equal((await tick(90)).off, 'superman')
    await release()
    await check('superman')

    await charge()
    await release()
    await tick(28)
    await finger(1, 'stick', -.72, .78)
    await finger(2, 'grab')
    await tick(40)
    await finger(2, 'spinFront')
    await tick(42)
    await finger(2, 'grab')
    await tick(24)
    await release()
    await check('method-360')

    await charge()
    await release()
    await tick(3)
    await finger(2, 'boardOff')
    await tick(8)
    await finger(1, 'tack') // changes to Loop after takeoff
    await finger(2, 'front')
    await tick(30)
    await finger(2, 'boardOff')
    await tick(81)
    await release()
    await check('doobie-board')

    // Change steering hand mid-loop without dropping the board.
    await charge()
    await release()
    await tick(11)
    await tap('loop')
    await tick(10)
    await finger(2, 'boardOff')
    await tick(27)
    await finger(1, 'stick', -.8)
    await finger(2, 'loop')
    await tick(9)
    await finger(2, 'boardOff')
    await tick(80)
    await release()
    await check('s-loop-board')

    await charge(true)
    await finger(2, 'pass') // cross the middle row without stopping
    await finger(2, 'front')
    await tick(12)
    await release()
    await finger(1, 'stick', .7)
    await finger(2, 'pass')
    await release()
    await tick(38)
    await finger(2, 'spinFront')
    await tick(8)
    await release()
    await check('slim-5')

    await charge(true)
    await release()
    await tick(3)
    await finger(2, 'back')
    await tick(8)
    await release()
    await tick(4)
    await tap('pass')
    await tick(24)
    await tap('pass')
    await check('kgb-double')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
