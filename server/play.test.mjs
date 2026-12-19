import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Run } from './game.bundle.mjs'
import { Arena } from './arena.mjs'
import { Boards, currentCup } from './boards.mjs'
import { heatModes, inputDelay, InputLog, Ride } from './play.mjs'

const now = Date.UTC(2026, 11, 19, 20)
const create = { type: 'create', mode: 'big', spot: 'cape', name: 'Sam', gear: 'Coral' }
const quick = { ...create, type: 'quick' }

function peer() {
  const last = new Map()
  return {
    send(message) { last.set(message.type, message) },
    close(code) { this.closed = code },
    get(type) { return last.get(type) },
    get room() { return last.get('room').room },
    get joined() { return last.get('joined') },
  }
}

function arena(t, opts) {
  const db = new Boards(':memory:')
  t.after(() => db.close())
  return new Arena(db, opts)
}

function replay(choice, runs) {
  const run = new Run(choice)
  for (const [count, sample] of runs) for (let i = 0; i < count; i++) run.advance(sample)
  return run
}

for (const mode of heatModes) {
  test(mode + ' uses the client clock, scoring, controls and exact replay trajectory', () => {
    const choice = { mode, spot: 'cape' }
    const server = new Ride(mode, choice.spot)
    const client = new Run(choice)
    for (let tick = 1; tick <= 8400 && !server.done; tick++) {
      const i = tick % 460
      const input = mode === 'cross'
        ? { steer: Math.sin(tick / 40) * 0.45, edge: i > 400 }
        : { steer: 0, edge: i < 48, roll: i === 64 ? 1 : 0, spin: i === 54 ? -1 : 0, grab: i > 70 && i < 90 }
      server.enqueue(tick, [input], tick)
      server.advance()
      client.advance(input)
      assert.equal(client.done, server.done)
    }
    assert.ok(client.done)
    assert.deepEqual(server.sim.state, client.sim.state)
    assert.equal(server.session.score, client.session.score)
    assert.equal(server.course.passed, client.course.passed)
    if (mode === 'cross') assert.equal(server.course.passed, 12)
    const rebuilt = replay(choice, server.log.runs())
    assert.equal(rebuilt.tick, client.tick)
    assert.deepEqual(rebuilt.sim.state, client.sim.state)
    assert.equal(rebuilt.session.score, client.session.score)
  })
}

test('batches are atomic and cannot submit a score, an invalid axis, an early move or a rewrite', () => {
  const ride = new Ride('big', 'cape')
  for (const input of [{ score: 10000 }, { spin: 0.1 }, { steer: -1.1 }, { edge: 1 },
    { sheet: -1.01 }, { sheet: NaN }, { sheet: '1' }, { sheet: true }, { kite: Infinity }, { loop: 'true' }, [], null, JSON.parse('{"__proto__":true}')]) {
    assert.throws(() => ride.enqueue(1, [{ edge: true }, input], 2), { code: 'invalid-input' })
  }
  assert.equal(ride.pending.size, 0)
  assert.throws(() => ride.enqueue(1, Array(19).fill({}), 20), { code: 'invalid-input' })
  assert.throws(() => ride.enqueue(40, [{}], 1), { code: 'future-input' })
  assert.throws(() => ride.enqueue(400, [{}], 400), { code: 'future-input' })
  const control = { steer: 0.165, kite: -0.21, spin: 1, roll: -1, grab: true, edge: true }
  ride.enqueue(1, [control], 1)
  ride.enqueue(1, [{}], 1)
  ride.advance()
  ride.enqueue(1, [{}], 1)
  for (let i = 0; i < 14; i++) ride.advance()
  assert.deepEqual(ride.log.runs(), [[13, control], [2, {}]])
})

test('bar input, all eleven flags and neutral legacy samples survive compression and reconnect', () => {
  const server = new Ride('big', 'cape')
  const client = new Run(server.choice)
  const expected = []
  for (let i = 0; i < 385; i++) {
    const bar = i % 31 - 15
    const sample = {}
    if (i % 3) sample.spin = (i % 3) * 2 - 3
    if (i % 4 < 2) sample.roll = i % 4 ? -1 : 1
    for (const [bit, key] of ['edge','loop','grab','boardOff','unhook','pass','tack'].entries()) {
      if ((i >> bit) & 1) sample[key] = true
    }
    if (bar) sample.sheet = bar / 15
    server.enqueue(i + 1, [{ ...sample, sheet: bar / 15 * .995 }], i)
    server.advance()
    client.advance(sample)
    expected.push([1,sample])
  }
  const fromDisk = InputLog.unpack(server.log.pack())
  assert.deepEqual(server.log.runs(),expected)
  assert.deepEqual(fromDisk.runs(),expected)
  assert.deepEqual(server.sim.state,client.sim.state)
  assert.deepEqual(replay(server.choice,fromDisk.runs()).sim.state,client.sim.state)
  const previous = new InputLog()
  previous.append({ steer: -.125, pass:true, roll:1 })
  assert.equal(previous.flags[0], (1 << 9) | 6)
  assert.deepEqual(InputLog.unpack(previous.pack()).runs(),[[1,{ steer:-.125, pass:true, roll:1 }]])
})

