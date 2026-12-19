import type { RideEvent, RideState } from './sim'
import { beachCrowd } from './audio/crowd'

type Layer = { gain: GainNode; tone: BiquadFilterNode }
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
const clamp = (t: number) => Math.max(0, Math.min(1, t))
const beatLength = 60 / 124

/** The board and wind are continuous filtered sources. Transients are scheduled
 * at takeoff, loop, catch and touchdown, including during instant replay. */
export class Soundscape {
  private context?: AudioContext
  private master!: GainNode
  private output!: DynamicsCompressorNode
  private tap?: MediaStreamAudioDestinationNode
  private music!: GainNode
  private noise!: AudioBuffer
  private crowd?: AudioBuffer
  private wind!: Layer
  private chop!: Layer
  private spray!: Layer
  private rush!: Layer
  private swish!: Layer
  private canopy!: StereoPannerNode
  private board!: StereoPannerNode
  private hum!: GainNode
  private whistle!: OscillatorNode
  private echo!: DelayNode
  private step = 0
  private nextNote = 0
  private enabled = true
  private scoreOn = false
  private competing = false
  private lastCrowd = -10
  private lastPodium = -10
  private lastCount = -1
  private lastCountTime = -10
  private duckUntil = -1
  private musicLevel = 0
  private previousTime = -1
  private previousAir = false
  private previousLoop = 0
  private previousTurn = 0
  private previousRoll = 0
  private previousBoard = 0
  private previousGrip = 0
  private previousSlack = 0
  private previousRide = -1

