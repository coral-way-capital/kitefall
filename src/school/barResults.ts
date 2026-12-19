import type { World } from '../world'
import { icon } from '../icons'
import { el, panel, button } from '../menu'
import type { BarSchool } from './bar'

const photos = new WeakMap<BarSchool, HTMLCanvasElement[]>()

/** Three stills of this rider's actual jumps. Reuse the same images on
 * return from a replay, and release them when the lesson is left. */
export function barResults(school: BarSchool, world: World) {
  const [boost,raley,pass] = school.jumps
  const cuts = school.jumps.map((_,i)=>school.highlight(i))
  const items = cuts.map(({clip,pop},i)=>{
    const angle = Math.round(clip.frames[pop].state.kiteAngle)
    const name = ['Boost','Raley','Pass'][i]
    return `<button class="bar-row" data-cut="${i}" data-do="bar-clip" aria-label="Review ${name}">
      <span class="bar-photo">${icon('play')}</span>
      <b>${name} · ${angle}°</b><strong>${clip.landing.peak.toFixed(1)} m</strong>
      <span>${clip.landing.airTime.toFixed(2)} s</span>
    </button>`
  })
  const air = pass.frames.slice(cuts[2].pop,pass.contact)
  const start = air.find(f => f.state.passProgress > 0)
  const slack = Math.max(...air.map(f=>f.state.slack))
  const time = start ? start.state.airTime.toFixed(2) : '—'
  const carry = boost.landing.airTime / raley.landing.airTime
  panel('Bar control',`<div class="bar-report">
    <strong class="eyebrow">${icon('check')} Back on the hook · 4/4</strong>
    <p>Your boost lasted ${carry.toFixed(1)}× as long as your raley. Select a jump to review it.</p>
    <div class="bar-cuts">${items.join('')}</div>
    <p>You started the pass ${time} s after takeoff. Slack peaked at ${Math.round(slack*100)}%.</p>
    <div class="action-stack">
      ${button('close','Keep riding','play','primary')}
      ${button('bar-school','Ride again','restart')}
    </div>
  </div>`)
  let stills = photos.get(school)
  if (!stills) {
    try {
      stills = cuts.map(({clip,camera,index})=>world.square(clip.frames,index,camera,336))
      photos.set(school,stills)
    } catch {
      // A GPU interrupted while making a still should leave all three
      // review buttons and the route back to free ride available.
      return
    }
  }
  const slots = el('panel').querySelectorAll('.bar-photo')
  stills.forEach((canvas,i)=>slots[i].prepend(canvas))
}
