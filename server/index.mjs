import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, resolve } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import { Arena } from './arena.mjs'
import { Boards } from './boards.mjs'
import { ClientError } from './play.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const epoch = () => Math.floor(performance.timeOrigin + performance.now())
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const normalize = address => address.startsWith('::ffff:') ? address.slice(7) : address

function integer(value, defaultValue, max) {
  if (value === undefined || value === '') return defaultValue
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Error('Invalid server limit or port')
  return n
}

export function config(env) {
  return {
    port: integer(env.PORT, 3000, 65535), host: env.HOST || '0.0.0.0',
    dataDir: env.DATA_DIR || join(root, 'data'), distDir: env.DIST_DIR || join(root, 'dist'),
    allowedOrigins: env.ALLOWED_ORIGINS || '', trustProxy: env.TRUST_PROXY || '',
    record: env.LEADERBOARDS !== '0', compress: env.WS_COMPRESS !== '0',
    maxClients: integer(env.MAX_CLIENTS, 192, 4096),
    maxPerIp: integer(env.MAX_PER_IP, 24, 4096), maxRooms: integer(env.MAX_ROOMS, 96, 4096),
  }
}

function origins(value) {
  const set = new Set()
  for (const entry of value.split(',').map(s => s.trim()).filter(Boolean)) {
    const url = new URL(entry)
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== entry.replace(/\/$/, '')) {
      throw new Error('Use an exact http(s) origin in ALLOWED_ORIGINS')
    }
    set.add(url.origin)
  }
  return set
}

function allowed(req, trusted) {
  const origin = req.headers.origin
  if (!origin || typeof origin !== 'string') return false
  if (trusted.size) return trusted.has(origin)
  try {
    const url = new URL(origin)
    return ['http:', 'https:'].includes(url.protocol) && url.origin === origin &&
      url.host === req.headers.host?.toLowerCase()
  } catch {
    return false
  }
}

function clientIP(req, trustProxy) {
  const address = req.socket.remoteAddress ?? ''
  const trusted = trustProxy === '1' ? loopback.has(address)
    : Boolean(trustProxy) && trustProxy.split(',').some(ip => ip.trim() === normalize(address))
  if (trusted && typeof req.headers['x-forwarded-for'] === 'string') {
    // Trust one hop only. A client can inject earlier entries in this list.
    const remote = req.headers['x-forwarded-for'].split(',').at(-1).trim()
    if (isIP(remote)) return normalize(remote)
  }
  return normalize(address)
}

function asset(bytes, mime, cache, gzip = false) {
  return {
    bytes, mime, cache,
    gzip: gzip ? gzipSync(bytes, { level: 6 }) : null,
    etag: 'W/"' + createHash('sha256').update(bytes).digest('base64url') + '"',
  }
}

function serve(dist, trusted) {
  const page = asset(readFileSync(join(dist, 'index.html')), 'text/html; charset=utf-8', 'no-cache, no-transform', true)
  const files = new Map([['/', page], ['/index.html', page]])
  // Older one-file builds can be served unchanged. No directory fallback or
  // Service-Worker-Allowed header: the script's public directory is its scope.
  for (const [file, mime] of [
    ['poster.webp', 'image/webp'],
    ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
    ['kitefall-sw.js', 'text/javascript; charset=utf-8'],
    ['apple-touch-icon.png', 'image/png'], ['icon-192.png', 'image/png'],
    ['icon-512.png', 'image/png'], ['icon-maskable-512.png', 'image/png'],
  ]) {
    try {
      const cache = file === 'poster.webp' ? 'public, max-age=3600' : 'no-cache, no-transform'
      files.set('/' + file, asset(readFileSync(join(dist, file)), mime, cache))
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
  }
  // The Vite single-file build contains its module directly in the HTML.
  // Hash the trusted build once, preserving whitespace as parsed by browsers.
  const scripts = []
  for (const match of page.bytes.toString('utf8').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    const digest = createHash('sha256').update(match[1].replace(/\r\n?/g, '\n')).digest('base64')
    scripts.push("'sha256-" + digest + "'")
  }
  const sockets = [...trusted].map(origin => origin.replace(/^http/, 'ws')).join(' ')
  const policy = [
    "default-src 'none'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'self'",
    "form-action 'none'", "script-src " + (scripts.join(' ') || "'none'"), "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:", "img-src 'self' data: blob:", "media-src 'self' data: blob:",
    "manifest-src 'self'", "worker-src 'self' blob:", "connect-src 'self' " + sockets,
  ].join('; ')
  return (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-DNS-Prefetch-Control', 'off')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('Content-Security-Policy', policy)
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    const path = req.url.split('?')[0]
    if (path === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end('{"ok":true}')
      return
    }
    const file = files.get(path)
    if (!file) return res.writeHead(404).end()
    // Do not leave invite query strings in the browser's HTTP cache.
    res.setHeader('Cache-Control', file === page && path !== req.url ? 'no-store, no-transform' : file.cache)
    res.setHeader('Content-Type', file.mime)
    res.setHeader('ETag', file.etag)
    if (file.gzip) res.setHeader('Vary', 'Accept-Encoding')
    if (req.headers['if-none-match'] === file.etag) return res.writeHead(304).end()
    let content = file.bytes
    if (file.gzip && /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers['accept-encoding'] || '')) {
      res.setHeader('Content-Encoding', 'gzip')
      content = file.gzip
    }
    res.setHeader('Content-Length', content.length)
    res.end(req.method === 'HEAD' ? undefined : content)
  }
}

function bucket(rate, burst, now) {
  let left = burst
  let last = now
  return at => {
    left = Math.min(burst, left + Math.max(0, at - last) * rate / 1000)
    last = at
    if (left < 1) return false
    left--
    return true
  }
}

