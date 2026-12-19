import type { CourseChoice, Cup, HeatMode, Leader, Period, OpenRoom, Room, Result, Player } from '../../server/protocol'
import { gear, gearKeys, modes, number, spotKeys, spots } from '../catalog'
import type { Gear } from '../catalog'
import { qr } from '../mobile/phone'
import { icon } from '../icons'
import { button } from '../menu'
import { kitLink } from '../partner'

export const heatModes: HeatMode[] = ['big', 'style', 'cross']
export type Tab = 'play' | 'join' | 'ranks'
export type Profile = { name: string; gear: Gear; shareReplay: boolean }

export function safe(value: string) {
  return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;')
}

export function scoreText(mode: HeatMode, score: number) {
  return mode === 'cross' ? score.toFixed(2) + ' s' : number.format(score) + ' pts'
}

export function swatch(color: Gear) {
  return `<i class="rider-ink" style="--kit:${gear[color][0]}"></i>`
}

export function selected(active: boolean) {
  return `aria-pressed="${active}" class="${active ? 'selected' : ''}"`
}

export function header(cup: Cup | undefined, tab: Tab) {
  return `<div class="net-bar">
    <div class="net-tabs">
      <button data-do="net-tab" data-tab="play" ${selected(tab === 'play')}>${icon('globe')} Race online</button>
      <button data-do="net-tab" data-tab="join" ${selected(tab === 'join')}>${icon('chain')} Join code</button>
      <button data-do="net-tab" data-tab="ranks" ${selected(tab === 'ranks')}>${icon('rank')} Leaderboards</button>
    </div>
    <span class="net-status"></span>
  </div>
  <div class="net-warning" role="status" hidden></div>
  ${cup ? '' : '<div class="net-wait">Connecting to the judges…</div>'}`
}

export function controls(profile: Profile) {
  return `<div class="net-profile">
    <label>Rider name
      <input id="rider-name" type="text" enterkeyhint="done" maxlength="18" value="${safe(profile.name)}" spellcheck="false" autocomplete="off" autocorrect="off"/>
    </label>
    <div><span>Kit color</span>
      <div class="gear-select">${gearKeys.map(ink => `<button data-do="net-ink" data-ink="${ink}" aria-label="${ink}" title="${ink}" aria-pressed="${profile.gear === ink}">${swatch(ink)}</button>`).join('')}</div>
    </div>
  </div>
  <label class="net-share-run"><input id="share-run" type="checkbox" ${profile.shareReplay ? 'checked' : ''}/>
    <span>Let others watch and race my best run <small>Shares inputs for this heat and rematches. Withdraw in Leaderboards on this browser.</small></span>
  </label>`
}

export function heatControls(choice: CourseChoice, visual = true) {
  const modesList = heatModes.map(key => `<button data-do="net-mode" data-event="${key}" ${selected(choice.mode === key)}>${icon(modes[key].icon)} ${modes[key].name}</button>`)
  const spotList = spotKeys.map(key => `<button data-do="net-spot" data-at="${key}" ${selected(choice.spot === key)}>
    <span>${spots[key].name}</span>${visual ? `<small>${spots[key].wind} kn · ${spots[key].region}</small>` : ''}</button>`)
  return `<div class="net-select">${modesList.join('')}</div>
    <div class="net-select ${visual ? 'net-locations' : ''}">${spotList.join('')}</div>`
}

export const intro = {
  big: 'Best three hooked jumps · 2 min',
  style: 'Three distinct unhooked tricks · 90 s',
  cross: '12 gates · +5 s per miss',
}
export const CupName = 'Weekly Cup'

export function cupSelector(cup: Cup, choice: CourseChoice, period: Period = 'week') {
  const active = cup.mode === choice.mode && cup.spot === choice.spot && period === 'week'
  const until = new Date(cup.until - 1).toLocaleDateString('en-US', {month:'short', day:'numeric', timeZone:'UTC'})
  return `<button data-do="net-cup" class="cup-select ${active ? 'featured' : ''}" aria-pressed="${active}">
    ${icon('trophy')}<span><b>${CupName}</b> ${modes[cup.mode].name} · ${spots[cup.spot].name}</span>
    <small>Through ${until} UTC</small>${icon(active ? 'check' : 'right')}
  </button>`
}

const notice = `<small class="net-consent">Use a nickname. Results show your rider name and best score publicly. You can ride solo to set a time or score.</small>`

export function choose(choice: CourseChoice, cup: Cup, user: Profile) {
  return `${cupSelector(cup,choice)}
    ${heatControls(choice)}
    <div class="net-rule">${icon('clock')} ${intro[choice.mode]} <span>·</span> Standard gear &amp; kite assist</div>
    ${controls(user)}
    <div class="net-actions">
      ${button('net-quick','Quick match','people','primary')}
      ${button('net-create','Private heat','lock')}
      <button class="secondary triple" data-do="net-series" title="Private championship · all three disciplines">${icon('trophy')}<span>Triple Crown<small>Private · 3 events</small></span></button>
    </div>${notice}
    <div id="room-list"></div>`
}

