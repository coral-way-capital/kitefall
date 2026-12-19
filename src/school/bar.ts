import { actions, tricks, type CameraName, type Device } from '../catalog'
import type { Clip } from '../film'
import type { RideState } from '../sim'
import { passTip } from './analysis'
import { passReady, releaseReady } from './lines'

const targets = ['Hooked boost','Raley','Hip pass','Hook back in']
const raley = tricks.find(t => t.id === 'raley')!

export type Instruction = { text:string; focus?:string }
export type Attempt = { done:boolean; note:string }

/** One uninterrupted reach. Every step is earned with the same simulated
 * bar, board and hands as a heat. Slow motion only changes playback rate. */
export class BarSchool {
  index = 0
  readonly jumps: Clip[] = []

  get name() { return targets[this.index] }
  get complete() { return this.index === targets.length }
  get title() { return 'Bar control · ' + Math.min(4,this.index + 1) + '/4' }

  evaluate(clip: Clip, device: Device): Attempt {
    const l = clip.landing
    const fail = (note:string) => ({ done:false, note })
    const frames = clip.frames.slice(0,clip.contact + 1)
    let pop = frames.length - 1
    while (pop > 0 && !frames[pop].events.some(e=>e.type === 'jump')) pop--
    if (l.type === 'crash') return fail(passTip(clip,device) || l.reason || 'Level the board and try again')
    if (this.index === 3) return fail('Bring the loop back to the hook on the water')
    const unhooked = this.index !== 0
    if (l.unhooked !== unhooked) return fail(unhooked ? 'Unhook on the water first' : 'Hook in before the boost')
    const air = frames.slice(pop)
    const loaded = frames[pop - 1]?.state
    if (!loaded || loaded.stalling) return fail('Release before the edge fades')
    if (loaded.load < .70) return fail('Load the edge fully before takeoff')
    if (this.index === 0) {
      if (loaded.send < .5 && loaded.kiteAngle >= 70) return fail('Start with the kite lower, then send it up as you edge')
      if (loaded.kiteAngle < 70) return fail('Send the kite up to twelve as the edge loads')
      if (loaded.sheet < .84 || !frames.slice(Math.max(0,pop - 12),pop).some(f=>(f.input.sheet ?? 0) > .3)) {
        return fail(device === 'touch' ? 'Slide Edge down just before lifting your thumb'
          : 'Pull ' + actions.pull[device] + ' just before you release the edge')
      }
    } else if (loaded.kiteAngle > 55) {
      return fail('Park the kite low before loading the edge')
    } else if (this.index === 1) {
      if (!raley.match(l)) return fail('Let your arms and legs extend. Skip the pass.')
    } else {
      const pulled = air.some(f=>(f.input.sheet ?? 0) > .3 && f.state.barPull > .36 &&
        !f.state.passProgress && !f.state.passes && !f.state.passQueued)
      if (!pulled) return fail('Hold ' + actions.pull[device] + ' before you tap ' + actions.pass[device])
      if (!l.passes) return fail(passTip(clip,device) || 'Tap ' + actions.pass[device] + ' when the lines go slack')
    }

    this.jumps.push(clip)
    this.index++
    const notes = ['Unhook on the water', 'Next, pull in during the pop', 'Hook back in on the water']
    return { done:true, note:notes[this.index - 1] }
  }

  highlight(i: number) {
    const clip = this.jumps[i]
    const camera: CameraName = i === 0 ? 'Waterline' : i === 1 ? 'Chase' : 'Rail'
    // Only inspect the current flight, even if the pre-roll includes
    // touchdown from a previous attempt.
    let pop = clip.contact
    while (pop > 0 && !clip.frames[pop].events.some(e=>e.type === 'jump')) pop--
    let index = pop
    for (let j=pop; j<clip.contact; j++) {
      const s = clip.frames[j].state
      if (i === 2 && s.passProgress >= .45) { index = j; break }
      if (s.y > clip.frames[index].state.y && (i !== 1 || s.raley > .65)) index = j
    }
    return { clip, camera, index, pop }
  }

