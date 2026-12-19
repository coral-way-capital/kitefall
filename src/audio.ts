import type { RideEvent, RideState } from './sim'

type Layer = { gain: GainNode; tone: BiquadFilterNode }
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** The board and wind are continuous filtered sources. Transients are scheduled
 * at takeoff, loop, catch and touchdown, including during instant replay. */
export class Soundscape {
  private context?: AudioContext
  private master!: GainNode
  private output!: DynamicsCompressorNode
  private tap?: MediaStreamAudioDestinationNode
  private music!: GainNode
  private noise!: AudioBuffer
  private wind!: Layer
  private chop!: Layer
  private spray!: Layer
  private hum!: GainNode
  private whistle!: OscillatorNode
  private echo!: DelayNode
  private step = 0
  private nextNote = 0
  private enabled = true
  private scoreOn = false

  start() {
    if (!window.AudioContext) return
    if (!this.context) this.setup()
    if (this.context?.state === 'suspended') void this.context.resume()
  }

  set(sound: boolean, music: boolean) {
    this.enabled = sound
    this.scoreOn = music
    if (!this.context) return
    this.master.gain.setTargetAtTime(sound ? 0.65 : 0, this.context.currentTime, 0.04)
    this.music.gain.setTargetAtTime(music ? 0.42 : 0, this.context.currentTime, 0.16)
  }

  capture() {
    if (!this.context || !this.enabled || !this.context.createMediaStreamDestination) return
    this.tap = this.context.createMediaStreamDestination()
    this.output.connect(this.tap)
    return this.tap.stream.getAudioTracks()[0]
  }

  stopCapture() {
    if (this.tap) this.output.disconnect(this.tap)
    this.tap = undefined
  }

  private setup() {
    const ctx = this.context = new AudioContext()
    this.master = ctx.createGain()
    this.music = ctx.createGain()
    const limiter = this.output = ctx.createDynamicsCompressor()
    limiter.threshold.value = -12
    limiter.ratio.value = 5
    this.music.connect(this.master)
    this.master.connect(limiter).connect(ctx.destination)
    this.echo = ctx.createDelay()
    const feedback = ctx.createGain()
    feedback.gain.value = 0.28
    this.echo.delayTime.value = 3 * 60 / 124 / 4
    this.echo.connect(feedback).connect(this.echo)
    feedback.connect(this.music)
    this.noise = ctx.createBuffer(2, ctx.sampleRate * 4, ctx.sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const wave = this.noise.getChannelData(channel)
      for (let i = 0; i < wave.length; i++) wave[i] = 2 * Math.random() - 1
    }
    const layer = (type: BiquadFilterType, q: number): Layer => {
      const source = ctx.createBufferSource()
      source.buffer = this.noise
      source.loop = true
      const gain = ctx.createGain()
      gain.gain.value = 0
      const tone = ctx.createBiquadFilter()
      tone.type = type
      tone.Q.value = q
      source.connect(tone).connect(gain).connect(this.master)
      source.start(0, 3 * Math.random())
      return { gain, tone }
    }
    this.wind = layer('lowpass', 0.5)
    this.chop = layer('bandpass', 0.95)
    this.spray = layer('highpass', 0.28)
    this.hum = ctx.createGain()
    this.hum.gain.value = 0
    this.whistle = ctx.createOscillator()
    this.whistle.connect(this.hum).connect(this.master)
    this.whistle.start()
    this.set(this.enabled, this.scoreOn)
  }

