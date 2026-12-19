import { randomBytes, randomInt } from 'node:crypto'
import { fps, gearKeys, positionOrder, protocolVersion, spotKeys } from './game.bundle.mjs'
import { ClientError, heatModes, inputDelay, isObject, Ride } from './play.mjs'
import { currentCup, rank } from './boards.mjs'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const tokenFormat = /^[A-Za-z0-9_-]{32}$/
const capacity = 6
const countdown = 3000
const waitForOthers = 5000
const grace = 20_000
const crownPoints = [0, 10, 7, 5, 3, 2, 1]
const token = () => randomBytes(24).toString('base64url')

function fault(code, message) {
  throw new ClientError(code, message)
}

function checkCourse({ mode, spot }) {
  if (!heatModes.includes(mode) || !spotKeys.includes(spot)) {
    fault('invalid-heat', 'Choose a valid discipline and spot.')
  }
}

function riderName(value) {
  if (typeof value === 'string' && value.length <= 80) {
    const name = value.normalize('NFKC').trim().replace(/ +/g, ' ')
    if ([...name].length <= 18 && /^[\p{L}\p{M}\p{N} ._-]+$/u.test(name) && /[\p{L}\p{N}]/u.test(name)) return name
  }
  fault('invalid-name', 'Use 1–18 letters, numbers, spaces, dots, dashes or underscores.')
}

function broadcast(room, message) {
  for (const rider of room.players) rider.peer?.send(message)
}

function info(room, now) {
  const { code, mode, spot, host, phase, round, startsAt, autoAt } = room
  const players = room.players.map(({ id, name, gear, peer, ready }) => ({
    id, name, gear, connected: Boolean(peer), ready,
  }))
  const view = { code, public: room.public, mode, spot, host, phase, round, startsAt, autoAt, players }
  if (room.series) view.series = room.series.snapshot(players)
  return { type: 'room', now, room: view }
}

function frame(room, now) {
  return {
    type: 'frame', now, round: room.round, tick: room.tick,
    riders: room.players.map(player => player.ride.snapshot(player.id)),
  }
}

function history(player) {
  const { log } = player.ride
  return { type: 'history', round: player.room.round, tick: log.count, runs: log.runs() }
}

function occupied(room) {
  return room.players.reduce((n, player) => n + Number(Boolean(player.peer)), 0)
}

// Tournament points belong to a seat, independent of the rider's nickname,
// connection, profile, per-heat physics and global leaderboard eligibility.
class TripleCrown {
  stage = 1
  totals = new Map()

  constructor(first) {
    const offset = heatModes.indexOf(first)
    this.events = [...heatModes.slice(offset), ...heatModes.slice(0, offset)]
  }

  begin(round) {
    // Keep the wire round monotonic across consecutive tournaments so late
    // controls from an earlier series cannot affect the new competition.
    this.stage = (round - 1) % this.events.length + 1
    if (this.stage === 1) {
      this.totals.clear()
      this.champions = undefined
    }
    return this.events[this.stage - 1]
  }

  award(riders, players) {
    for (const { id, place, score, dnf } of riders) {
      if (dnf || !place || !(score > 0)) continue
      this.totals.set(id, (this.totals.get(id) ?? 0) + crownPoints[place])
    }
    if (this.stage !== this.events.length) return
    // Leaving after a verified finish preserves the rider's result. Anyone
    // withdrawing before the final finish forfeits the championship.
    const eligible = players.filter(p => !p.withdrawn)
    const best = Math.max(0, ...eligible.map(p => this.totals.get(p.id) ?? 0))
    this.champions = best ? eligible.filter(p => this.totals.get(p.id) === best).map(p => p.id) : []
  }

  snapshot(players) {
    const totals = Object.fromEntries(players.map(p => [p.id, this.totals.get(p.id) ?? 0]))
    const series = { stage: this.stage, events: this.events.slice(), totals }
    if (this.champions) series.champions = this.champions.slice()
    return series
  }
}

export class Arena {
  rooms = new Map()
  slots = new Map()

  constructor(boards, { maxRooms = 96, report = console.error } = {}) {
    this.boards = boards
    this.maxRooms = maxRooms
    this.report = report
  }

