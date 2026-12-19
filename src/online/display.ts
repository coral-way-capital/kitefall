import type { Player, RiderFrame, HeatMode } from '../../server/protocol'
import { el, label, visible } from '../menu'
import { icon } from '../icons'
import { number } from '../catalog'
import { positionOrder } from './run'
import { swatch, safe } from './cards'
import type { Soundscape } from '../audio'

function markup(id: string, content: string) {
  const element = el(id)
  if (element.dataset.changed !== content) {
    element.dataset.changed = content
    element.innerHTML = content
  }
}

export class Field {
  expanded = false
  following = ''
  private next = 0
  private lastCount = -1
  private lastLandings = new Map<string,number>()
  private hideAt = 0

  reset() {
    this.next = this.hideAt = 0
    this.expanded = false
    this.following = ''
    this.lastCount = -1
    this.lastLandings.clear()
    for (const id of ['field','spectate','count-in','live-move','competition-note']) visible(id, false)
    el('game').classList.remove('heat', 'watching', 'live')
  }

  begin(online: boolean) {
    this.reset()
    el('game').classList.add('heat')
    el('game').classList.toggle('live', online)
  }

  countdown(left: number, audio: Soundscape, name: string, quiet: boolean) {
    const value = Math.max(-1, Math.ceil(left / 1000))
    const active = left > -640 && !quiet
    visible('count-in', active)
    if (!active) return
    if (this.lastCount !== value) {
      this.lastCount = value
      audio.countIn(value)
      el('count-in').innerHTML = `<div><span>${safe(name)}</span><b>${value || 'GO'}</b></div>`
    }
  }

  toggle() {
    this.expanded = !this.expanded
    this.next = 0
  }

  choose(players: Player[], rows: RiderFrame[], me: string) {
    const eligible = players.filter(p => this.eligible(p, rows, me))
    const i = eligible.findIndex(p => p.id === this.following)
    this.following = eligible[i+1]?.id || ''
    this.next = 0
    return this.following
  }

  private eligible(p: Player, rows: RiderFrame[], me: string) {
    return p.connected && p.id !== me && rows.some(r => r.id === p.id && !r.done)
  }

  update(me: string, players: Player[], mode: HeatMode, rows: RiderFrame[], note: string, status: string) {
    const now = performance.now()
    if (now < this.next) return
    this.next = now + 110
    const cross = mode === 'cross'
    const order = rows.slice().sort(positionOrder(cross))
    const mine = order.find(rider => rider.id === me)
    const index = order.findIndex(rider => rider.id === me)
    const start = this.expanded ? 0 : Math.max(0, Math.min(index-1, order.length - 3))
    const riderList = this.expanded ? order : order.slice(start, start+3)
    const watching = players.find(p => p.id === this.following && this.eligible(p, rows, me))
    const spectate = mine?.done && players.some(p => this.eligible(p, rows, me))
    if (!watching) this.following = ''
    el('game').classList.toggle('watching', Boolean(watching))
    visible('spectate', !!spectate)
    if (spectate) markup('spectate', `${icon('eye')} ${watching ? safe(watching.name) : 'Watch rivals'} ${icon('next')}`)
    visible('field', order.length > 1)
    el('field').classList.toggle('open-list', this.expanded)
    if (order.length > 1) {
      markup('field', `<span class="field-title">${status} <b>${index + 1} / ${order.length} ${icon('down')}</b></span>` +
        riderList.map((row, i) => {
          const p = players.find(p => p.id === row.id)
          if (!p) return ''
          const score = row.dnf ? 'DNF' : cross
            ? (row.done ? row.score.toFixed(2) + 's' : row.passed + '/12' + (row.penalty ? ' +' + row.penalty : ''))
            : number.format(row.score)
          return `<span class="race-row ${me === p.id ? 'mine':''}"><em>${start + i + 1}</em>${swatch(p.gear)}
            <bdi>${me === p.id ? 'You' : safe(p.name)}</bdi><b>${score}</b></span>`
        }).join(''))
    }
    visible('competition-note', Boolean(note))
    label('competition-note', note)
    if (!cross) for (const row of rows) {
      if (row.id === me) continue
      const before = this.lastLandings.get(row.id) ?? row.landed
      if (before < row.landed && row.best) {
        const player = players.find(p => p.id === row.id)
        if (player) {
          markup('live-move', `${swatch(player.gear)}<bdi>${safe(player.name)}</bdi> · Best · ${safe(row.best)}`)
          this.hideAt = now + 2200
        }
      }
      this.lastLandings.set(row.id, row.landed)
    }
    visible('live-move', !note && now < this.hideAt)
  }
}