  private note(start: number, frequency: number, end: number, volume: number, duration: number,
    shape: OscillatorType = 'sine', output = this.master, delay = false) {
    const ctx = this.context!
    const oscillator = ctx.createOscillator()
    oscillator.type = shape
    oscillator.frequency.setValueAtTime(frequency, start)
    oscillator.frequency.exponentialRampToValueAtTime(end, start + duration * 0.68)
    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0, start)
    amp.gain.linearRampToValueAtTime(volume, start + 0.008)
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    oscillator.connect(amp).connect(output)
    if (delay) amp.connect(this.echo)
    oscillator.start(start)
    oscillator.stop(start + duration + 0.02)
  }

  private hiss(start: number, from: number, to: number, volume: number,
    attack: number, duration: number, output = this.master, pan = 0) {
    const ctx = this.context!
    const noise = ctx.createBufferSource()
    noise.buffer = this.noise
    const tone = ctx.createBiquadFilter()
    tone.type = 'bandpass'
    tone.Q.value = 1.1
    tone.frequency.setValueAtTime(from, start)
    tone.frequency.exponentialRampToValueAtTime(to, start + duration)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(volume, start + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    const position = ctx.createStereoPanner()
    position.pan.setValueAtTime(-pan, start)
    position.pan.linearRampToValueAtTime(pan, start + duration * 0.75)
    noise.connect(tone).connect(gain).connect(position).connect(output)
    noise.start(start, Math.random() * 1.5, duration)
  }

  ui(confirm = false) {
    if (!this.context || !this.enabled) return
    const time = this.context.currentTime
    this.note(time, confirm ? 392 : 650, confirm ? 490 : 510, 0.082, 0.11, 'triangle')
    this.hiss(time, 4500, 1200, 0.065, 0.006, 0.055)
    if (confirm) this.note(time + 0.065, 587, 587, 0.08, 0.24)
  }

  event(e: RideEvent, tack: number) {
    if (!this.context || !this.enabled) return
    const time = this.context.currentTime
    switch (e.type) {
      case 'jump':
        this.hiss(time, 1050, 5000, 0.58, 0.05, 0.78)
        this.note(time, 110, 32, 0.31, 0.41)
        break
      case 'loop':
        this.hiss(time, 160, 1600, 0.75, 0.52, 1.35, this.master, tack * 0.82)
        this.hiss(time + 0.33, 600, 110, 1.4, 0.23, 0.96)
        break
      case 'catch':
        this.note(time, 152, 52, 0.2, 0.27)
        this.hiss(time, 3500, 280, 0.26, 0.016, 0.34)
        break
      case 'crash':
      case 'land': {
        const failed = e.type === 'crash'
        this.note(time, failed ? 71 : 129, 38, 0.42, 0.48)
        this.hiss(time, 3600, 380, failed ? 1.3 : 0.9, 0.06, failed ? 1.55 : 0.83)
        this.hiss(time + 0.055, 530, 175, failed ? 1.8 : 1, 0.055, 0.68)
        if (!failed && e.quality === 'perfect') {
          for (const [i, n] of [74, 81, 86].entries()) {
            this.note(time + 0.23 + i * 0.064, hz(n), hz(n), 0.07, 0.44)
          }
        }
        break
      }
      case 'roll':
      case 'tack':
        this.hiss(time, 540, 2200, 0.24, 0.18, 0.68, this.master, tack * 0.66)
        break
      case 'unhook':
      case 'pass':
      case 'grab':
      case 'boardOff':
        this.hiss(time, 3600, 820, 0.14, 0.01, 0.12)
        this.note(time, 280, 105, 0.12, 0.14, 'triangle')
        break
    }
  }

  private playBeat(time: number, index: number, flying: boolean) {
    const bass = [38, 34, 41, 36][Math.floor(index / 32) % 4]
    const beat = index % 16
    const level = flying ? 0.55 : 1
    if (beat % 4 === 0) this.note(time, 153, 40, 0.66 * level, 0.27, 'sine', this.music)
    if (beat % 8 === 4) this.hiss(time, 2300, 800, 0.35 * level, 0.012, 0.2, this.music)
    if (beat % 4 === 2 || beat === 15) this.hiss(time, 9850, 6000, 0.106 * level, 0.002, 0.098, this.music)
    if ([2, 6, 9, 11, 14].includes(beat)) {
      this.note(time, hz(bass), hz(bass), 0.43 * level, 0.29, 'triangle', this.music)
    }
    const degree = [0, 7, 15, 19, 22, 19, 15, 7][Math.floor(index / 3) % 8]
    if (index % 3 === 0) {
      const midi = bass + 12 + degree + (bass === 34 && degree === 15 ? 1 : 0)
      this.note(time, hz(midi), hz(midi), flying ? 0.21 : 0.14, 0.62, 'triangle', this.music, true)
    }
  }

  update(state: RideState | null) {
    if (!this.context) return
    const now = this.context.currentTime
    const playing = this.enabled && state !== null
    const water = state && state.phase !== 'air' ? 1 - state.crash : 0
    const speed = playing ? Math.min(1.6, state.speed / 11) : 0
    const power = playing ? state.tension : 0
    const volume = playing ? (0.4 + state.wind / 56) * (1 - state.crash * 0.88) : 0
    const movement = playing ? 0.95 + 0.09 * Math.sin(31 * state.time) + 0.12 * Math.cos(21 * state.time) : 0
    this.wind.gain.gain.setTargetAtTime(volume * (0.48 + 0.19 * power), now, 0.14)
    this.wind.tone.frequency.setTargetAtTime(290 + 210 * power + 130 * speed, now, 0.07)
    this.chop.gain.gain.setTargetAtTime(water * speed * 0.23 * movement, now, 0.08)
    this.chop.tone.frequency.setTargetAtTime(890 + movement * 290, now, 0.085)
    this.spray.gain.gain.setTargetAtTime(speed * water * (0.045 + 0.062 * (state?.edge ?? 0)) * movement, now, 0.06)
    this.spray.tone.frequency.setTargetAtTime(3600 + movement * 1000, now, 0.08)
    this.whistle.frequency.setTargetAtTime(365 + power * 210 + movement * 65, now, 0.09)
    this.hum.gain.setTargetAtTime(Math.min(0.027, 0.009 * power ** 3), now, 0.17)
    if (playing && this.scoreOn) {
      if (this.nextNote < now - 0.18) this.nextNote = now
      while (this.nextNote < now + 0.12) {
        this.playBeat(Math.max(now, this.nextNote), this.step++, state.phase === 'air')
        this.nextNote += 60 / (124 * 4)
      }
    }
  }
}
