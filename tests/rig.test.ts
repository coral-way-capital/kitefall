import assert from 'node:assert/strict'
import test from 'node:test'
import { spots, spotKeys, tricks, type Spot } from '../src/catalog'
import { isLanding } from '../src/film'
import { passReady } from '../src/school/lines'
import { Simulation, type RideInput, type RideState } from '../src/sim'
import { Rig } from '../src/sim/rig'

const hz = [60, 120]

function rider(spot: Spot = 'lagoon', assist = true) {
  const { wind, gust, size } = spots[spot]
  return new Simulation({ spot, wind, gust, kiteSize:size, assist })
}

function hold(sim: Simulation, rate: number, seconds: number, input: RideInput = {}) {
  for (let i = 0; i < Math.round(seconds * rate); i++) sim.step(1 / rate, input)
}

function finish(sim: Simulation, rate: number, move: (time: number, state: RideState) => RideInput = () => ({})) {
  const flight: RideState[] = []
  for (let i = 0; i < 12 * rate; i++) {
    sim.step(1 / rate, move(i / rate, sim.state))
    flight.push({ ...sim.state })
    const event = sim.events.find(isLanding)
    if (event) return { flight, event }
  }
  throw Error('Did not return to water')
}

function pop(rate: number, assist = true, seconds = .56, kite = 0) {
  const sim = rider('lagoon', assist)
  hold(sim, rate, .8, { unhook:true })
  hold(sim, rate, seconds, { edge:true, kite })
  return sim
}

test('the load changes hands at the hip, with automatic bearing off or an actual manual turn', () => {
  for (const rate of hz) for (const tack of [1,-1]) for (const assist of [true,false]) {
    const sim = rider('lagoon', assist)
    if (tack < 0) hold(sim, rate, 1.65, { tack:true })
    const s = sim.state
    for (const unhook of [true,false]) {
      hold(sim, rate, .6, { edge:true })
      assert.ok(s.load > .55 && s.tension > .79)
      let minReach = 1, minTension = 1, downwind = 0
      for (let i = 0; i < rate * .6; i++) {
        sim.step(1 / rate, { unhook:i === 0 })
        assert.equal(s.phase, 'ride')
        assert.equal(s.charge, 0)
        assert.equal(s.unhooked, unhook)
        minReach = Math.min(s.barReach, minReach)
        minTension = Math.min(s.tension, minTension)
        downwind = Math.max(-s.vz, downwind)
      }
      assert.equal(s.hookBlocked, !assist)
      if (!assist) {
        assert.ok(Math.abs(s.hookBlend - Number(unhook)) > .7)
        for (let i = 0; i < rate * .5; i++) {
          sim.step(1 / rate, { steer:-tack })
          minReach = Math.min(s.barReach, minReach)
        }
        assert.equal(s.hookBlocked, false)
      } else {
        assert.ok(downwind > 2 && minTension < .39)
      }
      assert.ok(minReach < .15)
      hold(sim, rate, .5)
      assert.equal(s.hookBlend, Number(unhook))
      assert.equal(s.barReach > .6, unhook)
    }
  }
})

test('changing assistance mid-ride releases a waiting hook and updates subsequent requests', () => {
  for (const rate of hz) {
    const sim = rider('lagoon', false)
    hold(sim, rate, .78, {edge:true})
    hold(sim, rate, .45, {unhook:true})
    assert.equal(sim.state.hookBlocked, true)
    sim.options.assist = true
    sim.step(1 / rate, {})
    assert.equal(sim.state.hookBlocked, false)
    hold(sim, rate, .45)
    assert.equal(sim.state.hookBlend, 1)
    sim.options.assist = false
    hold(sim, rate, .55, {edge:true})
    hold(sim, rate, .45, {unhook:true})
    assert.equal(sim.state.hookBlocked, true)
    hold(sim, rate, .6, {steer:-1})
    assert.equal(sim.state.hookBlend, 0)
  }
})

