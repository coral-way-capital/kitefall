import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'

const dest = process.env.SCREENSHOTS
if (dest) mkdirSync(dest, { recursive:true })
const safari = process.env.BROWSER === 'webkit'
const file = pathToFileURL(resolve(process.env.DIST_DIR || 'dist', 'index.html')).href
const game = process.env.KITEFALL_MOBILE_URL || file
const browser = safari ? await webkit.launch() : await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})

// Width and height in CSS pixels, then the top, horizontal and bottom insets.
// Include browser chrome, installed apps, tablet, foldable and split screen.
const sizes = [
  [390,844,47,0,34], [844,390,0,47,21], [320,568], [568,280], [375,553], [667,313],
  [390,664], [393,852,59,0,34], [932,430,0,59,21], [412,915,30,0,24],
  [360,640], [740,342,0,30,16], [400,500], [500,400], [768,750], [810,1080,24,0,20],
  [1194,834,24,0,20], [1024,600], [932,335,0,59], [360,460], [480,680], [915,412],
]
const issues = new Set()
let count = 0

async function page(touch = true) {
  const p = await browser.newPage(touch
    ? {...devices[safari ? 'iPhone 13' : 'Pixel 7'], deviceScaleFactor:1, viewport:{width:390,height:844}}
    : {viewport:{width:1320,height:810}})
  p.setDefaultTimeout(9000)
  p.on('pageerror',error => issues.add('Page error ' + error.message))
  if (game === file) p.on('request',r => {
    if (/^(http|ws)/.test(r.url())) issues.add('Request from single-file game ' + r.url())
  })
  await p.addInitScript(() => {
    let now = 0, callbacks = []
    window.requestAnimationFrame = callback => callbacks.push(callback)
    performance.now = () => now
    window.step = ms => {
      do {
        const dt = Math.min(ms, 150)
        ms -= dt
        now += dt
        const batch = callbacks
        callbacks = []
        for (const f of batch) f(now)
      } while(ms > 0)
    }
  })
  return p
}

const advance = (p,ms=45) => p.evaluate(ms=>window.step(ms),ms)
async function open(p,url = game) {
  await p.goto(url,{waitUntil:'domcontentloaded'})
  await p.evaluate(()=>document.fonts.ready.then(()=>window.step(40)))
  await p.addStyleTag({content:'* {animation-duration:0s!important; transition:none!important}'})
}

async function choose(p,[width,height,t=0,side=0,b=0]) {
  await p.setViewportSize({width,height})
  await p.evaluate(({t,side,b})=>{
    for (const [key,n] of Object.entries({t,l:side,r:side,b}))
      document.documentElement.style.setProperty('--safe-'+key,n+'px')
    window.dispatchEvent(new Event('resize'))
    window.step(67)
  },{t,side,b})
}

const click = (p,s) => p.evaluate(s => {
  const item = [...document.querySelectorAll(s)].find(i=>i.offsetWidth && !i.closest('[inert]'))
  if (!item) throw new Error('Missing ' + s)
  item.click()
  window.step(48)
},s)
const act = (p,command) => click(p,'[data-do="'+command+'"]')
const snap = (p,name) => dest ? p.screenshot({path:join(dest,name+'.jpg'),quality:90}) : undefined

async function check(p,name,dimensions) {
  const [width,height,t=0,side=0,b=0] = dimensions
  const label = `${name}-${width}x${height}`
  const errors = await p.evaluate(({width,height,t,side,b})=>{
    const errors = []
    if (Math.abs(innerWidth-width)>1 || Math.abs(innerHeight-height)>1) errors.push('bad viewport')
    const title = el=>el.id || el.dataset?.mode || el.dataset?.do || el.dataset?.hold || el.classList[0] || el.tagName
    const items = [...document.querySelectorAll('button,a,#stick,input,.wordmark,#timer,#tip,#training,#result-stamp,#score,#trick,#window,#speed,#air-stats,#edge-charge,.replay-title,.lesson-line')]
    const rects = []
    for (const item of items) {
      if (!item.offsetHeight || !item.offsetWidth || item.closest('[inert]') || item.disabled ||
          getComputedStyle(item).visibility === 'hidden') continue
      const r = item.getBoundingClientRect()
      const x = r.left + r.width/2, y = r.top + r.height/2
      let scroll = false, current = item.parentElement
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
      if (r.left < side-1 || r.right > width-side+1 || r.top < t-1 || r.bottom > height-b+1) errors.push(title(item)+' inset')
      if (item.matches('button,a,#stick,input') && getComputedStyle(item).pointerEvents !== 'none') {
        const hit = document.elementFromPoint(x,y)
        if (!item.contains(hit)) errors.push(title(item)+' covered by '+(hit ? title(hit):'edge'))
      }
      for (const [el,a] of rects) {
        if (el.contains(item) || item.contains(el)) continue
        const dx = Math.min(a.right,r.right)-Math.max(a.left,r.left)
        const dy = Math.min(a.bottom,r.bottom)-Math.max(a.top,r.top)
        if (dx>3 && dy>3) errors.push(title(item)+' over '+title(el))
      }
      rects.push([item,r])
    }
    return errors
  },{width,height,t,side,b})
  for (const e of errors) issues.add(label+' '+e)
  count++
  if (dest && (errors.length || process.env.MOBILE_ALL_SHOTS || sizes.indexOf(dimensions)<8)) await snap(p,label)
}

