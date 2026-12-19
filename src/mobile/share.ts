import { download, shareFile, supportsShare, videoType } from '../capture'
import { button, el, label, panel, visible } from '../menu'
import './share.css'

interface Media {
  name: string
  blob: Blob
  file?: File
  sending?: boolean
}

/** A prepared replay lives only as long as its review panel. Encoding a PNG
 * or recording a jump never invokes the system share sheet by itself. */
class ReplayShare {
  private generation = 0
  private media?: Media
  private preview?: HTMLVideoElement | HTMLImageElement

  buttons() {
    const photo = supportsShare('image/png')
    const video = videoType(true)
    if (!photo && !video) return ''
    return `<div class="replay-choices">
      ${photo ? button('share-photo', 'Share photo', 'share') : ''}
      ${video ? button('share-video', 'Share video', 'share') : ''}
    </div>`
  }

  clear() {
    this.generation++
    this.media = undefined
    this.releasePreview()
  }

  prepare(name: string, show: () => void) {
    this.clear()
    const generation = this.generation
    return (blob: Blob) => {
      // An asynchronous PNG may arrive after the player has closed the replay.
      if (generation !== this.generation) return
      this.generation++
      this.media = { name, blob, file: shareFile(blob, name) }
      show()
    }
  }

  private releasePreview() {
    const preview = this.preview
    if (!preview) return
    this.preview = undefined
    if (preview instanceof HTMLVideoElement) preview.pause()
    URL.revokeObjectURL(preview.src)
    preview.removeAttribute('src')
    if (preview instanceof HTMLVideoElement) preview.load()
  }

  draw() {
    const media = this.media
    if (!media) return
    this.releasePreview()
    visible('toast', false)
    const photo = media.blob.type === 'image/png'
    const format = photo ? 'PNG' : media.blob.type.includes('mp4') ? 'MP4' : 'WebM'
    const size = media.blob.size > 1e6 ? (media.blob.size / 1e6).toFixed(1) + ' MB' : Math.ceil(media.blob.size / 1000) + ' KB'
    panel(photo ? 'Photo ready' : 'Video ready', `<div class="replay-ready">
      <div class="replay-preview"></div>
      <div class="replay-actions">
        <strong>${format} · ${size}</strong>
        <p id="share-help" role="status">${media.file ? 'Tap Share to choose an app or save a copy on your device.' :
          'This device can’t share this file directly. Save it first, then share it from your files.'}</p>
        <div class="replay-choices">
          ${button('share-save', 'Save ' + format, 'download', media.file ? 'secondary' : 'primary')}
          ${media.file ? button('share-send', 'Share', 'share', 'primary') : ''}
        </div>
      </div>
    </div>`)
    const holder = el('panel').querySelector<HTMLElement>('.replay-preview')!
    try {
      const preview = this.preview = document.createElement(photo ? 'img' : 'video')
      if (preview instanceof HTMLVideoElement) {
        preview.playsInline = true
        preview.controls = true
        preview.preload = 'auto'
      }
      preview.setAttribute('aria-label', photo ? 'Replay photo' : 'Replay video')
      preview.onerror = () => { holder.hidden = true }
      preview.src = URL.createObjectURL(media.file || media.blob)
      holder.append(preview)
    } catch { holder.hidden = true }
  }

  save() {
    if (this.media) download(this.media.blob, this.media.name)
  }

  /** Call only on a fresh Share tap. The payload is the reviewed file alone. */
  async send() {
    const media = this.media
    if (!media?.file || media.sending || navigator.userActivation?.isActive === false) return
    const share = el('panel').querySelector<HTMLButtonElement>('[data-do="share-send"]')
    if (this.preview instanceof HTMLVideoElement) this.preview.pause()
    media.sending = true
    if (share) share.disabled = true
    try {
      const files = [media.file]
      if (!navigator.canShare?.({ files })) {
        media.file = undefined
        this.draw()
        return
      }
      await navigator.share({ files })
    } catch (error) {
      if (media === this.media && (error as Error)?.name !== 'AbortError') label('share-help', 'Could not share. Try saving the file.')
    } finally {
      media.sending = false
      if (share) share.disabled = false
    }
  }
}

export const replayShare = new ReplayShare()
