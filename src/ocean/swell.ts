import type { Spot } from '../catalog'

export const swell = { lagoon: 0.83, cape: 2.95, sunset: 1.48, progreso: 1.08 } as const satisfies Record<Spot, number>

// Wavelength in metres, angle from downwind in degrees and amplitude in
// metres. Deep-water dispersion sets each wave's angular frequency.
export const waves = [
  [21.5, 17, 0.072],
  [11.2, -23, 0.056],
  [6.3, 5, 0.042],
  [4.4, 37, 0.025],
  [2.73, -39, 0.018],
  [1.79, 22, 0.012],
  [1.13, -8, 0.007],
].map(([wavelength, degrees, amplitude]) => {
  const k = 2 * Math.PI / wavelength
  const angle = degrees * (Math.PI / 180)
  return { kx: k * Math.sin(angle), kz: -k * Math.cos(angle), omega: Math.sqrt(9.81 * k), amplitude } as const
})

/** Surface elevation at a world position in metres, given elapsed seconds. */
export function waveHeight(spot: Spot, x: number, z: number, time: number): number {
  let elevation = 0
  for (let i = 0; i < waves.length; i++) {
    const wave = waves[i]
    const h = Math.sin(wave.kx * x + wave.kz * z - time * wave.omega + i * 2.377)
    elevation += wave.amplitude * (h + 0.2 * (h * h - 0.5))
  }
  return elevation * swell[spot]
}

function smooth(a: number, b: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Fraction of the available kicker boost on a moving wave's rising face. */
export function kicker(spot: Spot, x: number, z: number, time: number, vx: number, vz: number): number {
  const lip = 0.045
  const speed2 = vx * vx + vz * vz
  if (speed2 <= 3 * 3) return 0
  const height = waveHeight(spot, x, z, time)
  if (height <= lip) return 0

  // Follow the board through space AND time. The short centered interval
  // averages the chop under the rail while retaining the larger wave's lip.
  const dt = 0.08
  const before = waveHeight(spot, x - vx * dt, z - vz * dt, time - dt)
  const after = waveHeight(spot, x + vx * dt, z + vz * dt, time + dt)
  const rise = (after - before) / (2 * dt)
  // Wave energy scales with squared amplitude. Cap it in heavy swell.
  const energy = Math.min(1, 0.2 * swell[spot] ** 2)
  return energy * smooth(3 * 3, 9 * 9, speed2) * smooth(lip, 0.19, height) * smooth(0.05, 0.90, rise)
}
