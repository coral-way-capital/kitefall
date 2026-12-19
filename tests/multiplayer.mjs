import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { renderSVG } from 'uqr'
import { config, createKiteServer } from '../server/index.mjs'
import { rm } from 'node:fs/promises'

// An independent profile per rider. No game-side debug APIs or abbreviated clocks.
const temp = mkdtempSync(join(tmpdir(), 'kitefall-online-test-'))
const dir = process.env.SCREENSHOTS
const mobile = process.env.MOBILE_PEER === '1'
// A phone run uses a disposable judge even if the shell has a smoke URL.
const external = mobile ? undefined : process.env.KITEFALL_SMOKE_URL
const short = Boolean(external) || process.env.SHORT_HEAT === '1'
const series = !mobile && process.env.TRIPLE_CROWN === '1'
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
const phones = new WeakSet()
const touchInputs = new Set()
const click = (p, selector) => {
  const target = p.locator(selector).filter({visible:true}).first()
  return phones.has(p) ? target.tap() : target.click()
}
const act = (p, action) => click(p, `[data-do="${action}"]`)
const shot = async (p, name) => {
  if (dir) await p.screenshot({path:join(dir,name+'.jpg'), quality:92})
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const start = async (name, viewport, url, phone = false) => {
  const page = await browser.newPage({ viewport, isMobile:phone, hasTouch:phone })
  if (phone) {
    phones.add(page)
    await page.addInitScript(() => {
      // Intercept Web Share before a real share sheet can open.
      Object.defineProperty(navigator, 'share', {value:async data => { window.shared = data }})
    })
  }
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
    if (phone) socket.on('framesent', ({payload}) => {
      const message = JSON.parse(payload)
      if (message.type === 'input') {
        for (const frame of message.inputs) {
          if (frame.steer < -.3) touchInputs.add('steer')
          if (frame.edge) touchInputs.add('edge')
          if (frame.loop) touchInputs.add('loop')
        }
      }
    })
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

const portrait = { width:390, height:844 }
const landscape = { width:844, height:390 }
async function orient(page, viewport, name) {
  await page.setViewportSize(viewport)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await shot(page, name)
  const overflow = await page.evaluate(() => {
    const panel = document.getElementById('panel')
    return panel.offsetWidth ? panel.scrollWidth - panel.clientWidth : 0
  })
  assert.ok(overflow <= 2, name + ': horizontal overflow of ' + overflow + ' px')
}

async function phoneInvite(q, invite) {
  await act(q, 'net-copy')
  assert.equal(await q.evaluate(() => window.copied), invite)
  await act(q, 'net-invite')
  assert.equal(await q.evaluate(() => window.shared.url), invite)
  await act(q, 'net-code')
  const code = q.locator('#lobby-code svg')
  await code.scrollIntoViewIfNeeded()
  const expected = renderSVG(invite, { border:4, ecc:'M' }).match(/ d="([^"]+)"/)[1]
  assert.ok(await code.locator('path').getAttribute('d') === expected, 'The QR encodes the room invite')
  const qr = await code.boundingBox()
  assert.ok(qr.width > 150 && Math.abs(qr.width - qr.height) < 1)
  await orient(q, {width:320, height:568}, 'phone-qr-small')
  for (const size of [{width:568, height:320}, landscape]) {
    await orient(q, size, size === landscape ? 'phone-qr-wide' : 'phone-qr-compact')
    const wide = await code.boundingBox()
    assert.ok(wide.y > 0 && wide.y + wide.height < size.height, 'QR completely visible after rotation')
  }
  await act(q, 'net-code')
  await orient(q, portrait, 'phone-lobby')
}

async function phoneHeat(p, q) {
  // Send real touch events to the production deck. The desktop carves
  // upwind long enough for the phone to finish first and watch the chase.
  const cdp = await q.context().newCDPSession(q)
  const send = (type, touchPoints = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  async function hit(selector, dx = 0) {
    const b = await q.locator(selector).boundingBox()
    return { id:1, x:b.x + b.width * (.5 + dx), y:b.y + b.height * .5 }
  }
  await p.keyboard.down('d')
  await act(q, 'expand-field')
  await q.locator('#field.open-list .race-row.mine:visible').waitFor()
  await shot(q, 'phone-field')
  await act(q, 'expand-field')
  await send('touchStart', [await hit('#stick', -.27)])
  await q.locator('#stick[data-direction=w]').waitFor()
  await wait(350)
  await send('touchEnd')
  await send('touchStart', [await hit('#touch-edge')])
  await q.locator('#touch-edge.ready').waitFor()
  await send('touchMove', [await hit('#touch-right [data-hold=loop]')])
  await q.locator('#touch.in-air').waitFor()
  await send('touchEnd')
  await shot(q, 'phone-loop')
  await q.locator('#touch.in-air').waitFor({state:'hidden'})
  assert.equal(await q.locator('#touch .held').count(), 0)
  assert.deepEqual(touchInputs, new Set(['steer','edge','loop']))
  await orient(q, landscape, 'phone-race-wide')
  await act(q, 'pause')
  await q.getByText('Heat in progress').waitFor()
  await act(q, 'resume')
  if (!short) await q.waitForFunction(() =>
    parseInt(document.querySelector('.race-row.mine b')?.textContent) >= 7, null, {timeout:65000})
  await p.keyboard.up('d')
  if (short) return
  await orient(q, portrait, 'phone-race')
  await q.locator('#spectate:visible').waitFor({timeout:55000})
  await shot(q, 'phone-watch')
  await act(q, 'spectate')
  await q.locator('#game.watching').waitFor()
  assert.match(await q.textContent('#spectate'), /Alba/)
  assert.equal(await q.isVisible('#stick'), false)
  await shot(q, 'phone-spectating')
  await orient(q, landscape, 'phone-spectating-wide')
  await act(q, 'spectate')
  await q.locator('#game:not(.watching)').waitFor()
  await act(q, 'spectate')
  await q.locator('#game.watching').waitFor()
  console.log(now(), 'Touch carve, jump, pause and live spectating passed')
}
try {
  const p = await start('Alba', { width:1140, height:720 }, address)
  await shot(p,'online')
  await click(p,mobile ? '[data-event="cross"]' : '[data-event="style"]')
  await click(p,'[data-at="progreso"]')
  assert.equal(await p.isChecked('#share-run'), false)
  if (!short) await p.check('#share-run')
  await act(p,series ? 'net-series' : 'net-create')
  const room = await p.locator('.invite-strip strong').textContent()
  assert.match(room, /^[A-Z0-9]{6}$/)
  console.log(now(),'Private lobby created at', new URL(address).origin)
  await act(p,'net-copy')
  const invite = await p.evaluate(() => window.copied)
  assert.equal(invite, (mobile ? address : process.env.KITEFALL_INVITE_URL || address) + '?room=' + room)
  const q = await start('Viento', mobile ? portrait : { width:864, height:540 }, invite, mobile)
  assert.equal(await q.inputValue('#room-input'), room)
  assert.equal(await q.isChecked('#share-run'), false)
  if (mobile) await orient(q, portrait, 'phone-join')
  await act(q, 'net-join')
  await p.locator('.entry').nth(1).waitFor()
  await q.locator('.entry').nth(1).waitFor()
  if (mobile) await phoneInvite(q, invite)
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
  if (mobile) await phoneHeat(p, q)
  else if (!external) {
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
    if (mobile) {
      await orient(q, landscape, 'phone-results-wide')
      await orient(q, portrait, 'phone-results')
      assert.equal(await q.locator('.standing').count(),2)
      await act(q,'net-share')
      const shared = await q.evaluate(() => window.shared)
      assert.match(shared.title,/Kitecross.*Progreso/)
      assert.equal(shared.url, address + '?play=ranks&mode=cross&spot=progreso')
    }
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
    if (mobile) {
      await q.locator('.standing').nth(1).waitFor()
      // Open the shared link in a fresh document as its recipient would.
      await q.goto(await q.evaluate(() => window.shared.url))
      await q.locator('[data-event=cross].selected').waitFor()
      await q.locator('[data-at=progreso].selected').waitFor()
      await q.locator('.standing').nth(1).waitFor()
      await orient(q, {width:320, height:568}, 'phone-ranks-small')
      await orient(q, portrait, 'phone-ranks')
      await orient(q, {width:640, height:360}, 'phone-ranks-compact')
      await orient(q, landscape, 'phone-ranks-wide')
      await q.locator('[data-do=net-watch]').scrollIntoViewIfNeeded()
      await shot(q, 'phone-ranks-watch')
    }
    await act(q,'net-watch')
    await q.locator('#film-name:visible').waitFor()
    assert.match(await q.textContent('#film-name'), /Alba/)
    await act(q,'next-cue')
    assert.equal(await q.isVisible('#director'),false)
    assert.equal(await q.isVisible('#film-save'),false)
    await shot(q,'ranked-replay')
    if (mobile) {
      await orient(q, portrait, 'phone-replay')
      await act(q,'past-cue')
      await act(q,'film-play')
      await act(q,'close')
    } else await q.keyboard.press('Escape')
    await act(q,'net-duel')
    await q.locator('#count-in:visible').waitFor()
    await q.locator('#count-in').waitFor({state:'hidden'})
    await shot(q,'duel')
    assert.equal(await q.locator('.race-row').count(),2)
    if (mobile) await act(q,'pause')
    else await q.keyboard.press('Escape')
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
      if (phones.has(page)) await act(page,'pause')
      else await page.keyboard.press('Escape')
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
