type InstallMode = 'hidden' | 'installed' | 'prompt' | 'ios' | 'manual'
type Decision = 'accepted' | 'dismissed'
interface InstallEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: Decision }>
}

let mode: InstallMode = 'hidden'
let instructions: InstallMode = 'hidden'
let pending: InstallEvent | undefined
let offlineReady = false
let updateReady = false
let notify = () => {}

export function installState() {
  return { mode, offlineReady, updateReady }
}

function installed() {
  pending = undefined
  mode = 'installed'
  notify()
}

/** The browser owns the dialog. Use its one-shot event in the original tap. */
export async function promptInstall(): Promise<Decision | 'unavailable'> {
  const event = pending
  if (!event) return 'unavailable'
  pending = undefined
  mode = instructions
  try {
    await event.prompt()
    const { outcome } = await event.userChoice
    if (outcome === 'accepted') installed()
    else notify()
    return outcome
  } catch {
    notify()
    return 'unavailable'
  }
}

/** Only the hosted, production game has companion files. A downloaded HTML
 * edition must still work on its own without even trying to resolve them. */
export function setupInstall(changed = () => {}) {
  const release = document.querySelector<HTMLMetaElement>('meta[name=kitefall-release]')?.content
  if (!release || !isSecureContext || window.top !== window || !/^https?:$/.test(location.protocol)) return
  const scope = new URL('./', location.href)
  if (location.pathname !== scope.pathname && location.pathname !== scope.pathname + 'index.html') return
  if (/^(www\.)?coralwaycapital\.com$/.test(location.hostname) && scope.pathname !== '/kitefall/') return
  notify = changed
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  instructions = ios ? 'ios' : /Android/.test(navigator.userAgent) ? 'manual' : 'hidden'
  mode = standalone ? 'installed' : instructions
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    if (mode === 'installed') return
    pending = event as InstallEvent
    mode = 'prompt'
    notify()
  })
  window.addEventListener('appinstalled', installed)
  const manifest = document.createElement('link')
  manifest.rel = 'manifest'
  manifest.href = new URL('manifest.webmanifest', scope).href
  const apple = document.createElement('link')
  apple.rel = 'apple-touch-icon'
  apple.sizes.value = '180x180'
  apple.href = new URL('apple-touch-icon.png', scope).href
  document.head.append(manifest, apple)

  let workers: ServiceWorkerContainer
  // A browser can expose the API but deny access in restricted contexts.
  try { workers = navigator.serviceWorker } catch { return }
  if (!workers) return
  const script = new URL('kitefall-sw.js', scope).href
  const check = (activated = false) => {
    const controller = workers.controller
    if (controller?.scriptURL !== script || controller.state === 'redundant') return
    // On upgrades Chromium may switch controllers before the new worker
    // finishes activation, including cleanup of its own previous cache.
    if (controller.state !== 'activated') {
      controller.addEventListener('statechange', () => check(activated), { once: true })
      return
    }
    controller.postMessage({ type: 'kitefall-status', activated })
  }
  workers.addEventListener('message', event => {
    const controller = workers.controller
    if (controller?.scriptURL !== script || event.source !== controller || event.data?.type !== 'kitefall-status') return
    offlineReady = event.data.ready === true
    if (event.data.release === release) updateReady = false
    else if (event.data.activated && offlineReady) updateReady = true
    notify()
  })
  workers.addEventListener('controllerchange', () => check(true))
  let lastCheck = 0
  async function refresh() {
    lastCheck = Date.now()
    check()
    if (!navigator.onLine) return
    try {
      const existing = await workers.getRegistration(scope)
      if (existing?.scope === scope.href) {
        // Never replace another app's registration on a shared hostname.
        if (existing.active?.scriptURL === script && !existing.installing) await existing.update()
      } else {
        await workers.register(script, { scope: scope.href, updateViaCache: 'none' })
      }
    } catch {
      // A failed download or full storage must never interrupt a ride.
    }
  }
  void refresh()
  window.addEventListener('online', refresh)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastCheck > 5 * 60_000) void refresh()
  })
}
