import type { Soundscape } from './audio'

const webm = ['video/webm;codecs=vp8,opus', 'video/webm']
const mp4 = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4']
type Receive = (blob: Blob) => void

function filename(name: string, type: string) {
  const suffix = type.includes('json') ? 'json' : type.includes('png') ? 'png' : type.includes('mp4') ? 'mp4' : 'webm'
  return 'Kitefall-' + name.replace(/[^a-z0-9]+/gi, '-') + '.' + suffix
}

/** Web Share file types must not include the recorder's codec parameters.
 * Probe the precise extension and MIME, then recheck with the finished file. */
export function shareFile(blob: Blob, name: string) {
  if (!blob.size || typeof File === 'undefined' || typeof navigator === 'undefined') return
  const type = blob.type.split(';')[0].trim().toLowerCase()
  if (!['image/png', 'video/mp4', 'video/webm'].includes(type)) return
  try {
    if (typeof navigator.share !== 'function' || !navigator.canShare) return
    const file = new File([blob], filename(name, type), { type })
    if (navigator.canShare({ files: [file] })) return file
  } catch { /* A private browser or embedded frame may block file sharing. */ }
}

export function supportsShare(type: string) {
  return !!shareFile(new Blob(['0'], { type }), 'Replay')
}

function formats(share: boolean) {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' ||
      !HTMLCanvasElement.prototype.captureStream) return []
  // Prefer H.264/AAC for phone galleries. The browser may offer only one
  // codec combination, so retain its default MP4 and the original WebM path.
  const order = share ? [
    ...(supportsShare('video/mp4') ? mp4 : []),
    ...(supportsShare('video/webm') ? webm : []),
  ] : [...webm, 'video/mp4']
  return order.filter(type => {
    try { return MediaRecorder.isTypeSupported(type) }
    catch { return false }
  })
}

export function videoType(share = false) {
  return formats(share)[0] || ''
}

export function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.download = filename(name, blob.type)
  link.href = URL.createObjectURL(blob)
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Start copying the WebGL color buffer while this frame is still available.
 * Normal saves download immediately. A share request stages the local file. */
export async function savePhoto(canvas: HTMLCanvasElement, name: string, receive?: Receive) {
  const image = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob?.size) resolve(blob)
      else reject(new Error('The frame was unavailable'))
    }, 'image/png')
  })
  if (receive) receive(image)
  else download(image, name)
}

export class Recording {
  private recorder?: MediaRecorder
  private discard = false
  private failed?: () => void

  get active() { return !!this.recorder }

  start(canvas: HTMLCanvasElement, audio: Soundscape, name: string, done: (result: string) => void, receive?: Receive) {
    if (this.active) return
    const choices = formats(!!receive)
    if (!choices.length) return done(receive ? 'Video sharing unavailable. Try saving a copy.' : 'Video unavailable in this browser')
    this.discard = false
    let stream: MediaStream | undefined
    let finished = false
    const chunks: Blob[] = []
    const finish = (failure = '') => {
      if (finished) return
      finished = true
      const recorder = this.recorder
      if (recorder) recorder.onstop = recorder.onerror = recorder.ondataavailable = null
      stream?.getTracks().forEach(track => track.stop())
      audio.stopCapture()
      this.recorder = undefined
      this.failed = undefined
      if (this.discard || failure) return done(this.discard ? 'Recording cancelled' : failure)
      if (!chunks.length) return done('Video unavailable')
      try {
        const blob = new Blob(chunks, { type: recorder?.mimeType || chunks[0].type })
        if (receive) receive(blob)
        else download(blob, name)
      } catch { return done('Could not save video') }
      done(receive ? '' : 'Replay saved')
    }
    this.failed = () => finish('Could not record video')
    try {
      stream = canvas.captureStream(30)
      const track = audio.capture()
      if (track) stream.addTrack(track)
      for (const mimeType of choices) {
        // A codec advertised by the browser can still reject the active stream.
        // Try the next supported container before giving up the capture.
        try {
          const recorder = this.recorder = new MediaRecorder(stream, {
            mimeType, videoBitsPerSecond: 9_000_000, audioBitsPerSecond: 128_000,
          })
          recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
          recorder.onstop = () => finish()
          recorder.onerror = this.failed
          recorder.start()
          return
        } catch {
          const recorder = this.recorder
          if (recorder) recorder.onstop = recorder.onerror = recorder.ondataavailable = null
          this.recorder = undefined
        }
      }
    } catch { /* Capture itself is unavailable. */ }
    finish('Video unavailable in this browser')
  }

  stop(cancel = false) {
    if (cancel) this.discard = true
    if (this.recorder?.state !== 'recording') return
    try { this.recorder.stop() } catch { this.failed?.() }
  }
}
