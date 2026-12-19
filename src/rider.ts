import * as THREE from 'three'
import type { RideState } from './sim'
import { buildFoot, buildHand, buildHead, buildTorso } from './rider/athlete'
import {
  buildBar, buildTrim, deckHandle, floatHeight, stance, steeringAnchor, Twintip,
} from './rider/equipment'
import { tintForm } from './rider/forms'
import { Leash, Limb } from './rider/limb'

const { lerp, smoothstep } = THREE.MathUtils
const up = new THREE.Vector3(0, 1, 0)

class Side {
  readonly arm = new Limb('arm')
  readonly leg = new Limb('leg')
  readonly hand: THREE.Mesh
  readonly foot: THREE.Mesh
  readonly shoulder = new THREE.Vector3()
  readonly hip = new THREE.Vector3()
  readonly ankle = new THREE.Vector3()

  constructor(readonly sign: number, parent: THREE.Group) {
    this.hand = buildHand(sign)
    this.foot = buildFoot(sign)
    parent.add(this.arm.mesh, this.leg.mesh, this.hand, this.foot)
  }
}

/** All joint solves run in pelvis space. Only the attachment points exposed to
 * the kite, camera and spray systems are transformed back to world space. */
export class Rider {
  readonly group = new THREE.Group()
  readonly barLeft = new THREE.Vector3()
  readonly barRight = new THREE.Vector3()
  readonly barCenter = new THREE.Vector3()
  readonly head = new THREE.Vector3()
  readonly harness = new THREE.Vector3()
  readonly board = new THREE.Vector3()

  private readonly pelvis = new THREE.Group()
  private readonly torso = buildTorso()
  private readonly face = buildHead()
  private readonly twin = new Twintip()
  private readonly bar = buildBar()
  private readonly trim = buildTrim()
  private readonly leash = new Leash()
  private readonly sides = [new Side(-1, this.pelvis), new Side(1, this.pelvis)]

  private readonly tow = new THREE.Vector3()
  private readonly hook = new THREE.Vector3()
  private readonly axis = new THREE.Vector3()
  private readonly feet = new THREE.Vector3()
  private readonly footRotation = new THREE.Quaternion()
  private readonly angles = new THREE.Euler()
  private readonly turn = new THREE.Quaternion()
  private readonly basis = new THREE.Matrix4()
  private readonly point = new THREE.Vector3()
  private readonly pole = new THREE.Vector3()
  private readonly delta = new THREE.Vector3()
  private lastTime = -1
  private free = 0
  private lead = 1
  private glide = 0
  private grab = 0
  private extension = 0

  constructor(scene: THREE.Scene) {
    this.group.name = 'Rider'
    this.pelvis.add(this.torso, this.face, this.twin.mesh, this.bar, this.trim, this.leash.mesh)
    this.group.add(this.pelvis)
    scene.add(this.group)
  }

  setColor(color: string) {
    const ink = new THREE.Color(color)
    this.group.traverse(part => {
      if (part instanceof THREE.Mesh) tintForm(part.geometry, ink)
    })
    this.twin.setColor(color)
  }

  setHelmet(active: boolean) {
    this.face.visible = !active
  }

