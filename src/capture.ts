import type { Soundscape } from './audio'

const mimeTypes = [
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
]
export function videoType() {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return ''
  return mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || ''
}

export function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  const suffix = blob.type.includes('json') ? 'json' : blob.type.includes('png') ? 'png' :
    blob.type.includes('mp4') ? 'mp4' : 'webm'
  link.download = 'Kitefall-' + name.replace(/[^a-z0-9]+/gi, '-') + '.' + suffix
  link.href = URL.createObjectURL(blob)
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Copy the WebGL color buffer while it is still available in this frame. */
export function savePhoto(canvas: HTMLCanvasElement, name: string) {
  return new Promise<void>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) return reject(new Error('The frame was unavailable'))
      download(blob, name)
      resolve()
    }, 'image/png')
  })
}

export class Recording {
  private recorder?: MediaRecorder
  private discard = false

  get active() { return !!this.recorder }

  start(canvas: HTMLCanvasElement, audio: Soundscape, name: string, done: (result: string) => void) {
    if (this.active) return
    this.discard = false
    let stream: MediaStream | undefined
    const chunks: Blob[] = []
    const release = () => {
      stream?.getTracks().forEach(track => track.stop())
      audio.stopCapture()
      this.recorder = undefined
    }
    try {
      stream = canvas.captureStream(30)
      const track = audio.capture()
      if (track) stream.addTrack(track)
      const recorder = this.recorder = new MediaRecorder(stream, {
        mimeType: videoType(), videoBitsPerSecond: 9_000_000, audioBitsPerSecond: 128_000,
      })
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      recorder.onstop = () => {
        release()
        if (this.discard) return done('Recording cancelled')
        if (!chunks.length) return done('Video unavailable')
        download(new Blob(chunks, { type: recorder.mimeType || chunks[0].type }), name)
        done('Replay saved')
      }
      recorder.onerror = () => {
        recorder.onstop = null
        release()
        done('Could not record video')
      }
      recorder.start()
    } catch {
      release()
      done('Video unavailable in this browser')
    }
  }

  stop(cancel = false) {
    this.discard = cancel
    if (this.recorder?.state === 'recording') this.recorder.stop()
  }
}
