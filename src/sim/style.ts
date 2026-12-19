import type { RideInput, RideState } from '../sim'

export const grabBits = {
  tail: 1, nose: 2, indy: 4, mute: 8, melon: 16, method: 32, seatbelt: 64, stalefish: 128,
} as const

export type GrabKind = keyof typeof grabBits
export type BoardKind = 'off' | 'oneFoot' | 'spin' | 'flip' | 'deadman' | 'superman'
export const grabKinds = Object.keys(grabBits) as GrabKind[]

/** Overlaps at full extension, through the pull or the inverted part of a roll.
 * A later, separate move on the same jump does not satisfy these skills. */
export const links = {
  grabRoll: 1, boardRoll: 2, footRoll: 4, deadmanRoll: 8,
  grabLoop: 16, boardLoop: 32, footLoop: 64, spinLoop: 128, frontLoop: 256,
  grabSpin: 512, boardSpin: 1024, flipRoll: 2048, spinBoardRoll: 4096,
  flipLoop: 8192, spinBoardLoop: 16384, raleyIndy: 32768, extension: 65536,
  backLoop: 131072, raleyMethod: 262144, raleyLoop: 524288,
  firstBend: 1048576, secondBend: 2097152,
} as const

export function recordTiming(s: RideState, roll = 0): void {
  const inverted = Math.cos(s.roll) < -0.25
  const pulling = s.loopProgress > 0.22 && s.loopProgress < 0.78
  const turning = s.spinProgress > 0.23 && s.spinProgress < 0.77
  const turnedBoard = Math.cos(s.boardRotation) < -0.25
  if (inverted) {
    if (s.grab === 1) s.links |= links.grabRoll
    if (s.boardOff === 1) s.links |= links.boardRoll
    if (s.oneFoot === 1) s.links |= links.footRoll
    if (s.deadman === 1) s.links |= links.deadmanRoll
    if (turnedBoard) s.links |= s.boardKind === 'flip' ? links.flipRoll : links.spinBoardRoll
  }
  if (pulling) {
    if (inverted && roll) s.links |= roll < 0 ? links.backLoop : links.frontLoop
    if (turning) s.links |= links.spinLoop
    if (s.grab === 1) s.links |= links.grabLoop
    if (s.boardOff === 1) s.links |= links.boardLoop
    if (s.oneFoot === 1) s.links |= links.footLoop
    if (turnedBoard) s.links |= s.boardKind === 'flip' ? links.flipLoop : links.spinBoardLoop
  }
  if (turning) {
    if (s.grab === 1) s.links |= links.grabSpin
    if (s.boardOff === 1) s.links |= links.boardSpin
  }
  // Save what actually overlaps the stretched position. A grab on a
  // second reach or a roll after a catch must earn its own combination.
  if (s.raley > .65) {
    if (inverted && roll > 0) s.links |= s.frontRolls ? links.secondBend : links.firstBend
    if (s.grab === 1 && s.grabKind === 'method') s.links |= links.raleyMethod
    if (s.grab === 1 && s.grabKind === 'indy') s.links |= links.raleyIndy
    if (pulling) s.links |= links.raleyLoop
  }
}

export const grabNames: Record<GrabKind, string> = {
  tail: 'Tail', nose: 'Nose', indy: 'Indy', mute: 'Mute',
  melon: 'Melon', method: 'Method', seatbelt: 'Seatbelt', stalefish: 'Stalefish',
}

function chooseGrab({ steer = 0, kite = 0 }: RideInput): GrabKind {
  if (kite > 0.4) return steer < -0.4 ? 'method' : steer > 0.4 ? 'seatbelt' : 'mute'
  if (kite < -0.4) return steer < -0.4 ? 'stalefish' : 'melon'
  return steer < -0.4 ? 'nose' : steer > 0.4 ? 'indy' : 'tail'
}

function chooseBoard({ steer = 0, kite = 0 }: RideInput): BoardKind {
  if (kite > 0.4) return steer < -0.4 ? 'superman' : 'flip'
  if (kite < -0.4) return 'deadman'
  return steer < -0.4 ? 'oneFoot' : steer > 0.4 ? 'spin' : 'off'
}

function blend(amount: number, active: boolean, up: number, down: number, dt: number): number {
  return active ? Math.min(1, amount + up * dt) : Math.max(0, amount - down * dt)
}

/** Grip selection is latched when reaching. Let go before switching hands or props. */
export class AirStyle {
  heldTime = 0
  private grabTime = 0
  private extensionTime = 0
  private boardProgress = 0
  private boardTime = 0
  private boardHeld = false
  private grabHeld = false