  finish(s: RideState) {
    if (this.index !== 3 || s.phase !== 'ride' || s.unhooked || s.hookBlend > 0 || s.hookBlocked) return false
    this.index++
    return true
  }

  guide(s: RideState, device: Device, assist: boolean): Instruction {
    const key = (id:string) => actions[id][device]
    const touch = device === 'touch'
    const hook = touch ? 'Hook' : key('unhook')
    const edge = key('edge')
    const pull = key('pull')
    const pass = key('pass')
    const cue = (text:string,focus?:string) => ({text,focus})
    if (s.phase === 'crash') return cue('Recover and try again')
    if (s.phase === 'turn') return cue('Finish switching tack')
    const bear = s.tack > 0 ? 'left' : 'right'
    if (s.hookBlocked) return cue(key(bear) + ' · Bear off to unload the hook',bear)
    if (s.phase === 'air') {
      if (s.barLost) return cue('Bar lost · Let the leash catch it')
      if (this.index === 0) {
        if (!assist && s.vy < 0 && s.y < 9 && s.kiteAngle > 72) return cue(key('down') + ' · Redirect the kite','down')
        return s.vy < 0 ? cue('Steer into the landing') : cue('Feel the lift through the harness')
      }
      if (s.passes) return cue('Caught · Ride out downwind')
      if (s.passProgress) return cue('Keep the bar close as you turn')
      if (s.vy < -2) return cue('Bring the board under you')
      if (this.index === 1) return cue('Arms long · Let the board trail')
      if (this.index === 2) {
        if (s.passQueued) return cue('Keep the bar close')
        if (s.barPull < .37) return cue('Hold ' + pull + ' to bring your hips in','bar')
        if (passReady(s)) return cue('Slack · Tap ' + pass + ' now','pass')
        return cue('Wait for slack')
      }
      return cue('Ride it out')
    }
    if (s.hookBlend > 0 && s.hookBlend < 1) return cue(s.unhooked ? 'Load moving to your hands' : 'Bring the loop to the hook')
    if (this.index === 3 || (this.index === 0 && s.unhooked)) return cue('Tap ' + hook + ' on the water','unhook')
    if (this.index > 0 && !s.unhooked) return cue('Tap ' + key('unhook') + ' to take the load in your arms','unhook')
    if (s.unhooked && s.armLoad > .4) return cue(key(bear) + ' · Ease the load on your arms',bear)
    if (s.unhooked && s.kiteAngle > 55) return cue(key('down') + ' · Lower the kite','down')
    if (s.charge) {
      if (s.stalling) return cue('Let go and try again')
      if (this.index === 0 && s.charge > .66 && s.kiteAngle >= 70 && s.send < .5) {
        return cue('Start the next run with the kite lower')
      }
      if (!assist && !s.unhooked && s.kiteAngle < 72 && s.charge > .3) return cue('Send high · ' + key('up'),'up')
      if (!s.unhooked && s.charge > .66 && s.sheet < .84) {
        return cue(touch ? 'Slide Edge down now' : 'Pull ' + pull + ' now')
      }
      if (releaseReady(s,this.index === 0)) return cue('')
      if (s.charge >= .93 && s.load < .78) return cue('Cut upwind to set the rail',s.tack > 0 ? 'right' : 'left')
      return cue('')
    }
    if (!assist && this.index === 0 && s.kiteAngle > 54) return cue(key('down') + ' · Start with the kite low','down')
    if (this.index === 0) return cue(touch ? 'Hold Edge. Slide down near full, then lift.' :
      'Hold ' + edge + ' · Pull ' + pull + ' near full and release ' + edge,'edge')
    return cue(this.index === 1 ? 'Short ' + edge + ' · Pop and let your arms extend' :
      'Pop · Hold ' + pull + ', then tap ' + pass,'edge')
  }
}
