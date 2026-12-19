import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { config, createKiteServer } from '../server/index.mjs'
import { rm } from 'node:fs/promises'

// An independent profile per rider. No game-side debug APIs or abbreviated clocks.
const temp = mkdtempSync(join(tmpdir(), 'kitefall-online-test-'))
const dir = process.env.SCREENSHOTS
const external = process.env.KITEFALL_SMOKE_URL
const short = Boolean(external) || process.env.SHORT_HEAT === '1'
const series = process.env.TRIPLE_CROWN === '1'
const local = external ? null : createKiteServer({
  ...config({ DIST_DIR: resolve(process.env.DIST_DIR || 'dist'), DATA_DIR: temp }),
  host: '127.0.0.1', port: 0,
})
const address = external || `http://127.0.0.1:${(await local.listen()).port}/`
if (dir) mkdirSync(dir, { recursive:true })
const failures = []
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader'],
})
const now = () => new Date().toISOString().slice(11,19)
const click = (p, selector) => p.locator(selector).filter({visible:true}).first().click()
const act = (p, action) => click(p, `[data-do="${action}"]`)
const shot = async (p, name) => {
  if (dir) await p.screenshot({path:join(dir,name+'.jpg'), quality:92})
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const start = async (name, viewport, url) => {
  const page = await browser.newPage({ viewport })
  // Capture only this page's invite. Never overwrite the user's clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {value:{
      writeText: async text => { window.copied = text },
    }})
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', err => failures.push(name + ' ' + err.message))
  page.on('console', m => { if (m.type()==='error') failures.push(name + ' ' + m.text().slice(0,200)) })
  page.on('websocket', socket => {
    socket.on('framereceived', ({payload}) => {
      try {
        const data = JSON.parse(payload)
        if (['joined','history','results','error'].includes(data.type)) console.log(now(),name, data.type, data.code || data.tick || '')
        if (data.type === 'error') failures.push(data.code)
      } catch {}
    })
  })
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready)
  if (!new URL(url).searchParams.has('room')) {
    await shot(page, 'home-' + name)
    await act(page, 'online')
  }
  await page.locator('#rider-name').fill(name)
  return page
}
try {
  const p = await start('Alba', { width:1140, height:720 }, address)
  await shot(p,'online')
  await click(p,'[data-event="style"]')
  await click(p,'[data-at="progreso"]')
  assert.equal(await p.isChecked('#share-run'), false)
  if (!short) await p.check('#share-run')
  await act(p,series ? 'net-series' : 'net-create')
  const room = await p.locator('.invite-strip strong').textContent()
  assert.match(room, /^[A-Z0-9]{6}$/)
  console.log(now(),'Private lobby created at', new URL(address).origin)
  await act(p,'net-copy')
  const invite = await p.evaluate(() => window.copied)
  assert.equal(invite, (process.env.KITEFALL_INVITE_URL || address) + '?room=' + room)
  const q = await start('Viento', { width:864, height:540 }, invite)
  assert.equal(await q.inputValue('#room-input'), room)
  assert.equal(await q.isChecked('#share-run'), false)
  await act(q, 'net-join')
  await p.locator('.entry').nth(1).waitFor()
  await q.locator('.entry').nth(1).waitFor()
  if (series) {
    assert.match(await p.textContent('#panel-heading'),/Triple Crown/)
    assert.match(await q.textContent('.discipline-order'),/Freestyle.*Kitecross.*Big air/s)
  }
  await shot(p, 'private')
  await act(p,'net-start')
  await q.locator('#count-in:visible').waitFor()
  await shot(q, 'countdown')
  await p.locator('#count-in').waitFor({state:'hidden'})
  await wait(200)
  assert.equal(await q.locator('.race-row').count(),2)
  await act(q,'camera')
  await shot(p,'riders')
  if (!external) {
    await Promise.all([p.keyboard.down('Space'),q.keyboard.down('Space')])
    await wait(580)
    await Promise.all([p.keyboard.up('Space'),q.keyboard.up('Space')])
    await Promise.all([p.keyboard.press('q'),q.keyboard.press('e')])
    await wait(350)
    await p.keyboard.press('f')
    await shot(q, 'powered')
    await p.locator('#result-stamp:visible').waitFor()
    console.log(now(), 'Landed:', await p.innerText('#result-stamp'), await q.innerText('#result-stamp'))
    await wait(550)
    await shot(p, 'pass')
    assert.ok(Number((await p.textContent('#score-total')).replaceAll(',',''))>0)
    assert.ok(Number((await q.textContent('#score-total')).replaceAll(',',''))>0)
    await p.keyboard.press('Escape')
    const timer = await p.textContent('#timer')
    await wait(1300)
    assert.notEqual(await p.textContent('#timer'),timer)
    await p.keyboard.press('Escape')
    console.log(now(), 'Concurrent riders and server clock passed')
  }
  if (!short) {
    await Promise.all([p,q].map(page=>page.locator('.net-results-links').waitFor({timeout:105000})))
    assert.equal(await p.locator('.standing').count(),2)
    await shot(p, 'net-results')
    if (series) {
      const advance = async (mode) => {
        assert.equal(await p.locator('.overall-row').count(),2)
        await act(p,'net-rematch')
        await p.getByRole('button',{name:/Waiting/}).waitFor()
        await act(q,'net-rematch')
        await p.locator('#count-in:visible').waitFor()
        await p.locator('#count-in').waitFor({state:'hidden'})
        assert.equal(await p.textContent('#mode-name'),mode)
        await wait(380)
      }
      await advance('Kitecross')
      await p.keyboard.down('a')
      await q.keyboard.down('d')
      await wait(370)
      await p.keyboard.up('a')
      await q.keyboard.up('d')
      await shot(q,'race')
      await Promise.all([p,q].map(page=>page.locator('.net-results-links').waitFor({timeout:132000})))
      await shot(p,'stage2')
      console.log(now(),'Race totals',await p.locator('.overall-row strong').allTextContents())
      await advance('Big air')
      for (let attempt = 0; attempt < 2; attempt++) {
        await Promise.all([p.keyboard.down('Space'),q.keyboard.down('Space')])
        await wait(800)
        await Promise.all([p.keyboard.up('Space'),q.keyboard.up('Space')])
        await wait(170)
        await p.keyboard.press('l')
        await q.keyboard.press('q')
        await wait(400)
        if (attempt === 0) await shot(p,'final-air')
        await wait(6800)
      }
      await Promise.all([p,q].map(page=>page.locator('.net-results-links').waitFor({timeout:132000})))
      const names = await p.locator('.champion bdi').allTextContents()
      assert.ok(names.length > 0)
      assert.deepEqual(await q.locator('.champion bdi').allTextContents(),names)
      assert.match(await p.textContent('[data-do=net-rematch]'),/New series/)
      console.log(now(),'Champions',names,await p.locator('.overall-row strong').allTextContents())
      await shot(p,'series-overall')
    }
    await act(p,'card')
    await p.locator('.card-wrap canvas').waitFor()
    await shot(p,'online-card')
    await act(p,'close')
    await act(p,'net-to-ranks')
    await p.locator('.standing').nth(1).waitFor()
    await shot(p,'ranks')
    assert.equal(await p.locator('.standing').count(), 2)
    console.log(now(), 'Ranked results published to local leaderboard')
    assert.equal(await p.locator('[data-do=net-watch]').count(), 1)
    await act(q,'net-to-ranks')
    await act(q,'net-watch')
    await q.locator('#film-name:visible').waitFor()
    assert.match(await q.textContent('#film-name'), /Alba/)
    await act(q,'next-cue')
    assert.equal(await q.isVisible('#director'),false)
    assert.equal(await q.isVisible('#film-save'),false)
    await shot(q,'ranked-replay')
    await q.keyboard.press('Escape')
    await act(q,'net-duel')
    await q.locator('#count-in:visible').waitFor()
    await q.locator('#count-in').waitFor({state:'hidden'})
    await shot(q,'duel')
    assert.equal(await q.locator('.race-row').count(),2)
    await q.keyboard.press('Escape')
    await act(q,'finish')
    await q.locator('[data-do=net-watch]').waitFor()
    await act(p,'net-unshare')
    await p.locator('[data-do=net-watch]').waitFor({state:'detached'})
    await act(q,'net-all')
    await q.locator('.standing').nth(1).waitFor()
    assert.equal(await q.locator('[data-do=net-watch]').count(),0)
    if (series) {
      for (const event of ['cross','style']) {
        await click(q,'[data-event="'+event+'"]')
        await q.locator('.standing').nth(1).waitFor()
        assert.equal(await q.locator('[data-do=net-watch]').count(),0)
      }
      console.log(now(),'All three event boards verified')
    }
    console.log(now(), 'Replay opted in, played and raced in another profile, then withdrawn')
  } else {
    for (const page of [p,q]) {
      await page.keyboard.press('Escape')
      await act(page,'net-back')
    }
  }
  assert.deepEqual(failures, [])
  console.log(now(), 'Multiplayer browser test passed')
} finally {
  if (failures.length) console.error(failures)
  await browser.close()
  if (local) await local.close()
  await rm(temp, { recursive:true, force:true })
}
