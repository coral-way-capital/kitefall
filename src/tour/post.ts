import type { CameraName } from '../catalog'
import type { Clip, Recorder } from '../film'
import type { World } from '../world'
import { button, el, panel, toast } from '../menu'
import { download } from '../capture'
import { type CardData, renderCard } from './card'

/** Find a frame that shows the defining part of the move. Prefer a pass or
 * inversion to an empty apex. Scoring always comes from the original ride. */
export function photoFrame(clip: Clip) {
  let best = -Infinity, at = 0
  for (let i = 0; i < clip.contact; i++) {
    const s = clip.frames[i].state
    if (s.phase !== 'air') continue
    const emphasis = Math.max(
      5 * Math.sin(s.passProgress * Math.PI),
      3 * Math.abs(Math.sin(s.roll * .5)),
      3.4 * Math.max(s.superman,s.deadman,s.oneFoot,s.boardOff),
      2.3 * s.grab, s.raley * 2.5,
      2.2 * Math.sin(Math.PI * s.spinProgress),
      2.7 * Math.sin(Math.PI * s.loopProgress),
    )
    const score = emphasis + s.y / Math.max(.2, clip.landing.peak)
    if (score > best) { best = score; at = i }
  }
  return at
}

export class Postcard {
  private generation = 0
  private file?: File
  private angle = 0
  private angles: CameraName[] = ['Rail','Waterline','Chase','Canopy','Drone']

  clear() {
    this.file = undefined
    this.generation++
    this.angle = 0
  }

  async preview(world: World, recorder: Recorder, data: CardData, next = false) {
    if (next) this.angle = (this.angle + 1) % this.angles.length
    const token = ++this.generation
    const angle = this.angles[this.angle]
    this.file = undefined
    panel('Ride card', `<div class="card-wrap">Rendering ${angle}…</div>`)
    try {
      const clip = recorder.best || (recorder.last?.landing.type === 'land' ? recorder.last : null)
      const frames = clip?.frames || recorder.live
      const index = clip ? photoFrame(clip) : Math.max(0,frames.length - (data.mode === 'cross' ? 100 : 48))
      const photo = world.square(frames,index,angle)
      const card = await renderCard(photo,data)
      const blob = await new Promise<Blob>((yes,no)=>card.toBlob(b=>b ? yes(b) : no(), 'image/png'))
      if (token !== this.generation) return
      const name = `Kitefall-${data.spot}-${data.mode}.png`
      const file = this.file = new File([blob],name,{type:'image/png'})
      const share = !!navigator.canShare?.({files:[file]})
      panel('Ride card',`<div class="card-wrap"></div>
        <div class="net-actions card-buttons">
          ${button('card-camera','View','camera')}
          ${button('card-save','Save PNG','download',share ? 'secondary' : 'primary')}
          ${share ? button('card-share','Share','share','primary') : ''}
        </div>`)
      card.setAttribute('aria-label','Your ' + data.event + ' result')
      el('panel').querySelector('.card-wrap')!.append(card)
    } catch {
      if (token === this.generation) panel('Ride card','<p>The image could not be created on this device. Try a different view.</p>' + button('card-camera','Change view','camera'))
    }
  }

  save() {
    if (this.file) download(this.file, this.file.name.slice(9,-4))
  }

  share() {
    if (this.file) void navigator.share({files:[this.file],title:'Kitefall'}).catch(e => {
      if (e.name !== 'AbortError') toast('Try saving the image first.')
    })
  }
}
