import assert from 'node:assert/strict'
import test, { after, beforeEach } from 'node:test'
import { tricks } from '../src/catalog'
import { demonstrate } from '../src/film'
import { mergeProgress, progressFile, readProgress, type Progress } from '../src/progress'
import { Book } from '../src/school/book'
import { emptyRecords, loadRecords, recordsKey } from '../src/session'
import { Passport, series } from '../src/tour/circuit'

const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
const dom = Object.getOwnPropertyDescriptor(globalThis, 'document')
const stored = new Map<string, string>()
const denied = new Set<string>()
const touched = new Set<string>()
const starsKey = 'kitefall.starred.v2'
const medalsKey = 'kitefall.worldtour.v1'
const [air, style, race] = series

beforeEach(() => {
  stored.clear()
  denied.clear()
  touched.clear()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem(key: string) {
      touched.add(key)
      return stored.get(key) ?? null
    },
    setItem(key: string, data: string) {
      touched.add(key)
      if (denied.has(key)) throw new Error('Quota')
      stored.set(key, data)
    },
  } })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    getElementById: () => ({ addEventListener() {} }),
  } })
})
after(() => {
  for (const [key, descriptor] of [['localStorage',storage],['document',dom]] as const) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})

function local() {
  const records = loadRecords()
  return [records, new Passport(), new Book(records, () => {})] as const
}

function sample(): Progress {
  return {
    format: 'kitefall-progress', version: 1,
    records: {
      highest: 18.29, longest: 6.71, mostPoints: 4600, bestMove: 'Megaloop + Board Spin',
      landed: 28, crashes: 2, learned: ['mega','boost'], sessions: { free: 30000, big: 8114, style: 0, cross: 86.54 },
    },
    stars: ['mute','mega'],
    medals: {
      [air.id]: { place: 3, bonus: true, score: 8114 },
      [race.id]: { place: 1, bonus: false, score: 87.45 },
    },
  }
}
const file = (data: unknown) => new Blob([JSON.stringify(data)])

test('export only includes the solo schema and all known lesson and stop IDs fit', async () => {
  const keys = ['kitefall.settings.v1','kitefall.profile','room','nickname','rank','replay','ghost']
  for (const key of keys) stored.set(key, 'private text')
  const ids = tricks.map(t => t.id)
  stored.set(starsKey, JSON.stringify(ids))
  const [record, medals, book] = local()
  Object.assign(record, sample().records, { learned: [...ids,'unknown'], nickname: 'private text' })
  Object.assign(record.sessions, { profile: 'private text' })
  for (const stop of [...series,{ id: 'secret', mode: 'style' }]) {
    const medal = { place: 2, score: stop.mode === 'cross' ? 88.45 : 4500, bonus: true, replay: 'private text' }
    medals.history.set(stop.id, medal)
  }
  touched.clear()
  const blob = progressFile(record, medals, book)
  assert.equal(blob.type, 'application/json')
  assert.ok(blob.size < 32768)
  assert.doesNotMatch(await blob.text(), /private text|nickname|profile|unknown|secret|replay/)
  const data = await readProgress(blob)
  assert.deepEqual(data.stars, ids)
  assert.deepEqual(data.records.learned, ids)
  assert.equal(Object.keys(data.medals).length, series.length)
  assert.equal(touched.size, 0)
  for (const key of keys) assert.equal(stored.get(key), 'private text')
})

test('merge keeps the strongest independent results, never adds totals, and survives reload', async () => {
  stored.set(starsKey, '["kgb","mega"]')
  const target = local()
  const [r, p, b] = target
  Object.assign(r, {
    highest: 19, longest: 4, mostPoints: 4000, bestMove: 'KGB', learned: ['boost','kgb'], landed: 20, crashes: 8,
    sessions: { free: 54000, big: 0, style: 4155, cross: 92 },
  })
  p.history.set(air.id, { place: 1, bonus: false, score: 6200 })
  p.history.set(race.id, { place: 3, bonus: true, score: 72.14 })
  p.history.set(style.id, { place: 2, bonus: false, score: 4155 })
  const data = await readProgress(file(sample()))
  assert.equal(mergeProgress(data, ...target), true)
  assert.deepEqual(r, { ...data.records, highest: 19, crashes: 8, learned: ['boost','kgb','mega'],
    sessions: { free: 54000, big: 8114, style: 4155, cross: 86.54 } })
  assert.deepEqual(p.history.get(air.id), { place: 1, bonus: true, score: 8114 })
  assert.deepEqual(p.history.get(race.id), { place: 1, bonus: true, score: 72.14 })
  assert.equal(p.points, 30)
  assert.deepEqual(b.stars, ['kgb','mega','mute'])
  const committed = new Map(stored)
  const weaker = sample()
  weaker.records.mostPoints = 300
  weaker.records.bestMove = 'Straight Air'
  weaker.records.sessions.cross = 0
  for (const save of [data,weaker,data]) assert.equal(mergeProgress(save, ...target), true)
  assert.deepEqual(stored, committed)
  assert.deepEqual(touched, new Set([starsKey,medalsKey,recordsKey]))
  const [again, tour, school] = local()
  assert.deepEqual(new Set(again.learned), new Set(r.learned))
  assert.deepEqual(again.sessions, r.sessions)
  assert.equal(again.bestMove, r.bestMove)
  assert.deepEqual(tour.history, p.history)
  assert.deepEqual(school.stars, b.stars)
})

