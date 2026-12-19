import type { Device, LessonStep, Trick } from '../catalog'
import type { RideState } from '../sim'
import { passReady } from './lines'
import { icon } from '../icons'
import { caps } from '../menu'

const group = (beat: LessonStep, device: Device, active = false) =>
  beat.actions.map(a=>caps(a,device,active)).join('<i class="joint">+</i>')

export function sequence(trick: Trick, device: Device, time?: number) {
  return trick.sequence.map(beat =>
    `<span class="chord" title="${beat.cue}">${group(beat,device,time !== undefined && time >= beat.start && time < beat.end)}</span>`
  ).join(icon('next'))
}

export function demoSignal(t: Trick, device: Device, time: number, s: RideState) {
  if (s.phase === 'ride' && s.peak > 0 && time > 0) return 'Ride away'
  const active = t.sequence.filter(b => time >= b.start && time < b.end)
  const future = t.sequence.find(b => b.start > time)
  const beats = active.map(beat => `<div>${group(beat,device)} ${beat.cue}</div>`)
  if (time >= 0 && time < .22 && !active.length) beats.push('Release the edge')
  if (time >= 0 && !beats.length && s.phase === 'air') {
    if (future) beats.push(s.loopProgress ? 'Wait for the catch' : 'Hold your line')
    else beats.push(s.vy < 0 ? 'Spot the landing' : 'Keep your balance')
  }
  if (future && future.start - time <= 1.3) {
    beats.push(`<small>Next · ${future.cue} in ${(future.start-time).toFixed(1)} s</small>`)
  }
  return beats.join('')
}

/** The demo and the riding prompts share the same edge-relative clock. */
export function coach(s: RideState, t: Trick, device: Device) {
  const at = s.airTime
  const cues = t.sequence.filter(b => b.start >= 0)
  const active = cues.filter(b => at >= b.start - .075 && at < b.end)
  const upcoming = cues.find(b=>b.start > at + .075)
  if (s.unhooked && t.actions.includes('pass') && !s.passes && !s.passProgress) {
    if (s.passQueued) return s.tension > .64 ? 'Waiting for slack' : 'Bring the bar to the hip'
    if (s.passMissed && passReady(s)) {
      const beat = cues.find(b=>b.actions.includes('pass'))!
      return group(beat,device,true) + ' Try the pass again'
    }
    if (s.passMissed && s.vy < 0) return 'Ride it out and try the pass earlier'
  }
  if (active.length) return active.map(b => group(b,device,true) + ' ' + b.cue).join(' · ')
  if (upcoming) return group(upcoming, device) + ' ' + upcoming.cue + ' in ' + (upcoming.start-at).toFixed(1) + ' s'
  if (s.passProgress) return s.passProgress < .6 ? 'Bar at the hip' : 'Reach with the other hand'
  if (s.boardOff > .2) return 'Release ' + caps('boardOff', device) + ' to put the board on'
  if (s.vy < 0) return s.y < 3 ? 'Level out for landing' : 'Spot your landing'
  if (s.loopProgress > 0) return s.loopProgress < .55 ? 'Power stroke' : 'Kite climbing'
  return 'Hold your line'
}