export function openRooms(rooms: OpenRoom[], max: number) {
  if (!rooms.length) return ''
  return `<div class="open-heading">Waiting for riders</div>${rooms.slice(0,8).map(room =>
    `<button class="join-open" data-do="net-join" data-code="${safe(room.code)}">
      <span>${icon(modes[room.mode].icon)} ${modes[room.mode].name} · ${spots[room.spot].name}</span>
      <span>${room.count}/${max} ${icon('people')} ${icon('right')}</span>
    </button>`).join('')}`
}

export function join(code: string, user: Profile) {
  return `<div class="invite-code">
    <label for="room-input">Six-character invite code</label>
    <input type="text" enterkeyhint="go" autocorrect="off" id="room-input" placeholder="ABC234" value="${safe(code)}" autocapitalize="characters" maxlength="6" autocomplete="off" spellcheck="false" />
    </div>${controls(user)}
    <div class="net-actions">${button('net-join','Join heat','right','primary')}</div>
    ${notice}`
}

export function lineupRow(player: Player, host: string, me: string) {
  return `<div class="entry">
    <span>${swatch(player.gear)}<bdi>${safe(player.name)}</bdi>${player.id === me ? ' <small>You</small>' : ''}</span>
    <small>${player.connected ? player.id === host ? 'Host' : 'Ready' : 'Reconnecting'}</small>
  </div>`
}

export function titleFor(room: Room) {
  if (room.series) return 'Triple Crown · ' + room.series.stage + ' / 3'
  return room.public ? 'Public match' : 'Private heat'
}

function tournament(room: Room) {
  const series = room.series
  if (!series) return ''
  return `<div class="triple-overview">
    <div class="discipline-order">${series.events.map((m,i) =>
      `<span class="${i+1 === series.stage ? 'now' : ''}">${icon(modes[m].icon)} ${modes[m].name}</span>`
    ).join(icon('next'))}</div>
    ${room.phase === 'lobby' ? '<small>Each heat awards 10, 7, 5, 3, 2 or 1 point by place. Highest total wins. No finish or no score earns zero.</small>' : ''}
    </div>`
}

function overall(room: Room, me: string) {
  const series = room.series
  if (!series) return ''
  const {totals,champions} = series
  const order = room.players.slice().sort((a,b)=>totals[b.id] - totals[a.id])
  const heading = champions ? champions.length ? 'Overall standings' : 'No qualifying scores' : 'Overall points'
  return `<div class="overall">
    <div class="open-heading">${icon('trophy')} ${heading}</div>
    ${order.map(p=>`<div class="overall-row ${champions?.includes(p.id) ? 'champion':''}">
      ${swatch(p.gear)}<bdi>${safe(p.name)}</bdi>${p.id===me?'<small>You</small>':''}
      ${champions?.includes(p.id) ? '<small>Champion</small>' : !p.connected ? '<small>Offline</small>' : ''}
      <strong>${totals[p.id] || 0} pts</strong></div>`).join('')}
    </div>`
}

export function lobby(room: Room, me: string, max: number, showCode = false) {
  const isHost = me === room.host
  const n = room.players.filter(p => p.connected).length
  const solo = n === 1
  return `<div class="net-warning" role="status" hidden></div>
    <div class="race-splash" data-at="${room.spot}">
      <div class="net-eyebrow">${titleFor(room)} · ${modes[room.mode].name}</div>
      <h3>${spots[room.spot].name}</h3>
      <span>${intro[room.mode]}</span>
    </div>
    ${tournament(room)}
    <div class="invite-strip">
      <div><small>Invite code</small><strong>${safe(room.code)}</strong></div>
      <div class="invite-tools">
        <button data-do="net-copy" aria-label="Copy invite" title="Copy invite" class="secondary">${icon('chain')}<span>Copy invite</span></button>
        <button data-do="net-code" aria-expanded="${showCode}" title="Show room QR code" aria-label="Show room QR code" class="secondary">${icon('qr')}</button>
        ${typeof navigator.share === 'function' ? `<button data-do="net-invite" class="primary" title="Share invite" aria-label="Share invite">${icon('shareNative')}</button>` : ''}
      </div>
    </div>
    ${showCode ? `<div id="lobby-code">${qr(room.code)}<span>Scan to join this room</span></div>` : ''}
    <div class="open-heading">Riders · ${n} / ${max}</div>
    ${room.players.map(player => lineupRow(player, room.host, me)).join('')}
    <div id="waiting" aria-live="polite"></div>
    <div class="net-actions">
      ${isHost ? button('net-start', solo ? 'Start solo' : 'Start heat', 'play', 'primary') : ''}
      ${button('net-back', 'Leave', 'back')}
    </div>`
}

