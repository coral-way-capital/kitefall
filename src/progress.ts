import { modeKeys, tricks } from './catalog'
import type { Book } from './school/book'
import { loadRecords, recordsKey, type Records } from './session'
import { series, type Medal, type Passport } from './tour/circuit'

export interface Progress {
  format: 'kitefall-progress'
  version: 1
  records: Records
  stars: string[]
  medals: Record<string, Medal>
}

const maxBytes = 32 * 1024
const ids = new Set(tricks.map(t => t.id))
const words = new Set(['straight', 'air', ...tricks.flatMap(t => t.name.toLowerCase().split(' '))])

function valid(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid Kitefall progress file')
}

function fields(value: unknown, keys: readonly string[]): asserts value is Record<string, unknown> {
  valid(value && typeof value === 'object' && !Array.isArray(value))
  valid(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)))
}

function count(value: unknown, max: number, whole = false): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max &&
    (!whole || Number.isInteger(value))
}

function move(value: unknown): boolean {
  // A result can combine any number of judged tricks. Only game vocabulary,
  // rotation degrees and multipliers belong in the name field.
  return typeof value === 'string' && value.length <= 80 && (!value || value.split(' ').every(word =>
    words.has(word.toLowerCase()) || /^[0-9]{1,4}×?$/.test(word)))
}

function lessonIds(value: unknown) {
  valid(Array.isArray(value) && value.length <= ids.size && new Set(value).size === value.length)
  for (const id of value) valid(ids.has(id))
}

function validate(value: unknown): asserts value is Progress {
  fields(value, ['format', 'version', 'records', 'stars', 'medals'])
  valid(value.format === 'kitefall-progress' && value.version === 1)
  const { records, medals } = value
  fields(records, ['highest','longest','landed','crashes','mostPoints','bestMove','learned','sessions'])
  valid(count(records.highest, 1000) && count(records.longest, 300))
  valid(count(records.landed, 1e9, true) && count(records.crashes, 1e9, true))
  valid(count(records.mostPoints, 1e7, true) && move(records.bestMove))
  fields(records.sessions, modeKeys)
  valid(count(records.sessions.free, 1e12, true) && count(records.sessions.cross, 3600))
  valid(count(records.sessions.big, 3e7, true) && count(records.sessions.style, 3e7, true))
  lessonIds(records.learned)
  lessonIds(value.stars)

  valid(medals && typeof medals === 'object' && !Array.isArray(medals))
  for (const [id, medal] of Object.entries(medals)) {
    const stop = series.find(s => s.id === id)
    valid(stop)
    fields(medal, ['place','bonus','score'])
    valid(count(medal.place, 4, true) && medal.place >= 1 && typeof medal.bonus === 'boolean')
    const race = stop.mode === 'cross'
    valid(count(medal.score, race ? 3600 : 3e7, !race) && medal.score > 0)
  }
}

// Project the three allowed data sources explicitly. Never enumerate browser
// storage or serialize the Book, Passport or a whole session.
function logbook(r: Records): Records {
  const { highest, longest, landed, crashes, mostPoints } = r
  const { free, big, style, cross } = r.sessions
  let bestMove = r.bestMove.slice(0, 80)
  if (bestMove.length === 80 && !move(bestMove)) bestMove = bestMove.slice(0, bestMove.lastIndexOf(' '))
  return { highest, longest, landed, crashes, mostPoints, bestMove: move(bestMove) ? bestMove : '',
    learned: [...new Set(r.learned.filter(id => ids.has(id)))], sessions: { free, big, style, cross } }
}

export function progressFile(records: Records, passport: Passport, book: Book): Blob {
  const medals: Progress['medals'] = {}
  for (const { id } of series) {
    const medal = passport.history.get(id)
    if (medal) medals[id] = { place: medal.place, score: medal.score, bonus: medal.bonus }
  }
  const save: Progress = { format: 'kitefall-progress', version: 1, records: logbook(records),
    stars: book.stars.filter(id => ids.has(id)), medals }
  validate(save)
  return new Blob([JSON.stringify(save)], { type: 'application/json' })
}

/** Reading is side-effect free. Only the explicit merge commits progress. */
export async function readProgress(file: Blob): Promise<Progress> {
  valid(file.size > 0 && file.size <= maxBytes)
  const data = await file.arrayBuffer()
  valid(data.byteLength === file.size)
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
  validate(value)
  return value
}

function improve(local: Records, incoming: Records) {
  local.highest = Math.max(local.highest, incoming.highest)
  local.longest = Math.max(local.longest, incoming.longest)
  local.landed = Math.max(local.landed, incoming.landed)
  local.crashes = Math.max(local.crashes, incoming.crashes)
  if (incoming.mostPoints > local.mostPoints ||
    (incoming.mostPoints === local.mostPoints && !local.bestMove && incoming.bestMove)) {
    local.mostPoints = incoming.mostPoints
    local.bestMove = incoming.bestMove
  }
  for (const mode of modeKeys) {
    const best = local.sessions[mode]
    const candidate = incoming.sessions[mode]
    if (candidate && (!best || (mode === 'cross' ? candidate < best : candidate > best))) {
      local.sessions[mode] = candidate
    }
  }
  local.learned = [...new Set([...local.learned, ...incoming.learned])]
}

/** Merge into both memory and storage. Another tab may have completed a
 * session since the review opened. A private browser can still keep playing
 * and export the entire merged result, even if one or more writes fail. */
export function mergeProgress(save: Progress, records: Records, passport: Passport, book: Book): boolean {
  validate(save)
  improve(records, loadRecords())
  improve(records, save.records)
  const stars = book.mergeStars(save.stars)
  const medals = passport.mergeMedals(save.medals)
  try {
    localStorage.setItem(recordsKey, JSON.stringify(logbook(records)))
    return stars && medals
  } catch { return false }
}
