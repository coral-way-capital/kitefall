import { gearKeys, modes, spots } from '../catalog'
import type { Gear, Spot } from '../catalog'
import type { Course } from '../cross'
import type { Run } from './run'
import { el, button, panel, toast } from '../menu'
import { copyLink, invitation, shareLink } from '../mobile/phone'
import { gameAddress, inviteBase } from './links'
import type { ClientMessage, CourseChoice, Cup, HeatMode, Leader, OpenRoom, Period, RankedReplay, Result, Room, ServerMessage } from '../../server/protocol'
import { Heat } from './heat'
import { Connection, path } from './socket'
import * as cards from './cards'
import type { Tab } from './cards'
import { icon } from '../icons'

type Hooks = {
  visible: () => boolean
  surface: () => void
  begin: (heat: Heat) => void
  rebuild: (run: Run) => void
  complete: (heat: Heat) => void
  view: (tape: RankedReplay, race: boolean) => void
  replay: () => void
  course: () => Course | undefined
  exit: () => void
}

function read(key: string) {
  try { return localStorage.getItem('kitefall.online.' + key) || '' } catch { return '' }
}

function write(key: string, text: string) {
  try { localStorage.setItem('kitefall.online.' + key, text) } catch { /* In-memory profile. */ }
}

export const codeFromURL = () => {
  const code = new URLSearchParams(location.search).get('room')?.toUpperCase() || ''
  return /^[A-Z0-9]{6}$/.test(code) ? code : ''
}

function clearURL() {
  if (!path || !codeFromURL()) return
  const url = new URL(location.href)
  url.searchParams.delete('room')
  history.replaceState(null, '', url)
}

function nickname() {
  const n = Math.floor(Math.random() * 900) + 100
  const names = ['Gust', 'Manta', 'Marlin', 'Tide', 'Coral', 'Skipper', 'Wake', 'Breeze']
  return names[n % names.length] + n
}

export class Desk {
  readonly socket = new Connection(packet => this.receive(packet), () => this.statusChanged())
  readonly user: cards.Profile
  heat?: Heat
  me = ''
  room?: Room
  results?: Result[]
  private choice: CourseChoice
  private period: Period = 'week'
  private tab: Tab = 'play'
  private code = codeFromURL()
  private profile = read('profile')
  private token = ''
  private host = false
  private cup?: Cup
  private entries?: Leader[]
  private showCode = false
  private max = 6
  private rooms: OpenRoom[] = []
  private riders = 0
  private tried = false
  private looking?: { id: string; race: boolean }
  private canUnshare = read('replays') === 'yes'
  private joining = false
  private finished = false
  private lastPoll = -Infinity
  private nextText = -Infinity
  private notice = ''

