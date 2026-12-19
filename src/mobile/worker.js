// Vite prepends the release ID and a fixed list of local files with integrity
// digests. This worker never stores an incoming request or a player's URL.
const scope = self.registration.scope
const prefix = 'kitefall:' + scope + ':'
const name = prefix + release
const assets = Object.entries(files).map(([file, integrity]) => new Request(new URL(file, scope), {
  credentials: 'omit', redirect: 'error', cache: 'no-cache', integrity,
}))
const companions = new Set(assets.map(asset => asset.url))
companions.delete(scope)

async function provision() {
  const cache = await caches.open(name)
  // addAll writes atomically. A partial deploy, bad asset or network outage
  // leaves the previous worker in charge with its complete offline copy.
  await cache.addAll(assets)
}

self.addEventListener('install', event => event.waitUntil((async () => {
  try { await provision() } catch (error) {
    await caches.delete(name)
    throw error
  }
  await self.skipWaiting()
})()))

self.addEventListener('activate', event => event.waitUntil((async () => {
  // CacheStorage is origin-wide. Leave the parent site and other scopes alone.
  for (const key of await caches.keys()) {
    if (key !== name && key.startsWith(prefix) && /^[a-f0-9]{24}$/.test(key.slice(prefix.length))) {
      await caches.delete(key)
    }
  }
  await self.clients.claim()
})()))

self.addEventListener('message', event => {
  if (event.data?.type !== 'kitefall-status' || !event.source?.url?.startsWith(scope)) return
  event.waitUntil((async () => {
    let ready = false
    try {
      const cache = await caches.open(name)
      // Recover if a browser evicted the cache but retained the registration.
      if ((await cache.keys()).length !== assets.length) await provision()
      ready = true
    } catch {}
    event.source.postMessage({ type: 'kitefall-status', release, ready, activated: event.data.activated })
  })())
})

async function navigate() {
  // Always look for the current release, including rollbacks to a pre-worker
  // build. Bound the wait on a weak connection when we have an offline copy.
  const controller = new AbortController()
  const useOffline = async () => {
    try {
      if (await caches.match(scope, { cacheName: name })) controller.abort()
    } catch {}
  }
  let timer = setTimeout(useOffline, 4000)
  try {
    const page = await fetch(scope, {
      credentials: 'omit', cache: 'no-cache', signal: controller.signal,
    })
    if (page.status >= 500 || page.status === 408 || page.status === 429) {
      return await caches.match(scope, { cacheName: name }) || page
    }
    // The inline game cannot start from a truncated HTML stream. Confirm the
    // complete body arrived before committing a successful navigation.
    if (page.status === 200) {
      clearTimeout(timer)
      timer = setTimeout(useOffline, 15000)
      await page.clone().blob()
    }
    return page
  } catch (error) {
    const saved = await caches.match(scope, { cacheName: name })
    if (!saved) throw error
    return saved
  } finally {
    clearTimeout(timer)
  }
}

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate' &&
    (url.origin + url.pathname === scope || url.origin + url.pathname === scope + 'index.html')) {
    // Navigation keeps its original query in location.search. Fetch the same
    // static page for invites, shortcuts and plain launches without passing it on.
    event.respondWith(navigate())
  } else if (companions.has(request.url)) {
    event.respondWith(caches.match(request.url, { cacheName: name })
      .catch(() => undefined).then(copy => copy || fetch(request)))
  }
})