test('the horn allows a final jump but never starts another one', () => {
  const ride = new Ride('big', 'cape')
  for (let tick = 1; tick <= 7200; tick++) {
    ride.enqueue(tick, [{ edge: tick >= 7140 && tick < 7195 }], tick)
    ride.advance()
  }
  assert.equal(ride.session.overtime, true)
  assert.equal(ride.done, false)
  for (let i = 0; i < 1300; i++) ride.advance()
  assert.equal(ride.done, true)
  assert.equal(ride.session.landed, 1)
  assert.ok(ride.session.score > 0)
  assert.ok(ride.tick > 7200 && ride.tick < 8400)
})

test('private seats, color allocation, capacity and host migration', t => {
  const a = arena(t)
  const host = peer()
  const visitor = peer()
  for (const name of ['<script>', '   ', '1234567890123456789', '💥', 'a\u202Eb']) {
    assert.throws(() => a.dispatch(host, { ...create, name }, now), { code: 'invalid-name' })
  }
  assert.equal(a.rooms.size, 0)
  a.dispatch(host, { ...create, name: '  João  la Mar  ' }, now)
  const code = host.room.code
  assert.match(code, /^[A-Z2-9]{6}$/)
  assert.equal(host.room.players[0].name, 'João la Mar')
  assert.deepEqual(a.browse(now).rooms, [])
  const join = { type: 'join', name: 'Lee', gear: 'Coral', code: code.toLowerCase() }
  a.dispatch(visitor, { ...join, profile: host.joined.profile }, now)
  assert.notEqual(visitor.joined.profile, host.joined.profile)
  assert.throws(() => a.dispatch(visitor, { type: 'start' }, now), { code: 'host-only' })
  for (let n = 1; n <= 4; n++) a.dispatch(peer(), { ...join, name: 'Seat ' + n }, now)
  assert.equal(new Set(host.room.players.map(p => p.gear)).size, 6)
  assert.throws(() => a.dispatch(peer(), join, now), { code: 'room-full' })
  assert.ok(!JSON.stringify(visitor.room).includes(host.joined.token))
  assert.ok(!JSON.stringify(visitor.room).includes(host.joined.profile))
  a.dispatch(host, { type: 'leave' }, now)
  assert.equal(visitor.room.host, visitor.joined.id)
  assert.equal(visitor.room.players.length, 5)
  a.dispatch(visitor, { type: 'start' }, now)
  assert.throws(() => a.dispatch(peer(), join, now), { code: 'room-started' })
  assert.throws(() => a.dispatch(host, { type: 'resume', token: host.joined.token }, now), { code: 'resume-expired' })
})

test('quick match fills compatible open heats, cancels on disconnect and starts after reconnection', t => {
  const a = arena(t)
  const host = peer(), guest = peer(), other = peer(), reconnect = peer()
  a.dispatch(host, quick, now)
  a.dispatch(other, { ...quick, mode: 'style' }, now)
  a.dispatch(guest, quick, now)
  assert.equal(host.room.code, guest.room.code)
  assert.notEqual(host.room.code, other.room.code)
  assert.equal(a.browse(now).online, 3)
  assert.equal(a.browse(now).rooms.length, 2)
  assert.equal(host.room.autoAt, now + 5000)
  a.disconnect(host, now + 100)
  assert.equal(guest.room.host, guest.joined.id)
  assert.equal(guest.room.autoAt, 0)
  a.dispatch(reconnect, { type: 'resume', token: host.joined.token }, now + 1000)
  assert.equal(reconnect.joined.id, host.joined.id)
  assert.notEqual(reconnect.joined.token, host.joined.token)
  assert.equal(guest.room.autoAt, now + 6000)
  a.advance(now + 6000)
  assert.equal(guest.room.phase, 'countdown')
  assert.equal(guest.room.startsAt, now + 9000)
  assert.equal(a.browse(now).rooms.length, 1)
  a.advance(now + 9000)
  assert.equal(guest.room.phase, 'racing')
  a.advance(now + 9300)
  assert.equal(guest.get('frame').riders.length, 2)
})