  update(s: RideState, waterY: number) {
    const dt = s.time - this.lastTime
    const fresh = this.lastTime < 0 || dt < 0 || dt > .25
    this.lastTime = s.time
    this.free = lerp(this.free, s.unhooked ? 1 : 0, fresh ? 1 : 1 - Math.exp(-18 * dt))
    this.lead = lerp(this.lead, s.tack, fresh ? 1 : 1 - Math.exp(-10 * dt))
    // Finish the hand transfer before reaching for the rail. A grabbed
    // raley folds back toward the board while the bar stays in one hand.
    this.grab = s.grab * (1 - smoothstep(s.boardOff, 0, .22)) * (1 - smoothstep(s.passProgress, 0, .12))
    this.extension = s.raley * (1 - smoothstep(this.grab, .01, .74))

    const air = smoothstep(s.y, .01, 1.08)
    const ground = 1 - air
    const pressure = ground * Math.min(1, s.charge * .76 + s.edge * .55)
    // The rear hand drops while cruising and returns to steer before a pop.
    const cruise = s.phase === 'ride' && !s.unhooked && !s.charge && Math.abs(s.steer) < .35
    const relax = cruise ? smoothstep(Math.cos(s.time * .94 - .8), -.42, .54) : 0
    this.glide = lerp(this.glide, relax, fresh ? 1 : 1 - Math.exp(-(cruise ? 6 : 22) * dt))
    const wave = Math.sin(s.time * 9.7) * .65 + Math.sin(s.time * 15.3) * .35
    const compression = Math.max(s.compression, .52 * ground * smoothstep(-s.vy, 1.5, 7))
    const load = pressure * .154 + compression * .185
    const edgeTilt = .254 + .38 * s.edge + .09 * pressure + wave * .028
    const boardY = Math.sin(edgeTilt) * .191 + .001
    const hipsY = lerp(.742 + boardY - load + wave * .014, .91, air)
    const hipsX = (-.339 - .035 * pressure) * this.lead * ground
    const hipsZ = (.31 + .149 * pressure - .09 * compression) * ground

    this.group.position.set(s.x, s.y + waterY, s.z)
    this.group.rotation.y = s.heading - (s.tack < 0 ? Math.PI : 0)
    this.pelvis.position.set(hipsX, lerp(hipsY, -.012, s.crash), hipsZ)
    this.pelvis.rotation.set(.22 * Math.sin(s.roll) + s.crash * .91, s.passYaw,
      -s.roll * s.tack + .48 * s.crash * s.tack, 'YXZ')
    this.tow.set(s.kx, s.ky, s.kz).normalize()
      .applyQuaternion(this.turn.copy(this.group.quaternion).invert())
    // Low loops pull the whole harness through a pendulum arc. The legs
    // trail the initial sweep as the kite crosses downwind. Rotate the
    // whole stance together before solving the hands against the new pull.
    const whip = Math.sin(s.loopProgress * Math.PI) ** 2
    const tuck = Math.max(.45 * this.grab, .62 * s.boardOff)
    const upright = (1 + Math.cos(s.roll)) * .5
    const yank = s.unhooked ? 0 : air * whip * (1 - smoothstep(s.ky, .06, .87))
      * upright * (1 - tuck)
    if (yank > 0) {
      const lag = .84 + .54 * smoothstep(s.loopProgress, .28, .55)
      this.axis.set(s.kz - .17, 0, s.tack * lag - s.kx).normalize().applyQuaternion(this.turn)
      this.pelvis.quaternion.premultiply(this.turn.setFromAxisAngle(this.axis, yank * 1.17))
    }
    // Compute the raley heading before inversion. The kite sweeps through
    // the roller's local zenith during an S-bend, where its yaw is undefined.
    const towardKite = Math.atan2(-this.tow.x, -this.tow.z)
    this.tow.applyQuaternion(this.turn.copy(this.pelvis.quaternion).invert())

    const sway = ground * .023 * wave
    const lean = .39 + pressure * .14 - compression * .42 + sway
    const twist = -this.lead * (.39 + .146 * ground + .16 * s.steer * this.lead)
    const pull = Math.sin(s.passProgress * Math.PI)
    const flightSway = air * Math.sin(s.airTime * 3.64)
    this.torso.rotation.set(
      lerp(lean, .13 + .25 * s.tuck - .35 * whip + .034 * flightSway, air) - .46 * pull - .21 * Math.max(this.grab, s.boardOff),
      twist * (1 - .63 * this.extension) + .36 * this.lead * Math.sin(s.passProgress * Math.PI * 2),
      this.lead * (.535 * ground + .068 * pressure + .32 * this.grab - .16 * s.boardOff + .035 * flightSway), 'XZY')
    const chest = this.torso.quaternion
    if (this.extension > 0) {
      this.turn.setFromEuler(this.angles.set(-1.15, towardKite * .86, -.06 * s.tack, 'YXZ'))
      chest.slerp(this.turn, this.extension)
    }
    this.face.position.set(0, .646, -.049).applyQuaternion(chest)
    this.face.rotation.set(
      .035 + air * (.28 - .56 * smoothstep(-s.vy, .2, 5)) - .28 * this.extension - .39 * Math.max(this.grab, s.boardOff),
      -this.lead * (1.14 - .76 * this.extension - .24 * air + .067 * Math.sin(s.time * 1.7)),
      this.lead * (.09 + .1 * this.grab), 'YXZ')
    this.hook.set(0, .105, -.187).applyQuaternion(chest)
    for (const side of this.sides) {
      side.shoulder.set(.201 * side.sign, .445, -.004).applyQuaternion(chest)
      side.hip.set(.096 * side.sign, -.002 + side.sign * this.lead * .034 * ground, 0)
    }

    this.feet.set(-hipsX, boardY - hipsY, -hipsZ)
    this.footRotation.setFromEuler(this.angles.set(edgeTilt, 0, this.lead * (.036 + .05 * pressure)))
    this.poseBoard(s, air, whip, yank, flightSway)
    this.poseLegs(s)
    this.poseBar(s)
    this.poseArms(s)
    this.group.updateMatrixWorld(true)

    this.board.setFromMatrixPosition(this.twin.mesh.matrixWorld)
    this.head.setFromMatrixPosition(this.face.matrixWorld)
    this.harness.copy(this.hook).applyMatrix4(this.pelvis.matrixWorld)
    this.barLeft.set(-steeringAnchor, floatHeight, 0).applyMatrix4(this.bar.matrixWorld)
    this.barRight.set(steeringAnchor, floatHeight, 0).applyMatrix4(this.bar.matrixWorld)
    this.barCenter.set(0, .195, 0).applyMatrix4(this.bar.matrixWorld)
  }