  update(s: RideState, dt: number, input: RideInput, assist: boolean): 'boardOff' | 'grab' | undefined {
    // Require a sustained raley shape. A hop under a high kite, an
    // immediate hip pull or a momentary extension earns no raley credit.
    this.extensionTime = s.unhooked && s.raley > .65 ? this.extensionTime + dt : 0
    if (this.extensionTime >= .10 - 1e-8) s.links |= links.extension
    const wantBoard = !!input.boardOff && !s.unhooked
    const wantGrab = !!input.grab && !wantBoard && !s.passProgress && !(assist && s.vy < 0 && s.y < 1.9)
    const wasMoving = this.boardProgress > 0 && this.boardProgress < 1
    const event = this.board(s, dt, input, wantBoard)
    const freeHand = !s.boardOff && !s.oneFoot && !s.deadman
    const grab = this.grab(s, dt, input, wantGrab && freeHand)
    if (s.grab === 1 || (s.boardOff === 1 && (!wasMoving || wantBoard)) ||
      s.oneFoot === 1 || s.deadman === 1) this.heldTime += dt
    return event ?? grab
  }

  private grab(s: RideState, dt: number, input: RideInput, want: boolean): 'grab' | undefined {
    if (!want) this.grabHeld = false
    if (want && !s.grab) this.grabHeld = true
    // A little tolerance for a thumbstick and face button arriving on adjacent frames.
    if (this.grabHeld && s.grab < 0.45) {
      const grip = chooseGrab(input)
      if (!s.grab || grip !== 'tail') s.grabKind = grip
    }
    this.grabTime = this.grabHeld ? this.grabTime + dt : 0
    s.grab = blend(s.grab, this.grabHeld, 5.5, 6.8, dt)
    s.tweak = blend(s.tweak, this.grabTime > 0.37, 2.8, 7, dt)
    if (s.grab !== 1) return
    if (s.tweak === 1) s.tweaked = true
    const bit = grabBits[s.grabKind]
    if (s.grabMask & bit) return
    s.grabMask |= bit
    s.grabbed = true
    return 'grab'
  }

  private board(s: RideState, dt: number, input: RideInput, want: boolean): 'boardOff' | undefined {
    if (want && !s.grab && !s.boardOff && !s.oneFoot && !s.deadman) {
      this.boardHeld = true
      this.boardTime = 0
      this.boardProgress = 0
      s.boardKind = chooseBoard(input)
      s.boardRotation = 0
    }

    const rotating = this.boardProgress > 0 && this.boardProgress < 1
    // Releasing during a flip leaves the board loose. The player can still reach
    // for it again before impact. Delay re-strapping until the catch is complete.
    if (!want && !rotating) this.boardHeld = false
    if (this.boardHeld) this.boardTime += dt
    if (this.boardHeld && this.boardTime < 0.08 && s.boardKind === 'off') {
      s.boardKind = chooseBoard(input)
    }

    const kind = s.boardKind
    const takeOff = this.boardHeld && kind !== 'oneFoot' && kind !== 'deadman'
    s.oneFoot = blend(s.oneFoot, this.boardHeld && kind === 'oneFoot', 2.6, 3.6, dt)
    s.deadman = blend(s.deadman, this.boardHeld && kind === 'deadman', 1.65, 2.1, dt)
    s.superman = blend(s.superman, takeOff && kind === 'superman' && s.boardOff === 1, 1.9, 2.7, dt)
    s.boardOff = blend(s.boardOff, takeOff || s.superman > 0.12, 2.1, 3.1, dt)
    if (s.oneFoot === 1 && !s.oneFooted) {
      s.oneFooted = true
      return 'boardOff'
    }
    if (s.deadman === 1 && !s.deadmanHeld) {
      s.deadmanHeld = true
      return 'boardOff'
    }
    if (s.superman === 1 && !s.supermanHeld) {
      s.supermanHeld = true
      return 'boardOff'
    }
    if (s.boardOff !== 1) return
    if (!s.boardRemoved) {
      s.boardRemoved = true
      return 'boardOff'
    }

    if ((kind === 'spin' || kind === 'flip') && this.boardProgress < 1 && this.boardHeld) {
      if (!want && this.boardProgress < 0.9) {
        s.trick = 'Board loose · hold board off'
        return
      }
      this.boardProgress = Math.min(1, this.boardProgress + dt / (kind === 'flip' ? 0.78 : 0.64))
      const phase = this.boardProgress
      s.boardRotation = s.tack * Math.PI * 2 * phase * phase * (3 - 2 * phase)
      if (phase === 1) {
        if (kind === 'flip') s.boardFlips++
        else s.boardSpins++
        return 'boardOff'
      }
    }
  }

  get boardLoose(): boolean {
    return this.boardProgress > 0 && this.boardProgress < 1
  }
}