async function layout() {
  const p = await page()
  await open(p)
  const matrix = async (name,layouts=sizes) => {
    for (const d of layouts) {
      await choose(p,d)
      await check(p,name,d)
    }
    await choose(p,sizes[0])
  }
  await matrix('home')
  await act(p,'settings')
  await act(p,'thumb')
  await matrix('touch',sizes.slice(0,6))
  await click(p,'[data-value=left]')
  await click(p,'[data-value=Large]')
  await click(p,'[data-pref=battery]')
  await act(p,'close')
  await click(p,'[data-key=camera]')
  await matrix('cameras',sizes.slice(0,8))
  assert.equal(await p.locator('.camera-view').count(),9)
  await click(p,'[data-view=Chase]')
  await act(p,'close')
  await open(p)
  assert.deepEqual(await p.evaluate(()=>[game.dataset.hand,game.dataset.buttons]),['left','large'])
  await click(p,'[data-mode=free]')
  await matrix('left')
  await act(p,'pause')
  await act(p,'settings')
  await act(p,'thumb')
  await click(p,'[data-value=right]')
  await click(p,'[data-value=Regular]')
  await act(p,'close')
  await act(p,'close')
  await act(p,'resume')
  await matrix('free')
  await act(p,'book')
  await matrix('lesson')
  await act(p,'practice')
  await matrix('practice')
  await p.close()
}

function url(params) {
  const u = new URL(game)
  u.search = new URLSearchParams(params).toString()
  return u.href
}