  private poseBoard(s: RideState, air: number, whip: number, yank: number, flightSway: number) {
    const deck = this.twin.mesh
    const front = s.tack
    const tuck = s.tuck
    const off = s.boardOff
    const reach = smoothstep(off, .01, .48)
    const freed = smoothstep(off, .48, 1)

    const setPose = (amount: number, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
      if (amount <= 0) return
      this.feet.lerp(this.point.set(x, y, z), amount)
      this.footRotation.slerp(this.turn.setFromEuler(this.angles.set(rx, ry, rz, 'YXZ')), amount)
    }
    setPose(air, front * .05, -.915 + tuck * .34, -.13 - .27 * tuck,
      .02 + .3 * tuck, -.26 * front * tuck, front * (.07 + .26 * tuck + .07 * flightSway))
    // As the kite dives through the power zone, the harness leads the legs.
    setPose(whip, -.31 * this.tow.x, -.78, -.47 * this.tow.z,
      -.12, -.37 * this.tow.x, front * (.24 + .06 * flightSway))
    setPose(yank, .045 * front, -.941, .028, -.17, -.21 * front, .095 * front)
    setPose(this.extension, -.296 * front, .32, .72, -1.91, front * -.63, front * .305)
    // Bring the board under the passing hip as the bar comes around the
    // waist, then extend the legs to spot the water. Mirror on the other tack.
    if (s.passProgress > 0) {
      const fold = air * Math.sin(Math.PI * s.passProgress) ** 2
      setPose(fold, .133 * front, -.436, -.295, .32, .36 * front, .58 * front)
    }
    setPose(this.grab, -.052 * front, -.397, -.256, -.72, .24 * front, -.62 * front)
    setPose(reach, .136 * front, -.181, -.342, .59, -.23 * front, .29 * front)
    setPose(s.crash, -.29 * front, -.448, -.403, .92, -.56 * front, .72 * front)
    deck.position.copy(this.feet)
    deck.quaternion.copy(this.footRotation)

    // The grip stays in the palm as the board comes away from the feet.
    if (freed > 0) {
      this.turn.setFromEuler(this.angles.set(.24, front * -.69, front * 1.135, 'YXZ'))
      this.delta.set(0, deckHandle, 0).applyQuaternion(this.turn)
      this.point.set(.792 * front, .168, -.018).sub(this.delta)
      deck.position.lerp(this.point, freed)
      deck.position.z -= .18 * Math.sin(Math.PI * freed)
      deck.quaternion.slerp(this.turn, freed)
      // A late catch can shift the shoulder as the rider touches down.
      // Move the free board with the hand until the feet take it back.
      const shoulder = this.sides[front > 0 ? 1 : 0].shoulder
      this.delta.set(0, deckHandle, 0).applyQuaternion(deck.quaternion).add(deck.position).sub(shoulder)
      const distance = this.delta.length()
      if (distance > .656) deck.position.addScaledVector(this.delta, .656 / distance - 1)
    }
  }

