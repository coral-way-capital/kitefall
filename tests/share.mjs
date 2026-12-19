import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Only shortcut the jump. The renderer, file encoders, dialogs and touch
// handlers below are the real app. Never call a native share implementation.
const fixture = `
  window.openSample = () => {
    ride('free')
    const shot = demonstrate(tricks.find(t => t.id === 'mega-spin'), 'lagoon')
    recorder.last = { ...shot, frames:shot.frames.slice(100,178), contact:77 }
    openReplay()
    clipCamera = 'Waterline'
    director = false
    playing = false
    clipSpeed = 1
    clipPosition = 16
    dirty = true
    drawClip(0)
    updatePlaybackUI()
  }
`
const result = await build({
  configFile:false, publicDir:false, base:'./', logLevel:'error',
  build:{ target:'es2022', write:false, emptyOutDir:false },
  plugins:[{
    name:'replay-test-clip', enforce:'pre',
    transform(code, id) { if (id.endsWith('/src/main.ts')) return code + fixture },
  }, viteSingleFile()],
})
const html = [result].flat()[0].output.find(file => file.fileName === 'index.html').source
const browser = await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader','--mute-audio'],
})
const dest = process.env.SCREENSHOTS
if (dest) mkdirSync(dest, { recursive:true })
const portrait = { width:320, height:568 }
const landscape = { width:740, height:360 }
const errors = []
const origin = 'https://kitefall.invalid/'
async function start(touch) {
  const page = await browser.newPage({ isMobile:touch, hasTouch:touch, viewport:touch ? portrait : { width:1024, height:600 } })
  page.setDefaultTimeout(18000)
  page.on('pageerror', e => errors.push(e.message))
  await page.context().setOffline(true)
  await page.route('**/*', route => {
    if (route.request().isNavigationRequest() && route.request().url() === origin) {
      return route.fulfill({ contentType:'text/html', body:html })
    }
    errors.push(route.request().url().slice(0,90))
    return route.abort()
  })
  await page.addInitScript(() => {
    window.received = []
    window.formats = ['image/png', 'video/mp4', 'video/webm']
    window.maxSize = Infinity
    window.revoked = []
    const revoke = URL.revokeObjectURL
    URL.revokeObjectURL = url => { window.revoked.push(url); revoke.call(URL, url) }
    Object.defineProperties(navigator, {
      canShare: { value: ({files}) => {
        if (!window.formats) throw new Error('Permission denied')
        return files?.length === 1 && files[0] instanceof File && window.formats.includes(files[0].type) && files[0].size <= window.maxSize
      }},
      share: { value: async function mockShare(payload) {
        const [file] = payload.files
        window.received.push({
          name:file.name, type:file.type, bytes:file.size, active:navigator.userActivation.isActive,
          fields:Object.keys(payload), count:payload.files.length,
        })
        if (window.cancelShare) throw new DOMException('Cancelled', 'AbortError')
      }},
    })
  })
  await page.goto(origin)
  assert.equal(await page.evaluate(() => navigator.share.name), 'mockShare')
  await page.evaluate(() => window.openSample())
  return page
}
try {
  const p = await start(true)
  const act = action => p.tap('[data-do="' + action + '"]:visible')
  const close = () => p.tap('#panel [data-do="close"]')
  const save = () => p.tap('#film-save')
  const calls = () => p.evaluate(() => window.received)
  const check = async name => {
    await p.locator('#panel').waitFor()
    const fits = await p.locator('#panel').evaluate(panel => panel.scrollWidth <= panel.clientWidth + 1 &&
      [...panel.querySelectorAll('button')].every(b => b.clientWidth + 1 >= b.scrollWidth && b.offsetHeight >= 39))
    assert.ok(fits, name + ' overflow')
    if (dest) await p.screenshot({ path:join(dest, name + '.png') })
  }
  const download = async (action, format, name) => {
    const [file] = await Promise.all([p.waitForEvent('download'), act(action)])
    assert.match(file.suggestedFilename(), /^Kitefall-[A-Za-z0-9-]+\.(png|webm|mp4)$/)
    const suffix = file.suggestedFilename().split('.').pop()
    if (format) assert.equal(suffix, format)
    const contents = await readFile(await file.path())
    if (suffix === 'png') assert.equal(contents.toString('hex',0,8), '89504e470d0a1a0a')
    if (suffix === 'webm') assert.equal(contents.toString('hex',0,4), '1a45dfa3')
    if (suffix === 'mp4') assert.equal(contents.toString('ascii',4,8), 'ftyp')
    if (dest) await writeFile(join(dest, name + '.' + suffix), contents)
    return { name:file.suggestedFilename(), bytes:contents.length }
  }
  await save()
  await check('save-portrait')
  await download('photo', 'png', 'original')
  assert.deepEqual(await calls(), [])
  await save()
  await act('share-photo')
  await p.waitForSelector('.replay-preview img')
  const preview = await p.locator('.replay-preview img').evaluate(async image => {
    await image.decode()
    return image.src
  })
  assert.equal(await p.isVisible('#toast'), false)
  await check('photo-portrait')
  await p.setViewportSize(landscape)
  await check('photo-landscape')
  assert.deepEqual(await calls(), [])
  await p.evaluate(() => { window.cancelShare = true })
  await act('share-send')
  assert.equal(await p.isVisible('.replay-preview img'), true)
  await p.evaluate(() => { window.cancelShare = false })
  await act('share-send')
  const saved = await download('share-save', 'png', 'review')
  const photo = { ...saved, active:true, type:'image/png', fields:['files'], count:1 }
  assert.deepEqual(await calls(), [photo, photo])
  await close()
  assert.ok(await p.evaluate(url => window.revoked.includes(url), preview))
  console.log('PNG download, rotation, local preview, cancellation, retry and file-only sharing passed')

  await save()
  await check('save-landscape')
  await act('share-video')
  await p.waitForSelector('#recording')
  const source = await p.locator('#world').evaluate(c => [c.width,c.height])
  await p.setViewportSize(portrait)
  await p.waitForSelector('.replay-preview video')
  await p.waitForFunction(() => document.querySelector('.replay-preview video')?.readyState >= 3)
  assert.deepEqual(await p.locator('.replay-preview video').evaluate(v => [v.videoWidth,v.videoHeight]), source)
  await check('video-portrait')
  await p.setViewportSize(landscape)
  await check('video-landscape')
  assert.equal((await calls()).length, 2)
  await act('share-send')
  const video = await download('share-save', null, 'review')
  const type = 'video/' + video.name.split('.').pop()
  assert.deepEqual((await calls())[2], { ...video, active:true, type, fields:['files'], count:1 })
  await close()
  await save()
  await download('record', null, 'original')
  await save()
  await act('share-video')
  await p.tap('#recording')
  await p.waitForSelector('#recording', { state:'hidden' })
  assert.equal(await p.isVisible('.replay-ready'), false)
  assert.equal((await calls()).length, 3)
  console.log(type, source.join('×'), 'rotation while encoding, preview, explicit sharing, direct save and cancel passed')

  // A phone which accepts only WebM should not get an MP4 or a PNG action.
  await p.setViewportSize({ width:393, height:851 })
  await p.evaluate(() => { window.formats = ['video/webm'] })
  await save()
  await check('webm-choices')
  assert.equal(await p.locator('[data-do="share-photo"]').count(), 0)
  await act('share-video')
  await p.waitForSelector('#recording')
  const size = await p.locator('#world').evaluate(c => [c.width,c.height])
  assert.ok(size[0] < size[1] && size.every(axis => axis % 2 === 0))
  await p.setViewportSize({ width:568, height:320 })
  await p.waitForFunction(() => document.querySelector('.replay-preview video')?.readyState >= 3)
  assert.deepEqual(await p.locator('.replay-preview video').evaluate(v => [v.videoWidth,v.videoHeight]), size)
  await check('webm-preview')
  assert.equal((await calls()).length, 3)
  await act('share-send')
  const webm = await download('share-save', 'webm', 'tall')
  assert.deepEqual((await calls())[3], { ...webm, active:true, type:'video/webm', fields:['files'], count:1 })
  await close()
  console.log('WebM-only sharing, rounded portrait dimensions and reverse rotation passed')

  await p.evaluate(() => { window.maxSize = 10; window.formats = ['image/png'] })
  await save()
  assert.equal(await p.locator('[data-do="share-video"]').count(), 0)
  await act('share-photo')
  await p.waitForSelector('[data-do="share-save"]')
  assert.equal(await p.locator('[data-do="share-send"]').count(), 0)
  await download('share-save','png','fallback')
  await close()
  // A delayed encoder result must not open a panel over a newer action.
  await p.evaluate(() => {
    window.maxSize = Infinity
    const canvas = document.getElementById('world')
    const original = canvas.toBlob
    canvas.toBlob = (callback, type) => {
      canvas.toBlob = original
      original.call(canvas, result => { window.finishImage = () => callback(result) }, type)
    }
  })
  await save()
  await act('share-photo')
  await save()
  await p.waitForFunction(() => typeof window.finishImage === 'function')
  await p.evaluate(() => window.finishImage())
  assert.equal(await p.isVisible('[data-do="photo"]'), true)
  assert.equal(await p.isVisible('.replay-ready'), false)
  await close()
  await p.evaluate(() => { window.formats = null })
  await save()
  assert.equal(await p.locator('.replay-choices').count(), 0)
  assert.equal((await calls()).length, 4)
  await p.close()

  const desktop = await start(false)
  await desktop.click('#film-save')
  assert.equal(await desktop.locator('.replay-choices').count(), 0)
  assert.equal(await desktop.locator('#panel [data-do="record"]').isVisible(), true)
  assert.equal(await desktop.locator('#panel [data-do="photo"]').isVisible(), true)
  assert.deepEqual(errors, [])
  console.log('Delayed image, file-size rejection, unavailable share targets and unchanged desktop save options passed')
} finally {
  await browser.close()
}
