import assert from 'node:assert/strict'
import test from 'node:test'
import { FramePacer, RenderBudget } from '../src/performance'

test('phone display pacing preserves elapsed time at common panel refresh rates', () => {
  for (const hz of [60, 90, 120, 144, 165]) for (const battery of [false, true]) {
    const p = new FramePacer(true)
    let draws = 0, seconds = 0
    for (let i = 1; i <= hz * 10; i++) {
      const changed = Math.floor(i * 60 / hz) !== Math.floor((i - 1) * 60 / hz)
      const elapsed = p.interval(1 / hz, false, battery, changed)
      if (elapsed === null) continue
      draws++
      seconds += elapsed
    }
    assert.equal(draws, battery ? 300 : 600, 'Hz ' + hz)
    assert.ok(Math.abs(seconds - 10) < 1e-9)
  }
})

test('a late pose is latched, redraws are immediate and idle screens never render extra frames', () => {
  const p = new FramePacer(true)
  assert.equal(p.interval(0, true, false, false), 0)
  assert.equal(p.interval(1 / 120), null)
  assert.equal(p.interval(1 / 120, false, false, false), 1 / 60)
  assert.equal(p.interval(1 / 60, false, false, false), null)
  assert.equal(p.interval(1 / 60, false, false, false), null)
  assert.equal(p.interval(1 / 120, true), 2 / 60 + 1 / 120)
  assert.equal(p.interval(1 / 120), null)
  assert.equal(p.interval(1 / 120), 1 / 60)
  assert.equal(p.interval(1.5), 0)
  assert.equal(p.interval(1 / 60), 1 / 60)
  assert.equal(p.interval(1 / 60, false, true), null)
  assert.equal(p.interval(1 / 60, false, true), 1 / 30)
  assert.equal(p.interval(1 / 60, false, false), 1 / 60)
})

test('desktop drawing remains uncapped and touch-only battery preference does not apply', () => {
  const p = new FramePacer(false)
  for (let i = 0; i < 144; i++) assert.equal(p.interval(1 / 144, false, true), 1 / 144)
  assert.equal(p.interval(1 / 120, false, false, false), null)
  assert.equal(p.interval(1 / 120), 1 / 60)
  assert.equal(p.target, 60)
  const hybrid = new FramePacer(false, true)
  assert.equal(hybrid.interval(1 / 144), 1 / 144)
  assert.equal(hybrid.interval(1 / 60, false, true), null)
  assert.equal(hybrid.interval(1 / 60, false, true), 1 / 30)
  assert.equal(hybrid.interval(1 / 144), 1 / 144)
})

test('automatic pixel budgets cover high-DPI phones, tablets, small screens and software WebGL', () => {
  const phone = new RenderBudget(true, false)
  const modest = new RenderBudget(true, false, true)
  const desktop = new RenderBudget(false, false)
  const software = new RenderBudget(true, true)
  const pixels = (b: RenderBudget, w: number, h: number) => Math.round(b.ratio(w, h, 3, 'auto') ** 2 * w * h)
  assert.equal(pixels(desktop, 1180, 820), 3_500_000)
  assert.equal(pixels(software, 1180, 820), 560_000)
  assert.ok(pixels(phone, 390, 844) < 1_000_000)
  assert.ok(pixels(phone, 1180, 820) < 1_020_000)
  assert.ok(pixels(modest, 1180, 820) < 650_000)
  assert.equal(phone.ratio(320, 560, 1, 'auto'), 1)
  assert.equal(phone.ratio(390, 844, 3, 'high'), 2)
  assert.equal(phone.ratio(390, 844, 3, 'low'), Math.sqrt(1_050_000 / (390 * 844)))
  assert.equal(software.ratio(390, 844, 3, 'low'), Math.sqrt(560_000 / (390 * 844)))
})

test('adaptive detail responds to sustained load, ignores a stall and eases back only after stable frames', () => {
  const b = new RenderBudget(true, false)
  const ratio = () => b.ratio(390, 844, 3, 'auto')
  const start = ratio()
  const low = b.ratio(390, 844, 3, 'low')
  const drive = (hz: number, seconds: number, target: 30 | 60 = 60) => {
    for (let i = 0; i < hz * seconds; i++) b.sample(1 / hz, target)
  }
  b.sample(.2, 60)
  drive(60, 1)
  assert.equal(ratio(), start)
  drive(26, 3)
  assert.ok(ratio() < start * .8)
  const reduced = ratio()
  drive(26, 4)
  assert.equal(ratio(), reduced)
  drive(60, 2)
  assert.equal(ratio(), reduced)
  drive(60, 2)
  assert.ok(ratio() > reduced && ratio() < start)
  drive(60, 26)
  assert.equal(ratio(), 2)
  drive(30, 8, 30)
  assert.equal(ratio(), 2)
  drive(18, 6, 30)
  assert.ok(ratio() < start)
  assert.equal(b.ratio(390, 844, 3, 'low'), low)
  assert.equal(b.ratio(390, 844, 3, 'high'), 2)
  b.reset()
  assert.equal(ratio(), start)
})