  private poseLegs(s: RideState) {
    const freed = smoothstep(s.boardOff, .48, 1)
    const slide = smoothstep(s.boardOff, .395, .618) * (1 - smoothstep(s.boardOff, .771, .927))
    for (const { sign, foot, hip, ankle, leg } of this.sides) {
      foot.position.set(stance * sign, .058, 0).applyQuaternion(this.footRotation).add(this.feet)
      foot.quaternion.copy(this.footRotation).multiply(this.turn.setFromAxisAngle(up, -.215 * sign))
      if (freed > 0) {
        const leading = sign === s.tack
        this.point.set(.382 * sign, leading ? -.691 : -.875, leading ? -.398 : .14)
        foot.position.lerp(this.point, freed)
        this.turn.setFromEuler(this.angles.set(leading ? -.46 : -1.02, sign * -.27, -.16 * sign))
        foot.quaternion.slerp(this.turn, freed)
      }
      // Slide heels out along the pad before extending the legs. The leading
      // foot must clear the near rail as the hand turns the board upright.
      if (slide > 0) {
        const travel = slide * (sign === s.tack ? 1 : .72) * (1 - s.crash)
        this.delta.set(0, .05 * travel, .334 * travel).applyQuaternion(this.twin.mesh.quaternion)
        foot.position.add(this.delta)
      }
      ankle.set(0, .064, .059).applyQuaternion(foot.quaternion).add(foot.position)
      this.pole.set((.34 + .34 * s.boardOff) * sign, -.10 - .91 * this.extension, -1 + .84 * this.extension)
      if (s.boardOff > 0) {
        const lift = smoothstep(s.boardOff, .19, .40) * (1 - smoothstep(s.boardOff, .74, .96))
        this.point.set(.5 * sign, 2.4, -.3).applyQuaternion(this.twin.mesh.quaternion)
        this.pole.lerp(this.point, lift)
      }
      leg.pose(hip, ankle, this.pole)
    }
  }