  start() {
    if (typeof window === 'undefined' || !window.AudioContext) return
    if (!this.enabled) return
    try {
      if (!this.context) this.setup()
      const ctx = this.context
      // Safari may leave a context interrupted after a call. Resume only
      // from a user gesture and allow a later interaction to retry.
      if (ctx && (ctx.state === 'suspended' || String(ctx.state) === 'interrupted')) {
        void ctx.resume().catch(() => {})
      }
    } catch {
      const ctx = this.context
      this.context = undefined
      if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {})
    }
  }

  set(sound: boolean, music: boolean) {
    this.enabled = sound
    this.scoreOn = music
    if (!this.context) return
    this.master.gain.setTargetAtTime(sound ? 0.65 : 0, this.context.currentTime, 0.04)
    if (!sound || !music) this.fadeMusic(0, this.context.currentTime)
  }

  capture() {
    if (!this.context || !this.enabled || !this.context.createMediaStreamDestination) return
    this.stopCapture()
    this.tap = this.context.createMediaStreamDestination()
    this.output.connect(this.tap)
    return this.tap.stream.getAudioTracks()[0]
  }

  stopCapture() {
    if (this.tap) {
      this.output.disconnect(this.tap)
      for (const track of this.tap.stream.getAudioTracks()) track.stop()
    }
    this.tap = undefined
  }

  private setup() {
    const ctx = this.context = new AudioContext()
    this.master = ctx.createGain()
    this.music = ctx.createGain()
    this.master.gain.value = this.enabled ? 0.65 : 0
    this.music.gain.value = 0
    const limiter = this.output = ctx.createDynamicsCompressor()
    limiter.threshold.value = -12
    limiter.ratio.value = 5
    limiter.knee.value = 16
    limiter.attack.value = 0.003
    limiter.release.value = 0.18
    this.music.connect(this.master)
    const cutoff = ctx.createBiquadFilter()
    cutoff.type = 'highpass'
    cutoff.frequency.value = 33
    this.master.connect(cutoff).connect(limiter).connect(ctx.destination)
    this.echo = ctx.createDelay()
    const feedback = ctx.createGain()
    feedback.gain.value = 0.28
    this.echo.delayTime.value = 3 * beatLength / 4
    this.echo.connect(feedback).connect(this.echo)
    feedback.connect(this.music)
    this.noise = ctx.createBuffer(2, ctx.sampleRate * 4, ctx.sampleRate)
    for (let channel = 0; channel < 2; channel++) {
      const wave = this.noise.getChannelData(channel)
      for (let i = 0; i < wave.length; i++) wave[i] = 2 * Math.random() - 1
    }
    const layer = (type: BiquadFilterType, q: number, output: AudioNode = this.master): Layer => {
      const source = ctx.createBufferSource()
      source.buffer = this.noise
      source.loop = true
      const gain = ctx.createGain()
      gain.gain.value = 0
      const tone = ctx.createBiquadFilter()
      tone.type = type
      tone.Q.value = q
      source.connect(tone).connect(gain).connect(output)
      source.start(0, 3 * Math.random())
      return { gain, tone }
    }
    this.board = ctx.createStereoPanner()
    this.canopy = ctx.createStereoPanner()
    this.board.connect(this.master)
    this.canopy.connect(this.master)
    this.wind = layer('lowpass', 0.5)
    this.chop = layer('bandpass', 0.95, this.board)
    this.spray = layer('bandpass', 0.42, this.board)
    this.rush = layer('bandpass', 1.35, this.canopy)
    this.swish = layer('bandpass', 1.2, this.board)
    this.hum = ctx.createGain()
    this.hum.gain.value = 0
    this.whistle = ctx.createOscillator()
    this.whistle.connect(this.hum).connect(this.master)
    this.whistle.start()
    if (this.competing && this.enabled) this.crowd = beachCrowd(ctx)
    this.set(this.enabled, this.scoreOn)
  }

  private note(start: number, frequency: number, end: number, volume: number, duration: number,
    shape: OscillatorType = 'sine', output = this.master, delay = false, attack = 0.008) {
    const ctx = this.context!
    const oscillator = ctx.createOscillator()
    oscillator.type = shape
    oscillator.frequency.setValueAtTime(frequency, start)
    oscillator.frequency.exponentialRampToValueAtTime(end, start + duration * 0.68)
    const amp = ctx.createGain()
    amp.gain.setValueAtTime(0, start)
    amp.gain.linearRampToValueAtTime(volume, start + attack)
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    oscillator.connect(amp).connect(output)
    if (delay) amp.connect(this.echo)
    oscillator.start(start)
    oscillator.stop(start + duration + 0.02)
  }

  private hiss(start: number, from: number, to: number, volume: number,
    attack: number, duration: number, output = this.master, pan = 0, q = 1.1) {
    const ctx = this.context!
    const noise = ctx.createBufferSource()
    noise.buffer = this.noise
    const tone = ctx.createBiquadFilter()
    tone.type = 'bandpass'
    tone.Q.value = q
    tone.frequency.setValueAtTime(from, start)
    tone.frequency.exponentialRampToValueAtTime(to, start + duration)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(volume, start + attack)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    noise.connect(tone).connect(gain)
    if (pan) {
      const position = ctx.createStereoPanner()
      position.pan.setValueAtTime(-pan, start)
      position.pan.linearRampToValueAtTime(pan, start + duration * 0.75)
      gain.connect(position).connect(output)
    } else gain.connect(output)
    noise.start(start, Math.random() * 1.5, duration)
  }

  ui(confirm = false) {
    if (!this.context || !this.enabled) return
    const time = this.context.currentTime
    this.note(time, confirm ? 392 : 650, confirm ? 490 : 510, 0.082, 0.11, 'triangle')
    this.hiss(time, 4500, 1200, 0.065, 0.006, 0.055)
    if (confirm) this.note(time + 0.065, 587, 587, 0.08, 0.24)
  }

  competition(active: boolean) {
    if (active === this.competing) return
    this.competing = active
    this.lastCount = -1
    if (active) this.lastCrowd = this.lastPodium = -10
    if (active && this.context && this.enabled) this.crowd ??= beachCrowd(this.context)
  }

  /** A double heartbeat for each numeral. The open fifth marks the release. */
  countIn(count: number) {
    if (!this.context || !this.enabled || !Number.isInteger(count) || count < 0 || count > 5) return
    const t = this.context.currentTime
    if (count === this.lastCount && t < this.lastCountTime + 0.7) return
    this.lastCount = count
    this.lastCountTime = t
    this.duckUntil = t + 0.6
    if (count) {
      const pulse = 0.11 + 0.016 * Math.min(3, count)
      const key = hz([0, 69, 65, 62, 57, 53][count])
      this.note(t, 110, 47, 0.38, 0.31)
      this.note(t + pulse, 96, 54, 0.27, 0.23)
      this.note(t + 0.002, key, key * 0.994, 0.117, 0.28, 'triangle')
      this.hiss(t, 1900, 520, 0.13, 0.005, 0.085)
      return
    }
    this.note(t, 157, 45, 0.38, 0.48)
    this.hiss(t, 740, 4900, 0.25, 0.08, 0.52)
    for (const [i, midi] of [74, 81, 86].entries()) {
      this.note(t + i * 0.044, hz(midi), hz(midi), 0.136 - i * 0.022, 0.72, 'sine')
    }
  }

  private cheer(time: number, strength: number) {
    if (!this.context || time < this.lastCrowd + 2.5) return
    this.lastCrowd = time
    const ctx = this.context
    const source = ctx.createBufferSource()
    source.buffer = this.crowd ??= beachCrowd(ctx)
    source.playbackRate.value = 0.92 + strength * 0.13
    const level = ctx.createGain()
    level.gain.value = 0.06 + 0.14 * strength
    source.connect(level).connect(this.master)
    source.start(time)
    this.hiss(time, 410, 1290, 0.19 + strength * 0.09, 0.24, 1.7, this.master, 0, 0.72)
  }

  podium(place: number) {
    if (!this.context || !this.enabled || !Number.isInteger(place) || place < 1) return
    const t = this.context.currentTime
    if (t < this.lastPodium + 1.6) return
    this.lastPodium = t
    this.duckUntil = t + 1.5
    if (place > 3) {
      this.note(t, hz(62), hz(62), 0.10, 0.48, 'triangle')
      this.note(t + 0.12, hz(57), hz(57), 0.10, 0.64)
      return
    }
    const melody = place === 1 ? [62, 69, 72, 77, 76, 74] : place === 2 ? [62, 65, 72, 69] : [57, 62, 65]
    const lengths = [0, 0.124, 0.247, 0.49, 0.72, 0.84]
    this.cheer(t + 0.12, place === 1 ? 1 : 0.42)
    this.note(t, 125, 55, 0.33, 0.46)
    this.note(t + 0.06, hz(50), hz(50), 0.13, 1.32, 'triangle', this.master, false, 0.075)
    for (const [i, key] of melody.entries()) {
      const at = t + lengths[i]
      const f = hz(key)
      const last = i === melody.length - 1
      this.note(at, f, f, 0.16, last ? 1.26 : 0.59)
      this.note(at, f * 2.003, f * 2, 0.044, last ? 0.97 : 0.4, 'triangle')
    }
  }

  private fadeMusic(level: number, now: number) {
    if (level === this.musicLevel) return
    this.musicLevel = level
    this.music.gain.setTargetAtTime(level, now, level ? 0.13 : 0.054)
  }

  event(e: RideEvent, tack: number, state?: RideState) {
    if (!this.context || !this.enabled) return
    const time = this.context.currentTime
    switch (e.type) {
      case 'jump':
        if (state?.unhooked ?? e.name === 'Unhooked Pop') {
          // The fast unhooked release cuts a short fan off the tail.
          const pop = .45 + .55 * (state?.load ?? 1)
          this.hiss(time, 1820, 5750, .6 * pop, .009, .24, this.master, -.57 * tack)
          this.hiss(time + .024, 680, 175, .52 * pop, .012, .32)
          this.note(time, 152, 52, .25 * pop, .17)
          break
        }
        // Rail release, then a sheet of water falling away behind the board.
        this.hiss(time, 1150, 4550, 0.45, 0.036, 0.62, this.master, -tack * 0.46)
        this.hiss(time + 0.062, 320, 150, 0.58, 0.07, 0.57)
        this.note(time, 117, 40, 0.28, 0.39)
        break
      case 'loop': {
        const high = e.name === 'Heliloop'
        const direction = e.name === 'Contra Loop' ? -tack : tack
        // Only the bar input is a one-shot. The moving canopy and pressure
        // sweep below are linked to the real arc, including slow replays.
        this.hiss(time, high ? 1060 : 490, high ? 3800 : 1380,
          high ? 0.24 : 0.37, 0.085, 0.53, this.master, direction * 0.7)
        this.note(time, high ? 435 : 209, high ? 683 : 95, 0.068, 0.15, 'triangle')
        break
      }
      case 'catch':
        this.hiss(time, 4600, 680, 0.31, 0.009, 0.29, this.master, -tack * 0.36)
        this.note(time, 159, 60, 0.22, 0.29)
        this.note(time + 0.018, 670, 887, 0.061, 0.23, 'triangle')
        this.hiss(time + 0.045, 850, 3200, 0.17, 0.07, 0.55)
        break
      case 'crash':
      case 'land': {
        const failed = e.type === 'crash'
        const force = clamp((e.impact + 0.37 * e.speed - 5) / 10)
        const clean = e.quality === 'perfect' || e.quality === 'clean'
        this.duckUntil = time + (failed ? 0.83 : 0.46)
        this.note(time, failed ? 76 : 129, 38, 0.24 + force * 0.14, 0.45)
        this.hiss(time, 3450, 530, failed ? 0.94 : 0.48 + 0.26 * force,
          0.039, failed ? 1.5 : 0.76, this.master, tack * 0.35)
        this.hiss(time + 0.044, 620, 162, failed ? 1.18 : 0.72, 0.063, 0.71)
        if (failed) {
          this.hiss(time + 0.18, 255, 95, 0.91, 0.09, 1.52)
          this.note(time + 0.31, 88, 46, 0.12, 0.57)
          break
        }
        this.hiss(time + 0.104, 6200, 3250, 0.10 + 0.08 * force, 0.061, 0.7, this.master, -tack * 0.62)
        if (clean && this.competing && (e.points >= 1700 || e.peak >= 15 || e.passes === 2)) {
          this.cheer(time + 0.19, clamp(0.22 + (e.points - 1500) / 3900 + e.peak / 68))
        }
        if (e.quality === 'perfect') {
          for (const [i, n] of [74, 81, 86].entries()) {
            this.note(time + 0.23 + i * 0.064, hz(n), hz(n), 0.052 - i * 0.006, 0.44)
          }
        }
        break
      }
      case 'roll':
        this.hiss(time, 920, 2230, 0.122, 0.036, 0.31, this.master, tack * 0.43)
        break
      case 'tack':
        this.hiss(time, 620, 2640, 0.27, 0.34, 1.17, this.master, tack * 0.73)
        break
      case 'pass':
        this.hiss(time, 3970, 690, 0.26, 0.006, 0.14)
        this.note(time, 323, 127, 0.164, 0.16, 'triangle')
        this.note(time + 0.029, 1330, 1140, 0.045, 0.09)
        break
      case 'boardOff':
        this.hiss(time, 2120, 470, 0.18, 0.009, 0.21, this.master, -tack * 0.42)
        this.note(time, 239, 92, 0.17, 0.18, 'triangle')
        break
      case 'grab':
        this.hiss(time, 1290, 620, 0.21, 0.007, 0.14)
        this.note(time, 186, 102, 0.14, 0.16, 'triangle')
        break
      case 'unhook':
        // Bar slides to the spreader first. The hook itself only clicks
        // once the rider actually takes or returns the load.
        this.hiss(time, 1540, 2950, .11, .016, .125)
        break
    }
  }
  /** Original 124 BPM score in D minor. A 16-bar phrase opens into a
   * percussion break. During flight the pulse drops behind the plucked lead. */
  private playBeat(time: number, index: number, flying: boolean) {
    const bar = Math.floor(index / 16) % 16
    const beat = index % 16
    const chord = Math.floor(bar / 2) % 4
    const bass = [38, 34, 41, 36][chord]
    const level = (flying ? 0.48 : 1) * (bar === 15 ? 0.56 : 1)
    const space = bar >= 12 && bar <= 13
    const swing = beat % 2 ? 0.012 : 0
    if (beat % 4 === 0 && (!space || beat === 0)) {
      this.note(time, 143, 42, 0.61 * level, 0.27, 'sine', this.music)
      this.hiss(time, 2100, 410, 0.091 * level, 0.003, 0.08, this.music)
    }
    if (beat % 8 === 4 && !space) {
      this.hiss(time, 1850, 780, 0.35 * level, 0.009, 0.18, this.music)
      this.hiss(time + 0.024, 3550, 1250, 0.14 * level, 0.005, 0.19, this.music)
    }
    if (beat % 4 === 2 || (bar % 2 && beat === 15)) {
      this.hiss(time + swing, 8860, 5200, 0.09 * level, 0.003, beat === 10 ? 0.18 : 0.084, this.music)
    }
    if ([2, 6, 9, 11, 14].includes(beat) && !space) {
      const key = beat === 11 && bar % 2 ? bass + 7 : bass
      this.note(time + swing, hz(key), hz(key), 0.39 * level, 0.29, 'triangle', this.music)
    }
    if (beat === 0) {
      const thirds = [15, 16, 16, 17]
      const sevenths = [22, 23, 23, 22]
      for (const degree of [thirds[chord], sevenths[chord]]) {
        const f = hz(bass + degree)
        this.note(time, f, f * 1.002, space ? 0.12 : 0.076, 2.23, 'sine', this.music, false, 0.23)
      }
    }
    // Leave room for a wash of echo at the end of each two-bar question.
    const offsets = bar % 2 ? [1, 6, 10] : [0, 3, 7, 11, 14]
    const phrase = bar % 2 ? [69, 65, 62] : [62, 69, 72, 77, 76]
    const i = offsets.indexOf(beat)
    if (i < 0 || (bar === 15 && i > 0)) return
    const midi = phrase[i] + (bar >= 8 && i === 1 ? 3 : 0)
    const f = hz(midi)
    const gain = (flying ? 0.176 : 0.144) * (i === 0 ? 1 : 0.82)
    this.note(time + swing, f, f, gain, 0.71, 'triangle', this.music, true)
  }

  update(state: RideState | null) {
    if (!this.context) return
    const now = this.context.currentTime
    const playing = this.enabled && state !== null
    const flying = playing && state.phase === 'air'
    const dt = now - this.previousTime
    if (!playing && this.previousTime < 0 && !this.musicLevel) return
    if (playing && dt >= 0 && dt < 1 / 75 && this.previousAir === flying) return

    if (playing && this.scoreOn) {
      this.fadeMusic(now < this.duckUntil ? 0.25 : 0.45, now)
      if (this.nextNote < now - 0.075) this.nextNote = now
      while (this.nextNote < now + 0.12) {
        this.playBeat(Math.max(now, this.nextNote), this.step++, flying)
        this.nextNote += beatLength / 4
      }
    } else this.fadeMusic(0, now)

    if (!playing) {
      for (const layer of [this.wind, this.chop, this.spray, this.rush, this.swish]) {
        layer.gain.gain.setTargetAtTime(0, now, 0.06)
      }
      this.hum.gain.setTargetAtTime(0, now, 0.05)
      this.previousTime = -1
      this.previousAir = false
      this.previousLoop = 0
      this.previousRide = -1
      return
    }

    const s = state
    const water = flying ? 0 : 1 - s.crash
    const speed = Math.min(1.65, s.speed / 11)
    const airspeed = clamp((Math.hypot(s.speed, s.vy) - 6) / 17)
    const volume = (0.36 + s.wind / 63) * (1 - s.crash * 0.86)
    const wake = 0.87 + 0.083 * Math.sin(31 * s.time) + 0.102 * Math.cos(21 * s.time)
      + 0.056 * Math.sin(7.4 * s.time + s.x * 0.82)
    const gust = 1 + 0.071 * Math.sin(1.62 * s.time) + 0.053 * Math.sin(3.25 * s.time + s.z * 0.088)
    const pull = Math.sin(s.loopProgress * Math.PI) ** 2
    const dive = pull * clamp((69 - s.kiteAngle) / 60)
    const turn = (s.spinYaw ?? 0) + s.passYaw
    const continuous = this.previousAir && flying && dt > 0 && dt < 0.14
    const spin = continuous ? (turn - this.previousTurn) / dt : 0
    const roll = continuous ? (s.roll - this.previousRoll) / dt : 0
    const board = continuous ? ((s.boardRotation ?? 0) - this.previousBoard) / dt : 0
    const action = clamp(Math.hypot(spin, roll, board) / 12)
    if (continuous && s.loopProgress > 0.34 && this.previousLoop <= 0.34 && s.kiteAngle < 45) {
      this.note(now, 122, 48, 0.20, 0.38)
      this.hiss(now, 490, 92, 0.79, 0.135, 0.71)
    }

    const advancing = this.previousRide >= 0 && s.time > this.previousRide && s.time - this.previousRide < .22
    if (advancing && s.phase === 'ride' && (s.hookBlend >= .5) !== (this.previousGrip >= .5)) {
      const latch = s.hookBlend < .5
      this.hiss(now, 3170, 1280, .16, .006, .09)
      this.note(now, latch ? 310 : 380, latch ? 106 : 185, .105, .11, 'triangle')
      if (latch) this.note(now + .029, 757, 558, .055, .10)
    }
    const slack = flying && s.unhooked ? s.slack : 0
    if (advancing && continuous && s.unhooked) {
      if (slack > .4 && this.previousSlack <= .4) {
        this.hiss(now, 3150, 550, .093, .007, .135, this.master, -.27 * s.tack)
      } else if (slack < .22 && this.previousSlack >= .22 && s.load > .62) {
        // Lines pick up again, independently of the board impact.
        this.note(now, 183, 94, .091, .125, 'triangle')
        this.hiss(now, 721, 2450, .12, .013, .135, this.master, .35 * s.tack)
      }
    }
    this.previousSlack = slack
    this.previousGrip = s.hookBlend
    this.previousRide = s.time
    const wind = volume * gust * (0.29 + 0.16 * s.tension + airspeed * 0.098) * (1 - .37 * slack)
    this.wind.gain.gain.setTargetAtTime(wind, now, slack > .2 ? .037 : .14)
    this.wind.tone.frequency.setTargetAtTime(215 + 184 * s.tension + 135 * airspeed, now, 0.08)
    this.chop.gain.gain.setTargetAtTime(water * speed * 0.181 * wake, now, 0.052)
    this.chop.tone.frequency.setTargetAtTime(510 + wake * 315 + 231 * speed, now, 0.07)
    this.spray.gain.gain.setTargetAtTime(speed * water * (0.036 + 0.066 * s.edge) * wake, now, 0.055)
    this.spray.tone.frequency.setTargetAtTime(2620 + wake * 1250 + speed * 460, now, 0.078)
    this.rush.gain.gain.setTargetAtTime(
      (0.087 * airspeed ** 2 + pull * 0.16 + dive * 0.48) * (1 - s.crash), now, 0.055)
    const rushFrequency = Math.max(140, 410 + 1160 * airspeed + pull * 1430 - dive * 2050)
    this.rush.tone.frequency.setTargetAtTime(rushFrequency, now, 0.052)
    this.canopy.pan.setTargetAtTime(s.kx * (pull ? 0.88 : 0.31), now, 0.044)
    this.swish.gain.gain.setTargetAtTime(0.205 * action, now, 0.032)
    this.swish.tone.frequency.setTargetAtTime(625 + 1170 * action + 68 * Math.min(12, Math.abs(board)), now, 0.04)
    const side = flying ? Math.tanh((spin + s.tack * roll) / 9) * 0.56 : -0.21 * s.tack + 0.11 * s.steer
    this.board.pan.setTargetAtTime(side, now, 0.056)
    this.whistle.frequency.setTargetAtTime(238 + 230 * s.tension + 123 * airspeed + 270 * pull, now, 0.087)
    const strain = .004 * s.tension ** 3 + .014 * pull + .008 * water * s.load + .003 * s.hookBlend * s.tension
    this.hum.gain.setTargetAtTime(strain * (1 - slack), now, slack > .2 ? .026 : .082)
    this.previousTime = now
    this.previousAir = flying
    this.previousLoop = s.loopProgress
    this.previousTurn = turn
    this.previousRoll = s.roll
    this.previousBoard = s.boardRotation ?? 0
  }
}