test('resumption replays only the owning rider and rotates the secret, sync is throttled', t => {
  const a = arena(t)
  const host = peer(), guest = peer(), fresh = peer()
  a.dispatch(host, create, now)
  a.dispatch(guest, { type: 'join', code: host.room.code, gear: 'Mint', name: 'AJ' }, now)
  a.dispatch(host, { type: 'start' }, now)
  const start = host.room.startsAt
  const packet = { type: 'input', round: 1, from: 1, inputs: [{ edge: true }, { edge: true }] }
  a.dispatch(host, packet, start)
  a.dispatch(guest, { ...packet, inputs: [{ steer: -1 }] }, start)
  a.advance(start + inputDelay + 100)
  a.disconnect(host, start + 301)
  a.dispatch(fresh, { type: 'resume', token: host.joined.token }, start + 500)
  assert.equal(fresh.joined.resumed, true)
  assert.deepEqual(fresh.get('history').runs, [[6, { edge: true }]])
  assert.throws(() => a.dispatch(host, { type: 'resume', token: host.joined.token }, start + 500), { code: 'resume-expired' })
  a.dispatch(fresh, { type: 'sync', round: 1 }, start + 501)
  assert.throws(() => a.dispatch(fresh, { type: 'sync', round: 1 }, start + 502), { code: 'rate-limit' })
  a.dispatch(host, { type: 'resume', token: fresh.joined.token }, start + 503)
  assert.equal(fresh.closed, 4001)
  assert.equal(fresh.player, null)
  a.disconnect(host, start + 504)
  a.advance(start + 21_000)
  assert.throws(() => a.dispatch(peer(), { type: 'resume', token: host.joined.token }, start + 21_100), { code: 'resume-expired' })
  assert.ok(guest.get('frame').riders.find(rider => rider.id === host.joined.id).dnf)
})

test('server awards verified landings once, ranks a DNF last and resets the next heat', t => {
  const a = arena(t)
  const first = peer(), second = peer(), quitter = peer()
  for (const who of [first, second, quitter]) a.dispatch(who, quick, now)
  a.dispatch(first, { type: 'start' }, now)
  const start = first.room.startsAt
  a.advance(start)
  for (let tick = 1; tick <= 54; tick += 3) {
    const at = start + Math.ceil(tick * 1000 / 60)
    a.dispatch(first, { type: 'input', from: tick, round: 1, inputs: Array(3).fill({ edge: tick <= 48 }) }, at)
    a.advance(at)
  }
  a.dispatch(quitter, { type: 'leave' }, start + 1000)
  for (let i = 1; i <= 141; i++) a.advance(start + i * 1000)
  const rows = first.get('results').riders
  assert.equal(rows[0].id, first.joined.id)
  assert.ok(rows[0].score > 0)
  assert.deepEqual(rows.map(r => r.place), [1, 2, 0])
  assert.equal(rows[2].dnf, true)
  assert.equal(first.room.phase, 'results')
  a.dispatch(first, { type: 'leaders', mode: 'big', spot: 'cape' }, start + 141000)
  assert.equal(first.get('leaders').entries.length, 1)
  assert.equal(first.get('leaders').entries[0].score, rows[0].score)
  a.dispatch(second, { type: 'rematch' }, start + 141000)
  assert.equal(first.room.phase, 'results')
  a.dispatch(first, { type: 'rematch' }, start + 141000)
  assert.equal(first.room.phase, 'countdown')
  assert.equal(first.room.round, 2)
  assert.equal(first.room.players.length, 2)
  assert.ok(first.room.players.every(player => !player.ready))
  a.dispatch(first, { type: 'input', round: 1, from: 1, inputs: [{ edge: true }] }, first.room.startsAt)
  a.advance(first.room.startsAt + 300)
  assert.equal(first.get('frame').riders[0].state.charge, 0)
})

test('a verified Kitecross finish survives a rider leaving while others are on the water', t => {
  const a = arena(t)
  const leader = peer(), other = peer()
  for (const p of [leader, other]) a.dispatch(p, { ...quick, mode: 'cross', shareReplay: true }, now)
  a.dispatch(leader, { type: 'start' }, now)
  const start = leader.room.startsAt
  const sample = { type: 'input', round: 1, from: 1 }
  a.dispatch(leader, { ...sample, inputs: [{ steer: 0.1 }] }, start)
  a.dispatch(other, { ...sample, inputs: [{ tack: true }] }, start)
  let at = start
  while (!leader.player.ride.done && at < start + 125_000) a.advance(at += 500)
  assert.equal(leader.player.ride.course.passed, 12)
  assert.equal(other.room.phase, 'racing')
  const [entry] = a.boards.leaders('cross', 'cape', 'week', at)
  assert.equal(entry.score, leader.player.ride.snapshot(leader.joined.id).score)
  assert.ok(a.boards.replay(entry.replayId, at))
  a.dispatch(leader, { type: 'leave' }, at)
  while (at < start + 125_000) a.advance(at += 1000)
  assert.equal(other.room.phase, 'results')
  assert.equal(other.get('results').riders[0].id, leader.joined.id)
  assert.equal(other.get('results').riders[1].dnf, true)
  assert.deepEqual(a.boards.leaders('cross', 'cape', 'week', at), [entry])
})

