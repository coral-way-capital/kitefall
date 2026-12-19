import * as THREE from 'three'
import type { RideState } from './sim'
import { buildFoot, buildHand, buildHead, buildTorso, buildWatch } from './rider/athlete'
import {
  buildBar, buildTrim, deckHandle, deckLength, floatHeight, stance, steeringAnchor, Twintip,
} from './rider/equipment'
import { tintForm } from './rider/forms'
import { grabs, type GrabPose } from './rider/grabs'
import { Leash, Limb } from './rider/limb'

const { lerp, smoothstep } = THREE.MathUtils
const up = new THREE.Vector3(0, 1, 0)

class Side {
  readonly arm: Limb
  readonly leg: Limb
  readonly hand: THREE.Object3D
  readonly foot: THREE.Object3D
  readonly shoulder = new THREE.Vector3()
  readonly hip = new THREE.Vector3()
  readonly ankle = new THREE.Vector3()

  constructor(readonly sign: number, parent: THREE.Group, compact: boolean) {
    this.arm = new Limb('arm', compact, sign)
    this.leg = new Limb('leg', compact)
    this.hand = compact ? new THREE.Object3D() : buildHand(sign)
    this.foot = compact ? new THREE.Object3D() : buildFoot(sign)
    if (this.arm.mesh && this.leg.mesh) parent.add(this.arm.mesh, this.leg.mesh)
    parent.add(this.hand, this.foot)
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
  readonly tip = new THREE.Vector3()
  readonly tail = new THREE.Vector3()

  private readonly pelvis = new THREE.Group()
  private readonly torso: THREE.Object3D
  private readonly face: THREE.Object3D
  private readonly twin: Twintip | { mesh: THREE.Object3D }
  private readonly bar: THREE.Object3D
  private readonly trim: THREE.Object3D
  private readonly leash?: Leash
  private readonly watch?: THREE.Mesh
  private readonly sides: Side[]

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
  private grabPose: GrabPose = grabs.tail
  private tweak = 0
  private toe = 0
  private deadman = 0
  private superman = 0
  private oneFoot = 0
  private tailLift = false
  private toss = 0
  private extension = 0

  /** A null scene creates the pose solver alone for the shared multiplayer mesh. */
  constructor(scene: THREE.Scene | null) {
    const compact = !scene
    this.torso = compact ? new THREE.Object3D() : buildTorso()
    this.face = compact ? new THREE.Object3D() : buildHead()
    this.twin = compact ? { mesh: new THREE.Object3D() } : new Twintip()
    this.bar = compact ? new THREE.Object3D() : buildBar()
    this.trim = compact ? new THREE.Object3D() : buildTrim()
    this.sides = [new Side(-1, this.pelvis, compact), new Side(1, this.pelvis, compact)]
    this.group.name = 'Rider'
    this.pelvis.add(this.torso, this.face, this.twin.mesh, this.bar, this.trim)
    if (scene) {
      this.leash = new Leash()
      this.watch = buildWatch()
      this.pelvis.add(this.leash.mesh, this.watch)
    }
    this.group.add(this.pelvis)
    scene?.add(this.group)
  }

  /** Rigid parts followed by arms and legs on each side of the rider. */
  writeMatrices(target: THREE.Matrix4[]) {
    target[0].copy(this.torso.matrixWorld)
    target[1].copy(this.face.matrixWorld)
    target[2].copy(this.twin.mesh.matrixWorld)
    target[3].copy(this.bar.matrixWorld)
    target[4].copy(this.trim.matrixWorld)
    for (let i = 0; i < 2; i++) {
      const side = this.sides[i]
      const base = 5 + i * 6
      target[base].copy(side.hand.matrixWorld)
      target[base + 1].copy(side.foot.matrixWorld)
      side.arm.matrices(target[base + 2], target[base + 3], this.pelvis.matrixWorld, side.shoulder)
      side.leg.matrices(target[base + 4], target[base + 5], this.pelvis.matrixWorld, side.hip)
    }
  }

  /** Project just the extremities of the current pose. During a board-off
   * the toes can pass the edge of the picture long before either board tip.
   * The callback consumes each center immediately, using one scratch vector. */
  silhouette(extent: (center: THREE.Vector3, radius: number) => number) {
    let edge = Math.max(extent(this.head, .178), extent(this.harness, .23),
      extent(this.barLeft, .045), extent(this.barRight, .045),
      extent(this.tip, .12), extent(this.tail, .12))
    const p = this.point
    for (const { sign, hand, foot, arm, leg, shoulder } of this.sides) {
      const parent = this.pelvis.matrixWorld
      const deck = this.twin.mesh.matrixWorld
      edge = Math.max(edge,
        extent(p.setFromMatrixPosition(hand.matrixWorld), .111),
        extent(p.setFromMatrixPosition(foot.matrixWorld), .163),
        extent(p.copy(shoulder).applyMatrix4(parent), .11),
        extent(p.copy(arm.joint).applyMatrix4(parent), .077),
        extent(p.copy(leg.joint).applyMatrix4(parent), .093),
        extent(p.set(sign * .654, .053, -.156).applyMatrix4(deck), .069),
        extent(p.set(sign * .654, .053, .156).applyMatrix4(deck), .069))
    }
    return edge
  }

  setColor(color: string) {
    const ink = new THREE.Color(color)
    this.group.traverse(part => {
      if (part instanceof THREE.Mesh) tintForm(part.geometry, ink)
    })
    if (this.twin instanceof Twintip) this.twin.setColor(color)
  }

  setHelmet(active: boolean) {
    this.face.visible = !active
  }

  /** Resting stance for inspecting the kit. The weight shifts between fixed
   * bindings while the shoulders rise and the bar pivots in one hand. */
  stand(time: number) {
    this.lastTime = -1
    const breath = Math.sin(2.17 * time)
    const balance = Math.sin(time * .93)
    const x = -.062 + .019 * balance
    const y = .948 + .005 * breath
    this.group.position.set(0, .039, 0)
    this.group.quaternion.identity()
    this.pelvis.position.set(x, y, .024)
    this.pelvis.quaternion.identity()
    this.torso.rotation.set(.022 + .016 * breath, -.196 + balance * .033, -.058 + balance * .025, 'XZY')
    const chest = this.torso.quaternion
    this.hook.set(0, .105, -.187).applyQuaternion(chest)
    this.face.position.set(0, .646, -.049).applyQuaternion(chest)
    this.face.rotation.set(-.08 + breath * .018, -.44 + .112 * Math.sin(.76 * time), -.034, 'YXZ')
    this.twin.mesh.position.set(-x, -y, -.024)
    this.twin.mesh.quaternion.identity()
    this.bar.position.set(.308, -.05 + .014 * breath, -.25)
    this.bar.rotation.set(-.56, -.32, -.66 + .04 * balance, 'YXZ')
    this.axis.set(1, 0, 0).applyQuaternion(this.bar.quaternion)
    this.trim.position.copy(this.hook)
    this.poseTrim(0)
    for (const { sign, arm, shoulder, hand, hip, foot, ankle, leg } of this.sides) {
      shoulder.set(sign * .201, .445, -.004).applyQuaternion(chest)
      hip.set(sign * .096, -.002 - .012 * sign, 0)
      foot.position.set(stance * sign - x, .058 - y, -.024)
      foot.quaternion.setFromAxisAngle(up, -.215 * sign)
      ankle.set(0, .064, .059).applyQuaternion(foot.quaternion).add(foot.position)
      leg.pose(hip, ankle, this.pole.set(.465 * sign, -.04, -1))
      if (sign === 1) {
        hand.position.copy(this.bar.position).addScaledVector(this.axis, .062)
        hand.quaternion.copy(this.bar.quaternion)
        this.pole.set(.52, -.52, .65)
      } else {
        hand.position.set(-.147, .118, -.136).applyQuaternion(chest)
        hand.rotation.set(-1.08, 1.4, -1.25, 'YXZ')
        this.pole.set(-1, -.22, .42)
      }
      if (hand instanceof THREE.Mesh && hand.morphTargetInfluences) hand.morphTargetInfluences[0] = sign < 0 ? .62 : 0
      arm.pose(shoulder, hand.position, this.pole)
    }
    this.publish()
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
    this.grabPose = grabs[s.grabKind] ?? grabs.tail
    this.tweak = (s.tweak ?? 0) * this.grab
    this.deadman = s.deadman ?? 0
    this.tailLift = s.boardKind === 'superman'
    this.toss = s.boardOff * Math.sin((s.boardRotation ?? 0) * .5) ** 2
    this.superman = (s.superman ?? 0) * smoothstep(s.boardOff, .48, .94)
    this.oneFoot = s.oneFoot ?? 0
    this.extension = s.raley * (1 - smoothstep(this.grab, .01, .74))

    const air = smoothstep(s.y, .01, 1.08)
    const ground = 1 - air
    const spin = s.spinYaw ?? 0
    const facing = Math.cos(spin)
    this.toe = .5 * (1 - facing)
    const pressure = ground * Math.min(1, s.charge * .76 + s.edge * .55)
    // The rear hand drops while cruising and returns to steer before a pop.
    const cruise = s.phase === 'ride' && !s.unhooked && !s.charge && Math.abs(s.steer) < .35 && this.toe < .1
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
    this.pelvis.rotation.set(.22 * Math.sin(s.roll) + s.crash * .91 - 2.93 * this.deadman,
      s.passYaw + spin, -s.roll * s.tack + .48 * s.crash * s.tack - 2.76 * this.superman * s.tack, 'YXZ')
    this.tow.set(s.kx, s.ky, s.kz).normalize()
      .applyQuaternion(this.turn.copy(this.group.quaternion).invert())
    // Low loops pull the whole harness through a pendulum arc. The legs
    // trail the initial sweep as the kite crosses downwind. Rotate the
    // whole stance together before solving the hands against the new pull.
    const whip = Math.sin(s.loopProgress * Math.PI) ** 2
    const tuck = Math.max(.45 * this.grab, .62 * s.boardOff, .32 * this.oneFoot, this.deadman)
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
    const lean = (.39 + pressure * .14 - compression * .42 + sway) * (1 - 1.52 * this.toe)
    // The board completes its half turn under the rider. Shoulders open back
    // towards the bar and the head continues to look along the original tack.
    const twist = -this.lead * (.39 + .146 * ground + .16 * s.steer * this.lead)
      + 1.65 * this.lead * this.toe * (1 - .72 * air)
    const passSide = (s.passSide ?? 1) * this.lead
    const pull = Math.sin(s.passProgress * Math.PI)
    const flightSway = air * Math.sin(s.airTime * 3.64)
    this.torso.rotation.set(
      lerp(lean, .13 + .25 * s.tuck - .35 * whip + .034 * flightSway, air)
        - .46 * pull - .21 * Math.max(this.oneFoot, s.boardOff),
      twist * (1 - .63 * this.extension) + .36 * passSide * Math.sin(s.passProgress * Math.PI * 2),
      this.lead * ((.535 * ground + .068 * pressure) * facing - .16 * Math.max(this.oneFoot, s.boardOff)
        + .035 * flightSway), 'XZY')
    const chest = this.torso.quaternion
    if (this.extension > 0) {
      this.turn.setFromEuler(this.angles.set(-1.15, towardKite * .86, -.06 * s.tack, 'YXZ'))
      chest.slerp(this.turn, this.extension)
    }
    if (this.grab > 0) {
      const [pitch, yaw, bank] = this.grabPose.chest
      this.turn.setFromEuler(this.angles.set(pitch, (yaw + .14 * this.tweak) * s.tack, bank * s.tack, 'XZY'))
      chest.slerp(this.turn, this.grab)
    }
    if (this.deadman > 0) {
      this.turn.setFromEuler(this.angles.set(-.21, -.11 * s.tack, -.12 * s.tack))
      chest.slerp(this.turn, this.deadman)
    }
    this.face.position.set(0, .646, -.049).applyQuaternion(chest)
    this.face.rotation.set(
      .035 + air * (.28 - .56 * smoothstep(-s.vy, .2, 5)) - .28 * this.extension
        - .39 * Math.max(this.grab, s.boardOff, this.oneFoot) + .38 * this.superman,
      -this.lead * (1.14 - .76 * this.extension - .24 * air + .067 * Math.sin(s.time * 1.7)
        - 2.54 * this.toe * ground - .44 * this.deadman),
      this.lead * (.09 + .1 * this.grab), 'YXZ')
    this.hook.set(0, .105, -.187).applyQuaternion(chest)
    for (const side of this.sides) {
      side.shoulder.set(.201 * side.sign, .445, -.004).applyQuaternion(chest)
      side.hip.set(.096 * side.sign, -.002 + side.sign * this.lead * .034 * ground * facing, 0)
    }

    this.feet.set(-hipsX, boardY - hipsY, -hipsZ).applyAxisAngle(up, -spin)
    this.footRotation.setFromEuler(this.angles.set(edgeTilt * facing, 0, this.lead * facing * (.036 + .05 * pressure)))
    this.poseBoard(s, air, whip, yank, flightSway)
    this.poseLegs(s)
    this.poseBar(s)
    this.poseArms(s)
    this.publish()
  }

  private publish() {
    if (this.watch) this.sides[0].arm.wrist(this.watch, this.basis)
    this.group.updateMatrixWorld(true)

    this.board.setFromMatrixPosition(this.twin.mesh.matrixWorld)
    this.tip.set(deckLength, .06, 0).applyMatrix4(this.twin.mesh.matrixWorld)
    this.tail.set(-deckLength, .06, 0).applyMatrix4(this.twin.mesh.matrixWorld)
    this.head.setFromMatrixPosition(this.face.matrixWorld)
    this.harness.copy(this.hook).applyMatrix4(this.pelvis.matrixWorld)
    this.barLeft.set(-steeringAnchor, floatHeight, 0).applyMatrix4(this.bar.matrixWorld)
    this.barRight.set(steeringAnchor, floatHeight, 0).applyMatrix4(this.bar.matrixWorld)
    this.barCenter.set(0, .195, 0).applyMatrix4(this.bar.matrixWorld)
  }

  private poseBoard(s: RideState, air: number, whip: number, yank: number, flightSway: number) {
    const deck = this.twin.mesh
    const front = s.tack
    const tuck = Math.max(s.tuck, (s.slim ? 1 : 0) * Math.sin(Math.PI * s.passProgress) * .87)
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
    setPose(whip, -.31 * this.tow.x, -.754, -.47 * this.tow.z,
      -.12, -.37 * this.tow.x, front * (.24 + .06 * flightSway))
    setPose(yank, .045 * front, -.941, .028, -.17, -.21 * front, .095 * front)
    setPose(this.extension, -.296 * front, .32, .72, -1.91, front * -.63, front * .305)
    // Bring the board under the passing hip as the bar comes around the
    // waist, then extend the legs to spot the water. Mirror on the other tack.
    if (s.passProgress > 0) {
      const fold = air * Math.sin(Math.PI * s.passProgress) ** 2
      const hip = front * (s.passSide ?? 1)
      setPose(fold, .133 * hip, s.slim ? -.349 : -.436, -.295, .32, .36 * hip, .58 * hip)
    }
    if (this.grab > 0) {
      const { deck: p, angles: a, hand } = this.grabPose
      const twist = this.tweak * hand
      setPose(this.grab, front * (p[0] + .052 * twist), p[1] - .04 * this.tweak, p[2],
        a[0], front * (a[1] - .25 * twist), front * (a[2] + .18 * twist))
      // The heel passes under the hips on its way to a behind-the-back grab.
      if (p[2] > 0) this.feet.y -= .25 * Math.sin(this.grab * Math.PI)
    }
    // A powered raley sweeps in an arc as the board goes from behind the
    // hips to the landing side. Drop the heels clear of the seat in transit.
    if (this.extension > 0) this.feet.y -= .208 * Math.sin(Math.PI * this.extension)
    setPose(smoothstep(this.oneFoot, .04, .48), -.088 * front, -.345, -.326, .55, -.25 * front, .62 * front)
    setPose(this.deadman, .04 * front, -.945, -.04, .064, -.27 * front, .094 * front)
    if (this.tailLift) setPose(reach, -.07 * front, -.396, -.362, .29, .24 * front, -.58 * front)
    else setPose(reach, .136 * front, -.181, -.342, .59, -.23 * front, .29 * front)
    setPose(s.crash, -.29 * front, -.448, -.403, .92, -.56 * front, .72 * front)
    deck.position.copy(this.feet)
    deck.quaternion.copy(this.footRotation)

    // The grip stays in the palm as the board comes away from the feet.
    if (freed > 0) {
      const hand = this.tailLift ? -front : front
      if (this.tailLift) {
        this.turn.setFromEuler(this.angles.set(.34, -.43 * front, front * 2.09, 'YXZ'))
        this.point.set(-.55 * front, .37 + this.superman * .51, -.2)
      } else {
        this.turn.setFromEuler(this.angles.set(.24, front * -.69, front * 1.135, 'YXZ'))
        this.point.set(.792 * front, .168, -.018)
      }
      // Interpolate the grip so a tail-held board swings clear of the face.
      deck.position.add(this.offGrip(front).applyQuaternion(deck.quaternion)).lerp(this.point, freed)
      deck.position.z -= (this.tailLift ? .36 : .18) * Math.sin(Math.PI * freed)
      deck.quaternion.slerp(this.turn, freed)
      // Spin in the deck plane or roll the board about the grip.
      if (s.boardRotation) {
        if (s.boardKind === 'flip') deck.rotateX(s.boardRotation)
        else deck.rotateY(s.boardRotation)
      }
      deck.position.sub(this.offGrip(front).applyQuaternion(deck.quaternion))
      // A late catch can shift the shoulder as the rider touches down.
      // Move the free board with the hand until the feet take it back.
      const shoulder = this.sides[hand > 0 ? 1 : 0].shoulder
      this.offGrip(front).applyQuaternion(deck.quaternion).add(deck.position).sub(shoulder)
      const distance = this.delta.length()
      if (distance > .656) deck.position.addScaledVector(this.delta, .656 / distance - 1)
      if (this.toss > 0) {
        deck.position.x += .11 * front * this.toss
        deck.position.y += .32 * this.toss
        deck.position.z -= .08 * this.toss
      }
    }
  }

  private offGrip(front: number) {
    return this.tailLift ? this.delta.set(-.66 * front, .063, .03) : this.delta.set(0, deckHandle, 0)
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
        if (this.superman) {
          this.delta.set(sign * .218, leading ? -.89 : -.846, leading ? .087 : -.245)
          this.point.lerp(this.delta, this.superman)
        }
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
      if (this.oneFoot > 0 && sign === s.tack) {
        const out = smoothstep(this.oneFoot, .37, .69)
        const kick = smoothstep(this.oneFoot, .56, 1)
        this.delta.set(0, .064 * out, .365 * out).applyQuaternion(this.footRotation)
        foot.position.add(this.delta)
        foot.position.lerp(this.point.set(.798 * sign, -.322, .267), kick)
        this.turn.setFromEuler(this.angles.set(-.71, -.42 * sign, 1.25 * sign, 'YXZ'))
        foot.quaternion.slerp(this.turn, kick)
      }
      ankle.set(0, .064, .059).applyQuaternion(foot.quaternion).add(foot.position)
      this.pole.set((.34 + .34 * s.boardOff) * sign, -.10 - .91 * this.extension, -1 + .84 * this.extension)
      if (this.grab > 0) {
        const [x, y, z] = this.grabPose.knee
        this.pole.lerp(this.point.set(sign * x, y, z), this.grab)
      }
      if (this.oneFoot > 0) {
        this.point.set(.76 * sign, 1.7, -.33).applyQuaternion(this.footRotation)
        this.pole.lerp(this.point, smoothstep(this.oneFoot, .12, .42))
      }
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
    const hooked = .442 - .121 * s.charge - .072 * s.tuck - .07 * this.grab + .39 * this.deadman
    bar.position.copy(this.hook).addScaledVector(this.tow, hooked)
    this.point.set(0, .449, -.047).applyQuaternion(this.torso.quaternion)
      .addScaledVector(this.tow, .405 + .16 * this.extension)
    this.point.z -= .126 * (1 - this.extension)
    bar.position.lerp(this.point, this.free)
    if (this.toe > 0) {
      this.point.set(-s.tack * .467, .302, .183)
      bar.position.lerp(this.point, this.toe * (1 - .41 * this.extension))
    }
    if (closing) {
      this.point.set(.306 * Math.sin(s.passYaw), .132 + .07 * Math.sin(Math.PI * pass),
        -.268 * Math.cos(s.passYaw))
      bar.position.lerp(this.point, closing)
      if (pass < .23) bar.position.z -= .14 * Math.sin(Math.PI * closing)
    }

    // Keep the wings perpendicular to the loaded center lines, then pull one
    // end toward the corresponding hip to crank a turn or loop.
    this.axis.set(1, 0, 0)
    if (this.toe > 0) this.axis.applyAxisAngle(up, 1.26 * this.toe * s.tack)
    this.axis.addScaledVector(this.tow, -this.axis.dot(this.tow))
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
    const ahead = (1 - this.free) * (1 - this.toe) * (1 - smoothstep(Math.abs(bar.position.x), .19, .53))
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
      if (this.hold(s, sign) > .51 || this.deadman > .42 || (sign !== s.tack && this.glide > .35)) continue
      this.delta.copy(bar.position).addScaledVector(this.axis, sign * this.grip(s, sign)).sub(shoulder)
      const distance = this.delta.length()
      if (distance > .657) bar.position.addScaledVector(this.delta, .657 / distance - 1)
    }

    this.point.copy(bar.position).addScaledVector(this.tow, -.273)
    this.trim.position.copy(this.hook).lerp(this.point, this.free)
    this.poseTrim(this.free)
  }