test('manual transfers under strong wind wait for a turn at either end of the bar throw', () => {
  for (const rate of hz) for (const tack of [1, -1]) for (const kiteSize of [7,12]) {
    for (const kite of [-1,1]) for (const sheet of [-1,1]) {
      const sim = new Simulation({ wind:43, gust:0, assist:false, kiteSize })
      const s = sim.state
      if (tack < 0) hold(sim, rate, 1.6, {tack:true})
      for (const unhooked of [true,false]) {
        hold(sim, rate, unhooked ? 1 : 16, {kite,sheet})
        hold(sim, rate, .58, {kite,sheet,edge:true})
        assert.equal(s.kiteAngle, kite < 0 ? 16 : 88)
        if (unhooked && sheet < 0) assert.ok(s.sheet < .01)
        else assert.ok(s.sheet > .99)
        hold(sim, rate, .76, {kite,sheet,unhook:true})
        assert.ok(s.hookBlocked && s.phase === 'ride' && s.load === 0)
        hold(sim, rate, .55, {kite,sheet,steer:-tack})
        assert.equal(s.hookBlend, Number(unhooked))
        assert.equal(s.hookBlocked, false)
      }
    }
  }
})

test('a second U cancels a blocked request and old edge pressure cannot launch a new mode', () => {
  const sim = rider('lagoon', false)
  hold(sim, 60, .75, {edge:true})
  sim.step(1/60, {unhook:true})
  assert.equal(sim.state.hookBlocked, true)
  hold(sim, 60, .05)
  sim.step(1/60, {unhook:true})
  hold(sim, 60, .3)
  assert.equal(sim.state.hookBlocked, false)
  assert.equal(sim.state.hookBlend, 0)
  assert.equal(sim.state.phase, 'ride')
  assert.equal(sim.state.load, 0)
})

test('sustained pull on a large kite stretches the arms until the rider unloads the lines', () => {
  for (const rate of hz) {
    function reach(size: number, seconds: number, unhook = true) {
      const sim = new Simulation({ wind:36, gust:0, kiteSize:size, assist:false })
      hold(sim, rate, seconds, { unhook })
      return sim
    }
    const quick = reach(12, 2)
    const tired = reach(12, 15)
    const small = reach(7, 15)
    const hooked = reach(12, 15, false)
    assert.equal(quick.state.armLoad, 0)
    assert.equal(hooked.state.armLoad, 0)
    assert.ok(tired.state.armLoad > .9 && small.state.armLoad < .4)
    assert.ok(tired.state.barReach > .96 && quick.state.barReach < .81)
    assert.ok(tired.state.speed < hooked.state.speed - 1.5)
    hold(quick, rate, .56, {edge:true})
    hold(tired, rate, .56, {edge:true})
    assert.ok(tired.state.load < quick.state.load - .15)
    assert.ok(finish(tired, rate).event.peak < finish(quick, rate).event.peak - .4)
    const follow = reach(12, 15)
    hold(follow, rate, .8, { steer:-1 })
    assert.ok(follow.state.unhooked && follow.state.armLoad < .1)
    const reset = reach(12, 15)
    reset.step(1 / rate, {})
    hold(reset, rate, .75, { unhook:true })
    assert.ok(reset.state.hookBlocked)
    hold(reset, rate, .75, { steer:-1 })
    assert.ok(!reset.state.unhooked && !reset.state.armLoad && !reset.state.hookBlocked)
  }
})

test('hooked boost needs a moving kite, a timed sheet and a forward redirect for carry', () => {
  for (const rate of hz) {
    function ride(trim: 'held'|'pulse'|'dump'|'normal', redirect: boolean, parked = false) {
      const sim = rider('cape', false)
      hold(sim, rate, .7, { kite: parked ? 1 : 0 })
      const count = Math.round(rate * .83)
      for (let i = 0; i < count; ++i) {
        const left = (count - i) / rate
        sim.step(1 / rate, {
          edge:true, kite:left < .43 ? 1 : 0,
          sheet:trim === 'held' || (trim === 'pulse' && left < .2) ? 1 : 0,
        })
      }
      const edge = { ...sim.state }
      const result = finish(sim, rate, (_, s) => {
        if (!redirect || s.vy >= 0 || s.y >= 8) return {}
        return { steer:-.36, kite:s.kiteAngle > 59 ? -1 : 0, sheet:trim === 'dump' ? -1 : 0 }
      })
      return { edge, ...result.event }
    }
    const normal = ride('normal', true)
    const timed = ride('pulse', true)
    const pinned = ride('held', true)
    const parked = ride('normal', true, true)
    const missed = ride('normal', false)
    const dump = ride('dump', true)
    assert.ok(timed.edge.sheet > .95 && timed.edge.barReach < normal.edge.barReach)
    assert.ok(pinned.edge.stalling && pinned.edge.load < normal.edge.load)
    assert.ok(timed.peak > normal.peak + 1.5 && normal.peak > pinned.peak + 3)
    assert.ok(parked.peak < normal.peak * .55)
    assert.ok(normal.speed > missed.speed + 1 && normal.impact < missed.impact - .7)
    assert.equal(dump.type, 'crash')
  }
})