test('solo heats, idling and disconnect grace leave no stale public slots', t => {
  const a = arena(t, { maxRooms: 1 })
  const solo = peer()
  a.dispatch(solo, quick, now)
  assert.throws(() => a.dispatch(peer(), create, now), { code: 'busy' })
  a.dispatch(solo, { type: 'start' }, now)
  for (let i = 1; i <= 126; i++) a.advance(now + i * 1000)
  assert.equal(solo.room.phase, 'results')
  assert.deepEqual(a.boards.leaders('big', 'cape', 'all', now), [])
  a.dispatch(solo, { type: 'rematch' }, now + 127_000)
  assert.equal(solo.room.round, 2)
  a.disconnect(solo, now + 127_200)
  a.advance(now + 148_000)
  assert.equal(a.rooms.size, 0)
  assert.equal(a.slots.size, 0)
  a.dispatch(solo, create, now + 150_000)
  a.advance(now + 1100_000)
  assert.equal(solo.get('left').type, 'left')
  assert.equal(a.rooms.size, 0)
  assert.equal(a.slots.size, 0)
})

test('weekly cups rotate on Mondays UTC and visit all twelve courses', () => {
  const cup = currentCup(now)
  assert.equal(new Date(cup.from).getUTCDay(), 1)
  assert.equal(new Date(cup.from).getUTCHours(), 0)
  assert.deepEqual(currentCup(cup.until - 1), cup)
  assert.equal(cup.spot, 'progreso')
  const courses = new Set()
  for (let i = 0; i < 12; i++) {
    const { mode, spot } = currentCup(cup.from + i * (cup.until - cup.from))
    courses.add(mode + spot)
  }
  assert.equal(courses.size, 12)
})