test('progress earned in another tab during review is retained', () => {
  const target = local()
  stored.set(recordsKey, JSON.stringify({ ...emptyRecords(), landed: 49, sessions: { cross: 65.987 } }))
  stored.set(starsKey, '["blind"]')
  stored.set(medalsKey, JSON.stringify({ [air.id]: { place: 1, score: 8730, bonus: false } }))
  assert.ok(mergeProgress(sample(), ...target))
  const [r,p,b] = target
  assert.equal(r.sessions.cross, 65.987)
  assert.equal(r.landed, 49)
  assert.deepEqual(b.stars, ['blind','mute','mega'])
  assert.deepEqual(p.history.get(air.id), { score: 8730, place: 1, bonus: true })
})

test('private storage and individual write failures preserve a full, exportable in-memory merge', async () => {
  for (const key of [starsKey, medalsKey, recordsKey, 'private']) {
    denied.clear()
    stored.clear()
    if (key === 'private') {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Private mode') } })
    } else denied.add(key)
    const target = local()
    assert.equal(mergeProgress(sample(), ...target), false)
    assert.deepEqual(await readProgress(progressFile(...target)), sample())
    assert.equal(stored.size, key === 'private' ? 0 : 2)
  }
})

test('malformed, oversized and out-of-schema files never write records, including on a changed preview', async () => {
  const target = local()
  const data = sample()
  const { records, medals } = data
  const medal = medals[air.id]
  const cases = [
    null, [], {}, 0, 'text', { ...data, version: 2 }, { ...data, format: 'room' }, { ...data, rankings: {} },
    { ...data, stars: ['unknown'] }, { ...data, stars: ['boost','boost'] }, { ...data, stars: 'boost' },
    { ...data, medals: [] }, { ...data, medals: { elsewhere: medal } },
    ...[{ place: 0 },{ place: 5 },{ bonus: 'yes' },{ score: 0 },{ score: -1 },{ score: 1e20 },{ token: 'online' }]
      .map(patch => ({ ...data, medals: { [air.id]: { ...medal, ...patch } } })),
    ...[{ sessions: {} },{ sessions: { ...records.sessions, cross: -12 } },{ longest: '7' },{ crashes: .5 },
      { highest: 1e9 },{ mostPoints: -12 },{ landed: null }, { learned: ['__proto__'] },
      { bestMove: '<script>' },{ bestMove: 'Private Nickname' },{ bestMove: 'A'.repeat(81) }, { rawGhost: [] }]
      .map(patch => ({ ...data, records: { ...records, ...patch } })),
  ]
  const large = new Blob([' '.repeat(32769)])
  let read = false
  large.arrayBuffer = async () => { read = true; return new ArrayBuffer(0) }
  const raw = JSON.stringify(data)
  touched.clear()
  for (const item of [
    ...cases.map(file), large, new Blob(), new Blob(['{invalid']), new Blob([new Uint8Array([0xff])]),
    new Blob([raw.replace('18.29','1e400')]),new Blob([raw.replace('"medals":{','"medals":{"__proto__":{},')]),
  ]) await assert.rejects(readProgress(item))
  assert.equal(read, false)
  data.records.sessions.big = Infinity
  assert.throws(() => mergeProgress(data, ...target))
  assert.equal(touched.size, 0)
  assert.deepEqual(target[0], emptyRecords())
})

test('all demonstration names and multiplier combinations round-trip as local trick records', async () => {
  const target = local()
  const names = tricks.map(trick => demonstrate(trick, 'lagoon').landing.name)
  for (const name of [...names, '4× Front Roll + Kiteloop + Tail Grab']) {
    target[0].bestMove = name
    assert.equal((await readProgress(progressFile(...target))).records.bestMove, name)
  }
})
