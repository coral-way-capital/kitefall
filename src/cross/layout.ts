export interface Gate {
  x: number
  z: number
  width: number
  jump: boolean
}

export const start: Gate = { x: 17, z: 0, width: 20, jump: false }

// Longer downwind reaches after each jump leave space to ride out the landing.
export const gates: Gate[] = [
  { x: 54, z: 0, width: 23, jump: false },
  { x: 116, z: -19, width: 19, jump: false },
  { x: 181, z: 11, width: 18, jump: false },
  { x: 245, z: 14, width: 21, jump: true },
  { x: 345, z: -16, width: 20, jump: false },
  { x: 413, z: 13, width: 18, jump: false },
  { x: 472, z: 5, width: 20, jump: true },
  { x: 572, z: -22, width: 19, jump: false },
  { x: 640, z: 3, width: 18, jump: false },
  { x: 703, z: 18, width: 20, jump: true },
  { x: 802, z: -10, width: 19, jump: false },
  { x: 873, z: 12, width: 22, jump: false },
]

export function centerAt(gate: Gate, time: number) {
  return gate.z + 0.62 * Math.sin(0.51 * time + 0.37 * gate.x)
}
