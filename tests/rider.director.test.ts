import assert from 'node:assert/strict'
import test from 'node:test'
import { cameras, tricks } from '../src/catalog'
import { editShot } from '../src/director'
import { demonstrate, fps } from '../src/film'

test('Director keeps every lesson inside twelve seconds and frames the critical actions', () => {
  for (const trick of tricks) {
    const clip = demonstrate(trick, 'lagoon')
    const first = editShot(clip, 0)
    assert.equal(first.cut, 0)
    let previous = first
    let duration = 0
    for (let i = 0; i < clip.frames.length; i++) {
      const s = clip.frames[i].state
      const shot = editShot(clip, i)
      assert.ok(cameras.includes(shot.camera))
      assert.equal(shot.cut, previous.cut + Number(previous.camera !== shot.camera))
      assert.ok(shot.speed >= .25 && shot.speed <= 1)
      assert.ok(Math.abs(shot.speed - previous.speed) < .05)
      if (s.passProgress > .25 && s.passProgress < .75) assert.equal(shot.camera, 'Rail', trick.id)
      if (s.loopProgress > .4 && s.loopProgress < .6) assert.equal(shot.camera, 'Wide', trick.id)
      previous = shot
      duration += 1 / (fps * shot.speed)
    }
    assert.ok(previous.cut >= 2)
    assert.ok(duration <= 12)
    assert.deepEqual(editShot(clip, -1), first)
    assert.deepEqual(editShot(clip, Infinity), previous)
  }
})

test('scrubbing and a growing ride-out preserve the original recording', () => {
  const clip = demonstrate(tricks.find(t => t.id === 'board-spin')!, 'cape')
  const snapshot = JSON.stringify(clip)
  const active = clip.frames.findIndex(f => f.state.boardOff === 1)
  const shot = editShot(clip, active + .85)
  assert.equal(shot.camera, 'Rail')
  editShot(clip, clip.contact)
  assert.deepEqual(editShot(clip, active), shot)
  assert.equal(JSON.stringify(clip), snapshot)
  const last = clip.frames[clip.frames.length - 1]
  for (let i = 0; i < fps * 7; i++) clip.frames.push(last)
  const duration = clip.frames.reduce((sum, _, i) => sum + 1 / (fps * editShot(clip, i).speed), 0)
  assert.ok(duration <= 12)
})
