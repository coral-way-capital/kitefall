import { fps, isLanding, type Frame } from '../film'
import type { RideState } from '../sim'
import { el, label } from '../menu'
import { blindLanding, flightLabel, hookName } from './lines'

type Mark = { name: string; index: number }
type Span = { begin: number; end: number; pop: number; arms: boolean; caption: string; marks: Mark[] }

/** In a recorded heat, use the same high-resolution view for each jump
 * that a single instant replay gets. Only mark events that actually occur. */
export function lineSpans(frames: Frame[]): Span[] {
  const jumps: number[] = []
  frames.forEach((f,i) => { if (f.events.some(e => e.type === 'jump')) jumps.push(i) })
  if (!jumps.length) return []
  let previous = -1
  return jumps.map((pop,i) => {
    const arms = frames[pop].state.unhooked
    const limit = jumps[i + 1] ?? frames.length
    let contact = limit - 1
    const transfers: number[] = []
    let high = pop, light = -1, exchange = -1, missed = -1, catchAt = -1, redirect = -1
    for (let j = pop; j < limit; j++) {
      const { state:s, events } = frames[j]
      if (missed < 0 && s.passMissed) missed = j
      if (events.some(isLanding)) { contact = j; break }
      if (s.y > frames[high].state.y) high = j
      if (light < 0 && (s.passWindow > 0 || s.passProgress > 0)) light = j
      if (exchange < 0 && s.passProgress >= .45) exchange = j
      if (events.some(e=>e.type === 'pass')) {
        transfers.push(exchange < 0 ? j : exchange)
        exchange = missed = -1
      }
      if (catchAt < 0 && events.some(e=>e.type === 'catch')) catchAt = j
      if (redirect < 0 && !s.loopProgress && s.vy < 0 && s.kiteAngle < 72) redirect = j
    }
    const marks = [{ name:'Pop', index:pop }]
    if (arms && light >= 0) marks.push({ name:'Slack', index:light })
    // Mark the handoff frame only after a completed catch. A reach
    // interrupted by a loop or by contact never appears as a pass.
    if (arms && transfers.length) {
      transfers.forEach((index,i)=>marks.push({name:transfers.length === 1 ? 'Pass' : 'Pass ' + (i + 1),index}))
    } else if (arms && missed > pop && missed < contact) marks.push({name:'Miss',index:missed})
    else if (high > pop && !blindLanding(frames[contact].state)) marks.push({ name:'Peak', index:high })
    if (!arms && catchAt >= 0) marks.push({ name:'Catch', index:catchAt })
    else if (!arms && redirect > high) marks.push({ name:'Dive', index:redirect })
    const landing = frames[contact].events.find(isLanding)
    if (landing) marks.push({ name:landing.type === 'crash' ? 'Crash' : 'Land', index:contact })
    // Quick successive pops can have overlapping pre-rolls. Give each
    // sample a single owner so scrubbing back never jumps to another chart.
    const begin = Math.max(previous + 1,pop - fps)
    const end = Math.min(limit - 1,contact + Math.round(.45 * fps))
    previous = end
    if (landing?.type === 'land' && blindLanding(frames[contact].state)) {
      for (let j = contact + 1; j <= end; j++) {
        const s = frames[j].state
        if (!blindLanding(s)) break
        if (s.compression <= .68) {
          marks.push({name:'Regrip',index:j})
          break
        }
      }
    }
    return {
      begin, end, caption:landing ? landing.name + ' · ' + landing.peak.toFixed(1) + ' m' : '',
      pop, arms, marks:marks.sort((a,b) => a.index - b.index),
    }
  })
}

function stateText(s: RideState) {
  if (s.phase === 'air') return flightLabel(s)
  if (s.phase === 'crash') return 'Wipeout'
  if (s.phase === 'turn') return 'Tack'
  return blindLanding(s) ? 'Regrip' : hookName(s)
}

function values(s: RideState, arms: boolean) {
  return [s.tension, arms ? s.slack : s.sheet, arms ? s.barPull : Math.max(0,(s.kiteAngle + 24) / 114)]
}

const pct = (x:number) => Math.round(x * 100) + '%'

/** Read-only telemetry. Rendering uses saved poses, never a second
 * simulation. Only the cursor and text move while a trace is playing. */