async function tutorial() {
  const p = await page()
  const cdp = safari ? null : await p.context().newCDPSession(p)
  await p.addInitScript(()=>{
    window.requests = []
    Object.defineProperty(navigator,'share',{value: async data => { window.requests.push(data) }})
  })
  const read = selector=>p.locator(selector).textContent()
  const tap = async selector=>{
    await p.tap(selector)
    await advance(p)
  }
  await open(p)
  await choose(p,sizes[0])
  await tap('#home [data-do=controls]')
  await snap(p,'first-ride')
  await tap('[data-do=first-ride]')
  assert.match(await read('#mode-name'),/First ride/)
  await open(p,url({play:'learn'}))
  await choose(p,sizes[0])

  // Chromium can drive native uninterrupted contacts, including a long
  // press. WebKit exposes native single taps. Send the other events in
  // sequence through its DOM using the same visible target and hit test.
  let held, point
  async function contact(selector) {
    const xy = await p.locator(selector).evaluate(el=>{
      const r = el.getBoundingClientRect()
      const x = r.left + r.width/2, y = r.top+r.height/2
      if (!el.contains(document.elementFromPoint(x,y))) throw new Error('Contact outside '+el.outerHTML.slice(0,70))
      return {x,y,id:1}
    })
    held = selector
    point = xy
    if (cdp) await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[xy]})
    else await p.locator(held).dispatchEvent('pointerdown',{pointerId:41,buttons:1,pointerType:'touch',clientX:xy.x,clientY:xy.y})
  }
  async function release(){
    if (cdp) await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    else await p.locator(held).dispatchEvent('pointerup',{pointerId:41,pointerType:'touch',clientX:point.x,clientY:point.y})
  }
  async function camera(where) {
    const selector = where+' [data-do=camera]'
    await contact(selector)
    await p.waitForTimeout(470)
    await release()
    await advance(p)
    assert.equal(await p.locator('button.camera-view:visible').count(),9)
    await tap('[data-view=Waterline]')
    assert.equal(await p.locator('.camera-view').count(),0)
  }
  await camera('#hud')
  assert.match(await read('#toast'),/Waterline/)
  await tap('#hud [data-do=camera]')
  assert.match(await read('#toast'),/Wide/)
  // Dispatch a complete hold in a single task so no timer can run. Slow
  // devices may deliver both events after the same long WebGL frame.
  const counts = await p.evaluate(()=>{
    const target = document.querySelector('#hud [data-do=camera]')
    function attempt(ms, end, dx=0) {
      for (const type of ['pointerdown',end]) {
        const e = new PointerEvent(type, {
          pointerType:'touch',pointerId:19,clientX:type==='pointerdown' ? 90:90+dx,clientY:44,bubbles:true,
        })
        Object.defineProperty(e,'timeStamp',{value:type==='pointerdown' ? 1000:1000+ms})
        target.dispatchEvent(e)
      }
      if (document.querySelector('.camera-view')) {
        // The release can retarget the browser click to the new backdrop.
        document.querySelector('#overlay').dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}))
      }
      return document.querySelectorAll('.camera-view').length
    }
    return [attempt(135,'pointerup'),attempt(590,'pointercancel'),attempt(530,'pointerup',80),attempt(506,'pointerup')]
  })
  assert.deepEqual(counts,[0,0,0,9])
  await tap('[data-view=Chase]')
  await contact('#touch-edge')
  await advance(p,520)
  assert.notEqual(await read('#edge-word'),'Edge')
  await choose(p,sizes[1])
  await release()
  await advance(p,250)
  assert.equal(await read('#edge-word'),'Edge')
  assert.equal(await p.locator('#touch .held,#touch.in-air').count(),0)
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')))
  assert.equal(await read('#panel-heading'),'Paused')
  await tap('[data-do=resume]')
  await open(p,url({play:'learn'}))
  await choose(p,sizes[0])
  const route = [
    ['Boost',1,[]], ['Megaloop',.5,[[170,'loop']]],
    ['Loop + roll',.5,[[400,'loop'],[600,'back']]], ['KGB',.25,[[110,'back'],[435,'pass']]],
  ]
  for (const [n,[name,speed,beats]] of route.entries()) {
    const layout = sizes[n%2]
    await choose(p,layout)
    await advance(p,800)
    assert.equal(await read('#training b'),name)
    assert.ok((await read('#mode-name')).includes((n+1)+'/4'))
    assert.ok((await read('#practice-speed')).includes(speed+'×'))
    assert.equal(await p.locator('#touch-edge.cue').count(),1)
    await check(p,'guide'+n,layout)
    await contact('#touch-edge')
    await advance(p,n===3 ? 550 : 825)
    assert.equal(await read('#edge-word'),'Release')
    await check(p,'takeoff'+n,layout)
    await release()
    let elapsed = 0
    for (const [at,action] of beats) {
      await advance(p,(at-elapsed)/speed)
      await contact('[data-hold="'+action+'"]')
      await advance(p,62/speed)
      await release()
      elapsed = at + 62
    }
    await advance(p,210/speed)
    await check(p,'sky'+n,layout)
    for (let remaining=100; remaining>0 && !await p.locator('#result-stamp').isVisible(); remaining--) await advance(p,148)
    const stamp = await read('#result-stamp')
    assert.match(stamp,n===3 ? /First ride complete/ : /Trick landed/,name+' → '+stamp)
    await check(p,'success'+n,layout)
    if (n===1 || n===3) {
      await tap('#replay-last')
      await camera('#replay')
      await check(p,'replay'+n,layout)
      if (n===3) {
        for (const d of sizes.slice(0,8)) {
          await choose(p,d)
          await check(p,'replay',d)
        }
        await choose(p,layout)
      }
      await tap('#replay [data-do=close]')
    }
    await tap('#result-stamp .new-move')
    console.log(name + ' landed at ' + speed + '×')
  }
  assert.equal(await read('#mode-name'),'Free ride')
  await open(p,url({trick:'mega',utm_source:'test'}))
  assert.equal(await read('#lesson-name'),'Megaloop')
  await camera('#school')
  await tap('#share-lesson')
  const links = await p.evaluate(()=>window.requests)
  assert.equal(links.length,1)
  assert.equal(links[0].url,game === file ? 'https://kitefall.coralwaycapital.com/?trick=mega' : url({trick:'mega'}))
  // Simulate a short visual viewport above an open landscape keyboard.
  await choose(p,[720,302])
  await tap('#lesson-search')
  await p.locator('#lesson-search').fill('KGB')
  await advance(p,99)
  assert.equal(await p.locator('.typing').count(),1)
  await snap(p,'typing')
  await tap('#lessons .lesson[data-id=kgb]')
  await advance(p)
  assert.equal(await read('#lesson-name'),'KGB')
  assert.equal(await p.locator('.typing').count(),0)
  await open(p,url({trick:'invalid'}))
  assert.equal(await p.getAttribute('#game','data-page'),'home')
  await p.close()
  console.log('Camera hold, interruption, four guided tricks, replay, search and lesson links passed')
}

async function desktop() {
  const p = await page(false)
  await open(p,url({utm_source:'test'}))
  await act(p,'phone')
  assert.equal(await p.locator('.phone-qr svg').count(),1)
  await snap(p,'phone')
  if (dest) await p.locator('.phone-qr').screenshot({path:join(dest,'phone.png')})
  await p.close()
}


try {
  if (!process.env.MOBILE_QUICK) await layout()
  await desktop()
  await tutorial()
  console.log(`${count} mobile layout checks in ${safari?'WebKit':'Chromium'}`)
  if (issues.size) throw new Error([...issues].join('\n'))
} finally {
  await browser.close()
}