function reject(socket, status) {
  socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
}

export function createKiteServer(options = {}) {
  const opts = { ...config({}), ...options }
  const { clock = epoch, report = console.error } = opts
  const trusted = origins(opts.allowedOrigins)
  const http = createServer({
    maxHeaderSize: 16384, headersTimeout: 8000, requestTimeout: 12000, keepAliveTimeout: 5000,
  }, serve(opts.distDir, trusted))
  mkdirSync(opts.dataDir, { recursive: true, mode: 0o700 })
  const boards = new Boards(join(opts.dataDir, 'kitefall.sqlite'), opts.record)
  const arena = new Arena(boards, opts)
  const wsServer = new WebSocketServer({
    noServer: true,
    maxPayload: 8192,
    perMessageDeflate: opts.compress ? {
      serverNoContextTakeover: true, clientNoContextTakeover: true, threshold: 1024,
      zlibDeflateOptions: { level: 1, memLevel: 5 }, concurrencyLimit: 4,
    } : false,
  })
  const addresses = new Map()
  const encoded = new WeakMap()
  let closing = false

  function attach(ws, group) {
    const now = clock()
    const consume = bucket(90, 120, now)
    const command = bucket(5, 18, now)
    const invalid = bucket(1, 10, now)
    const peer = {
      player: null,
      close: (code, reason) => ws.close(code, reason),
      send(message) {
        if (ws.readyState !== WebSocket.OPEN) return
        if (ws.bufferedAmount > 2 * 1024 * 1024) return ws.terminate()
        if (message.type === 'frame' && ws.bufferedAmount > 96 * 1024) return
        // Room broadcasts are serialized only once. Private tokens are never
        // deflated, and subsequent frames have no shared compression context.
        let json = encoded.get(message)
        if (!json) {
          json = JSON.stringify(message)
          encoded.set(message, json)
        }
        const compress = message.type === 'frame' || message.type === 'history' || message.type === 'results' || message.type === 'replay'
        ws.send(json, { compress })
      },
    }
    group.active++
    ws.alive = true
    ws.on('pong', () => { ws.alive = true })
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      group.active--
      group.last = clock()
      if (!closing) arena.disconnect(peer, group.last)
    })
    ws.on('message', (data, binary) => {
      if (closing || ws.readyState !== WebSocket.OPEN) return
      if (binary) return ws.close(1003, 'JSON text only')
      const now = clock()
      if (!consume(now)) return ws.close(1008, 'Message rate exceeded')
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return ws.close(1007, 'Invalid JSON')
      }
      try {
        if (msg?.type !== 'input' && !command(now)) throw new ClientError('rate-limit', 'Slow down and try again.')
        if (['create', 'quick', 'join', 'resume'].includes(msg?.type) && !group.join(now)) {
          throw new ClientError('rate-limit', 'Too many joins. Try again shortly.')
        }
        arena.dispatch(peer, msg, now)
      } catch (err) {
        if (!(err instanceof ClientError)) {
          report('Heat command failed', err)
          return peer.send({ type: 'error', code: 'internal', message: 'Heat unavailable. Please retry.' })
        }
        if (!invalid(now)) return ws.close(1008, 'Invalid commands')
        peer.send({ type: 'error', code: err.code, message: err.message })
      }
    })
    peer.send(arena.hello(now))
  }

  http.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (req.url !== '/ws') return reject(socket, '404 Not Found')
    if (!allowed(req, trusted)) return reject(socket, '403 Forbidden')
    if (closing || wsServer.clients.size >= opts.maxClients) return reject(socket, '503 Service Unavailable')
    const address = clientIP(req, opts.trustProxy)
    const now = clock()
    let group = addresses.get(address)
    if (!group) {
      if (addresses.size >= 8192) return reject(socket, '503 Service Unavailable')
      group = { active: 0, last: now, connect: bucket(2, opts.maxPerIp * 2, now), join: bucket(2, opts.maxPerIp * 2, now) }
      addresses.set(address, group)
    }
    group.last = now
    if (group.active >= opts.maxPerIp || !group.connect(now)) return reject(socket, '429 Too Many Requests')
    wsServer.handleUpgrade(req, socket, head, ws => attach(ws, group))
  })

  const advance = () => arena.advance(clock())
  const ticker = opts.manual ? null : setInterval(advance, 1000 / 60)
  const heartbeat = setInterval(() => {
    for (const ws of wsServer.clients) {
      if (!ws.alive) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) {
        ws.alive = false
        ws.ping()
      }
    }
    const cutoff = clock() - 120_000
    for (const [key, group] of addresses) if (!group.active && group.last < cutoff) addresses.delete(key)
  }, 15_000)
  ticker?.unref()
  heartbeat.unref()

  return {
    http, arena, advance,
    listen() {
      return new Promise((resolve, reject) => {
        http.once('error', reject)
        http.listen(opts.port, opts.host, () => {
          http.off('error', reject)
          resolve(http.address())
        })
      })
    },
    async close() {
      if (closing) return
      closing = true
      clearInterval(ticker)
      clearInterval(heartbeat)
      for (const ws of wsServer.clients) ws.close(1001, 'Server restarting')
      const deadline = setTimeout(() => {
        for (const ws of wsServer.clients) ws.terminate()
        http.closeAllConnections()
      }, 1500)
      deadline.unref()
      await Promise.all([
        new Promise(resolve => wsServer.close(resolve)),
        new Promise(resolve => http.close(resolve)),
      ])
      clearTimeout(deadline)
      boards.close()
    },
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  const app = createKiteServer(config(process.env))
  const address = await app.listen()
  console.log('Kitefall listening on ' + address.address + ':' + address.port)
  process.once('SIGINT', () => void app.close())
  process.once('SIGTERM', () => void app.close())
}
