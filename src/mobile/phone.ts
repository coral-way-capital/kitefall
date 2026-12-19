import { renderSVG } from 'uqr'
import type { Trick } from '../catalog'
import { icon } from '../icons'
import { button, el, panel, toast } from '../menu'
import { inviteBase } from '../online/links'
import { installState, promptInstall } from './install'

export function supportsTouch() {
  return navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches
}

// Build from the public game path only. Neither a query on this tab nor a
// player credential should make its way into a QR code or share request.
export function invitation(code?: string) {
  const base = inviteBase(/^https?:$/.test(location.protocol) ? new URL('./',location.href) : null)
  return code ? base + '?room=' + encodeURIComponent(code) : base
}

export function qr(code?: string) {
  return `<div class="phone-qr" role="img" aria-label="Scan to ${code ? 'join this room' : 'play Kitefall'}">
    ${renderSVG(invitation(code), { border:4, ecc:'M' })}</div>`
}

export async function copyLink(text: string, status: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(status)
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.readOnly = true
    area.setAttribute('aria-label', 'Copy link')
    area.style.cssText = 'position:fixed;inset:0;opacity:0;pointer-events:none'
    document.body.append(area)
    try {
      area.select()
      area.setSelectionRange(0, text.length)
      if (document.execCommand('copy')) return toast(status)
    } catch { /* The system copy command can be disabled. */ }
    finally { area.remove() }
    window.prompt('Copy this link', text)
  }
}

export function shareLesson(trick: Trick) {
  return sendLink(invitation() + '?trick=' + encodeURIComponent(trick.id), 'Try the ' + trick.name + ' in Kitefall', 'Trick link copied')
}

export function shareLink(code?: string) {
  return sendLink(invitation(code),code ? 'Join my Kitefall heat' : 'Ride with me in Kitefall',
    code ? 'Invite link copied' : 'Game link copied')
}

async function sendLink(url: string, text: string, status: string) {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title:'Kitefall', text, url })
      return
    } catch (error) {
      if ((error as Error).name === 'AbortError') return
    }
  }
  await copyLink(url,status)
}

export function phonePanel() {
  panel('Play on phone',`<section class="play-phone">
    ${qr()}
    <div><h3>Scan to ride</h3><p>Point your phone’s camera at the code. Open the link in portrait or landscape. Tap <b>Controls → First ride</b> to try four guided tricks.</p>
      <p>To move your solo progress, use <b>Records → Transfer progress</b>.</p>
      <div class="phone-actions">${button('share-game',typeof navigator.share === 'function' ? 'Share link' : 'Copy link','chain','primary')}</div>
    </div>
  </section>`)
}

export function installLine() {
  return '<div id="install-line"></div>'
}

/** Refresh just the status line. An install prompt can arrive while a
 * rider has their thumb on a different setting or is scrolling. */
export function refreshInstall() {
  const area = el('install-line')
  if (!area) return
  const { mode, offlineReady, updateReady } = installState()
  const home = el('game').dataset.page === 'home'
  if (updateReady && home) {
    area.innerHTML = `<button data-do="update-game" class="setting"><span>A new version is ready<small>Reload Kitefall to play it.</small></span>${icon('restart')}</button>`
  } else if (mode === 'hidden') {
    area.innerHTML = ''
  } else {
    const title = mode === 'installed' ? 'Kitefall installed' : 'Add to Home Screen'
    const status = offlineReady ? 'Solo play ready offline' : 'Online play needs a connection'
    area.innerHTML = `<button data-do="install-info" class="setting"><span>${title}<small>${status}</small></span>${icon(mode === 'installed' ? 'check' : 'phone')}</button>`
  }
}

export function installPanel() {
  const { mode, offlineReady } = installState()
  const already = mode === 'installed'
  const steps = mode === 'ios'
    ? 'In Safari, open <b>Share</b> and choose <b>Add to Home Screen</b>. Turn on <b>Open as Web App</b> if shown, then tap <b>Add</b>.'
    : 'Open your browser menu. Choose <b>Install app</b> or <b>Install and create shortcut</b>. Some browsers call this <b>Add to Home Screen</b>.'
  panel(already ? 'Kitefall installed' : 'Add to Home Screen', `<div class="install-mobile">
    <p>${already ? 'Open Kitefall from your home screen for more room to ride.' : steps}</p>
    <div class="offline-state">${icon(offlineReady ? 'check' : 'globe')}
      <span>${offlineReady ? 'Solo play is ready offline in this browser.' : 'Open the game online once on your home screen to prepare offline play.'}
      <small>Multiplayer and rankings use the internet.</small></span>
    </div>
    <p>If your home screen opens a fresh game, bring your records with <b>Records → Transfer progress</b>.</p>
    <div class="panel-bottom">${button('close', 'Done','check','primary')}</div>
  </div>`)
}

export async function installGame(showHelp: () => void) {
  if (installState().mode !== 'prompt') return showHelp()
  const action = await promptInstall()
  if (action === 'unavailable' && el('install-line')) showHelp()
  if (action === 'accepted') toast('Kitefall added')
}