test('SQLite survives restart, keeps each personal best, orders ties, and isolates weeks and disciplines', t => {
  const dir = mkdtempSync(join(tmpdir(), 'kitefall-boards-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'test.sqlite')
  const result = (name, score) => ({ profile: name, name, gear: 'Mint', score, peak: 9.5, best: 'Back roll' })
  const b = new Boards(file)
  b.save('big', 'cape', [result('Sofia', 3500), result('Ray', 4500), result('Eli', 4500)], now)
  b.save('big', 'cape', [result('Ray', 3200), result('Bad', 0), { ...result('Left', 9999), dnf: true }], now + 100)
  b.save('cross', 'cape', [result('Sofia', 95.5), result('Ray', 87)], now)
  b.save('cross', 'cape', [result('Sofia', 82.8)], now)
  b.close()
  const restarted = new Boards(file)
  const top = restarted.leaders('big', 'cape', 'all', now)
  assert.deepEqual(top.map(t => [t.score, t.place]), [[4500, 1], [4500, 1], [3500, 3]])
  assert.ok(top.every(t => !('profile' in t)))
  assert.deepEqual(restarted.leaders('cross', 'cape', 'week', now).map(t => t.score), [82.8, 87])
  assert.deepEqual(restarted.leaders('big', 'sunset', 'week', now), [])
  const next = currentCup(now).until
  restarted.save('big', 'cape', [result('Ray', 1000)], next)
  assert.deepEqual(restarted.leaders('big', 'cape', 'week', next).map(t => t.score), [1000])
  assert.equal(restarted.leaders('big', 'cape', 'all', next)[0].score, 4500)
  restarted.close()
  const dry = new Boards(file, false)
  dry.save('big', 'cape', [result('Ray', 9999)], next)
  assert.equal(dry.leaders('big', 'cape', 'all', next)[0].score, 4500)
  dry.close()
})

test('opt-in replays reconstruct the verified Progreso score, can be withdrawn and never include private tokens', t => {
  const a = arena(t)
  const owner = peer(), observer = peer()
  a.dispatch(owner, { ...create, spot: 'progreso', shareReplay: true }, now)
  a.dispatch(owner, { type: 'start' }, now)
  const start = owner.room.startsAt
  for (let i = 0; i < 120; i += 6) {
    const at = start + (i + 6) * 1000 / 60
    const inputs = Array.from({ length: 6 }, (_, j) => ({
      steer: 0.013 * Math.sin(i + j), edge: i + j < 50, grab: i + j > 75 && i + j < 109,
    }))
    a.dispatch(owner, { type: 'input', round: 1, from: i + 1, inputs }, at)
    a.advance(at)
  }
  for (let i = 3; i <= 130; i++) a.advance(start + 1000 * i)
  const at = start + 130000
  const query = { type: 'leaders', mode: 'big', spot: 'progreso' }
  a.dispatch(observer, query, at)
  const [winner] = observer.get('leaders').entries
  assert.ok(winner.score > 0)
  assert.match(winner.replayId, /^[A-Za-z0-9_-]{24}$/)
  const request = { type: 'replay', replayId: winner.replayId }
  a.dispatch(observer, request, at)
  const film = observer.get('replay')
  assert.equal(film.tick, owner.player.ride.tick)
  assert.equal(film.score, winner.score)
  assert.ok(!JSON.stringify(film).includes(owner.joined.profile))
  assert.ok(!JSON.stringify(film).includes(owner.joined.token))
  const run = replay({ mode: film.mode, spot: film.spot }, film.runs)
  assert.equal(run.session.score, winner.score)
  assert.deepEqual(run.sim.state, owner.player.ride.sim.state)
  assert.throws(() => a.dispatch(observer, request, at + 50), { code: 'rate-limit' })
  a.dispatch(owner, { type: 'unshare', profile: owner.joined.profile }, at + 100)
  assert.equal(owner.get('unshared').type, 'unshared')
  assert.equal(owner.player.shareReplay, false)
  for (const period of ['week', 'all']) {
    a.dispatch(observer, { ...query, period }, at + 200)
    const [entry] = observer.get('leaders').entries
    assert.equal(entry.score, winner.score)
    assert.ok(!('replayId' in entry))
  }
  assert.throws(() => a.dispatch(observer, request, at + 1600), { code: 'replay-unavailable' })
})

test('replay retention is limited to personal bests on visible boards and respects each new attempt’s consent', t => {
  const db = new Boards(':memory:')
  t.after(() => db.close())
  const ride = new Ride('style', 'sunset')
  ride.enqueue(1, [{ spin: -1, steer: -0.55, edge: true }], 1)
  ride.advance()
  const result = (id, score, shareReplay) => ({
    profile: 'profile-' + id, name: 'Sam-' + id, gear: 'Glacier', score, peak: 0.55,
    best: 'Raley', shareReplay, log: ride.log,
  })
  db.save('style', 'sunset', [result(1, 500, true)], now)
  const [once] = db.leaders('style', 'sunset', 'week', now)
  assert.ok(db.replay(once.replayId, now))
  db.save('style', 'sunset', [result(1, 600, false)], now + 1)
  assert.equal(db.replay(once.replayId, now + 1), null)
  assert.ok(!db.leaders('style', 'sunset', 'all', now + 1)[0].replayId)
  db.save('style', 'sunset', [result(1, 700, true)], now + 2)
  const [old] = db.leaders('style', 'sunset', 'all', now + 2)
  db.save('style', 'sunset', Array.from({ length: 22 }, (_, i) => result(2 + i, 800 + i, true)), now + 3)
  const entries = db.leaders('style', 'sunset', 'week', now + 3)
  assert.equal(entries.length, 20)
  assert.ok(entries.every(entry => entry.replayId))
  assert.equal(db.replay(old.replayId, now + 3), null)
  assert.equal(db.db.prepare('SELECT COUNT(*) AS count FROM replays').get().count, 40)
  const first = entries[0]
  db.db.prepare('UPDATE replays SET engine=? WHERE replayId=?').run('previous-ruleset', first.replayId)
  assert.equal(db.replay(first.replayId, now + 3), null)
  assert.equal(db.leaders('style', 'sunset', 'all', now + 3)[0].replayId, undefined)
})

function crownRoom(a, size, mode = 'big') {
  const players = Array.from({ length: size }, () => peer())
  a.dispatch(players[0], { ...create, spot: 'progreso', mode, series: true, shareReplay: true }, now)
  const code = players[0].room.code
  for (const [i, p] of players.slice(1).entries()) {
    a.dispatch(p, { type: 'join', name: 'Guest ' + (i + 1), gear: 'Mint', code }, now)
  }
  return players
}

// Exercise the real input clock, even for scoreless heats. Load the board
// for the requested number of ticks or carve for that long in a race.
function crownHeat(a, players, durations) {
  const { mode, round, startsAt } = players[0].room
  assert.equal(players[0].room.phase, 'countdown')
  a.advance(startsAt)
  for (let tick = 1; tick <= 60; tick += 6) {
    const at = startsAt + (tick + 5) * 1000 / 60
    for (const [i, p] of players.entries()) {
      // The first unhook takes a fraction of a second. Give every
      // freestyle rider the same settled run-in before measuring pop.
      const start = mode === 'style' ? 20 : 0
      const inputs = Array.from({ length: 6 }, (_, j) => {
        const age = tick + j - start
        if (age < 1 || age > durations[i]) return {}
        return mode === 'cross' ? { steer: 0.7 } : { edge: true }
      })
      a.dispatch(p, { type: 'input', from: tick, round, inputs }, at)
    }
    a.advance(at)
  }
  let end = startsAt + 1000
  while (players[0].room.phase === 'racing' && end < startsAt + 145000) a.advance(end += 1000)
  assert.equal(players[0].room.phase, 'results')
  return end
}

function vote(a, players, at) {
  for (const p of players) a.dispatch(p, { type: 'rematch' }, at)
}

test('Triple Crown accepts only a private creation flag, rotates from any first event and is never advertised', t => {
  const a = arena(t)
  for (const series of [1, 'true', null, [], { stage: 3 }]) {
    assert.throws(() => a.dispatch(peer(), { ...create, series }, now), { code: 'invalid-series' })
  }
  assert.throws(() => a.dispatch(peer(), { ...quick, series: true }, now), { code: 'invalid-series' })
  assert.equal(a.rooms.size, 0)
  assert.equal(a.slots.size, 0)
  for (const mode of heatModes) {
    const [host, guest] = crownRoom(a, 2, mode)
    const offset = heatModes.indexOf(mode)
    const events = [...heatModes.slice(offset), ...heatModes.slice(0, offset)]
    assert.equal(host.room.public, false)
    assert.equal(host.room.autoAt, 0)
    assert.deepEqual(host.room.series, {
      stage: 1, events, totals: { [host.joined.id]: 0, [guest.joined.id]: 0 },
    })
    assert.throws(() => a.dispatch(peer(), {
      type: 'join', code: host.room.code, name: 'New', gear: 'Coral', series: true,
    }, now), { code: 'invalid-series' })
    a.dispatch(host, { type: 'leave' }, now)
    assert.equal(guest.room.host, guest.joined.id)
    assert.deepEqual(guest.room.series.totals, { [guest.joined.id]: 0 })
    a.dispatch(guest, { type: 'start' }, now)
    assert.equal(guest.room.mode, mode)
  }
  assert.deepEqual(a.browse(now).rooms, [])
  for (const options of [quick, create, { ...create, series: false }]) {
    const ordinary = peer()
    a.dispatch(ordinary, options, now)
    assert.equal('series' in ordinary.room, false)
    a.dispatch(ordinary, { type: 'start' }, now)
    assert.equal('series' in ordinary.room, false)
  }
})

test('the server records a short edge during the opening unhook as a cancelled launch', () => {
  const ride = new Ride('style','progreso')
  for (let tick = 1; tick <= 180; tick++) {
    ride.enqueue(tick, [tick <= 13 ? { edge:true } : {}], tick)
    ride.advance()
    assert.equal(ride.sim.state.phase,'ride')
  }
  assert.equal(ride.sim.state.hookBlend,1)
  assert.equal(ride.session.landed,0)
  assert.equal(ride.session.score,0)
  const later = replay(ride.choice,[[20,{}],[13,{edge:true}],[147,{}]])
  assert.equal(later.session.landed,1)
  assert.ok(later.session.score > 0)
})

test('six riders complete a full Triple Crown, tie on points, publish three verified results and restart safely', t => {
  const a = arena(t)
  const players = crownRoom(a, 6)
  const [host] = players
  const ids = players.map(p => p.joined.id)
  const original = host.room
  const totals = values => Object.fromEntries(ids.map((id, i) => [id, values[i]]))
  const rounds = [
    { mode: 'big', inputs: [43, 37, 31, 25, 19, 13], totals: [10, 7, 5, 3, 2, 1], ranked: 6 },
    { mode: 'style', inputs: [25, 28, 22, 19, 13, 0], totals: [17, 17, 10, 6, 4, 1], ranked: 5 },
    { mode: 'cross', inputs: [49, 49, 25, 16, 7, 0], totals: [27, 27, 15, 9, 6, 1], ranked: 5 },
  ]
  a.dispatch(host, { type: 'start' }, now)
  for (const [i, expected] of rounds.entries()) {
    assert.equal(host.room.round, i + 1)
    assert.equal(host.room.series.stage, i + 1)
    assert.equal(host.room.spot, original.spot)
    assert.equal(host.room.code, original.code)
    assert.equal(host.room.mode, expected.mode)
    assert.equal(host.player.ride.choice.mode, expected.mode)
    assert.equal(host.player.ride.tick, 0)
    assert.equal('champions' in host.room.series, false)
    const end = crownHeat(a, players, expected.inputs)
    const result = host.get('results')
    assert.equal(result.round, i + 1)
    assert.deepEqual(host.room.series.totals, totals(expected.totals))
    assert.ok(players.every(p => p.get('room').room.series.stage === i + 1))
    for (const p of players) assert.deepEqual(p.room.series, host.room.series)
    assert.equal(JSON.stringify(host.room.series).includes(host.joined.profile), false)
    if (i === 2) {
      assert.deepEqual(result.riders.map(r => r.place), [1, 1, 3, 4, 5, 0])
      assert.equal(result.riders.at(-1).dnf, true)
      assert.deepEqual(host.room.series.champions, ids.slice(0, 2))
    } else assert.equal('champions' in host.room.series, false)
    for (const period of ['week', 'all']) {
      const leaders = a.boards.leaders(expected.mode, original.spot, period, end)
      assert.equal(leaders.length, expected.ranked)
      const owner = leaders.find(r => r.name === create.name)
      const recording = a.boards.replay(owner.replayId, end)
      const run = replay(recording, recording.runs)
      assert.equal(recording.mode, expected.mode)
      assert.equal(recording.spot, original.spot)
      assert.equal(recording.score, owner.score)
      assert.equal(Math.round(run.session.score * 100) / 100, owner.score)
    }
    assert.throws(() => a.dispatch(peer(), {
      type: 'join', code: original.code, gear: 'Mint', name: 'Late',
    }, end), { code: 'room-started' })
    vote(a, players.slice(0, 5), end)
    // Repeated votes cannot contribute another result or override a total.
    a.dispatch(host, { type: 'rematch', totals: { [ids[0]]: 999 } }, end)
    assert.equal(host.room.phase, 'results')
    assert.deepEqual(host.room.series.totals, totals(expected.totals))
    vote(a, players.slice(5), end)
    assert.equal(host.room.phase, 'countdown')
    assert.ok(host.room.players.every(p => !p.ready))
  }
  assert.equal(host.room.round, 4)
  assert.equal(host.room.mode, original.mode)
  assert.equal(host.room.series.stage, 1)
  assert.equal('champions' in host.room.series, false)
  assert.deepEqual(host.room.series, original.series)
  a.dispatch(host, { type: 'input', round: 1, from: 1, inputs: [{ edge: true }] }, host.room.startsAt)
  a.advance(host.room.startsAt + 300)
  assert.equal(host.player.ride.engaged, false)
})

test('a solo series can start with Kitecross, produce no champion, then crown its sole scoring rider', t => {
  const a = arena(t)
  const players = crownRoom(a, 1, 'cross')
  const [solo] = players
  a.dispatch(solo, { type: 'start' }, now)
  for (const [index, mode] of ['cross', 'big', 'style', 'cross', 'big', 'style'].entries()) {
    assert.equal(solo.room.round, index + 1)
    assert.equal(solo.room.mode, mode)
    const end = crownHeat(a, players, [index < 3 ? 0 : 24])
    if (index === 2) {
      assert.deepEqual(solo.room.series.totals, { [solo.joined.id]: 0 })
      assert.deepEqual(solo.room.series.champions, [])
    }
    if (index < 5) vote(a, players, end)
  }
  assert.equal(solo.room.series.totals[solo.joined.id], 30)
  assert.deepEqual(solo.room.series.champions, [solo.joined.id])
})

test('between events the series holds a disconnected seat, preserves its points and drops an expired vote', t => {
  const a = arena(t)
  const [host, guest] = crownRoom(a, 2, 'style')
  a.dispatch(host, { type: 'start' }, now)
  const first = crownHeat(a, [host, guest], [25, 15])
  const { id, token } = host.joined
  const score = host.room.series
  a.disconnect(host, first + 10)
  assert.equal(guest.room.host, guest.joined.id)
  vote(a, [guest], first + 20)
  a.advance(first + 15000)
  assert.equal(guest.room.phase, 'results')
  const returned = peer()
  a.dispatch(returned, { type: 'resume', token }, first + 16000)
  assert.equal(returned.joined.id, id)
  assert.deepEqual(returned.room.series, score)
  assert.equal(returned.get('results').round, 1)
  assert.throws(() => a.dispatch(peer(), { type: 'resume', token }, first + 16001), { code: 'resume-expired' })
  vote(a, [returned], first + 17000)
  assert.equal(guest.room.round, 2)
  assert.deepEqual(guest.room.series.totals, score.totals)
  assert.equal(guest.room.host, guest.joined.id)
  const second = crownHeat(a, [returned, guest], [49, 13])
  a.disconnect(returned, second + 10)
  vote(a, [guest], second + 20)
  a.advance(second + 20009)
  assert.equal(guest.room.phase, 'results')
  a.advance(second + 20010)
  assert.equal(guest.room.phase, 'countdown')
  assert.equal(guest.room.series.stage, 3)
  assert.deepEqual(guest.room.series.totals, { [guest.joined.id]: 14 })
  assert.throws(() => a.dispatch(peer(), { type: 'resume', token: returned.joined.token }, second + 20011), { code: 'resume-expired' })
})

test('withdrawing during the final discipline forfeits a points lead without blocking the remaining riders', t => {
  const a = arena(t)
  const players = crownRoom(a, 2)
  const [host, guest] = players
  a.dispatch(host, { type: 'start' }, now)
  for (let i = 0; i < 2; i++) vote(a, players, crownHeat(a, players, [30, 0]))
  assert.equal(host.room.series.totals[host.joined.id], 20)
  a.dispatch(host, { type: 'leave' }, host.room.startsAt - 1000)
  assert.equal(guest.room.host, guest.joined.id)
  const end = crownHeat(a, [guest], [40])
  assert.equal(guest.get('results').riders.find(row => row.id === host.joined.id).dnf, true)
  assert.deepEqual(guest.room.series.champions, [guest.joined.id])
  assert.equal(guest.room.series.totals[guest.joined.id], 10)
  vote(a, [guest], end)
  assert.equal(guest.room.round, 4)
  assert.deepEqual(guest.room.series.totals, { [guest.joined.id]: 0 })
})

test('a verified final race finish can win the championship even after leaving the water', t => {
  const a = arena(t)
  const players = crownRoom(a, 2)
  const [leader, other] = players
  a.dispatch(leader, { type: 'start' }, now)
  for (let i = 0; i < 2; i++) vote(a, players, crownHeat(a, players, [30, 0]))
  const start = leader.room.startsAt
  const sample = { type: 'input', round: 3, from: 1 }
  a.dispatch(leader, { ...sample, inputs: [{ steer: 0.1 }] }, start)
  a.dispatch(other, { ...sample, inputs: [{ tack: true }] }, start)
  let at = start
  while (!leader.player.ride.done && at < start + 125_000) a.advance(at += 500)
  assert.equal(leader.player.ride.course.passed, 12)
  assert.equal(other.room.phase, 'racing')
  a.dispatch(leader, { type: 'leave' }, at)
  while (at < start + 125_000) a.advance(at += 1000)
  assert.equal(other.room.phase, 'results')
  assert.deepEqual(other.room.series.totals, { [leader.joined.id]: 30, [other.joined.id]: 0 })
  assert.deepEqual(other.room.series.champions, [leader.joined.id])
  const leaders = a.boards.leaders('cross', 'progreso', 'week', at)
  assert.equal(leaders.length, 1)
  assert.equal(leaders[0].name, create.name)
})

test('a replacement host can start a series while the previous host reconnects, without reviving expired seats', t => {
  const a = arena(t)
  const [host, guest, lost] = crownRoom(a, 3, 'cross')
  a.disconnect(lost, now)
  a.disconnect(host, now + 19000)
  assert.equal(guest.room.host, guest.joined.id)
  a.dispatch(guest, { type: 'start' }, now + 20001)
  assert.deepEqual(guest.room.players.map(p => [p.id, p.connected]), [
    [host.joined.id, false], [guest.joined.id, true],
  ])
  const start = guest.room.startsAt
  a.advance(start + 700)
  const fresh = peer()
  a.dispatch(fresh, { type: 'resume', token: host.joined.token }, start + 710)
  assert.equal(fresh.room.host, guest.joined.id)
  assert.equal(fresh.room.phase, 'racing')
  assert.equal(fresh.room.series.stage, 1)
  assert.deepEqual(fresh.get('history'), { type: 'history', round: 1, tick: 30, runs: [[30, {}]] })
  assert.throws(() => a.dispatch(peer(), { type: 'resume', token: lost.joined.token }, start + 710), { code: 'resume-expired' })
  a.dispatch(fresh, { type: 'input', round: 1, from: 31, inputs: [{ steer: 0.1 }] }, start + 720)
  for (let s = 1; s < 125; s++) a.advance(start + s * 1000)
  assert.equal(fresh.room.phase, 'results')
  assert.deepEqual(fresh.room.series.totals, { [host.joined.id]: 10, [guest.joined.id]: 0 })
})
