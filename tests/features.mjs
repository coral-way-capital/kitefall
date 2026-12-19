import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const dest = process.env.SCREENSHOTS
if (dest) mkdirSync(dest, { recursive:true })
const file = pathToFileURL(resolve(process.env.DIST_DIR || 'dist', 'index.html')).href
const previewId = createHash('sha256').update(readFileSync(new URL('./poster.webp', file))).digest('hex').slice(0,12)
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const errors = []
async function scenario(touch) {
  const p = await browser.newPage({ viewport:{width:1320,height:810}, hasTouch:touch, locale:touch ? 'es-MX':'en-US' })
  p.on('pageerror', e => errors.push(e.message))
  p.on('request', r => { if (/^(http|ws)/.test(r.url())) errors.push(r.url()) })
  p.setDefaultTimeout(6000)
  await p.addInitScript(() => {
    let frame = [], now = 0
    window.requestAnimationFrame = fn => frame.push(fn)
    performance.now = () => now
    window.stepFrames = ms => {
      do {
        const step = Math.min(ms,180), batch = frame
        now += step
        ms -= step
        frame = []
        for (const f of batch) f(now)
      } while (ms > 0)
    }
  })
  const tick = (ms = 40) => p.evaluate(ms => window.stepFrames(ms), ms)
  const open = async () => { await p.goto(file); await p.evaluate(() => document.fonts.ready); await tick() }
  const read = id => p.textContent('#' + id)
  const active = () => p.getAttribute('#game','data-page')
  const click = selector => p.evaluate(selector => {
    const el = Array.from(document.querySelectorAll(selector)).find(b => !b.closest('[inert]') && b.offsetWidth)
    if (!el) throw new Error('Missing ' + selector)
    el.click()
  }, selector)
  const act = s => click('[data-do="' + s + '"]')
  const choose = async (w,h) => {
    await p.setViewportSize({width:w,height:h})
    await p.evaluate(()=>window.dispatchEvent(new Event('resize')))
    await tick(70)
  }
  const snap = async (name, strict = false) => {
    const {width,height} = p.viewportSize()
    const clipped = await p.evaluate(() => {
      const buttons = [...document.querySelectorAll('button,a,input:not([type=range])')]
      const issues = []
      for (const item of buttons) {
        if (!item.offsetWidth || item.closest('[inert]') || item.disabled) continue
        if (getComputedStyle(item).pointerEvents === 'none') continue
        const b = item.getBoundingClientRect()
        const x = (b.left + b.right) / 2, y = (b.top + b.bottom) / 2
        let current = item.parentElement, scroll = false
        while (current && current.id !== 'game') {
          const style = getComputedStyle(current)
          if (['auto','scroll'].includes(style.overflowY) && current.scrollHeight > current.clientHeight ||
            ['auto','scroll'].includes(style.overflowX) && current.scrollWidth > current.clientWidth) {
            scroll = true
            break
          }
          current = current.parentElement
        }
        if (scroll) continue
        const hit = document.elementFromPoint(x,y)
        if (!item.contains(hit) || b.left < -2 || b.right > innerWidth+2 || b.bottom > innerHeight+2 || b.top < -2) {
          issues.push([item.dataset.do || item.dataset.hold || item.id, hit?.closest('button')?.dataset.do || hit?.id || hit?.className?.toString()].join('/'))
        }
      }
      return issues
    })
    if (clipped.length) {
      const message = `${width}x${height} ${name} clipped or covered ${clipped.join(' ')}`
      if (strict) errors.push(message)
      console.log(message)
    }
    // After simulating a full World Tour heat, slower software drivers
    // may still be presenting frames when the results have already arrived.
    if (dest) await p.screenshot({path:join(dest,`${name}-${width}.jpg`),quality:90,timeout:30000})
  }
  const sizeSet = touch ? [[390,844],[320,568],[400,500],[844,390],[640,360],[768,1024]] :
    [[1320,810],[1024,640],[1280,720],[800,600],[1920,1080]]
  async function gallery(name, strict = false) {
    if (dest || strict) for (const [w,h] of sizeSet) {
      await choose(w,h)
      await snap(name,strict)
    }
    await choose(...sizeSet[0])
  }
  await open()
  const base = await p.getAttribute('link[rel=canonical]', 'href')
  assert.equal(base, 'https://kitefall.coralwaycapital.com/')
  assert.equal(await p.getAttribute('meta[property="og:image"]', 'content'), base + 'poster.webp?v=' + previewId)
  await gallery('menu', true)
  assert.equal(await p.locator('#home [data-do=sponsor]').count(), 0)
  assert.doesNotMatch(await read('home'), /Coral Way Capital|Yuckite|Instituto Tropical/)
  await act('kit')
  await tick()
  await gallery('studio',true)
  await act('sponsor')
  await snap('partners', true)
  assert.match(await read('panel'), /Instituto Tropical.*Yuckite/s)
  assert.equal(await p.locator('#panel a[target="_blank"][rel="noopener noreferrer"]').count(),4)
  assert.match(await p.getAttribute('.partner-cta','href'), /utm_source=kitefall.*#assessment/)
  await act('close')
  assert.equal(await active(),'kit')
  await click('[data-view=jersey]')
  await tick(375)
  await snap('jersey',true)
  await act('kit-flip')
  await tick(1600)
  await snap('jersey-back',true)
  await click('[data-kit=Orchid]')
  await click('[data-view=air]')
  await tick()
  assert.match(await read('kit-title'), /Orchid/)
  await snap('pose')
  await click('[data-view=kite]')
  await tick()
  await snap('kite')
  await click('[data-view=board]')
  await tick()
  await snap('board')
  await act('kit-flip')
  await tick(1600)
  await snap('board-back',true)
  await act('kit-apply')
  await open()
  await act('kit')
  assert.equal(await read('kit-title'),'Orchid')
  await act('close')
  await act('online')
  assert.equal(await read('panel-heading'),'Play online')
  assert.equal(await p.getAttribute('.net-visit','href'), 'https://kitefall.coralwaycapital.com/?play=play')
  await act('close')
  await act('tour')
  assert.equal(await p.locator('.tour-stop').count(),12)
  await gallery('tour')
  assert.equal(await p.locator('#panel [data-do=sponsor]').count(),0)
  await act('tour-watch')
  await tick(3200)
  await gallery('lesson')
  assert.match(await read('lesson-name'),/Megaloop/)
  await act('pin-lesson')
  await act('show-pins')
  assert.equal(await p.locator('.lesson').count(),1)
  await act('show-pins')
  await act('close')
  assert.equal(await read('panel-heading'),'World Tour')
  await act('tour-start')
  await tick(1400)
  await snap('launch')
  await tick(3400)
  assert.equal(await p.locator('.race-row').count(),3)
  await act('expand-field')
  await tick(190)
  assert.equal(await p.locator('.race-row').count(),4)
  await gallery('tour-riding')
  await act('expand-field')
  await tick()
  await act('pause')
  const paused = await read('timer')
  await tick(1300)
  assert.equal(paused, await read('timer'))
  await act('resume')
  await act('camera')
  await tick(440)
  assert.match(await read('toast'), /Waterline/)
  await gallery('waterline',true)
  if (!touch) {
    await p.keyboard.down('Space')
    await tick(835)
    await p.keyboard.up('Space')
    await tick(205)
    await p.keyboard.press('l')
    await tick(1100)
    await snap('tour-megaloop')
    await tick(5100)
    await snap('tour-score')
    assert.ok(Number((await read('score-total')).replaceAll(',',''))>0)
    await p.keyboard.press('r')
    await tick(1740)
    await snap('edit')
    await act('director')
    await tick()
    await p.keyboard.press('Escape')
    await choose(550,340)
    await tick(122000)
    await choose(1320,810)
    await snap('tour-finish')
    await act('sponsor')
    assert.equal(await p.locator('.team-credits').count(),1)
    await act('close')
    assert.match(await read('panel'), /Tour · \d+ pts/)
    assert.equal(await p.locator('.standing').count(),4)
    // Reading the GPU surface back into a full-size PNG waits on every
    // frame enqueued by the accelerated two-minute simulation.
    const cardReady = () => p.locator('.card-wrap canvas').waitFor({timeout:30000})
    await act('card')
    await cardReady()
    const cardSize = await p.locator('.card-wrap canvas').evaluate(c=>[c.width,c.height])
    assert.deepEqual(cardSize,[1080,1350])
    await snap('postcard')
    await act('card-camera')
    await cardReady()
    await snap('postcard-second')
    const getting = p.waitForEvent('download')
    await act('card-save')
    const png = await getting
    assert.equal(png.suggestedFilename(),'Kitefall-progreso-big.png')
    assert.equal(await png.failure(),null)
    await act('close')
    await act('tour-next')
    assert.match(await p.textContent('.tour-pick'), /Lagoon Sessions/)
    await open()
    await act('tour')
    assert.match(await p.textContent('.tour-progress'), /1\/12/)
    await act('close')
    await act('book')
    await p.locator('#lesson-search').fill('Doobie')
    await p.locator('#lesson-search').press('Enter')
    await tick(2800)
    assert.match(await read('lesson-name'),/Doobie/i)
    await snap('find')
    await act('lesson-beat')
    await tick()
    const at = await p.inputValue('#demo-seek')
    await tick(500)
    assert.equal(await p.inputValue('#demo-seek'),at)
    await act('practice')
    await p.keyboard.press('v')
    assert.match(await read('practice-speed'),/0\.5/)
    await tick(1500)
    await snap('practice')
    await p.keyboard.down('Space')
    await tick(820)
    await p.keyboard.up('Space')
    await tick(11000)
    assert.ok((await p.textContent('#result-stamp .stamp-note')).length > 5)
    await snap('feedback')
    console.log('Tour replay and results, persisted progression, lesson search and precision practice passed')
  } else {
    await act('pause')
    await act('home')
    await act('spot')
    await click('[data-location=progreso]')
    await snap('spots')
    await act('close')
    await click('[data-mode=style]')
    await tick(1200)
    await gallery('ride', true)
    const cdp = await p.context().newCDPSession(p)
    async function touchButton(action, ms) {
      const {x,y} = await p.locator('[data-hold="'+action+'"]').evaluate(b=>{
        const r = b.getBoundingClientRect()
        return {x:(r.left+r.right)/2,y:(r.top+r.bottom)/2}
      })
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:0}]})
      await tick(ms)
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    }
    await touchButton('edge',600)
    await tick(100)
    await touchButton('back',66)
    await tick(260)
    await touchButton('pass',42)
    await tick(166)
    await snap('touch-pass')
    await tick(1500)
    await snap('touch-score')
    assert.match(await read('result-stamp'), /KGB/)
    console.log('Touch KGB and layout checks passed')
  }
  await p.close()
}
try {
  await scenario(false)
  await scenario(true)
  assert.deepEqual(errors,[])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
