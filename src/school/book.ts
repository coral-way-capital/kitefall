import { tricks } from '../catalog'
import type { Trick } from '../catalog'
import { icon } from '../icons'
import { el, label, toast } from '../menu'
import { fps } from '../film'
import type { Records } from '../session'

const pinKey = 'kitefall.starred.v2'
const levels = ['','Starter','Intermediate','Advanced','Pro']

export function normalized(value: string) {
  return value.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'')
}

export function inBook(t: Trick, query: string) {
  const text = [t.name,t.id,t.family,t.group,levels[t.level],...t.sequence.map(s=>s.cue)]
  return query.trim().toLowerCase().split(/\s+/).every(piece => text.some(item => normalized(item).includes(normalized(piece))))
}

function saved() {
  try {
    const ids = JSON.parse(localStorage.getItem(pinKey) || '[]')
    if (Array.isArray(ids)) return new Set<string>(ids.filter(id=>tricks.some(t=>t.id === id)))
  } catch { /* Missing or isolated storage. */ }
  return new Set<string>()
}

export class Book {
  private readonly search = el<HTMLInputElement>('lesson-search')
  private readonly pins = saved()
  private pinned = false
  private missing = false
  private selection: Trick = tricks[0]
  private list: Trick[] = []
  private category: Trick['group'] = 'Basics'

  constructor(private records: Records, private select: (t: Trick) => void) {
    this.search.addEventListener('input', () => {
      this.render()
      el('lessons').scrollTop = 0
    })
  }

  get stars() { return [...this.pins] }

  mergeStars(ids: readonly string[]) {
    for (const id of saved()) this.pins.add(id)
    for (const id of ids) this.pins.add(id)
    return this.saveStars()
  }

  private saveStars() {
    try {
      localStorage.setItem(pinKey, JSON.stringify(this.stars))
      return true
    } catch { return false }
  }

  open(lesson: Trick) {
    this.search.value = ''
    this.missing = this.pinned = false
    this.category = lesson.group
    this.select(lesson)
  }

  private render() {
    const query = this.search.value.trim()
    const all = !!query || this.pinned
    this.list = tricks.filter(t => (all || t.group === this.category) && (!query || inBook(t,query)) &&
      (!this.pinned || this.pins.has(t.id)) && (!this.missing || !this.records.learned.includes(t.id)))
    label('learned', this.records.learned.length + ' / ' + tricks.length)
    for (const [command,on] of [['show-pins', this.pinned], ['show-missing', this.missing], ['pin-lesson', this.pins.has(this.selection.id)]] as const) {
      const button = el('school').querySelector<HTMLElement>('button[data-do="' + command + '"]')!
      button.setAttribute('aria-pressed',String(on))
    }
    el('groups').innerHTML = ['Basics', 'Big air', 'Freestyle'].map(group =>
      `<button class="${!all && group === this.category ? 'selected' : ''}" data-do="group" data-group="${group}">${group}</button>`
    ).join('')
    let family = ''
    const markup = this.list.map(t => {
      let divider = ''
      if (t.family !== family) {
        family = t.family
        const total = this.list.filter(other => other.family === family)
        const learned = total.filter(other => this.records.learned.includes(other.id)).length
        divider = `<div class="division"><b>${family}</b><span>${learned} / ${total.length}</span></div>`
      }
      const learned = this.records.learned.includes(t.id)
      const detail = levels[t.level] + (learned ? ' · Landed' : '') + (this.pins.has(t.id) ? ' · Saved' : '')
      return `${divider}<button title="${detail}" aria-label="${t.name} · ${detail}" class="lesson ${t.id === this.selection.id ? 'active' : ''}" data-do="lesson" data-id="${t.id}">
        <span>${t.name}</span>${this.pins.has(t.id) ? icon('star') : ''}
        ${learned ? icon('check') : `<i class="difficulty" data-level="${t.level}"><i></i><i></i><i></i><i></i></i>`}
        </button>`
    }).join('')
    el('lessons').innerHTML = markup ||
      `<div class="empty-book">${this.pinned && !this.pins.size ? 'Save tricks with the star next to the move name.' : 'No matching tricks.'}
       <button data-do="clear-filter" class="text-btn">Show all ${icon('right')}</button></div>`
  }

  markers(t: Trick, length: number) {
    this.selection = t
    if (!this.search.value && !this.pinned) this.category = t.group
    this.render()
    const frames = length - 1
    const ends: number[] = []
    el('beat-markers').innerHTML = t.sequence.map(beat => {
      let lane = ends.findIndex(end => end + .04 <= beat.start)
      if (lane < 0) lane = ends.length
      ends[lane] = beat.end
      const from = Math.round(84 + fps * beat.start)
      const span = (beat.end - beat.start) * fps
      const hold = span >= 20
      const when = beat.start < 0 ? 'Setup' : '+' + beat.start.toFixed(2) + ' s'
      const text = `${when} · ${beat.cue}${hold ? ' · Hold ' + (span/fps).toFixed(2) + ' s' : ''}`
      return `<button data-do="lesson-beat" data-frame="${from}" title="${text}" aria-label="${text}" style="left:${100*from/frames}%;width:${100*span/frames}%;bottom:${lane*9}px"></button>`
    }).join('')
  }

  change(command: string, group?: string) {
    if (command === 'group') {
      this.search.value = ''
      this.pinned = false
      this.category = group as Trick['group']
    }
    if (command === 'pin-lesson') {
      const id = this.selection.id
      if (!this.pins.delete(id)) this.pins.add(id)
      this.saveStars()
      toast(this.pins.has(id) ? 'Trick saved' : 'Trick removed')
    }
    if (command === 'show-pins') this.pinned = !this.pinned
    if (command === 'show-missing') this.missing = !this.missing
    if (command === 'clear-filter') return this.open(this.selection)
    this.render()
    if (command === 'group' && this.list.length) {
      this.select(this.list[0])
      el('lessons').scrollTop = 0
    } else if (command !== 'pin-lesson') el('lessons').scrollTop = 0
  }

  advance(delta: number) {
    const list = this.list.length ? this.list : tricks
    const at = list.indexOf(this.selection)
    this.select(list[at < 0 ? 0 : (list.length + at + delta) % list.length])
  }
}