  private poseBar(s: RideState) {
    const bar = this.bar
    const pass = s.passProgress
    const closing = smoothstep(pass, 0, .23) * (1 - smoothstep(pass, .76, 1))
    const hooked = .442 - .121 * s.charge - .072 * s.tuck - .07 * this.grab
    bar.position.copy(this.hook).addScaledVector(this.tow, hooked)
    this.point.set(0, .449, -.047).applyQuaternion(this.torso.quaternion)
      .addScaledVector(this.tow, .405 + .16 * this.extension)
    this.point.z -= .126 * (1 - this.extension)
    bar.position.lerp(this.point, this.free)
    if (closing) {
      this.point.set(.306 * Math.sin(s.passYaw), .132 + .07 * Math.sin(Math.PI * pass),
        -.268 * Math.cos(s.passYaw))
      bar.position.lerp(this.point, closing)
      if (pass < .23) bar.position.z -= .14 * Math.sin(Math.PI * closing)
    }

    // Keep the wings perpendicular to the loaded center lines, then pull one
    // end toward the corresponding hip to crank a turn or loop.
    this.axis.set(1, 0, 0).addScaledVector(this.tow, -this.tow.x)
    if (this.axis.lengthSq() < .001) this.axis.set(0, 0, 1)
    this.axis.normalize()
    this.pole.crossVectors(this.axis, this.tow).normalize()
    this.basis.makeBasis(this.axis, this.tow, this.pole)
    bar.quaternion.setFromRotationMatrix(this.basis)
    const loop = Math.sin(s.loopProgress * Math.PI)
    bar.rotateZ(-.37 * s.steer - .71 * s.tack * loop)
    if (closing) {
      // Roll the wrists as the bar travels past the hip, keeping its long
      // axis tangent to the rider's waist during the hand transfer.
      this.turn.setFromEuler(this.angles.set(-.71, -s.passYaw, 0, 'YXZ'))
      bar.quaternion.slerp(this.turn, closing)
    }
    this.axis.set(1, 0, 0).applyQuaternion(bar.quaternion)

    // On a late catch the lines can briefly angle back past the shoulder.
    // Push the bar out in front of the face before the arms extend.
    const ahead = (1 - this.free) * (1 - smoothstep(Math.abs(bar.position.x), .19, .53))
    const clearance = Math.min(-.115, this.face.position.z - .15)
    bar.position.z = lerp(bar.position.z, Math.min(bar.position.z, clearance), ahead)
    this.delta.subVectors(this.face.position, bar.position)
    const across = THREE.MathUtils.clamp(this.axis.dot(this.delta), -.27, .27)
    this.delta.addScaledVector(this.axis, -across)
    const faceGap = this.delta.length()
    if (faceGap > 0 && faceGap < .163) {
      bar.position.addScaledVector(this.delta, 1 - .163 / faceGap)
    }

    // A taut bar can be pulled in but can't drive an arm past full extension.
    for (const { sign, shoulder } of this.sides) {
      if (sign === s.tack ? s.boardOff > .3 : this.grab > .5 || this.glide > .35) continue
      this.delta.copy(bar.position).addScaledVector(this.axis, sign * .094).sub(shoulder)
      const distance = this.delta.length()
      if (distance > .657) bar.position.addScaledVector(this.delta, .657 / distance - 1)
    }

    this.point.copy(bar.position).addScaledVector(this.tow, -.273)
    this.trim.position.copy(this.hook).lerp(this.point, this.free)
    this.delta.subVectors(bar.position, this.trim.position)
    this.trim.scale.y = this.delta.length()
    this.trim.quaternion.setFromUnitVectors(up, this.delta.normalize())
    this.point.set(-.151, .132, .087).applyQuaternion(this.torso.quaternion)
    this.pole.set(-.274, -.295, -.034).lerp(this.trim.position, .27 * this.free)
    this.leash.pose(this.point, this.pole, this.trim.position)
  }

  private poseArms(s: RideState) {
    const deck = this.twin.mesh
    const pass = s.passProgress
    for (const { sign, arm, shoulder, hand } of this.sides) {
      const leading = s.tack === sign
      const grab = leading ? smoothstep(s.boardOff, .13, .48) : smoothstep(this.grab, .19, .97)
      const grip = lerp(.102, .044, Math.max(leading ? this.grab : s.boardOff, this.extension, this.glide))
      hand.position.copy(this.bar.position).addScaledVector(this.axis, sign * grip)
      hand.quaternion.copy(this.bar.quaternion)
      if (!leading && this.glide > 0) {
        this.point.set(sign * .29, -.51, .153 + .058 * Math.sin(s.time * 4)).add(shoulder)
        hand.position.lerp(this.point, this.glide)
        this.turn.setFromEuler(this.angles.set(1.1, sign * .4, sign * -.32))
        hand.quaternion.slerp(this.turn, this.glide)
      }
      if (grab > 0) {
        if (leading) this.point.set(0, deckHandle, 0)
        else this.point.set(.605 * sign, .042, .154)
        this.point.applyQuaternion(deck.quaternion).add(deck.position)
        hand.position.lerp(this.point, grab)
        // Reach toward the rail while the knees are still drawing it up.
        hand.position.sub(shoulder).clampLength(0, .658).add(shoulder)
        hand.quaternion.slerp(deck.quaternion, grab)
      }
      if (pass > 0) {
        const from = leading ? .53 : .13
        const to = leading ? .97 : .47
        const release = smoothstep(pass, from, from + .14) * (1 - smoothstep(pass, to - .14, to))
        this.point.set(.454 * sign, -.295, .132).add(shoulder)
        hand.position.lerp(this.point, release)
      }
      if (s.crash > 0) {
        this.point.set(.43 * sign, -.14, -.23).add(shoulder)
        hand.position.lerp(this.point, smoothstep(s.crash, .015, .52))
      }
      this.pole.set(.58 * sign, -.94, .41 - .63 * this.extension)
      arm.pose(shoulder, hand.position, this.pole)
    }
  }
}
