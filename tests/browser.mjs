import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

// Exercise the actual bundled game without a network or an internal debug API.
// Control only the browser's frame clock and Gamepad API for repeatable timings.
const file = new URL('../' + (process.env.DIST_DIR || 'dist') + '/index.html', import.meta.url)
assert.ok(existsSync(file), 'Run npm run build before this test.')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})

const failures = []
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } })
  page.on('pageerror', error => failures.push(error.message))
  page.on('request', req => { if (/^https?:/.test(req.url())) failures.push(req.url()) })
  await page.addInitScript(() => {
    const pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) }
    let now = 0
    let queue = []
    performance.now = () => now
    window.requestAnimationFrame = callback => queue.push(callback)
    navigator.getGamepads = () => [pad]
    window.tick = (ms, held = []) => {
      for (const [i, button] of pad.buttons.entries()) button.pressed = held.includes(i)
      while (ms > 0) {
        const dt = Math.min(ms, 160)
        now += dt
        ms -= dt
        const callbacks = queue
        queue = []
        for (const callback of callbacks) callback(now)
      }
    }
  })
  const advance = (ms, held = []) => page.evaluate(([ms, held]) => window.tick(ms, held), [ms, held])
  const press = async (button, ms = 32) => {
    await advance(ms, [button])
    await advance(32)
  }
  const click = selector => page.evaluate(selector => {
    const target = [...document.querySelectorAll(selector)].find(b => b.offsetWidth && !b.closest('[inert]'))
    if (!target) throw new Error('No active button matching ' + selector)
    target.click()
  }, selector)
  const action = name => click('[data-do="' + name + '"]')
  const read = id => page.locator('#' + id).textContent()
  const mode = () => page.locator('#game').getAttribute('data-page')
  const score = async () => Number((await read('score-total')).replaceAll(',', ''))
  const load = async () => {
    await page.goto(file.href)
    await page.evaluate(() => document.fonts.ready)
    await advance(17)
    assert.equal(await mode(), 'home')
  }
  await load()
  await action('settings')
  await click('[data-key=gear]')
  await click('[data-key=music]')
  await action('close')
  await press(15) // select Big Bay
  assert.equal(await read('spot-name'), 'Big Bay')
  await press(13)
  await press(0)
  assert.equal(await mode(), 'ride')
  assert.equal(await read('mode-name'), 'Big air')
  await advance(1150)
  await advance(825, [0])
  assert.match(await read('edge-label'), /Release/)
  await advance(180)
  await press(7)
  await advance(110)
  await press(5)
  await advance(6600)
  assert.match(await read('result-stamp'), /Megaloop Boogie/)
  assert.ok(await score() > 1200)
  await press(15)
  assert.equal(await mode(), 'replay')
  await press(0)
  const paused = await read('film-time')
  await advance(1100)
  assert.equal(await read('film-time'), paused)
  await press(1)
  await press(9)
  assert.equal(await read('panel-heading'), 'Paused')
  await press(0)
  await advance(350)
  assert.equal(await page.locator('#air-stats').isVisible(), false)
  await page.keyboard.down('Space')
  await advance(820)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await page.keyboard.up('Space')
  await advance(200)
  assert.equal(await page.locator('#air-stats').isVisible(), false)
  console.log('Gamepad jump, Boogie timing, replay and resume passed')
  // A jump started before the horn must receive a full landing and a score.
  for (let n = 0; n < 240 && await read('timer') !== '0:02'; n++) {
    await advance(500)
  }
  assert.equal(await read('timer'), '0:02')
  await page.keyboard.down('Space')
  await advance(825)
  await page.keyboard.up('Space')
  await advance(1400)
  assert.equal(await read('timer'), 'Last jump')
  await advance(8500)
  assert.equal(await read('panel-heading'), 'Heat results')
  assert.equal(await page.locator('#panel .log-row').count(), 2)
  await action('home')
  await load()
  assert.equal(await read('spot-name'), 'Big Bay')
  await action('records')
  assert.match(await read('panel'), /Megaloop Boogie/)
  await action('book')
  await click('[data-group=Freestyle]')
  await click('[data-id=kgb]')
  await advance(3700)
  assert.equal(await read('lesson-name'), 'KGB')
  await click('#demo-play')
  await advance(720)
  const seek = await page.locator('#demo-seek').inputValue()
  await advance(720)
  assert.equal(await page.locator('#demo-seek').inputValue(), seek)
  await action('practice')
  assert.equal(await mode(), 'ride')
  await advance(620)
  assert.equal(await read('hook'), 'Unhooked')
  await page.keyboard.down('Space')
  await advance(600)
  await page.keyboard.up('Space')
  await advance(90)
  await page.keyboard.press('q')
  await advance(330)
  await page.keyboard.press('f')
  await advance(1600)
  assert.match(await read('result-stamp'), /Trick landed.*KGB/s)
  assert.ok(await page.isVisible('#result-stamp .new-move'))
  await action('practice-next')
  await advance(1000)
  assert.doesNotMatch(await read('training'), /KGB$/)
  console.log('Full heat, overtime, offline persistence and guided handle pass passed')
  await page.keyboard.press('Escape')
  await action('home')
  await click('[data-mode=style]')
  await advance(92000)
  assert.equal(await read('panel-heading'), 'Heat results')
  assert.match(await read('panel'), /5,500/)
  await action('home')
  await click('[data-mode=cross]')
  await advance(44000)
  for (let i = 0; i < 190 && await read('tip') !== 'Finish'; i++) await advance(160)
  assert.equal(await read('tip'), 'Finish')
  assert.ok(await page.evaluate(() => localStorage.getItem('kitefall.ghost.v1.cape')))
  await page.keyboard.press('Escape')
  assert.equal(await read('panel-heading'), 'Finish line')
  assert.match(await read('panel'), /penalty/)
  await action('restart')
  await advance(400)
  assert.match(await read('split'), /Best /)
  console.log('Freestyle heat, race penalties and ghost rematch passed')
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
}
