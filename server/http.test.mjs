import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { WebSocket } from 'ws'
import { config, createKiteServer } from './index.mjs'

const moduleText = '\r\nwindow.title = "Kitefall"\r\n'
const page = '<!doctype html><title>Kitefall</title><script type="module">' + moduleText + '</script>'
const poster = Buffer.from('RIFFtestWEBP')
const startTime = Date.UTC(2026, 11, 19, 20)

async function serve(t, opts = {}) {
  const base = mkdtempSync(join(tmpdir(), 'kitefall-live-'))
  const distDir = join(base, 'dist')
  mkdirSync(distDir)
  writeFileSync(join(distDir, 'index.html'), page)
  if (opts.poster) writeFileSync(join(distDir, 'poster.webp'), poster)
  for (const name of opts.publicFiles ?? []) writeFileSync(join(distDir, name), name)
  let time = startTime
  const app = createKiteServer({
    host: '127.0.0.1', port: 0, manual: true, clock: () => time,
    dataDir: join(base, 'data'), distDir, ...opts,
  })
  t.after(async () => {
    await app.close()
    rmSync(base, { recursive: true, force: true })
  })
  const { port } = await app.listen()
  const root = 'http://127.0.0.1:' + port
  return {
    root, url: root.replace('http', 'ws') + '/ws',
    advance(now) { time = now; app.advance() },
  }
}

async function connect(server, options = {}) {
  const ws = new WebSocket(server.url, { origin: server.root, ...options })
  const messages = []
  const waits = []
  ws.on('message', bytes => {
    const message = JSON.parse(bytes)
    const index = waits.findIndex(w => w.matches(message))
    if (index < 0) messages.push(message)
    else waits.splice(index, 1)[0].resolve(message)
  })
  await once(ws, 'open')
  const socket = {
    ws,
    send(data) { ws.send(JSON.stringify(data)) },
    next(type, select = () => true) {
      const matches = m => m.type === type && select(m)
      const index = messages.findIndex(matches)
      if (index !== -1) return Promise.resolve(messages.splice(index, 1)[0])
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Missing ' + type + ' message')), 3000)
        waits.push({ matches, resolve(m) { clearTimeout(timer); resolve(m) } })
      })
    },
    async barrier(at = 15) {
      socket.send({ type: 'ping', at })
      return socket.next('pong', m => m.at === at)
    },
  }
  socket.hello = await socket.next('hello')
  return socket
}

async function refused(server, options = {}) {
  const ws = new WebSocket(server.url, options)
  const [, response] = await once(ws, 'unexpected-response')
  response.resume()
  return response.statusCode
}

