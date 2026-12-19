// Run against a built directory. The gateway mounts the real HTTP handler
// beneath /kitefall/ and swaps isolated releases without touching dist.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { createKiteServer } from '../server/index.mjs'

const build = resolve(process.env.DIST_DIR || 'dist')
const read = file => readFileSync(join(build, file))
const html = read('index.html').toString()
const id = html.match(/name="kitefall-release" content="([0-9a-f]{24})"/)[1]
const sha = text => createHash('sha256').update(text).digest('base64')
const assets = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']
const temp = mkdtempSync(join(tmpdir(), 'kitefall-install-'))
const alternate = join(temp, 'next')
mkdirSync(alternate)
const next = createHash('sha256').update(id).digest('hex').slice(0, 24)
const updated = html.replace(id, next)
writeFileSync(join(alternate, 'index.html'), updated)
writeFileSync(join(alternate, 'kitefall-sw.js'),
  read('kitefall-sw.js').toString().replace(id, next).replace(sha(html), sha(updated)))
for (const file of assets) writeFileSync(join(alternate, file), read(file))

const server = distDir => createKiteServer({
  distDir, host:'127.0.0.1', port:0, dataDir:join(temp, distDir === build ? 'first' : 'second'), manual:true,
})
const first = server(build)
const second = server(alternate)
let upstream = first
let fault = ''
const gateway = createServer((req, res) => {
  if (!req.url.startsWith('/kitefall/')) return res.writeHead(200, { 'Content-Type':'text/html' }).end('<title>Parent</title>')
  req.url = req.url.slice('/kitefall'.length)
  if (fault === 'outage') return res.writeHead(503).end()
  if (fault === 'interrupted' && req.url === '/') {
    res.writeHead(200, { 'Content-Type':'text/html', 'Content-Length':String(html.length) })
    return res.write('<title>Incomplete game</title>', () => res.destroy())
  }
  if (fault === 'legacy') {
    if (req.url !== '/') return res.writeHead(404).end()
    return res.writeHead(200, { 'Content-Type':'text/html' }).end('<title>Legacy game</title>')
  }
  if (fault === 'partial' && req.url === '/icon-192.png') {
    return res.writeHead(200, { 'Content-Type':'image/png' }).end('wrong release')
  }
  upstream.http.emit('request', req, res)
})
gateway.on('upgrade', (req, socket, head) => {
  if (req.url !== '/kitefall/ws') return socket.destroy()
  req.url = '/ws'
  upstream.http.emit('upgrade', req, socket, head)
})
gateway.listen(0, '127.0.0.1')
await once(gateway, 'listening')
const origin = 'http://127.0.0.1:' + gateway.address().port
const base = origin + '/kitefall/'
const direct = 'http://127.0.0.1:' + (await first.listen()).port + '/'
await second.listen()
const context = await chromium.launchPersistentContext(join(temp,'profile'), {
  executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  env: { ...process.env, HOME:temp, XDG_CONFIG_HOME:join(temp,'config'), XDG_DATA_HOME:join(temp,'share'), XDG_CACHE_HOME:join(temp,'cache') },
  viewport: null, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const failures = []
context.on('weberror', e => failures.push(e.error().message))
await context.addInitScript(() => {
  if (!/^https?:$/.test(location.protocol) || !navigator.serviceWorker) return
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data.type === 'kitefall-status' && e.data.ready) window.cachedRelease = e.data.release
  })
})
const page = await context.newPage()
page.setDefaultTimeout(20000)
const devtools = await context.newCDPSession(page)
await devtools.send('Page.enable')
const cached = (release = id) => page.waitForFunction(release => window.cachedRelease === release, release)
const shown = () => page.locator('meta[name=kitefall-release]').getAttribute('content')
const reconnect = () => page.evaluate(() => window.dispatchEvent(new Event('online')))
const keys = () => page.evaluate(async () => {
  const cachesByName = {}
  for (const name of await caches.keys()) {
    const cache = await caches.open(name)
    cachesByName[name] = (await cache.keys()).map(r => r.url).sort()
  }
  return cachesByName
})
const expected = release => ({
  'parent-data': [origin + '/hello'],
  ['kitefall:' + base + ':' + release]: [base, ...assets.map(file => base + file)].sort(),
})
try {
  // The downloaded file has no manifest, network requests or registrations.
  const requests = []
  const track = req => { if (/^https?:/.test(req.url())) requests.push(req.url()) }
  context.on('request', track)
  await page.goto(pathToFileURL(join(build, 'index.html')).href)
  await page.waitForSelector('[data-mode="free"]')
  assert.equal(await page.locator('link[rel=manifest]').count(), 0)
  assert.deepEqual(requests, [])
  context.off('request', track)

  await page.goto(origin)
  await page.evaluate(async () => {
    const parent = await caches.open('parent-data')
    await parent.put('/hello', new Response('keep'))
    localStorage.setItem('kitefall.online.profile', 'private-profile')
    localStorage.setItem('score', '4567')
  })
  await page.goto(base)
  await cached()
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), base + 'kitefall-sw.js')
  assert.equal(await page.locator('link[rel=apple-touch-icon]').getAttribute('href'), base + 'apple-touch-icon.png')
  const manifest = await devtools.send('Page.getAppManifest')
  assert.equal(manifest.url, base + 'manifest.webmanifest')
  assert.deepEqual(manifest.errors, [])
  const data = JSON.parse(manifest.data)
  assert.equal(data.display, 'standalone')
  assert.equal(new URL(data.start_url, manifest.url).href, base)
  assert.equal(new URL(data.scope, manifest.url).href, base)
  for (const { src, sizes } of [...data.icons, { src:'apple-touch-icon.png', sizes:'180x180' }]) {
    const png = read(src)
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), sizes)
    assert.equal(png[25], 2) // RGB without transparency
  }
  assert.deepEqual(data.shortcuts.map(item => new URL(item.url, manifest.url).href),
    [base + '?play=learn', base + '?play=play', base + '?play=ranks'])
  assert.deepEqual((await devtools.send('Page.getInstallabilityErrors')).installabilityErrors, [])
  assert.deepEqual(await keys(), expected(id))
  await page.goto(base + 'index.html?room=SEAT36')
  await page.waitForSelector('#room-input')
  assert.equal(await page.inputValue('#room-input'), 'SEAT36')
  assert.deepEqual(await keys(), expected(id))
  await page.goto(base)
  await cached()
  console.log('Single file, installation metadata, scoped alias and uncached room invites passed')

  // A mixed upstream release cannot replace a working offline shell.
  upstream = second
  fault = 'partial'
  const failed = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    const done = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('No update attempt')), 15000)
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing
        worker.addEventListener('statechange', () => {
          if (worker.state === 'redundant' || worker.state === 'activated') {
            clearTimeout(timeout)
            resolve(worker.state)
          }
        })
      }, { once:true })
    })
    await reg.update()
    return done
  })
  assert.equal(failed, 'redundant')
  assert.deepEqual(await keys(), expected(id))
  await context.setOffline(true)
  await page.goto(base + '?play=learn')
  await cached()
  assert.equal(await shown(), id)
  await page.waitForSelector('#hud')
  assert.match(await page.textContent('#mode-name'), /First ride/)
  assert.equal(await page.textContent('#training b'), 'Boost')
  fault = ''
  await context.setOffline(false)
  await cached(next)
  assert.equal(await shown(), id)
  assert.equal(await page.isVisible('#hud'), true)
  assert.deepEqual(await keys(), expected(next))
  // Return to the menu so the next step can open the update in Settings.
  await page.goto(base)
  await cached(next)
  assert.equal(await shown(), next)
  upstream = first
  await reconnect()
  await cached()
  assert.deepEqual(await keys(), expected(id))
  assert.equal(await shown(), next)
  await page.click('[data-do="settings"]')
  await page.waitForSelector('[data-do="update-game"]')
  fault = 'outage'
  await Promise.all([page.waitForNavigation(), page.click('[data-do="update-game"]')])
  await cached()
  assert.equal(await shown(), id)
  fault = 'interrupted'
  await page.reload()
  await cached()
  assert.equal(await shown(), id)
  fault = 'legacy'
  await page.reload()
  assert.equal(await page.title(), 'Legacy game')
  fault = ''
  console.log('Partial release, offline launch, uninterrupted ride, reconnect, update notice, rollback, 503 and truncated download recovery passed')

  await page.goto(origin)
  assert.equal(await page.title(), 'Parent')
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller), null)
  assert.deepEqual(await page.evaluate(() => [localStorage.getItem('kitefall.online.profile'), localStorage.getItem('score')]),
    ['private-profile', '4567'])
  await page.goto(direct)
  await cached()
  assert.deepEqual(Object.keys(await keys()), ['kitefall:' + direct + ':' + id])
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), direct + 'kitefall-sw.js')
  await page.evaluate(async () => {
    delete window.cachedRelease
    await caches.delete((await caches.keys())[0])
  })
  await reconnect()
  await cached()
  assert.deepEqual(Object.values(await keys())[0], [direct, ...assets.map(file => direct + file)].sort())
  // Recent desktop Chromium supports launching the app window. Keep this
  // optional for Playwright's minimal headless shell and use a throwaway home.
  if (process.env.KITEFALL_INSTALL_LAUNCH === '1') {
    const browser = await context.browser().newBrowserCDPSession()
    const manifestId = direct
    await browser.send('PWA.install', { manifestId, installUrlOrBundleUrl:direct })
    try {
      await browser.send('PWA.changeAppUserSettings', { manifestId, displayMode:'standalone' })
      await context.setOffline(true)
      const [installed] = await Promise.all([context.waitForEvent('page'), browser.send('PWA.launch', { manifestId })])
      await installed.waitForSelector('[data-mode="free"]')
      assert.equal(await installed.evaluate(() => matchMedia('(display-mode:standalone)').matches), true)
      await installed.click('[data-do="settings"]')
      await installed.locator('#install-line').getByText('Kitefall installed').waitFor()
      await installed.locator('#install-line').getByText('Solo play ready offline').waitFor()
      await installed.close()
      console.log('Disposable standalone install, offline launch and in-game status passed')
    } finally {
      await browser.send('PWA.uninstall', { manifestId })
    }
  }
  assert.deepEqual(failures, [])
  console.log('Parent site, profile, standalone hostname and independent offline storage passed')
} finally {
  await context.close()
  gateway.closeAllConnections()
  gateway.close()
  await Promise.all([first.close(), second.close()])
  rmSync(temp, { recursive:true, force:true })
}