test('only a loaded low pop yields enough loose line, which is taken back up on descent', () => {
  for (const rate of hz) {
    const { event, flight } = finish(pop(rate), rate)
    const window = flight.filter(s => s.passWindow > 0)
    const touch = flight.at(-1)!
    assert.ok(event.peak < 4 && event.airTime < 1.8 && event.type === 'land')
    assert.equal(event.passes, 0)
    assert.ok(flight[0].load > .9 && flight[0].tension > .8 && flight[0].slack < .1)
    assert.ok(window.length && window[0].airTime > .12 && window.at(-1)!.airTime < event.airTime - .45)
    assert.ok(window.some(s => s.tension < .25 && s.slack > .8 && s.raley > .85))
    assert.ok(touch.vz < -3 && touch.tension > .72 && touch.slack < .15 && touch.passWindow === 0)
    for (const sim of [pop(rate, false, .27), pop(rate, false, .55, 1), pop(rate, false, 1.86)]) {
      const bad = finish(sim, rate, time => ({ pass:time > .2 && time < .32 }))
      assert.ok(bad.flight.every(s => !s.passWindow && !s.passProgress))
      assert.ok(bad.flight.some(s => s.passMissed))
      assert.equal(bad.event.passes, 0)
    }
    const boost = rider()
    hold(boost, rate, .83, {edge:true})
    const big = finish(boost, rate, () => ({ pass:true }))
    assert.ok(big.flight.every(s => !s.passWindow && !s.barPull && s.hookBlend === 0))
    assert.ok(big.event.peak > event.peak * 4 && big.event.airTime > event.airTime * 2.5)
  }
})

test('an off-wind approach and brief upwind cut beat dragging the rail or releasing flat', () => {
  for (const rate of hz) for (const tack of [1, -1]) {
    function carve(bear: number, cut: number) {
      const sim = rider('lagoon', false)
      if (tack < 0) hold(sim, rate, 1.65, { tack:true })
      hold(sim, rate, .5, { unhook:true })
      hold(sim, rate, .3, { steer:-bear * tack })
      hold(sim, rate, .36, { edge:true })
      hold(sim, rate, .20, { edge:true, steer:cut * tack })
      const edge = { ...sim.state }
      return { edge, ...finish(sim, rate).event }
    }
    const loaded = carve(1, 1)
    const dragged = carve(-1, 1)
    const flat = carve(1, -1)
    assert.ok(loaded.edge.speed > dragged.edge.speed + .4)
    assert.ok(loaded.edge.load > flat.edge.load + .2)
    assert.ok(loaded.peak > dragged.peak + .12 && loaded.peak > flat.peak + .65)
  }
})

test('the same loaded pop gains slack toward the kite and loses it away from the kite', () => {
  for (const rate of hz) {
    // Use one release state as a controlled fixture. Relative motion is
    // projected onto the kite direction, irrespective of the active tack.
    const sim = pop(rate, false)
    sim.step(1 / rate, {})
    const s = { ...sim.state, y:2.4, vy:0, airTime:.4 }
    const rig = new Rig(sim.options)
    rig.launch(s)
    const coast = s.vx
    s.vx = coast + 6
    s.vz = -s.wind * .514444 * .24
    for (let i = 0; i < rate * .4; ++i) rig.air(s, 1 / rate, 0)
    assert.ok(s.slack > .8 && rig.window(s, 1) > .7)
    s.vx = coast - 6
    for (let i = 0; i < rate * .4; ++i) rig.air(s, 1 / rate, 0)
    assert.ok(s.slack < .1 && !rig.window(s, 1))
    s.kx = -s.kx
    for (let i = 0; i < rate * .4; ++i) rig.air(s, 1 / rate, 0)
    assert.ok(s.slack > .8 && rig.window(s, 1) > .7)
  }
})