  private poseTrim(free: number) {
    this.delta.subVectors(this.bar.position, this.trim.position)
    this.trim.scale.y = this.delta.length()
    this.trim.quaternion.setFromUnitVectors(up, this.delta.normalize())
    this.point.set(-.151, .132, .087).applyQuaternion(this.torso.quaternion)
    this.pole.set(-.274, -.295, -.034).lerp(this.trim.position, .27 * free)
    this.leash?.pose(this.point, this.pole, this.trim.position)
  }

  private hold(s: RideState, sign: number) {
    if (this.oneFoot > 0) return sign === s.tack ? smoothstep(this.oneFoot, .12, .46) : 0
    if (s.boardOff > 0) return sign === (this.tailLift ? -s.tack : s.tack) ? smoothstep(s.boardOff, .13, .48) : 0
    return sign === this.grabPose.hand * s.tack ? smoothstep(this.grab, .19, .97) : 0
  }

  private grip(s: RideState, sign: number) {
    return lerp(.102, .044, Math.max(this.hold(s, -sign), this.extension, this.glide))
  }

  private poseArms(s: RideState) {
    const deck = this.twin.mesh
    const pass = s.passProgress
    for (const { sign, arm, shoulder, hand } of this.sides) {
      const leading = s.tack === sign
      const grab = this.hold(s, sign)
      const grip = this.grip(s, sign)
      let open = leading ? 0 : this.glide * .73
      hand.position.copy(this.bar.position).addScaledVector(this.axis, sign * grip)
      hand.quaternion.copy(this.bar.quaternion)
      if (!leading && this.glide > 0) {
        this.point.set(sign * .29, -.51, .153 + .058 * Math.sin(s.time * 4)).add(shoulder)
        hand.position.lerp(this.point, this.glide)
        this.turn.setFromEuler(this.angles.set(1.1, sign * .4, sign * -.32))
        hand.quaternion.slerp(this.turn, this.glide)
      }
      if (grab > 0) {
        if (s.boardOff > 0) this.point.copy(this.offGrip(s.tack))
        else if (this.oneFoot > 0) this.point.set(.524 * sign, .046, .14)
        else {
          const [x, y, z] = this.grabPose.rail
          this.point.set(x * s.tack, y, z)
        }
        this.point.applyQuaternion(deck.quaternion).add(deck.position)
        hand.position.lerp(this.point, grab)
        // Reach toward the rail while the knees are still drawing it up.
        hand.position.sub(shoulder).clampLength(0, .658).add(shoulder)
        hand.quaternion.slerp(deck.quaternion, grab)
        if (this.toss > 0) {
          const release = smoothstep(this.toss, 0, .66)
          this.point.set(.51 * sign, -.16, -.19).add(shoulder)
          hand.position.lerp(this.point, release)
          this.turn.setFromEuler(this.angles.set(-.22, .34 * sign, -.76 * sign))
          hand.quaternion.slerp(this.turn, release)
          open = release
        }
      }
      if (pass > 0) {
        const first = sign === s.tack * (s.passSide ?? 1)
        const from = first ? .53 : .13
        const to = first ? .97 : .47
        const release = smoothstep(pass, from, from + .14) * (1 - smoothstep(pass, to - .14, to))
        open = release
        this.point.set(.454 * sign, -.295, .132).add(shoulder)
        hand.position.lerp(this.point, release)
      }
      if (this.deadman > 0) {
        const release = smoothstep(this.deadman, .02, .63)
        open = release
        this.point.set(.447 * sign, .45, .132).add(shoulder)
        hand.position.lerp(this.point, release)
        this.turn.setFromEuler(this.angles.set(.14, -.51 * sign, -.67 * sign))
        hand.quaternion.slerp(this.turn, release)
      }
      if (s.crash > 0) {
        open = Math.max(open, s.crash)
        this.point.set(.43 * sign, -.14, -.23).add(shoulder)
        hand.position.lerp(this.point, smoothstep(s.crash, .015, .52))
      }
      if (hand instanceof THREE.Mesh && hand.morphTargetInfluences) hand.morphTargetInfluences[0] = open
      this.pole.set(.58 * sign, -.94, .41 - .63 * this.extension)
      arm.pose(shoulder, hand.position, this.pole)
    }
  }
}