test('only the bundled game, optional poster and health endpoint are served, with safe HEAD and validators', async t => {
  const { root } = await serve(t, { poster: true })
  const full = await fetch(root + '/?room=TEST')
  assert.equal(full.status, 200)
  assert.equal(await full.text(), page)
  assert.equal(full.headers.get('content-encoding'), 'gzip')
  assert.equal(full.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(full.headers.get('x-dns-prefetch-control'), 'off')
  assert.match(full.headers.get('cache-control'), /no-store/)
  const csp = full.headers.get('content-security-policy')
  const digest = createHash('sha256').update(moduleText.replaceAll('\r\n', '\n')).digest('base64')
  assert.equal(csp.match(/script-src [^;]+/)[0], "script-src 'sha256-" + digest + "'")
  assert.match(csp, /object-src 'none'/)
  assert.match(csp, /media-src 'self' data: blob:/)
  assert.match(csp, /manifest-src 'self'; worker-src 'self' blob:/)
  assert.match(full.headers.get('content-type'), /text\/html/)
  const cached = await fetch(root + '/index.html', { headers: { 'If-None-Match': full.headers.get('etag') } })
  assert.equal(cached.status, 304)
  const preview = await fetch(root + '/poster.webp')
  assert.equal(preview.headers.get('content-type'), 'image/webp')
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), poster)
  for (const path of ['/', '/index.html', '/poster.webp', '/healthz']) {
    const response = await fetch(root + path, { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.equal(await response.text(), '')
  }
  assert.deepEqual(await (await fetch(root + '/healthz')).json(), { ok: true })
  for (const suffix of ['/data/kitefall.sqlite', '/.env', '/game.bundle.mjs', '/ws', '/missing']) {
    assert.equal((await fetch(root + suffix)).status, 404)
  }
  assert.equal((await fetch(root, { method: 'POST' })).status, 405)
  const without = await serve(t)
  assert.equal((await fetch(without.root + '/poster.webp')).status, 404)
})

test('serves only the installation allowlist with scoped worker and revalidating assets', async t => {
  const mobile = {
    'manifest.webmanifest': 'application/manifest+json',
    'kitefall-sw.js': 'text/javascript',
    'apple-touch-icon.png': 'image/png', 'icon-192.png': 'image/png',
    'icon-512.png': 'image/png', 'icon-maskable-512.png': 'image/png',
  }
  const { root } = await serve(t, { publicFiles: [...Object.keys(mobile), 'unknown.png', 'other.js'] })
  const legacy = await serve(t)
  for (const [file, mime] of Object.entries(mobile)) {
    const url = root + '/' + file
    const response = await fetch(url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type').split(';')[0], mime)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(response.headers.get('service-worker-allowed'), null)
    assert.equal(response.headers.get('cache-control'), 'no-cache, no-transform')
    assert.equal(await response.text(), file)
    const head = await fetch(url, { method: 'HEAD' })
    assert.equal(head.headers.get('content-length'), String(file.length))
    assert.equal(await head.text(), '')
    const headers = { 'If-None-Match': response.headers.get('etag') }
    assert.equal((await fetch(url, { headers })).status, 304)
    assert.equal((await fetch(legacy.root + '/' + file)).status, 404)
  }
  for (const path of ['/unknown.png', '/other.js', '/nested/icon-192.png', '/worker.js']) {
    assert.equal((await fetch(root + path)).status, 404)
  }
})

test('websocket origins and Caddy client addresses are checked at upgrade', async t => {
  const origin = 'https://kitefall.example'
  const server = await serve(t, { maxPerIp: 1, allowedOrigins: origin + ',https://other.example', trustProxy: '1' })
  assert.equal(await refused(server), 403)
  assert.equal(await refused(server, { origin: 'https://another.example' }), 403)
  assert.equal(await refused(server, { origin: server.root }), 403)
  const forwarded = ip => ({ origin, headers: { 'X-Forwarded-For': '192.0.2.10, ' + ip } })
  const a = await connect(server, forwarded('192.0.2.20'))
  assert.equal(a.hello.version, 1)
  assert.equal(await refused(server, forwarded('192.0.2.20')), 429)
  const pop = forwarded('192.0.2.20')
  pop.headers['CF-Connecting-IP'] = '198.51.100.2'
  assert.equal(await refused(server, pop), 429)
  const b = await connect(server, forwarded('192.0.2.21'))
  assert.equal(b.hello.now, startTime)
  const untrusted = await serve(t, { maxPerIp: 1, allowedOrigins: origin })
  await connect(untrusted, forwarded('192.0.2.20'))
  assert.equal(await refused(untrusted, forwarded('192.0.2.21')), 429)
  assert.equal(config({ LEADERBOARDS: '0' }).record, false)
  assert.throws(() => config({ PORT: '1234.5' }))
})

test('four full six-player heats can share one NAT address at the default connection limit', async t => {
  const server = await serve(t)
  const riders = await Promise.all(Array.from({ length: 24 }, () => connect(server)))
  assert.equal(await refused(server, { origin: server.root }), 429)
  for (const [i, rider] of riders.entries()) {
    rider.send({ type: 'quick', name: 'Campus ' + i, gear: 'Mint', mode: 'big', spot: 'progreso' })
  }
  await Promise.all(riders.map(rider => rider.next('joined')))
  const rooms = await Promise.all(riders.map(rider => rider.next('room', msg => msg.room.players.length === 6)))
  assert.equal(new Set(rooms.map(msg => msg.room.code)).size, 4)
})

test('six simultaneous sockets receive private joins, live transforms, a resync, final ranks and a rematch', async t => {
  const server = await serve(t)
  const riders = await Promise.all(Array.from({ length: 6 }, () => connect(server)))
  const [host, other] = riders
  assert.equal(host.hello.maxPlayers, 6)
  assert.ok(host.ws.extensions.includes('permessage-deflate'))
  host.send({ type: 'create', mode: 'big', spot: 'cape', name: 'Lina', gear: 'Coral', shareReplay: true })
  const joined = await host.next('joined')
  const { room } = await host.next('room')
  assert.equal(room.public, false)
  for (const [index, rider] of riders.slice(1).entries()) {
    rider.send({ type: 'join', code: room.code, name: 'Rider ' + index, gear: 'Coral' })
    assert.equal((await rider.next('joined')).resumed, false)
  }
  const full = (await host.next('room', m => m.room.players.length === 6)).room
  assert.equal(full.host, joined.id)
  assert.equal(new Set(full.players.map(p => p.gear)).size, 6)
  other.send({ type: 'start' })
  assert.equal((await other.next('error')).code, 'host-only')
  host.send({ type: 'start' })
  const countdown = await host.next('room', m => m.room.phase === 'countdown')
  const start = countdown.room.startsAt
  server.advance(start)
  await Promise.all(riders.map(r => r.next('room', m => m.room.phase === 'racing')))
  for (let tick = 1; tick <= 54; tick += 6) {
    const at = start + Math.ceil((tick + 5) * 1000 / 60)
    server.advance(at)
    for (const [i, rider] of riders.entries()) {
      rider.send({
        type: 'input', round: 1, from: tick,
        inputs: Array(6).fill({ edge: tick <= 48, steer: i * 0.1 }),
      })
    }
    await Promise.all(riders.map(r => r.barrier(tick)))
  }
  server.advance(start + 1200)
  for (const rider of riders) {
    const m = await rider.next('frame', m => m.tick === 60)
    assert.equal(m.riders.length, 6)
    assert.equal(new Set(m.riders.map(r => r.state.z)).size, 6)
    assert.ok(m.riders.every(r => r.state.phase === 'air'))
    assert.equal(JSON.stringify(m).includes(joined.token), false)
    assert.equal(JSON.stringify(m).includes(joined.profile), false)
  }
  host.send({ type: 'sync', round: 1 })
  const log = await host.next('history')
  assert.equal(log.tick, 60)
  assert.deepEqual(log.runs, [[48, { edge: true }], [12, {}]])
  other.send({ type: 'leave' })
  await other.next('left')
  other.send({ type: 'leaders', mode: 'big', spot: 'cape', period: 'week' })
  assert.equal((await other.next('leaders')).entries.length, 0)
  for (let i = 1; i <= 62; i++) server.advance(start + 1200 + 2000 * i)
  const results = await host.next('results')
  assert.equal(results.riders.length, 6)
  assert.ok(results.riders[0].score > 0)
  assert.equal(results.riders.at(-1).dnf, true)
  other.send({ type: 'leaders', mode: 'big', spot: 'cape', period: 'week' })
  const top = (await other.next('leaders')).entries
  assert.equal(top[0].score, results.riders[0].score)
  assert.ok(top.length > 0 && top.length <= 5)
  const shared = top.filter(entry => entry.replayId)
  assert.equal(shared.length, 1)
  assert.equal(shared[0].name, 'Lina')
  other.send({ type: 'replay', replayId: shared[0].replayId })
  const replay = await other.next('replay')
  assert.equal(replay.score, shared[0].score)
  assert.equal(replay.runs.reduce((sum, [count]) => sum + count, 0), replay.tick)
  host.send({ type: 'unshare', profile: joined.profile })
  assert.equal((await host.next('unshared')).type, 'unshared')
  host.send({ type: 'replay', replayId: shared[0].replayId })
  assert.equal((await host.next('error')).code, 'replay-unavailable')
  for (const rider of riders) if (rider !== other) rider.send({ type: 'rematch' })
  const again = (await host.next('room', m => m.room.round === 2)).room
  assert.equal(again.phase, 'countdown')
  assert.equal(again.players.length, 5)
})

test('a dropped socket can resume its own seat while a previous token becomes unusable', async t => {
  const server = await serve(t, { compress: false })
  const host = await connect(server)
  host.send({ type: 'quick', mode: 'cross', spot: 'lagoon', name: 'Joe', gear: 'Coral' })
  const { token, id } = await host.next('joined')
  const room = (await host.next('room')).room
  assert.equal(room.public, true)
  host.ws.terminate()
  await once(host.ws, 'close')
  const fresh = await connect(server)
  fresh.send({ type: 'resume', token })
  const recovered = await fresh.next('joined')
  assert.equal(recovered.id, id)
  assert.notEqual(recovered.token, token)
  assert.equal((await fresh.next('room')).room.code, room.code)
  const stale = await connect(server)
  stale.send({ type: 'resume', token })
  assert.equal((await stale.next('error')).code, 'resume-expired')
  stale.send({ type: 'browse' })
  assert.equal((await stale.next('browse')).rooms[0].count, 1)
})

test('malformed, oversize and excessive messages are isolated to the sending peer', async t => {
  const server = await serve(t)
  const good = await connect(server)
  for (const [payload, code] of [['{', 1007], [Buffer.from('x'), 1003], ['x'.repeat(9000), 1009]]) {
    const bad = await connect(server)
    bad.ws.send(payload)
    const [closed] = await once(bad.ws, 'close')
    assert.equal(closed, code)
  }
  const flood = await connect(server)
  for (let i = 0; i < 36; i++) flood.send({ type: 'browse' })
  assert.equal((await once(flood.ws, 'close'))[0], 1008)
  assert.equal((await good.barrier(1234)).at, 1234)
})

test('Triple Crown broadcasts the judged totals before every result to both sockets, including a resumed host', async t => {
  const server = await serve(t)
  const streams = new Map()
  async function rider() {
    const client = await connect(server)
    const stream = []
    streams.set(client, stream)
    client.ws.on('message', bytes => {
      const packet = JSON.parse(bytes)
      if (packet.type === 'room' || packet.type === 'results') stream.push(packet)
    })
    return client
  }
  const riders = [await rider(), await rider()]
  const [host, guest] = riders
  const events = ['style', 'cross', 'big']
  host.send({ type: 'create', name: 'Isa', gear: 'Mint', spot: 'progreso', mode: events[0], series: true })
  const first = await host.next('joined')
  const { code } = (await host.next('room')).room
  guest.send({ type: 'join', name: 'Ari', gear: 'Coral', code })
  const second = await guest.next('joined')
  const ids = [first.id, second.id]
  const points = n => ({ [first.id]: n, [second.id]: n })
  host.send({ type: 'start' })
  for (const [i, mode] of events.entries()) {
    const round = i + 1
    const countdown = (await guest.next('room', m => m.room.round === round && m.room.phase === 'countdown')).room
    assert.equal(countdown.mode, mode)
    assert.deepEqual(countdown.series, { stage: round, events, totals: points(10 * i) })
    const start = countdown.startsAt
    server.advance(start)
    await Promise.all(riders.map(r => r.next('room', m => m.room.round === round && m.room.phase === 'racing')))
    for (let from = 1; from <= 36; from += 6) {
      server.advance(start + (from + 5) * 1000 / 60)
      const input = from > 30 ? {} : mode === 'cross' ? { steer: 0.7 } : { edge: true }
      for (const client of riders) client.send({ type: 'input', round, from, inputs: Array(6).fill(input) })
      await Promise.all(riders.map(r => r.barrier(from)))
    }
    for (let s = 1; s <= 125; s += 2) server.advance(start + s * 1000)
    const expected = { stage: round, events, totals: points(10 * round) }
    if (round === 3) expected.champions = ids
    async function checkResults(client) {
      const result = await client.next('results', m => m.round === round)
      assert.deepEqual(result.riders.map(row => row.place), [1, 1])
      const stream = streams.get(client)
      const index = stream.findIndex(m => m.type === 'results' && m.round === round)
      const previous = stream[index - 1]
      assert.equal(previous.type, 'room')
      assert.equal(previous.room.phase, 'results')
      assert.equal(previous.room.round, round)
      assert.deepEqual(previous.room.series, expected)
    }
    await Promise.all(riders.map(checkResults))
    if (round === 1) {
      host.ws.terminate()
      await guest.next('room', m => m.room.host === second.id && m.room.phase === 'results')
      riders[0] = await rider()
      riders[0].send({ type: 'resume', token: first.token })
      const restored = await riders[0].next('joined')
      assert.equal(restored.id, first.id)
      assert.equal(restored.resumed, true)
      await checkResults(riders[0])
    }
    for (const client of riders) client.send({ type: 'rematch' })
  }
  for (const client of riders) {
    const { room } = await client.next('room', m => m.room.round === 4)
    assert.equal(room.host, second.id)
    assert.equal(room.mode, events[0])
    assert.deepEqual(room.series, { stage: 1, events, totals: points(0) })
  }
})