test('unhooked bar movement changes reach, never the trim or the number of transfers', () => {
  for (const rate of hz) {
    function attempt(sheet: number, at = .4) {
      const trial = finish(pop(rate), rate, t => ({
        pass:t >= at && t < at + .12, sheet:t < 1.1 ? sheet : 0,
      }))
      const ready = trial.flight[Math.round(.36 * rate)]
      assert.ok(ready.sheet > .99)
      const start = trial.flight.find(s => s.passProgress)
      return { ...trial, ready, start }
    }
    const free = attempt(1, 5)
    const normal = attempt(0)
    const pulled = attempt(1)
    const extended = attempt(-1)
    assert.equal(free.event.passes, 0)
    assert.ok(free.ready.barPull > .9 && free.ready.barReach < .18)
    assert.ok(normal.start && pulled.start && normal.start.airTime - pulled.start.airTime > .06)
    assert.equal(pulled.event.passes, 1)
    assert.ok(extended.ready.barReach > .94 && !extended.start && extended.event.passes === 0)
    assert.equal(attempt(1, .93).event.passes, 1)
    assert.equal(attempt(0, .93).event.passes, 0)
  }
})

test('an early missed pass can be recovered with a deliberate second tap, never a held button', () => {
  for (const rate of hz) {
    const play = (again: boolean) => finish(pop(rate, false), rate, t => ({
      pass:t < .1 || (again && t >= .51 && t < .61),
      sheet:t < .37 ? -1 : 0,
    }))
    const retry = play(true)
    assert.ok(retry.flight.some(s => s.passMissed))
    assert.equal(retry.event.type, 'land')
    assert.equal(retry.event.passes, 1)
    assert.equal(play(false).event.passes, 0)
    const held = finish(pop(rate), rate, () => ({ pass:true }))
    assert.equal(held.event.passes, 1)
    const rail = pop(rate)
    hold(rail, rate, .13, { edge:true, pass:true })
    assert.equal(finish(rail, rate, () => ({pass:true})).event.passes, 0)
  }
})

test('only an inverted frontside handoff earns Slim credit, including after a missed reach', () => {
  for (const rate of hz) for (const assist of [true,false]) {
    const attempt = (retry: 0 | -1 | undefined) => finish(pop(rate, assist), rate, t => {
      const first = t >= .14 && t < .22
      const again = retry !== undefined && t >= .77 && t < .85
      return {
        roll:t >= .06 && t < .19 ? 1 : 0,
        pass:first || again,
        steer:first ? 1 : again ? retry : 0,
        sheet:retry !== undefined && t < .69 ? -1 : 0,
      }
    })
    const good = attempt(undefined)
    assert.equal(good.event.name, 'Slim Chance')
    assert.ok(good.event.slim && good.flight.some(s => s.slim && s.passProgress > .4 && s.passProgress < .6 &&
      Math.cos(s.roll) < -.7))
    for (const side of [0,-1] as const) {
      const { event, flight } = attempt(side)
      assert.ok(flight.some(s => s.passMissed))
      const transfer = flight.filter(s => s.passProgress >= .3 && s.passProgress <= .7)
      assert.ok(transfer.length && transfer.every(s => Math.cos(s.roll) > .9))
      assert.equal(event.type, 'land')
      assert.equal(event.name, side ? 'Front Mobe' : 'S-Mobe')
      assert.equal(event.passes, 1)
      assert.equal(event.slim, false)
      assert.ok(tricks.find(t => t.id === (side ? 'front-mobe' : 'smobe'))!.match(event))
      assert.ok(!tricks.find(t => t.id === 'slim')!.match(event))
      assert.ok(event.points < good.event.points)
    }
  }
})