export class LineReview {
  private readonly panel = el('line-study')
  private readonly button = el('film-lines')
  private readonly slider = el<HTMLInputElement>('line-scrub')
  private readonly paths = [...this.panel.querySelectorAll<SVGPolylineElement>('polyline')]
  private readonly cursor = el('line-cursor')
  private readonly marks = el('line-marks')
  private spans: Span[] = []
  private active?: Span
  private index = -1

  inset = 0

  constructor(private seek: (index:number) => void, invalidate: () => void) {
    this.slider.addEventListener('input',()=>this.seek(this.slider.valueAsNumber))
    // Measure only when the graph, notches or orientation change. Layout
    // reads on every replay frame would otherwise stall mobile rendering.
    const resize = new ResizeObserver(()=>{
      if (!this.panel.getClientRects().length) return
      this.measure()
      invalidate()
    })
    resize.observe(this.panel)
    resize.observe(el('replay'))
  }

  private measure() {
    const h = Math.max(1,el('world').clientHeight)
    this.inset = Math.min(.52,Math.max(0,1 - (this.panel.getBoundingClientRect().top - 5) / h))
  }

  start(frames: Frame[]) {
    this.active = undefined
    this.index = -1
    this.spans = lineSpans(frames)
    this.button.hidden = !this.spans.length
    this.set(false)
  }

  private set(open: boolean) {
    this.panel.hidden = !open
    this.button.setAttribute('aria-pressed',String(open))
    if (open) this.measure()
    else this.inset = 0
    this.index = -1
  }

  toggle(frames: Frame[], index: number) {
    if (!this.spans.length) return
    this.set(this.panel.hidden)
    this.update(frames,index)
  }

  jump(mark: string | undefined) {
    const i = Number(mark)
    if (!this.panel.hidden && this.active?.marks.some(m=>m.index===i)) this.seek(i)
  }

  private trace(frames: Frame[], span: Span) {
    this.active = span
    const { begin, end, marks, arms } = span
    this.slider.min = String(begin)
    this.slider.max = String(end)
    this.marks.replaceChildren(...marks.map(({name,index})=>{
      const target = document.createElement('button')
      target.dataset.do = 'line-mark'
      target.dataset.frame = String(index)
      target.title = name + ' · ' + ((index-span.pop)/fps).toFixed(2) + ' s'
      target.textContent = name
      return target
    }))
    label('line-caption',span.caption || el('film-name').textContent || '')
    label('line-secondary',arms ? 'Slack' : 'Sheet')
    label('line-third',arms ? 'Pull' : 'Kite')
    const samples: string[][] = [[],[],[]]
    for (let i=begin;i<=end;i++) {
      const x = ((i - begin) / Math.max(1,end - begin) * 720).toFixed(2)
      const points = values(frames[i].state,arms)
      for (let k=0;k<3;k++) samples[k].push(x + ',' + (75 - points[k] * 70).toFixed(2))
    }
    this.paths.forEach((node,i)=>node.setAttribute('points',samples[i].join(' ')))
  }

  update(frames: Frame[], index: number) {
    if (this.panel.hidden || index === this.index) return
    this.index = index
    // While cruising between attempts show the approaching takeoff.
    const span = this.spans.find(s => index <= s.end) || this.spans.at(-1)!
    if (span !== this.active) this.trace(frames,span)
    const at = Math.max(span.begin,Math.min(span.end,index))
    const s = frames[at].state
    const [tension,bar,arm] = values(s,span.arms)
    label('line-section',index !== at ? index < at ? 'Next jump' : 'Last jump' : stateText(s))
    label('line-pressure-value',pct(tension))
    label('line-secondary-value',pct(bar))
    label('line-third-value',span.arms ? pct(arm) : Math.round(s.kiteAngle) + '°')
    label('line-delta',((at - span.pop) / fps).toFixed(2) + ' s')
    this.slider.value = String(at)
    this.cursor.style.left = (100 * (at - span.begin) / Math.max(1,span.end-span.begin)) + '%'
    for (const marker of this.marks.children) {
      const hit = marker.getAttribute('data-frame') === String(at)
      if (hit) marker.setAttribute('aria-current','true')
      else if (marker.hasAttribute('aria-current')) marker.removeAttribute('aria-current')
    }
  }
}