  hello(now) {
    return { type: 'hello', version: protocolVersion, now, maxPlayers: capacity, cup: currentCup(now) }
  }

  browse(now) {
    let online = 0
    const rooms = []
    for (const room of this.rooms.values()) {
      const count = occupied(room)
      online += count
      if (!count || !room.public || room.phase !== 'lobby' || room.players.length >= capacity) continue
      const { code, mode, spot, autoAt } = room
      rooms.push({ code, mode, spot, count, autoAt })
    }
    return { type: 'browse', now, online, rooms, cup: currentCup(now) }
  }

  dispatch(peer, message, now) {
    if (!isObject(message)) fault('bad-message', 'Expected a JSON object.')
    const { type, mode, spot, period = 'week' } = message
    const player = peer.player
    if (type === 'ping') {
      if (!Number.isFinite(message.at)) fault('bad-message', 'Invalid timestamp.')
      return peer.send({ type: 'pong', at: message.at, now })
    }
    if (type === 'browse') return peer.send(this.browse(now))
    if (type === 'leaders') {
      checkCourse(message)
      if (period !== 'week' && period !== 'all') fault('invalid-period', 'Choose weekly or all-time rankings.')
      const entries = this.boards.leaders(mode, spot, period, now)
      return peer.send({ type, mode, spot, period, entries, cup: currentCup(now) })
    }
    if (type === 'replay') {
      if (now < (peer.replayAfter ?? 0)) fault('rate-limit', 'Wait a moment before loading another replay.')
      peer.replayAfter = now + 1500
      const id = message.replayId
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{24}$/.test(id)) {
        fault('replay-unavailable', 'This replay is no longer available.')
      }
      const replay = this.boards.replay(id, now)
      if (!replay) fault('replay-unavailable', 'This replay is no longer available.')
      return peer.send(replay)
    }
    if (type === 'unshare') {
      const { profile } = message
      if (typeof profile !== 'string' || !tokenFormat.test(profile)) fault('invalid-profile', 'Invalid rider profile.')
      this.boards.unshare(profile)
      for (const seat of this.slots.values()) if (seat.profile === profile) seat.shareReplay = false
      return peer.send({ type: 'unshared' })
    }
    if (type === 'leave') {
      this.disconnect(peer, now, true)
      return peer.send({ type: 'left' })
    }
    if (type === 'create' || type === 'quick' || type === 'join' || type === 'resume') {
      if (player) fault('already-joined', 'Leave your current heat first.')
      if (type === 'resume') return this.resume(peer, message.token, now)
      return this.join(peer, message, now)
    }
    if (!player) fault('no-room', 'Join a heat first.')
    const room = player.room
    switch (type) {
      case 'start': {
        if (room.host !== player.id) fault('host-only', 'Only the host can start this heat.')
        if (room.phase !== 'lobby') fault('room-started', 'This heat has already started.')
        this.start(room, now)
        break
      }
      case 'rematch': {
        if (room.phase !== 'results') fault('not-finished', 'Wait for this heat to finish.')
        player.ready = true
        this.changed(room, now)
        break
      }
      case 'sync': {
        if (!player.ride || message.round !== room.round) return
        if (now < player.syncAfter) fault('rate-limit', 'Wait a moment before syncing again.')
        player.syncAfter = now + 2000
        peer.send(history(player))
        peer.send(frame(room, now))
        break
      }
      case 'input': {
        if ((room.phase !== 'countdown' && room.phase !== 'racing') || message.round !== room.round) return
        const wallTick = Math.floor((now - room.startsAt) * fps / 1000)
        player.ride.enqueue(message.from, message.inputs, wallTick)
        break
      }
      default: fault('unknown-command', 'Unknown heat command.')
    }
  }

  findRoom(message, now) {
    if (message.series !== undefined && (message.type !== 'create' || typeof message.series !== 'boolean')) {
      fault('invalid-series', 'Choose Triple Crown when creating a private heat.')
    }
    if (message.type === 'join') {
      const code = typeof message.code === 'string' ? message.code.trim().toUpperCase() : ''
      const room = this.rooms.get(code)
      if (!room) fault('not-found', 'No heat with this code. Check the invite.')
      if (room.phase !== 'lobby') fault('room-started', 'This heat has already started.')
      if (room.players.length >= capacity) fault('room-full', 'This heat is full.')
      return room
    }
    checkCourse(message)
    const { mode, spot } = message
    const quick = message.type === 'quick'
    if (quick) {
      for (const room of this.rooms.values()) {
        if (room.public && room.mode === mode && room.spot === spot && room.phase === 'lobby'
          && room.players.length < capacity && occupied(room)) return room
      }
    }
    if (this.rooms.size >= this.maxRooms) fault('busy', 'All heats are full. Try again shortly.')
    let code
    do {
      code = ''
      for (let i = 0; i < 6; i++) code += alphabet[randomInt(alphabet.length)]
    } while (this.rooms.has(code))
    const room = {
      code, mode, spot, public: quick, host: '', phase: 'lobby', round: 0, tick: 0,
      autoAt: 0, startsAt: 0, players: [], expires: now + 15 * 60_000,
    }
    if (message.series) room.series = new TripleCrown(mode)
    this.rooms.set(code, room)
    return room
  }

  join(peer, message, now) {
    const name = riderName(message.name)
    if (!gearKeys.includes(message.gear)) fault('invalid-gear', 'Choose an available kit color.')
    if (message.profile !== undefined && (typeof message.profile !== 'string' || !tokenFormat.test(message.profile))) {
      fault('invalid-profile', 'The saved rider profile is invalid.')
    }
    if (message.shareReplay !== undefined && typeof message.shareReplay !== 'boolean') {
      fault('invalid-share', 'Replay sharing must be on or off.')
    }
    const room = this.findRoom(message, now)
    let profile = message.profile ?? token()
    if (room.players.some(p => p.profile === profile)) profile = token()
    const available = gearKeys.filter(key => !room.players.some(p => p.gear === key))
    const gear = available.includes(message.gear) ? message.gear : available[0] ?? message.gear
    const player = {
      name, gear, profile, room, shareReplay: message.shareReplay === true, token: token(), id: randomBytes(8).toString('base64url'),
      ready: false, expires: 0, syncAfter: 0, peer, ride: null,
    }
    peer.player = player
    this.slots.set(player.token, player)
    room.players.push(player)
    peer.send({ type: 'joined', id: player.id, token: player.token, profile, resumed: false })
    this.changed(room, now)
  }

  resume(peer, secret, now) {
    const player = this.slots.get(secret)
    if (!player || (player.expires && player.expires <= now)) fault('resume-expired', 'That heat is no longer available.')
    // A transport may be half-open when a phone switches networks. Move the
    // seat atomically, sever the old socket, and rotate the resume token.
    if (player.peer) {
      player.peer.player = null
      player.peer.close(4001, 'Connection replaced')
    }
    this.slots.delete(secret)
    player.token = token()
    this.slots.set(player.token, player)
    peer.player = player
    player.peer = peer
    player.expires = 0
    const room = player.room
    peer.send({ type: 'joined', id: player.id, token: player.token, profile: player.profile, resumed: true })
    this.changed(room, now)
    if (player.ride) {
      peer.send(history(player))
      peer.send(frame(room, now))
    }
    if (room.results) peer.send(room.results)
  }

  disconnect(peer, now, leave = false) {
    const player = peer.player
    if (!player) return
    const room = player.room
    player.peer = peer.player = null
    if (leave) this.retire(player)
    else player.expires = now + grace
    this.changed(room, now)
  }

  retire(player) {
    this.slots.delete(player.token)
    player.expires = 0
    if (player.room.phase === 'lobby') {
      const list = player.room.players
      list.splice(list.indexOf(player), 1)
    } else if (player.ride && !player.ride.done) {
      player.withdrawn = true
      player.ride.retire()
    }
  }

  changed(room, now) {
    if (!room.players.some(player => player.peer || player.expires)) {
      this.rooms.delete(room.code)
      return
    }
    const connected = room.players.filter(player => player.peer)
    if (!connected.some(player => player.id === room.host)) room.host = connected[0]?.id ?? ''
    if (room.phase === 'lobby') {
      room.autoAt = room.public && connected.length > 1 ? room.autoAt || now + waitForOthers : 0
    }
    // Give a teammate their usual reconnect window between tournament heats.
    // An explicit leave clears expires and immediately releases the vote.
    if (room.phase === 'results' && connected.length && connected.every(p => p.ready)
      && (!room.series || !room.players.some(p => p.expires))) {
      return this.start(room, now)
    }
    broadcast(room, info(room, now))
  }

  start(room, now) {
    room.players = room.players.filter(player => {
      // The replacement host can start a tournament during another rider's
      // reconnect window. Keep simulating that seat until its grace expires.
      if (player.peer || (room.series && player.expires > now)) return true
      this.slots.delete(player.token)
      return false
    })
    room.phase = 'countdown'
    room.autoAt = 0
    room.startsAt = now + countdown
    room.round++
    if (room.series) room.mode = room.series.begin(room.round)
    room.tick = 0
    room.results = null
    for (const player of room.players) {
      player.ready = false
      player.syncAfter = 0
      player.ride = new Ride(room.mode, room.spot)
    }
    broadcast(room, info(room, now))
  }

  record(room, finishers, now) {
    // A rider may cross the last gate and leave while the rest of the field
    // is still racing. Commit once at the verified finish, including its week.
    const entries = []
    for (const p of finishers) {
      if (!p.ride.engaged || p.ride.dnf || !p.peer) continue
      entries.push({
        ...p.ride.snapshot(p.id), profile: p.profile, name: p.name, gear: p.gear,
        shareReplay: p.shareReplay, log: p.ride.log,
      })
    }
    try {
      this.boards.save(room.mode, room.spot, entries, now)
    } catch (err) {
      this.report('Could not save standings', err)
      for (const p of finishers) {
        p.peer?.send({ type: 'error', code: 'storage', message: 'Your result could not be saved to the rankings.' })
      }
    }
  }

  finish(room, now) {
    room.phase = 'results'
    room.expires = now + 10 * 60_000
    const riders = frame(room, now).riders
    riders.sort(positionOrder(room.mode === 'cross'))
    room.results = { type: 'results', round: room.round, now, riders: rank(riders) }
    room.series?.award(room.results.riders, room.players)
    // The room snapshot must precede results on every peer, including resume.
    broadcast(room, info(room, now))
    broadcast(room, room.results)
  }

  advance(now) {
    for (const room of this.rooms.values()) {
      if (now >= room.expires && (room.phase === 'lobby' || room.phase === 'results')) {
        for (const player of room.players) {
          this.slots.delete(player.token)
          if (!player.peer) continue
          player.peer.player = null
          player.peer.send({ type: 'left' })
        }
        this.rooms.delete(room.code)
        continue
      }
      const expired = room.players.filter(p => p.expires && now >= p.expires)
      if (expired.length) {
        for (const player of expired) this.retire(player)
        this.changed(room, now)
        if (!this.rooms.has(room.code)) continue
      }
      if (room.phase === 'lobby' && room.autoAt && now >= room.autoAt) this.start(room, now)
      if (room.phase === 'countdown' && now >= room.startsAt) {
        room.phase = 'racing'
        broadcast(room, info(room, now))
      }
      if (room.phase !== 'racing') continue
      const target = Math.floor((now - room.startsAt - inputDelay) * fps / 1000)
      if (target <= room.tick) continue
      const last = room.tick
      // Bound catch-up work per event loop turn if the machine was suspended.
      const stop = Math.min(target, last + 120)
      let finishers
      while (room.tick < stop) {
        room.tick++
        let live = false
        for (const player of room.players) {
          if (player.ride.done) continue
          player.ride.advance()
          if (player.ride.done) {
            // An unattended rider can drift through all gates with penalties.
            if (room.series && room.mode === 'cross' && !player.ride.engaged) player.ride.retire()
            finishers ??= []
            finishers.push(player)
          } else live = true
        }
        if (!live) break
      }
      if (finishers) this.record(room, finishers, now)
      if (room.players.every(p => p.ride.done)) this.finish(room, now)
      else if (Math.floor(last / 4) !== Math.floor(room.tick / 4)) broadcast(room, frame(room, now))
    }
  }
}