test('single-frame pass inputs have a continuous timing range across spots and rates', () => {
  for (const spot of spotKeys) for (const rate of hz) for (const assist of [true, false]) {
    function sweep(sheet: number, loop: boolean) {
      const accepted: number[] = []
      for (let tap = 0; tap < 27; ++tap) {
        const sim = rider(spot, assist)
        hold(sim, rate, .8, { unhook:true })
        hold(sim, rate, .56, { edge:true })
        for (let i = 0; i < rate * 3; ++i) {
          sim.step(1 / rate, { sheet, loop:loop && !i, pass:i === tap * rate / 20 })
          const event = sim.events.find(isLanding)
          if (!event) continue
          if (event.type === 'land' && event.passes === 1) accepted.push(tap)
          break
        }
      }
      const first = accepted[0], last = accepted.at(-1)!
      assert.equal(last - first + 1, accepted.length)
      return { first, last }
    }
    const basic = sweep(0, false)
    const preloaded = sweep(1, false)
    const looping = sweep(0, true)
    assert.equal(basic.first, 0)
    assert.ok(basic.last >= 15 && basic.last <= 22)
    assert.ok(preloaded.last > basic.last && preloaded.last < 25)
    assert.ok(looping.first >= (assist ? 5 : 9) && looping.first < 15 && looping.last > 15)
  }
})

test('the Pass cue leaves a full input step to react before either handoff', () => {
  for (const rate of hz) for (const spot of spotKeys) for (const assist of [false,true]) {
    function check(seconds: number, sheet = 0, first = -1, loop = false) {
      const prior = Number(first >= 0)
      const prompts: number[] = []
      function run(tap = Infinity) {
        const sim = rider(spot, assist)
        hold(sim, rate, .8, { unhook:true })
        hold(sim, rate, seconds, { edge:true })
        for (let i = 0; i < 3 * rate; ++i) {
          // Let go of Pull while moving a thumb to Pass.
          sim.step(1 / rate, {
            sheet:i < tap - 1 ? sheet : 0, loop:loop && i === 0,
            pass:i === Math.round(first * rate) || i === tap,
          })
          const s = sim.state
          if (tap === Infinity && s.passes === prior && passReady(s)) prompts.push(i)
          const event = sim.events.find(isLanding)
          if (event) return event
        }
        throw Error('No landing in Pass cue test')
      }
      assert.equal(run().passes, prior)
      if (seconds < .3) return prompts.length
      const setup = [spot, rate, assist, seconds, sheet, first, loop].join(' / ')
      assert.ok(prompts.length, setup)
      assert.equal(prompts.at(-1)! - prompts[0] + 1, prompts.length, setup)
      // A cue is seen after step i. Wait one step, then tap for one frame.
      for (const i of prompts) {
        const event = run(i + 2)
        assert.equal(event.type, 'land', setup + ' at ' + i / rate)
        assert.equal(event.passes, prior + 1, setup + ' at ' + i / rate)
      }
      return prompts.at(-1)! / rate
    }
    assert.equal(check(.27), 0)
    check(.40)
    const normal = check(.56)
    check(.56, .38)
    assert.ok(check(.56, 1) > normal)
    check(.56, 0, .05)
    check(.56, 1, .24)
    check(.56, 0, -1, true)
  }
})

test('a powered loop closes the pass window until the lines unload on exit', () => {
  for (const rate of hz) {
    const { event, flight } = finish(pop(rate), rate, t => ({ loop:t < .05, pass:t >= .55 && t < .65 }))
    const dive = flight.filter(s => s.loopProgress > .30 && s.loopProgress < .65)
    assert.equal(event.passes, 1)
    assert.equal(event.loops, 1)
    assert.ok(dive.length && dive.every(s => !s.passWindow && !s.passProgress))
    assert.ok(dive.some(s => s.tension > .92 && s.slack < .2))
    const hand = flight.find(s => s.passProgress)!
    assert.ok(hand.airTime > .74 && hand.barReach < .44 && hand.slack > .25)
    assert.ok(flight.at(-1)!.tension > .6)
  }
})