export function standings(cup: Cup, choice: CourseChoice, period: Period, entries?: Leader[], canUnshare = false) {
  return `${cupSelector(cup, choice, period)}
    ${heatControls(choice, false)}
    <div class="period-pick">
      <button data-do="net-week" ${selected(period === 'week')}>This week</button>
      <button data-do="net-all" ${selected(period === 'all')}>All time</button>
      <span>${icon('check')} Judged on server</span>
    </div>
    <div class="rank-table">
      ${entries === undefined ? '<div class="net-wait">Loading standings…</div>' : !entries.length ?
        '<div class="net-empty"><b>First place is open</b>Finish a ranked heat to put your name here.</div>' :
        entries.map(r => rankEntry(r.place, r.gear, r.name, r.best, r.peak, scoreText(choice.mode, r.score)) +
        (r.replayId ? `<div class="net-replay-tools">
          <button data-do="net-watch" data-tape="${safe(r.replayId)}">${icon('replay')} Watch replay</button>
          <button data-do="net-duel" data-tape="${safe(r.replayId)}">${icon('flag')} Race ${safe(r.name)}</button>
        </div>` : '')).join('')}
    </div>
    <div class="net-actions">${button('net-race', 'Ride this event', 'play', 'primary')}</div>
    ${canUnshare ? '<button class="net-forget" data-do="net-unshare">Withdraw all my shared replays</button>' : ''}`
}

export function rankEntry(place: number, color: Gear, name: string, best: string, peak: number, score: string, self = false, label = '') {
  return `<div class="standing ${self ? 'self' : ''}" data-place="${place}">
    <div class="rank-no">${place || '—'}</div>
    ${swatch(color)}
    <div class="rank-name"><bdi>${safe(name)}</bdi>${self ? ' <span>You</span>' : ''}
      <small>${safe(best) || (peak ? peak.toFixed(1) + ' m' : 'Kitecross')}${best && peak ? ' · ' + peak.toFixed(1) + ' m' : ''}</small>
    </div>
    <strong>${score}${label ? `<small>${safe(label)}</small>` : ''}</strong>
  </div>`
}

export function resultsTable(room: Room, rows: Result[], me: string) {
  return `<div class="rank-table">${rows.map(r => {
    const player = room.players.find(p => p.id === r.id)
    if (!player) return ''
    return rankEntry(r.place, player.gear, player.name, r.best, r.peak, r.dnf ? 'DNF' : scoreText(room.mode, r.score),
      r.id === me, !player.connected ? 'Left' : player.ready ? 'Ready' : '')
  }).join('')}</div>`
}

export function results(room: Room, rows: Result[], me: string, canReplay: boolean) {
  const ready = room.players.filter(p => p.connected && p.ready).length
  const n = room.players.filter(p => p.connected).length
  const self = rows.find(p => p.id === me)
  const status = !self?.place ? 'Did not finish' : rows.length === 1 ? 'Solo run' : `Place ${self.place} / ${rows.length}`
  const score = self?.place ? scoreText(room.mode, self.score) : 'DNF'
  const asked = room.players.find(p => p.id === me)?.ready
  const series = room.series
  const action = series ? series.stage === 3 ? 'New series' : 'Next heat' : 'Rematch'
  return `<div class="net-warning" role="status" hidden></div>
    <div class="race-splash" data-at="${room.spot}">
      <div class="net-eyebrow">${status} · ${modes[room.mode].name}</div>
      <h3>${score}</h3>
      <span>${spots[room.spot].name} · ${series ? titleFor(room) : 'Heat ' + room.round}</span>
    </div>
    ${tournament(room)}
    ${resultsTable(room, rows, me)}
    ${overall(room,me)}
    ${series && ready === n && n < room.players.length ? '<div id="waiting" aria-live="polite">Waiting for a rider to reconnect…</div>' : ''}
    <div class="net-actions split-actions">
      <button data-do="net-rematch" class="primary" ${asked ? 'disabled' : ''}>${icon('restart')}${asked ? 'Waiting' : action}${n > 1 ? ` · ${ready}/${n}` : ''}</button>
      ${button('net-back', series ? 'Leave series' : 'Lobby', 'back')}
    </div>
    <div class="net-results-links">
      ${canReplay ? button('net-replay','Replay','replay','text-btn') : ''}
      ${self?.place ? button('card','Ride card','camera','text-btn') : ''}
      ${button('net-share','Share result','share','text-btn')}
      ${button('net-to-ranks','Rankings','rank','text-btn')}
    </div>${kitLink()}`
}
