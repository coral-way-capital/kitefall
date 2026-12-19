import test from 'node:test'
import assert from 'node:assert/strict'
import { compact, between } from '../src/online/heat'
import { Simulation } from '../src/sim'
import { spots } from '../src/catalog'
import { Run } from '../src/online/run'
import { viewRecording } from '../src/online/ghost'

test('a heat predicts the signed bar channel at exactly the precision of its input tape', () => {
  for (let i = -15; i <= 15; i++) {
    const physical = { sheet:i / 15, grab: true }
    const sample = compact(physical)
    assert.equal(sample.sheet ?? 0,i / 15)
    assert.deepEqual(sample,compact(sample))
  }
  assert.deepEqual(compact({sheet:.021}),{})
  assert.deepEqual(compact({sheet:-.60,steer:.111337,kite:-1}),{sheet:-.6,steer:.111,kite:-1})
})

test('spectators see a forward transfer, a settled grip and continuous line pressure', () => {
  const start = new Simulation({ ...spots.progreso, kiteSize:10, assist:true }).state
  const a = { ...start, passProgress:.9, hookBlend:.2, tension:.8, barReach:.8, load:.9, slack:.1, passWindow:.2 }
  const b = { ...a, passProgress:0, hookBlend:.8, tension:.2, barReach:.2, load:.1, slack:.9, passWindow:.8 }
  const mid = between(a,b,.5)
  assert.ok(Math.abs(mid.passProgress - .95) < 1e-6)
  for (const key of ['hookBlend','tension','barReach','load','slack','passWindow'] as const) {
    assert.ok(Math.abs(mid[key] - .5) < 1e-6)
  }
  assert.equal(between(a,b,1).passProgress,0)
  assert.ok(between(a,{...b,passProgress:.1},.75).passProgress < .1)
})

test('a ranked heat recording of a late sheet-in can be watched with the original result', () => {
  const choice = { mode:'big', spot:'progreso' } as const
  const run = new Run(choice)
  const runs: [number,ReturnType<typeof compact>][] = []
  const apply = (ticks:number, input = compact({})) => {
    const begin = run.tick
    for (let i = 0; i < ticks && !run.done; i++) run.advance(input)
    runs.push([run.tick - begin,input])
  }
  apply(60)
  apply(38,{edge:true})
  apply(12,compact({edge:true,sheet:.89}))
  apply(22,{sheet:1})
  apply(24,compact({sheet:-.14}))
  apply(8300)
  assert.ok(run.session.score > 0)
  const tape = { type:'replay' as const, ...choice, name:'Kiter', gear:'Coral' as const,
    score:run.session.score, tick:run.tick, replayId:'demo', runs }
  assert.deepEqual(viewRecording(tape).frames.at(-1)!.state,run.sim.state)
  assert.throws(()=>viewRecording({...tape,runs:[[run.tick,{sheet:1.1}]]}),/Invalid controls/)
})
