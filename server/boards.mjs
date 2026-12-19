import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { spotKeys } from './game.bundle.mjs'
import { heatModes, InputLog } from './play.mjs'

// Never present controls recorded against a different ruleset as a replay.
const engine = createHash('sha256').update(readFileSync(new URL('game.bundle.mjs', import.meta.url))).digest('hex')
const ownerOf = profile => createHash('sha256').update(profile).digest('hex')

const week = 7 * 86400 * 1000
const firstMonday = Date.UTC(2026, 11, 14)
const cupSpots = ['progreso', ...spotKeys.filter(spot => spot !== 'progreso')]

/** A different discipline and spot each Monday at midnight UTC. */
export function currentCup(now) {
  const index = Math.floor((now - firstMonday) / week)
  const from = firstMonday + index * week
  const length = cupSpots.length * heatModes.length
  const round = ((index % length) + length) % length
  const event = round % heatModes.length
  return {
    mode: heatModes[event],
    spot: cupSpots[(event + Math.floor(round / heatModes.length)) % cupSpots.length],
    from, until: from + week,
  }
}

export function rank(rows) {
  let place = 0
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    if (!i || row.score !== rows[i - 1].score) place = i + 1
    row.place = row.dnf ? 0 : place
  }
  return rows
}

export class Boards {
  constructor(filename, record = true) {
    this.record = record
    this.db = new DatabaseSync(filename)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 1500;
      PRAGMA trusted_schema = OFF;
      PRAGMA foreign_keys = ON;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS scores (
        period INTEGER NOT NULL,
        mode TEXT NOT NULL,
        spot TEXT NOT NULL,
        profile TEXT NOT NULL,
        name TEXT NOT NULL,
        gear TEXT NOT NULL,
        score REAL NOT NULL CHECK (score > 0),
        merit INTEGER NOT NULL,
        peak REAL NOT NULL,
        best TEXT NOT NULL,
        date INTEGER NOT NULL,
        PRIMARY KEY(period, mode, spot, profile)
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS leaders ON scores(period, mode, spot, merit DESC, date);
      CREATE TABLE IF NOT EXISTS replays (
        period INTEGER NOT NULL,
        mode TEXT NOT NULL,
        spot TEXT NOT NULL,
        profile TEXT NOT NULL,
        replayId TEXT NOT NULL,
        engine TEXT NOT NULL,
        controls BLOB NOT NULL CHECK (length(controls) <= 184320),
        PRIMARY KEY(period, mode, spot, profile),
        FOREIGN KEY(period, mode, spot, profile) REFERENCES scores ON DELETE CASCADE
      ) STRICT, WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS replay_lookup ON replays(replayId);
    `)
    if (record) this.db.prepare('DELETE FROM replays WHERE engine != ?').run(engine)
    this.upsert = this.db.prepare(`
      INSERT INTO scores(period, mode, spot, profile, name, gear, score, merit, peak, best, date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(period, mode, spot, profile) DO UPDATE SET
        name=excluded.name, gear=excluded.gear, score=excluded.score, merit=excluded.merit,
        peak=excluded.peak, best=excluded.best, date=excluded.date
      WHERE excluded.merit > scores.merit
    `)
    this.read = this.db.prepare(`
      SELECT name, gear, score, peak, best, date, r.replayId FROM scores AS s
      LEFT JOIN replays AS r ON s.period=r.period AND s.mode=r.mode AND s.spot=r.spot
        AND s.profile=r.profile AND r.engine=?
      WHERE s.period = ? AND s.mode = ? AND s.spot = ?
      ORDER BY merit DESC, date, s.profile LIMIT 20
    `)
    this.trim = this.db.prepare(`
      DELETE FROM scores WHERE period = ? AND mode = ? AND spot = ? AND profile IN (
        SELECT profile FROM scores WHERE period = ? AND mode = ? AND spot = ?
        ORDER BY merit DESC, date, profile LIMIT -1 OFFSET 500
      )
    `)
    this.expire = this.db.prepare('DELETE FROM scores WHERE period > 0 AND period < ?')
    this.forget = this.db.prepare('DELETE FROM replays WHERE profile = ?')
    this.clearRun = this.db.prepare('DELETE FROM replays WHERE period = ? AND mode = ? AND spot = ? AND profile = ?')
    this.addRun = this.db.prepare('INSERT INTO replays VALUES (?, ?, ?, ?, ?, ?, ?)')
    this.cutRuns = this.db.prepare(`
      DELETE FROM replays WHERE period = ? AND mode = ? AND spot = ? AND profile NOT IN (
        SELECT profile FROM scores WHERE period = ? AND mode = ? AND spot = ?
        ORDER BY merit DESC, date, profile LIMIT 20
      )
    `)
    this.getRun = this.db.prepare(`
      SELECT replayId, mode, spot, name, gear, score, controls
      FROM replays JOIN scores USING (period, mode, spot, profile)
      WHERE replayId = ? AND engine = ? AND period IN (0, ?) LIMIT 1
    `)
  }

  save(mode, spot, results, now) {
    if (!this.record) return
    const valid = results.filter(row => !row.dnf && row.score > 0 && Number.isFinite(row.score))
    if (!valid.length) return
    const start = currentCup(now).from
    const packed = new Map()
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.expire.run(start)
      for (const period of [0, start]) {
        for (const result of valid) {
          const { profile, name, gear, score, peak, best } = result
          const owner = ownerOf(profile)
          const merit = mode === 'cross' ? -Math.round(score * 100) : score
          const key = [period, mode, spot, owner]
          if (!this.upsert.run(...key, name, gear, score, merit, peak, best, now).changes) continue
          // A replacement best has its own consent. Never attach a previous
          // recording to a newer result or store a replay by default.
          this.clearRun.run(...key)
          if (result.shareReplay && result.log?.count) {
            if (!packed.has(owner)) packed.set(owner, [randomBytes(18).toString('base64url'), result.log.pack()])
            const [id, controls] = packed.get(owner)
            this.addRun.run(...key, id, engine, controls)
          }
        }
        this.trim.run(period, mode, spot, period, mode, spot)
        this.cutRuns.run(period, mode, spot, period, mode, spot)
      }
      this.db.exec('COMMIT')
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  leaders(mode, spot, period, now) {
    const key = period === 'week' ? currentCup(now).from : 0
    const entries = this.read.all(engine, key, mode, spot)
    for (const entry of entries) if (!entry.replayId) delete entry.replayId
    return rank(entries)
  }

  replay(id, now) {
    const row = this.getRun.get(id, engine, currentCup(now).from)
    if (!row) return null
    const { controls, ...details } = row
    const log = InputLog.unpack(controls)
    return { type: 'replay', ...details, tick: log.count, runs: log.runs() }
  }

  unshare(profile) {
    this.forget.run(ownerOf(profile))
  }

  close() {
    this.db.close()
  }
}