  constructor(private hooks: Hooks, gear: Gear, spot: Spot) {
    this.choice = { mode: 'big', spot }
    const saved = read('gear') as Gear
    this.user = { gear: gearKeys.includes(saved) ? saved : gear, name: read('name') || nickname(), shareReplay: false }
    if (!/^[\w-]{32}$/.test(this.profile)) this.profile = ''
    document.addEventListener('input', e => {
      const field = e.target
      if (!(field instanceof HTMLInputElement)) return
      if (field.id === 'share-run') this.user.shareReplay = field.checked
      if (field.id === 'rider-name') this.user.name = field.value
      if (field.id === 'room-input') {
        this.code = field.value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,6)
        field.value = this.code
      }
    })
    window.addEventListener('online', () => {
      if (this.socket.status !== 'offline') this.socket.connect()
    })
    window.addEventListener('pagehide', () => this.socket.close())
  }

  get active() { return !!this.heat && !this.finished }
  get gear() { return this.room?.players.find(player => player.id === this.me)?.gear ?? this.user.gear }
  get connected() { return this.socket.status === 'connected' }

  open(tab: Tab = 'play') {
    this.tab = tab
    this.notice = ''
    this.hooks.surface()
    if (!this.connected) this.socket.connect()
    else this.query()
  }

  private statusChanged() {
    if (!this.connected) {
      this.joining = false
      this.looking = undefined
      if (this.heat) this.heat.synced = false
    }
    if (this.socket.status === 'lost' || this.socket.status === 'update') {
      this.reset()
      this.hooks.surface()
    }
    this.slowUI(true)
  }

  private reset() {
    this.token = this.me = ''
    this.looking = undefined
    this.user.shareReplay = false
    this.showCode = false
    this.room = this.results = this.heat = undefined
    this.finished = this.joining = this.host = false
  }

  private leave() {
    if (this.room) this.socket.send({ type: 'leave' })
    this.reset()
    this.notice = ''
    this.code = ''
    clearURL()
  }

  back() {
    if (this.room || this.tab !== 'play') {
      this.leave()
      this.open('play')
    } else this.exit()
  }

  suspend() {
    this.leave()
    this.socket.close()
    this.entries = undefined
    this.cup = undefined
  }

  exit() {
    this.suspend()
    this.hooks.exit()
  }

  equip(gear: Gear) {
    this.user.gear = gear
    write('gear', gear)
  }

  private query() {
    this.looking = undefined
    this.lastPoll = performance.now()
    this.entries = undefined
    if (this.room) return
    if (this.tab === 'ranks') {
      this.socket.send({ type: 'leaders', period: this.period, ...this.choice })
    } else {
      this.socket.send({ type: 'browse' })
    }
  }

  private receive(p: ServerMessage) {
    switch (p.type) {
      case 'hello':
        this.cup = p.cup
        this.max = p.maxPlayers
        if (this.token) {
          this.socket.send({ type: 'resume', token: this.token })
        } else {
          if (!this.tried && this.tab === 'play') this.choose(p.cup)
          this.tried = true
          this.query()
          this.draw()
        }
        return
      case 'joined':
        this.joining = false
        this.me = p.id
        this.profile = p.profile
        this.token = p.token
        this.notice = ''
        write('profile', p.profile)
        write('name', this.user.name)
        write('gear', this.user.gear)
        if (this.user.shareReplay && !p.resumed) {
          this.canUnshare = true
          write('replays','yes')
        }
        clearURL()
        return
      case 'room': {
        this.room = p.room
        this.host = p.room.host === this.me
        if (p.room.phase === 'lobby') this.draw()
        if (p.room.phase === 'results' && this.results) this.draw()
        if ((p.room.phase === 'countdown' || p.room.phase === 'racing') &&
            (this.heat?.room.round !== p.room.round || this.heat.room.code !== p.room.code)) {
          const course = this.hooks.course()
          if (!course) { this.leave(); return }
          this.results = undefined
          this.finished = false
          this.heat = new Heat(p.room, this.me, course, this.socket)
          this.hooks.begin(this.heat)
        }
        return
      }
      case 'frame':
        if (p.round === this.heat?.room.round) this.heat.observe(p)
        return
      case 'history':
        if (this.heat && !this.finished && p.round === this.heat.room.round) {
          this.heat.rebuild(p)
          this.hooks.rebuild(this.heat.run)
        }
        return
      case 'results':
        if (!this.heat || p.round !== this.heat.room.round) return
        this.results = p.riders
        if (!this.finished) {
          this.finished = true
          this.hooks.complete(this.heat)
          this.hooks.surface()
        } else this.draw()
        return
      case 'browse':
        this.cup = p.cup
        this.riders = p.online
        this.rooms = p.rooms
        this.updateOpen()
        this.slowUI(true)
        return
      case 'leaders':
        if (this.room || this.tab !== 'ranks' || p.period !== this.period ||
          p.spot !== this.choice.spot || p.mode !== this.choice.mode) return
        this.cup = p.cup
        this.entries = p.entries
        this.draw()
        return
      case 'left':
        if (this.room) {
          this.reset()
          this.open()
          this.warn('This heat has ended. Join a new one.')
        }
        return
      case 'replay': {
        if (this.room || this.looking?.id !== p.replayId || !this.hooks.visible()) return
        const { race } = this.looking
        this.looking = undefined
        try {
          if (this.hooks.course()) this.hooks.view(p, race)
        } catch { this.warn('This run is incompatible with the current rules.') }
        return
      }
      case 'unshared':
        this.user.shareReplay = this.canUnshare = false
        write('replays','')
        this.query()
        this.draw()
        toast('Your shared replays have been removed')
        return
      case 'error':
        this.looking = undefined
        if (p.code === 'future-input') {
          this.heat?.requestSync()
          return
        }
        if (p.code === 'resume-expired' || p.code === 'no-room') {
          this.leave()
          this.open()
        }
        if (p.code === 'invalid-profile') { this.profile = ''; write('profile','') }
        this.joining = false
        this.warn(p.message)
        if (!this.hooks.visible()) toast(p.message)
        return
      case 'pong': this.slowUI(true); return
    }
  }

  private choose({ mode, spot }: CourseChoice) {
    this.choice = { mode, spot }
  }

  private updateOpen() {
    const node = document.getElementById('room-list')
    if (!node) return
    const html = cards.openRooms(this.rooms, this.max)
    if (node.dataset.prev === html) return
    node.innerHTML = html
    node.dataset.prev = html
  }

  private warn(message: string) {
    this.notice = message
    const row = document.querySelector<HTMLElement>('.net-warning')
    if (row) {
      row.hidden = !message
      row.textContent = message
    }
  }

  slowUI(force = false) {
    if (!this.hooks.visible()) return
    const now = performance.now()
    if (!force && now < this.nextText) return
    this.nextText = now + 240
    if (this.connected && !this.room && this.tab !== 'ranks' && now - this.lastPoll > 3500) this.query()
    const status = document.querySelector<HTMLElement>('.net-status')
    if (status) {
      status.classList.toggle('up', this.connected)
      const riders = this.riders ? this.riders + ' racing · ' : ''
      status.textContent = this.connected
        ? riders + (this.socket.ping ? this.socket.ping + ' ms' : 'Online')
        : this.socket.status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'
    }
    const waiting = document.getElementById('waiting')
    if (!waiting || !this.room) return
    if (!this.connected) waiting.textContent = 'Reconnecting to the heat…'
    else if (this.room.phase === 'results') waiting.textContent = 'Waiting for a rider to reconnect…'
    else if (this.room.autoAt) waiting.textContent = 'Countdown in ' + Math.max(0, Math.ceil((this.room.autoAt - this.socket.time()) / 1000)) + ' s'
    else if (this.host) waiting.textContent = this.room.public ? 'Waiting for another rider. You can also start solo.' : 'Invite a friend or start a ranked run.'
    else waiting.textContent = 'Waiting for the host to start.'
  }

  draw() {
    if (!this.hooks.visible()) return
    if (!path) {
      panel('Play online', `<p>Open the hosted game to join a multiplayer heat, invite a friend or challenge the weekly leaderboard. Your offline session and records stay here.</p>
        <a class="primary net-visit" href="${gameAddress}?play=${this.tab}" target="_blank" rel="noopener noreferrer">Open Kitefall online ${icon('share')}</a>`)
      return
    }
    if (this.socket.status === 'update') {
      panel('New competition rules', `<p>Reload Kitefall to use the same physics as the judges. Your personal records stay here.</p>
        <div class="net-actions">${button('net-update', 'Reload game', 'restart', 'primary')}${button('net-exit','Menu','home')}</div>`)
      return
    }
    if (this.socket.status === 'lost') {
      panel('Connection lost', `<p>The judges are unavailable. Reconnect or return to offline play.</p>
        <div class="net-actions">${button('net-retry', 'Retry', 'restart', 'primary')}${button('net-exit','Menu','home')}</div>`)
      return
    }
    const p = el('panel')
    const scroll = p.scrollTop
    if (this.room && this.results) {
      const winners = this.room.series?.champions
      const title = winners?.includes(this.me) ? 'Triple Crown champion' : winners ? 'Triple Crown final' :
        this.room.series ? 'Heat results' : 'Final standings'
      panel(title, cards.results(this.room, this.results, this.me, !!this.heat?.run.camera?.last))
    } else if (this.room) {
      panel(this.room.series ? 'Triple Crown' : 'Heat lobby',cards.lobby(this.room, this.me, this.max, this.showCode))
    } else {
      const screen = this.cup ? this.tab === 'play' ? cards.choose(this.choice, this.cup, this.user)
        : this.tab === 'join' ? cards.join(this.code, this.user)
        : cards.standings(this.cup, this.choice, this.period, this.entries, !!this.profile && this.canUnshare) : ''
      panel('Multiplayer', `<div class="net-desk">${cards.header(this.cup, this.tab)}${screen}</div>`, true)
      this.updateOpen()
    }
    p.scrollTop = scroll
    this.warn(this.notice)
    this.slowUI(true)
  }

  private submit(type: 'create' | 'quick' | 'join', code = this.code, series = false) {
    if (this.joining || this.room) return
    this.user.name = this.user.name.normalize('NFKC').trim().replace(/ +/g,' ')
    if (!this.user.name) { this.warn('Enter a rider name first.'); el('rider-name')?.focus(); return }
    if (type === 'join' && code.length !== 6) { this.warn('Enter the six-character code.'); el('room-input')?.focus(); return }
    if (!this.hooks.course()) return
    this.warn('')
    const user = { ...this.user, profile: this.profile || undefined }
    const message: ClientMessage = type === 'join'
      ? { type, code, ...user }
      : type === 'create' ? { type, ...this.choice, ...user, series }
        : { type, ...this.choice, ...user }
    this.joining = this.socket.send(message)
    if (!this.joining) this.warn('Waiting for the connection. Try again in a moment.')
  }

  private share() {
    const room = this.room
    const r = this.results?.find(item => item.id === this.me)
    if (!room || !r) return
    const title = `Kitefall · ${modes[room.mode].name} at ${spots[room.spot].name}`
    const details = (r.dnf ? 'Next heat?' : cards.scoreText(room.mode, r.score) + (r.best ? ' · ' + r.best : '')) +
      (room.series ? ' · Triple Crown ' + (room.series.totals[this.me] || 0) + ' pts' +
        (room.series.champions?.includes(this.me) ? ' · Champion' : '') : '')
    const url = `${inviteBase(path)}?play=ranks&mode=${room.mode}&spot=${room.spot}`
    if (navigator.share) void navigator.share({title, text: details, url}).catch(() => {})
    else void copyLink(title + '\n' + details + '\n' + url, 'Result copied')
  }

  command(action: string, data: DOMStringMap) {
    this.warn('')
    switch (action) {
      case 'net-tab': this.tab = data.tab as Tab; break
      case 'net-ink': {
        this.user.gear = data.ink as Gear
        for (const b of el('panel').querySelectorAll<HTMLElement>('[data-ink]')) {
          b.setAttribute('aria-pressed',String(b.dataset.ink === this.user.gear))
        }
        return
      }
      case 'net-quick': return this.submit('quick')
      case 'net-create': return this.submit('create')
      case 'net-series': return this.submit('create', undefined, true)
      case 'net-join': return this.submit('join', data.code)
      case 'net-mode': this.choice.mode = data.event as HeatMode; break
      case 'net-spot': this.choice.spot = data.at as Spot; break
      case 'net-watch':
      case 'net-duel':
        if (data.tape && this.socket.send({ type:'replay', replayId:data.tape })) {
          this.looking = { id:data.tape, race:action === 'net-duel' }
        } else this.warn('Reconnect to watch this replay.')
        return
      case 'net-unshare':
        if (this.profile && !this.socket.send({ type:'unshare', profile:this.profile })) this.warn('Reconnect to withdraw replays.')
        return
      case 'net-week': this.period = 'week'; break
      case 'net-all': this.period = 'all'; break
      case 'net-cup': this.choose(this.cup!); this.period = 'week'; break
      case 'net-copy':
        if (path && this.room) void copyLink(invitation(this.room.code), 'Invite link copied')
        return
      case 'net-invite':
        if (path && this.room) void shareLink(this.room.code)
        return
      case 'net-code':
        this.showCode = !this.showCode
        this.draw()
        if (this.showCode) el('lobby-code')?.scrollIntoView({ block:'nearest' })
        return
      case 'net-rematch': this.socket.send({ type: 'rematch' }); return
      case 'net-start': this.socket.send({ type: 'start' }); return
      case 'net-update': if (this.socket.status === 'update') location.reload(); return
      case 'net-retry': this.socket.close(); this.cup = undefined; this.open(this.tab); return
      case 'net-back': this.leave(); this.open(); return
      case 'net-exit': return this.exit()
      case 'net-replay': this.hooks.replay(); return
      case 'net-share': return this.share()
      case 'net-to-ranks':
        this.choose(this.room!)
        this.leave()
        this.open('ranks')
        return
      case 'net-race': this.tab = 'play'; break
      default: return
    }
    this.query()
    this.draw()
  }

  invited() {
    const params = new URLSearchParams(location.search)
    if (codeFromURL()) { this.open('join'); return }
    const tab = params.get('play')
    if (tab === 'play' || tab === 'ranks' || tab === 'join') {
      const mode = params.get('mode') as HeatMode
      const spot = params.get('spot') as Spot
      if (cards.heatModes.includes(mode) && Object.hasOwn(spots, spot)) this.choice = { mode, spot }
      this.open(tab)
    }
  }
}
