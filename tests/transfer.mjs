import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'

const file = pathToFileURL(resolve(process.env.DIST_DIR || 'dist', 'index.html')).href
const destination = process.env.KITEFALL_TRANSFER_URL || file
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const records = 'kitefall.logbook.v1'
const passport = 'kitefall.worldtour.v1'
const stars = 'kitefall.starred.v2'
const profile = 'kitefall.online.profile'
const failures = []
const old = {
  [records]: { highest:10, longest:6.44, landed:18, crashes:3, mostPoints:1888, bestMove:'KGB',
    learned:['kgb'], sessions:{free:120,big:3100,style:2100,cross:68.23} },
  [passport]: { 'progreso-big': { place:1, bonus:true, score:5700 } },
  [stars]: ['mega'], [profile]:'first-rider'.padEnd(32, '_'),
}
const newer = {
  [records]: { highest:19, longest:5.44, landed:7, crashes:4, mostPoints:1718, bestMove:'Megaloop',
    learned:['mega'], sessions:{free:215,big:4000,style:1100,cross:91.48} },
  [passport]: { 'progreso-big': { place:2, bonus:false, score:6400 } },
  [stars]: ['kgb'], [profile]:'other-rider'.padEnd(32, '_'),
}
const act = (p, action) => p.locator(`[data-do="${action}"]`).filter({visible:true}).first().click()
const saved = p => p.evaluate(keys => Object.fromEntries(keys.map(k => [k, k === 'kitefall.online.profile'
  ? localStorage.getItem(k) : JSON.parse(localStorage.getItem(k))])), Object.keys(old))
async function open(url, sample, touch) {
  const p = await browser.newPage({
    viewport: touch ? {width:320,height:568} : {width:1280,height:780}, hasTouch:touch,
  })
  p.setDefaultTimeout(10000)
  p.on('pageerror', error => failures.push(error.message))
  p.on('request', request => {
    if (request.method() !== 'GET' || request.url().includes('rider_')) failures.push(request.method())
  })
  await p.addInitScript(({sample, profile}) => {
    if (localStorage.getItem(profile)) return
    for (const [key,value] of Object.entries(sample)) localStorage.setItem(key, key === profile ? value : JSON.stringify(value))
  }, {sample, profile})
  await p.goto(url)
  await act(p, 'records')
  await act(p, 'progress')
  return p
}
try {
  const p = await open(file, old, false)
  const [download] = await Promise.all([p.waitForEvent('download'), p.click('#progress-save')])
  assert.equal(download.suggestedFilename(), 'Kitefall-progress.json')
  const buffer = await readFile(await download.path())
  assert.deepEqual(JSON.parse(buffer.toString()), {
    format:'kitefall-progress', version:1, records: old[records], stars:old[stars], medals:old[passport],
  })
  await p.close()
  const q = await open(destination, newer, true)
  const choose = async bytes => {
    const [chooser] = await Promise.all([q.waitForEvent('filechooser'),q.tap('#progress-open')])
    await chooser.setFiles({name:'Kitefall-progress.json', mimeType:'application/json', buffer:bytes})
  }
  await choose(Buffer.from('{"format":"wrong"}'))
  await q.locator('#progress-message:visible').waitFor()
  assert.equal(await q.isVisible('#progress-merge'), false)
  await choose(buffer)
  await q.locator('#progress-review:visible').waitFor()
  assert.deepEqual(await q.locator('#progress-review b').allTextContents(), ['1','1','1'])
  assert.deepEqual(await saved(q), newer)
  await q.tap('#panel [data-do=close]')
  await act(q,'progress')
  assert.equal(await q.isVisible('#progress-merge'), false)
  assert.deepEqual(await saved(q), newer)
  for (let n = 0; n < 2; n++) {
    if (n) await act(q, 'progress')
    await choose(buffer)
    await q.tap('#progress-merge')
    await q.locator('[data-do=progress]:visible').waitFor()
    const result = await saved(q)
    assert.deepEqual(result, {
      [records]: { highest:19, longest:6.44, landed:18, crashes:4, mostPoints:1888, bestMove:'KGB',
        learned:['mega','kgb'], sessions:{free:215,big:4000,style:2100,cross:68.23} },
      [passport]: { 'progreso-big': { place:1, bonus:true, score:6400 } },
      [stars]: ['kgb','mega'], [profile]:newer[profile],
    })
    await q.reload()
    await act(q, 'records')
    assert.deepEqual(await saved(q), result)
  }
  assert.deepEqual(failures, [])
  console.log('Solo export, invalid file, phone review, cancel, repeat merge, persistence and profile isolation passed.')
} finally {
  await browser.close()
}
