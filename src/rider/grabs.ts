import type { Point } from './forms'

// Measured in the rider's hip frame on a right-going reach. Mirror X, yaw
// and bank on the return leg. Positive Z is the heel edge of the board.
export interface GrabPose {
  hand: 1 | -1
  rail: Point
  deck: Point
  angles: Point
  chest: Point
  knee: Point
}

export const grabs = {
  tail: {
    hand: -1, rail: [-.662, .064, .06], deck: [-.052, -.397, -.256],
    angles: [-.72, .24, -.66], chest: [-.13, -.26, .34], knee: [.6, .27, -.84],
  },
  nose: {
    hand: 1, rail: [.662, .064, -.06], deck: [.041, -.451, -.239],
    angles: [-.46, -.22, .87], chest: [-.18, -.2, -.32], knee: [.65, .38, -.8],
  },
  indy: {
    hand: -1, rail: [-.067, .015, -.204], deck: [-.058, -.209, -.411],
    angles: [1.13, .44, -.19], chest: [-.36, -.14, .25], knee: [.68, 1.06, -.53],
  },
  mute: {
    // Push the toe edge forward and reach inside the lead knee. Even a
    // fully tweaked grab keeps the shin on the deck side of the rail.
    hand: 1, rail: [.066, .015, -.204], deck: [.165, -.20, -.538],
    angles: [1.03, .02, .11], chest: [-.65, -.50, .14], knee: [.89, 1.4, .18],
  },
  melon: {
    hand: 1, rail: [.116, .015, .202], deck: [.13, -.245, -.33],
    angles: [-1.21, -.41, .44], chest: [-.24, -.56, -.3], knee: [.7, .56, -.94],
  },
  method: {
    hand: 1, rail: [.108, .015, .202], deck: [.134, .037, .47],
    angles: [-1.63, -.62, .34], chest: [-.33, -.73, -.44], knee: [.42, -.96, -.62],
  },
  seatbelt: {
    hand: 1, rail: [-.565, .045, -.15], deck: [.161, -.406, -.18],
    angles: [.86, -.75, -.86], chest: [-.36, .37, -.12], knee: [.41, 1.56, .36],
  },
  stalefish: {
    hand: -1, rail: [-.126, .015, .202], deck: [-.155, -.096, .412],
    angles: [-1.79, .63, -.39], chest: [-.33, .61, .45], knee: [.43, -.95, -.61],
  },
} satisfies Record<string, GrabPose>