test('a sharp kite send at the exchange can rip the handle away and never earns a pass', () => {
  for (const rate of hz) for (const assist of [true,false]) {
    const sim = pop(rate, assist)
    const { event, flight } = finish(sim, rate, t => ({ pass:t === 0, kite:t >= .16 ? 1 : 0 }))
    assert.ok(flight.some(s => s.passProgress > .15 && s.passProgress < .64 && s.tension > .85))
    assert.ok(flight.some(s => s.passMissed))
    assert.equal(event.type, 'crash')
    assert.equal(event.reason, 'Missed the handle pass')
    assert.equal(event.points, 0)
    assert.equal(event.passes, 0)
  }
})

test('manual touchdown rewards aligning downwind and a crash resets the rig for rehooking', () => {
  for (const rate of hz) {
    const ride = (steer: number) => {
      const sim = pop(rate, false)
      const { event } = finish(sim, rate, t => t > .8 ? {steer} : {})
      return { sim, event }
    }
    const good = ride(-.27)
    const caught = ride(.8)
    assert.equal(good.event.quality, 'perfect')
    assert.equal(caught.event.type, 'crash')
    hold(caught.sim, rate, 2)
    assert.equal(caught.sim.state.phase, 'ride')
    hold(caught.sim, rate, .54, {unhook:true})
    const s = caught.sim.state
    assert.ok(!s.unhooked && !s.hookBlocked && !s.hookBlend && !s.passQueued && !s.passWindow && !s.passMissed)
  }
})

test('back-to-back assisted jumps clear the previous pull, transfer and pass state', () => {
  for (const rate of hz) for (const spot of spotKeys) {
    const sim = rider(spot)
    const s = sim.state
    hold(sim, rate, .8)
    for (let i = 0; i < 12; i++) {
      const unhooked = i % 4 >= 2
      const swap = unhooked !== s.unhooked
      hold(sim, rate, swap ? .55 : .03, {unhook:swap})
      assert.equal(s.hookBlend, Number(unhooked))
      assert.ok(!s.load && !s.charge && !s.passProgress && !s.passQueued && !s.passMissed)
      hold(sim, rate, unhooked ? .56 : .82, {edge:true})
      assert.ok(s.load > .85 && s.armLoad < .1)
      const { event } = finish(sim, rate, t => ({pass:t >= .4 && t < .45}))
      assert.equal(event.type, 'land')
      assert.equal(event.passes, Number(unhooked))
      assert.equal(s.phase, 'ride')
    }
  }
})

test('the canopy settles over the rider without a jump when stored edge load resets', () => {
  for (const rate of hz) {
    const sim = rider('progreso')
    const demo = tricks.find(t => t.id === '313')!.demo!
    for (let i = -Math.round(rate * 1.4); i < 0; ++i) sim.step(1 / rate, demo(i / rate))
    const { event } = finish(sim, rate, demo)
    assert.equal(event.passes, 1)
    for (let i = 0; i < rate * .3; ++i) {
      const { kx, ky, kz } = sim.state
      sim.step(1 / rate, {})
      const s = sim.state
      const wingSpeed = 23 * rate * Math.hypot(s.kx - kx, s.ky - ky, s.kz - kz)
      assert.ok(wingSpeed < 9)
    }
    assert.equal(sim.state.load, 0)
  }
})

test('all lesson charts also land on the reverse tack at 120 Hz on every coast', () => {
  for (const spot of spotKeys) for (const trick of tricks) {
    const sim = rider(spot)
    hold(sim, 120, 170/60, { tack:true })
    for (let i = -168; i < 0; ++i) sim.step(1/120, trick.demo!(i/120))
    const { event, flight } = finish(sim, 120, trick.demo!)
    assert.ok(trick.match(event), [spot, trick.id, event.name, event.reason].join(' / '))
    assert.equal(sim.state.tack, -1)
    for (const s of flight) for (const value of [s.tension,s.hookBlend,s.slack,s.load,s.barPull,s.sheet,s.barReach,s.passWindow,s.armLoad]) {
      assert.ok(value >= 0 && value <= 1)
    }
  }
})
