/** A distant, wordless beach crowd. Render once and reuse a short stereo
 * buffer so a big landing never allocates dozens of live voices. */
export function beachCrowd(ctx: BaseAudioContext): AudioBuffer {
  const rate = 22050
  const clip = ctx.createBuffer(2, Math.ceil(rate * 1.86), rate)
  const left = clip.getChannelData(0)
  const right = clip.getChannelData(1)
  let seed = 417
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

  // Overlapping vowels with independent timing, pitch and stereo placement.
  const wave = new Float32Array(1024)
  for (let i = 0; i < wave.length; i++) {
    const a = 2 * Math.PI * i / wave.length
    wave[i] = Math.sin(a) * 0.34 + Math.sin(2 * a) * 0.66 + Math.sin(3 * a) + Math.sin(4 * a) * 0.6
      + Math.sin(5 * a) * 0.36 + Math.sin(6 * a) * 0.18 + Math.sin(9 * a) * 0.10
  }
  for (let voice = 0; voice < 37; voice++) {
    const offset = Math.floor(random() ** 1.7 * rate * 0.48)
    const length = Math.floor((0.37 + random() * 0.97) * rate)
    const pitch = (152 + random() * 185) / rate * wave.length
    const pan = 0.04 + 0.92 * random()
    const bend = 0.13 + random() * 0.54
    const step = 2 / length
    let phase = random() * wave.length
    for (let i = 0; i < length; i++) {
      const x = i * step - 1
      const arch = 1 - x * x
      phase += pitch * (1 + bend * arch + 0.013 * random())
      const sample = wave[phase & 1023] * arch ** 2
      left[offset + i] += sample * (1 - pan)
      right[offset + i] += sample * pan
    }
  }
  // Short, scattered handclaps break up the sustained vowel band.
  for (let clap = 0; clap < 87; clap++) {
    const start = Math.floor((0.09 + random() * 1.65) * rate)
    const length = Math.floor(rate * (0.02 + random() * 0.065))
    const pan = random()
    let low = 0
    for (let i = 0; i < length; i++) {
      low += (random() * 2 - 1 - low) * 0.63
      const v = low * 3.7 * (1 - i / length) ** 3
      left[start + i] += (1 - pan) * v
      right[start + i] += pan * v
    }
  }
  let peak = 0
  for (let i = 0; i < left.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]))
  for (let i = 0; i < left.length; i++) {
    left[i] /= peak
    right[i] /= peak
  }
  return clip
}
