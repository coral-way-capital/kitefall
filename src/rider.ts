import * as THREE from 'three'
import type { RideState } from './sim'
import { buildFoot, buildHand, buildHead, buildTorso, buildWatch } from './rider/athlete'
import {
  buildBar, buildLeader, buildTrim, deckHandle, deckLength, depowerLength, floatHeight,
  loopLength, stance, steeringAnchor, Twintip,
} from './rider/equipment'
import { tintForm } from './rider/forms'
import { grabs, type GrabPose } from './rider/grabs'
import { Leash, leashClip, Limb } from './rider/limb'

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
  readonly depower = new THREE.Vector3()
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
  private readonly leader: THREE.Object3D
  private readonly leash?: Leash
  private readonly watch?: THREE.Mesh
  private readonly sides: Side[]

  private readonly tow = new THREE.Vector3()
  private readonly hook = new THREE.Vector3()
  private readonly line = new THREE.Vector3()
  private readonly outward = new THREE.Vector3()
  private readonly radial = new THREE.Vector3()
  private readonly transfer = new THREE.Quaternion()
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
  private lost = 0
  private lead = 1
  private glide = 0
  private grab = 0
  private grabPose: GrabPose = grabs.tail
  private tweak = 0
  private toe = 0
  private startedToeside = false
  private deadman = 0
  private superman = 0
  private oneFoot = 0
  private tailLift = false
  private toss = 0
  private extension = 0
  private reach = 0
  private pull = 0
  private close = 0
  private change = 0
  private loaded = 0
  private pass = 0
  private passAngle = 0
  private swap = 0
  private giving = 1

  /** A null scene creates the pose solver alone for the shared multiplayer mesh. */
  constructor(scene: THREE.Scene | null) {
    const compact = !scene
    this.torso = compact ? new THREE.Object3D() : buildTorso()
    this.face = compact ? new THREE.Object3D() : buildHead()
    this.twin = compact ? { mesh: new THREE.Object3D() } : new Twintip()
    this.bar = compact ? new THREE.Object3D() : buildBar()
    this.trim = compact ? new THREE.Object3D() : buildTrim()
    this.leader = compact ? new THREE.Object3D() : buildLeader()
    this.sides = [new Side(-1, this.pelvis, compact), new Side(1, this.pelvis, compact)]
    this.group.name = 'Rider'
    this.pelvis.add(this.torso, this.face, this.twin.mesh, this.bar, this.trim, this.leader)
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
    target[17]?.copy(this.leader.matrixWorld)
    if (target[18]) this.writeLeash(target[18])
    for (let i = 0; i < 2; i++) {
      const side = this.sides[i]
      const base = 5 + i * 6
      target[base].copy(side.hand.matrixWorld)
      target[base + 1].copy(side.foot.matrixWorld)
      side.arm.matrices(target[base + 2], target[base + 3], this.pelvis.matrixWorld, side.shoulder)
      side.leg.matrices(target[base + 4], target[base + 5], this.pelvis.matrixWorld, side.hip)
    }
  }

  /** A distant competitor only needs the straight, loaded safety line.
   * Keep its two endpoints identical to those on the detailed athlete. */
  private writeLeash(bone: THREE.Matrix4) {
    if (!this.lost) {
      bone.makeScale(.00001, .00001, .00001).setPosition(this.harness)
      return
    }
    const chest = this.torso.matrixWorld
    const end = this.point.set(-.037, .111, .004).applyMatrix4(this.trim.matrixWorld)
      .applyMatrix4(this.basis.copy(chest).invert())
    const start = leashClip(this.radial, Math.atan2(end.x, -end.z), this.free,
      Math.sin(this.pass * Math.PI) ** 2, this.taut)
    const length = end.sub(start).length()
    const width = Math.max(.00001, smoothstep(this.lost, .02, .55))
    bone.compose(start, this.turn.setFromUnitVectors(up, end.normalize()),
      this.delta.set(width, length, width)).premultiply(chest)
  }

  private get taut() { return smoothstep(this.lost, .23, .91) }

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
    this.lost = 0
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
    this.hook.set(0, .094, -.185).applyQuaternion(chest)
    this.face.position.set(0, .646, -.049).applyQuaternion(chest)
    this.face.rotation.set(-.08 + breath * .018, -.44 + .112 * Math.sin(.76 * time), -.034, 'YXZ')
    this.twin.mesh.position.set(-x, -y, -.024)
    this.twin.mesh.quaternion.identity()
    this.bar.position.set(.308, -.05 + .014 * breath, -.25)
    this.bar.rotation.set(-.56, -.32, -.66 + .04 * balance, 'YXZ')
    this.axis.set(1, 0, 0).applyQuaternion(this.bar.quaternion)
    this.line.subVectors(this.bar.position, this.hook).normalize()
    this.trim.position.copy(this.hook)
    this.poseTrim(this.line, 0, true)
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
    // The simulation owns these phases. A paused replay can be scrubbed in
    // either direction without leaving a previous frame's loop on the hook.
    this.free = s.hookBlend ?? Number(s.unhooked)
    this.lost = s.barLost ?? 0
    this.reach = s.barReach ?? (s.unhooked ? .83 : .44)
    this.pass = s.passProgress
    this.passAngle = s.passYaw
    this.giving = s.tack * (s.passSide ?? 1)
    const spin = s.spinYaw ?? 0
    const facing = Math.cos(spin)
    // The half turn persists across jumps. A new toeside takeoff should
    // keep both hands on the bar. Reconstruct the entry if a replay starts
    // partway into the eased 180 and no takeoff frame was sampled.
    if (!s.spinProgress) this.startedToeside = facing < 0
    else if (fresh) this.startedToeside = Math.abs(Math.abs(spin) / Math.PI - smoothstep(s.spinProgress, 0, 1)) > .04
    const toBlind = s.spinProgress ? !this.startedToeside : s.backSpins > 0 && this.startedToeside
    // A backside 180 is landed blind. Keep the leading hand on the bar
    // behind the hip through contact, then make a short surface pass as
    // the knees rebound. The board stays turned after the shoulders open.
    if (toBlind && this.free > 0 && !s.passProgress && spin * s.tack > 0 && !s.grab && !s.boardOff) {
      const onWater = s.phase === 'ride' && s.compression > 0
      if (s.phase === 'air' || onWater) {
        const rebound = onWater ? Math.max(smoothstep(1 - s.compression, .015, 1), 1 - this.free) : 0
        const rotate = s.spinProgress || Math.min(1, Math.abs(spin) / Math.PI)
        this.pass = .382 * rotate + .618 * rebound
        this.passAngle = s.tack * Math.PI * 2 * smoothstep(this.pass, 0, 1)
        this.giving = s.tack
      }
    }
    this.close = smoothstep(this.pass, 0, .24) * (1 - smoothstep(this.pass, .75, 1))
    this.swap = smoothstep(this.pass, .205, .45) * (1 - smoothstep(this.pass, .55, .795))
    const effort = s.phase === 'air' ? (s.barPull ?? 0) * (1 - .47 * s.tension) : 0
    this.pull = this.free * Math.max(effort, this.close)
    this.change = Math.sin(Math.PI * this.free) ** 2
    this.loaded = (s.load ?? s.charge) * this.free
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
    this.extension = s.raley * (1 - smoothstep(this.grab, .01, .74)) * (1 - .75 * this.close)

    const air = smoothstep(s.y, .01, 1.08)
    const ground = 1 - air
    this.toe = .5 * (1 - facing)
    const launch = s.vy > 0 ? this.loaded * ground : 0
    const pressure = ground * Math.min(1, Math.max(s.charge, launch) * .76 + s.edge * .55)
    const dig = ground * this.loaded
    // The rear hand drops while cruising and returns to steer before a pop.
    const cruise = s.phase === 'ride' && !s.unhooked && !this.free && !s.charge
      && Math.abs(s.steer) < .35 && this.toe < .1 && Math.abs((s.sheet ?? .56) - .56) < .08
    const relax = cruise ? smoothstep(Math.cos(s.time * .94 - .8), -.42, .54) * smoothstep(s.time, .67, 1.31) : 0
    this.glide = lerp(this.glide, relax, fresh ? 1 : 1 - Math.exp(-(cruise ? 6 : 11) * dt))
    this.glide = Math.min(this.glide, 1 - smoothstep(this.free, 0, .46))
    const wave = Math.sin(s.time * 9.7) * .65 + Math.sin(s.time * 15.3) * .35
    // A dropped bar has no support to check the fall. Continue bending
    // the knees through impact without snapping the loaded line down.
    const impact = this.lost && s.phase === 'crash'
      ? Math.min(s.compression, .52 + .48 * smoothstep(s.crash, 0, .44)) : s.compression
    const compression = Math.max(impact, .52 * ground * smoothstep(-s.vy, 1.5, 7))
    const load = pressure * .154 + compression * .185 + dig * .061
    // Stand over the board to slip the loop free. After bearing off, resist
    // the kite from a low seat, edging the heels hard against the water.
    const edgeTilt = .254 + .38 * s.edge + .09 * pressure + wave * .028 + .135 * dig - .164 * this.change
    const boardY = Math.sin(edgeTilt) * .191 + .001
    const hipsY = lerp(.742 + boardY - load + wave * .014 + .084 * this.change, .91, air)
    const hipsX = (-.339 - .035 * pressure + .11 * this.change + .044 * compression * this.free) * this.lead * ground
    const hipsZ = (.31 + .149 * pressure - .09 * compression + .049 * dig - .155 * this.change) * ground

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
    const reachOut = (1 - this.free) * smoothstep(.56 - (s.sheet ?? .56), 0, .56)
    // As the arms tire the pull draws the shoulders forward, away from
    // the seated edge. The hands themselves stay driven by bar reach.
    const fatigue = (s.armLoad ?? 0) * this.free * ground
    const lean = (.39 + pressure * .14 - compression * .42 + sway - .25 * this.change - .19 * reachOut
      - this.free * (.21 + .13 * compression) - .13 * fatigue) * (1 - 1.52 * this.toe)
    // The board completes its half turn under the rider. Shoulders open back
    // towards the bar and the head continues to look along the original tack.
    const twist = -this.lead * (.39 + .146 * ground + .16 * s.steer * this.lead)
      + (1.89 + .52 * this.free) * this.lead * this.toe * (1 - .12 * air)
    const passSide = this.giving
    const pull = Math.sin(this.pass * Math.PI)
    const coil = Math.sin(this.pass * Math.PI * 2)
    const flightSway = air * Math.sin(s.airTime * 3.64)
    this.torso.rotation.set(
      lerp(lean, .13 + .25 * s.tuck - .35 * whip + .034 * flightSway, air)
        - .25 * pull - .29 * this.pull - .21 * Math.max(this.oneFoot, s.boardOff),
      twist * (1 - .63 * this.extension - .68 * this.close) + .32 * passSide * coil
        - this.free * ground * this.lead * .22,
      this.lead * ((.535 * ground + .068 * pressure - .21 * this.change - .18 * this.free * ground - .17 * reachOut) * facing
        - .16 * Math.max(this.oneFoot, s.boardOff) + .035 * flightSway) - .21 * passSide * coil, 'XZY')
    const chest = this.torso.quaternion
    if (this.lost && air) {
      const fall = smoothstep(-s.vy, -1.7, 4.4)
      this.torso.rotateZ(this.giving * this.lost * air * (.22 - .48 * fall))
      this.torso.rotateX(this.lost * air * (.11 - .29 * fall))
    }
    if (fatigue > 0) {
      this.delta.copy(this.tow).applyQuaternion(this.turn.copy(chest).invert())
      const square = THREE.MathUtils.clamp(Math.atan2(-this.delta.x, Math.max(.35, -this.delta.z)), -.4, .4)
      chest.multiply(this.turn.setFromAxisAngle(up, square * fatigue))
    }
    if (this.extension > 0) {
      this.turn.setFromEuler(this.angles.set(-1.13 - .19 * this.loaded, towardKite * .86, -.06 * s.tack, 'YXZ'))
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
    if (this.free > 0) {
      // Look through the blind shoulder before the hips unwind, then pick
      // up the landing. Lower the eyes to the spreader during a rehook.
      this.turn.setFromEuler(this.angles.set(
        -.36 * this.extension - .36 * this.change - .24 * this.pull - .29 * smoothstep(-s.vy, .3, 5),
        lerp(-this.lead * (.95 - .5 * this.change - this.toe * 2.06 * ground), towardKite, this.extension)
          * (1 - this.close) + passSide * (.84 * pull + .26 * coil),
        this.lead * .11 - passSide * .28 * pull, 'YXZ'))
      this.face.quaternion.slerp(this.turn, this.free * (1 - this.grab))
    }
    if (this.lost && air) this.face.rotateX(this.lost * air * (.39 - .48 * smoothstep(-s.vy, -.8, 3.8)))
    this.hook.set(0, .094, -.185).applyQuaternion(chest)
    for (const side of this.sides) {
      side.shoulder.set(.201 * side.sign, .445 + .013 * fatigue, -.004 - .018 * fatigue).applyQuaternion(chest)
      side.hip.set(.096 * side.sign, -.002 + side.sign * this.lead * .034 * ground * facing, 0)
    }

    this.feet.set(-hipsX, boardY - hipsY, -hipsZ).applyAxisAngle(up, -spin)
    this.footRotation.setFromEuler(this.angles.set(edgeTilt * facing, 0, this.lead * facing * (.036 + .05 * pressure)))
    this.poseBoard(s, air, whip, yank, flightSway)
    this.poseLegs(s)
    this.poseBar(s)
    this.poseArms(s)
    if (this.lost) this.loseBar(s)
    this.publish()
  }

  private publish() {
    if (this.watch) this.sides[0].arm.wrist(this.watch, this.basis)
    if (this.leash) {
      // Solve the leash after both the legs and arms. A tucked knee or a
      // transferring wrist can then deflect the bungee on the same frame.
      const parked = this.lastTime < 0
      this.point.set(-.037, .111, .004).applyQuaternion(this.trim.quaternion).add(this.trim.position)
      this.leash.pose(this.torso.quaternion, this.point, parked ? 0 : this.free,
        parked ? 0 : this.pass, this.sides, this.taut)
    }
    this.group.updateMatrixWorld(true)

    this.board.setFromMatrixPosition(this.twin.mesh.matrixWorld)
    this.tip.set(deckLength, .06, 0).applyMatrix4(this.twin.mesh.matrixWorld)
    this.tail.set(-deckLength, .06, 0).applyMatrix4(this.twin.mesh.matrixWorld)
    this.head.setFromMatrixPosition(this.face.matrixWorld)
    this.harness.copy(this.hook).applyMatrix4(this.pelvis.matrixWorld)
    this.barLeft.set(-steeringAnchor, floatHeight, 0).applyMatrix4(this.bar.matrixWorld)
    this.barRight.set(steeringAnchor, floatHeight, 0).applyMatrix4(this.bar.matrixWorld)
    this.barCenter.setFromMatrixPosition(this.bar.matrixWorld)
    this.depower.set(0, depowerLength, 0).applyMatrix4(this.leader.matrixWorld)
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
    setPose(this.extension, -.378 * front, .19 + .174 * this.loaded, .673,
      -1.91, front * -.63, front * (.255 + .105 * flightSway))
    // Bring the board under the passing hip as the bar comes around the
    // waist, then extend the legs to spot the water. Mirror on the other tack.
    if (s.passProgress > 0) {
      const fold = air * Math.sin(Math.PI * s.passProgress) ** 4
      const hip = front * (s.passSide ?? 1)
      setPose(fold, .118 * hip, s.slim ? -.349 : -.436, -.295, .32, .36 * hip, .47 * hip)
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
    const chest = this.torso.quaternion
    const side = this.giving
    const free = smoothstep(this.free, .36, .96)
    const off = smoothstep(this.free, .24, .54)
    const upLine = this.line.copy(this.tow)
    this.outward.set(0, 0, -1).applyQuaternion(chest)
    // Keep the loaded center line on the hook, with the bar sliding over
    // it. Through an inversion, lead it around the chest and past the chin.
    const forward = this.tow.dot(this.outward)
    if (forward < .07) upLine.addScaledVector(this.outward, .07 - forward).normalize()
    const sheet = s.sheet ?? .56
    const travel = (.034 + .421 * (1 - sheet)) * (1 - smoothstep(this.free, 0, .32))
    const distance = lerp(loopLength + travel, .665, this.deadman)
    bar.position.copy(this.hook).addScaledVector(upLine, distance)
    // Draw the loop down under the lip of the hook before moving it away.
    // Hooking in follows precisely the same path in the opposite direction.
    this.radial.set(0, -.068 * off, -.059 * off * off).applyQuaternion(chest)
    bar.position.add(this.radial)

    if (free > 0) {
      // Pulled in, the hands are near the leading hip. At full power
      // extension is measured from the shoulders and limited by both arms.
      // During an S-bend the kite can move behind a shoulder in body
      // coordinates. Keep both wrists in front of the ribs as they follow.
      this.delta.copy(this.tow).applyQuaternion(this.turn.copy(chest).invert())
      this.delta.z = Math.min(-.47, this.delta.z - .13)
      const sweep = -.436 * this.delta.z
      this.delta.x = THREE.MathUtils.clamp(this.delta.x, -sweep, sweep)
      this.delta.normalize().applyQuaternion(chest)
      upLine.lerp(this.delta, free).normalize()
      this.point.set(0, .445, -.021).applyQuaternion(chest).addScaledVector(this.delta, .647)
      const hip = side * (1 - 2 * smoothstep(this.pass, .32, .68))
      this.pole.set(hip * .133 * this.pull, .16 + .046 * this.pull, -.354 + .05 * this.pull).applyQuaternion(chest)
      const extend = (1 - (1 - this.reach) ** 1.45) * (1 - this.pull * .46)
      this.pole.lerp(this.point, extend)
      bar.position.lerp(this.pole, free)
    }
    // Project the grips perpendicular to the loaded lines, then crank one
    // end in to steer. The independent center line never tilts with the bar.
    this.axis.set(1, 0, 0)
    if (this.toe > 0) this.axis.applyAxisAngle(up, 1.26 * this.toe * s.tack)
    this.point.set(1, 0, 0).applyQuaternion(chest)
    this.axis.lerp(this.point, Math.max(free, this.toe))
    const level = (1 - this.toe) * (1 - smoothstep(s.y, 0, 1.2))
      * (1 - smoothstep(Math.abs(upLine.y), .71, .96))
    this.point.set(-upLine.z, 0, upLine.x).normalize()
    this.axis.lerp(this.point, .8 * level)
    this.axis.addScaledVector(upLine, -this.axis.dot(upLine))
    if (this.axis.lengthSq() < .001) this.axis.crossVectors(upLine, this.outward)
    this.axis.normalize()
    this.pole.crossVectors(this.axis, upLine).normalize()
    this.basis.makeBasis(this.axis, upLine, this.pole)
    bar.quaternion.setFromRotationMatrix(this.basis)
    const loop = Math.sin(s.loopProgress * Math.PI)
    bar.rotateZ(-.37 * s.steer - .71 * s.tack * loop)
    if (this.close > 0) {
      // Follow the surface of the harness from the first hip, across the
      // small of the back, to the receiving hip. The bar stays tangential.
      const yaw = this.passAngle
      const arc = .15 * this.swap * (1 - this.swap)
      this.point.set((.324 + arc) * Math.sin(yaw), .224 - .105 * Math.sin(this.pass * Math.PI) ** 4,
        -(.298 + arc) * Math.cos(yaw)).applyQuaternion(chest)
      bar.position.lerp(this.point, this.close)
      // Roll the bar upright between the palms. A horizontal handoff
      // would cross both forearms through each other behind the harness.
      const swap = this.swap
      this.transfer.setFromEuler(this.angles.set(-.97 - .53 * swap, -yaw,
        -.16 * side * (1 - swap), 'YXZ')).premultiply(chest)
      this.transfer.multiply(this.turn.setFromAxisAngle(up, 1.38 * side * swap))
      bar.quaternion.slerp(this.transfer, this.close)
    }
    this.axis.set(1, 0, 0).applyQuaternion(bar.quaternion)

    // Clear the face including the steering ends, then intersect the two
    // arm-reach limits. A hand which is actually open exerts no constraint.
    this.delta.subVectors(this.face.position, bar.position)
    const across = THREE.MathUtils.clamp(this.axis.dot(this.delta), -.27, .27)
    this.delta.addScaledVector(this.axis, -across)
    const faceGap = this.delta.length()
    if (faceGap > 0 && faceGap < .163) bar.position.addScaledVector(this.delta, 1 - .163 / faceGap)
    for (const { sign, shoulder } of this.sides) {
      if (this.hold(s, sign) > .51 || this.deadman > .42 || (sign !== s.tack && this.glide > .35)
          || this.release(sign) > .08) continue
      this.delta.copy(bar.position).addScaledVector(this.axis, sign * this.grip(s, sign)).sub(shoulder)
      const reach = this.delta.length()
      if (reach <= .657) continue
      if (!this.free && !this.toe) {
        // Intersect the hand's reach sphere with the throw. Sliding the bar
        // down the line keeps the force pointing directly at the kite.
        const along = this.delta.dot(upLine)
        const d2 = along * along - reach * reach + .657 * .657
        if (d2 >= 0 && along > 0) {
          bar.position.addScaledVector(upLine, Math.sqrt(d2) - along)
          continue
        }
      }
      bar.position.addScaledVector(this.delta, .657 / reach - 1)
    }

    if (this.free < .32) {
      this.trim.position.copy(this.hook).add(this.radial)
      this.line.subVectors(bar.position, this.trim.position).normalize()
      // A very tight inverted loop can exhaust the throw. Pivot around the
      // hook instead of pulling the center of the bar through the release.
      if (bar.position.distanceToSquared(this.trim.position) < loopLength ** 2) {
        for (const { sign, shoulder } of this.sides) {
          if (this.hold(s, sign) > .51 || this.deadman > .42) continue
          this.delta.subVectors(shoulder, this.trim.position).addScaledVector(this.axis, -sign * this.grip(s, sign))
          const d = this.delta.length()
          this.delta.normalize()
          const cosine = (loopLength ** 2 + d * d - .657 ** 2) / (2 * loopLength * d)
          const projected = this.line.dot(this.delta)
          if (projected < cosine) {
            this.line.addScaledVector(this.delta, -projected).normalize()
              .multiplyScalar(Math.sqrt(Math.max(0, 1 - cosine * cosine))).addScaledVector(this.delta, cosine)
          }
        }
        bar.position.copy(this.trim.position).addScaledVector(this.line, loopLength)
      }
    } else {
      // Once unhooked the release seats against the bar. The loose loop
      // hinges down when the lines unload, clear of the back during a pass.
      // The loop swings sideways with the bar, clear of the lower hand.
      const hinge = 1.19 * side * this.swap
      const flare = .82 * this.pull
      this.delta.set(Math.sin(hinge) * Math.cos(this.passAngle) - flare * Math.sin(this.passAngle),
        Math.cos(hinge), Math.sin(hinge) * Math.sin(this.passAngle) + flare * Math.cos(this.passAngle))
        .normalize().applyQuaternion(chest)
      const drop = Math.max(this.pull, .38 + .45 * (s.slack ?? 0), 1 - smoothstep(this.reach, 0, .44))
      this.line.lerp(this.delta, drop * free).normalize()
      this.trim.position.copy(bar.position).addScaledVector(this.line, -loopLength)
    }
    this.poseTrim(this.line, free)
  }

  /** The hands have already been solved against the last reachable grip.
   * Only an actual dropped handle flies up the throw. The release and its
   * ring stay at the end of the bungee while the shaft runs to the stopper. */
  private loseBar(s: RideState) {
    const { bar, lost, tow } = this
    const chest = this.torso.quaternion
    // Start on the same side of the body as the failed exchange, including
    // a blind pull when the kite is directly above the rider's shoulders.
    const radial = this.radial.copy(bar.position).applyQuaternion(this.turn.copy(chest).invert())
    radial.y = 0
    radial.normalize().applyQuaternion(chest)
    const force = this.delta.copy(tow).addScaledVector(radial, .24).normalize()
    this.point.set(0, .12, 0).applyQuaternion(chest).addScaledVector(radial, .165)
      .addScaledVector(force, .685 + .092 * s.tension)
    this.trim.position.lerp(this.point, lost)
    this.turn.setFromUnitVectors(this.line, force)
    this.line.applyQuaternion(this.transfer.identity().slerp(this.turn, lost))

    // With no steering pressure the ends pivot into the wind. Both rear
    // line anchors and the independently loaded front lines follow along.
    this.axis.set(1, 0, 0).applyQuaternion(this.turn.copy(this.pelvis.quaternion).invert())
    this.axis.addScaledVector(tow, -this.axis.dot(tow)).normalize()
    this.pole.crossVectors(this.axis, tow)
    this.transfer.setFromRotationMatrix(this.basis.makeBasis(this.axis, tow, this.pole))
      .multiply(this.turn.setFromAxisAngle(up, s.tack * (.48 + .26 * Math.sin(11 * s.time))))
    bar.quaternion.slerp(this.transfer, lost)
    this.axis.set(1, 0, 0).applyQuaternion(bar.quaternion)
    this.poseTrim(this.line, 1)
    bar.position.copy(this.leader.position).addScaledVector(tow, .332 * lost)
  }

  private poseTrim(direction: THREE.Vector3, free: number, parked = false) {
    // Roll the oval loop into the plane of the bar while the quick release
    // remains a constant length. The leader starts at the swivel's eye.
    this.point.copy(this.axis).addScaledVector(direction, -direction.dot(this.axis))
    if (this.point.lengthSq() < .001) this.point.set(1, 0, 0).applyQuaternion(this.torso.quaternion)
    this.point.normalize()
    this.pole.crossVectors(this.point, direction).normalize()
    this.trim.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.point, direction, this.pole))
    this.leader.position.copy(this.trim.position).addScaledVector(direction, loopLength)
    this.delta.copy(direction).lerp(this.tow, free).normalize()
    this.leader.quaternion.setFromUnitVectors(up, this.delta)
    this.leader.scale.y = parked ? (this.bar.position.distanceTo(this.leader.position) + .026) / depowerLength : 1
  }

  /** The receiving hand sweeps around first. Both hands share the load
   * briefly, then the original hand releases and leads the ride-out. */
  private release(sign: number) {
    const p = sign === this.giving ? 1 - this.pass : this.pass
    return smoothstep(p, .036, .234) * (1 - smoothstep(p, .287, .48))
  }

  private hold(s: RideState, sign: number) {
    if (this.oneFoot > 0) return sign === s.tack ? smoothstep(this.oneFoot, .12, .46) : 0
    if (s.boardOff > 0) return sign === (this.tailLift ? -s.tack : s.tack) ? smoothstep(s.boardOff, .13, .48) : 0
    return sign === this.grabPose.hand * s.tack ? smoothstep(this.grab, .19, .97) : 0
  }

  private grip(s: RideState, sign: number) {
    const centre = Math.max(this.free, this.change)
    const twoHands = lerp(.116, .073 + .009 * this.swap, centre)
    return lerp(twoHands, .053, Math.max(this.hold(s, -sign), .38 * this.extension, this.glide, this.release(-sign)))
  }

  private poseArms(s: RideState) {
    const deck = this.twin.mesh
    const pass = this.pass
    for (const { sign, arm, shoulder, hand } of this.sides) {
      const leading = s.tack === sign
      const grab = this.hold(s, sign)
      const grip = this.grip(s, sign)
      let open = leading ? 0 : this.glide * .73
      hand.position.copy(this.bar.position).addScaledVector(this.axis, sign * grip)
      hand.quaternion.copy(this.bar.quaternion)
      if (!leading && this.glide > 0) {
        this.point.set(sign * .205, -.568, .078 + .051 * Math.sin(s.time * 4)).add(shoulder)
        hand.position.lerp(this.point, this.glide)
        hand.position.addScaledVector(this.point.set(sign * .19, -.06, -.19).applyQuaternion(this.torso.quaternion),
          Math.sin(this.glide * Math.PI))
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
      const release = this.release(sign)
      if (release > 0) {
        const first = sign === this.giving
        const t = THREE.MathUtils.clamp(((first ? 1 - pass : pass) - .053) / .406, 0, 1)
        const arc = Math.PI * t
        const width = Math.sin(arc)
        const chest = this.torso.quaternion
        // Carry the open palm clear of the waist and reach behind. A straight
        // interpolation between the two grips would pierce the ribcage.
        this.point.set(sign * (.084 + .434 * width), .139 - .076 * width,
          -.361 * Math.cos(arc)).applyQuaternion(chest)
        hand.position.lerp(this.point, release)
        this.turn.setFromEuler(this.angles.set(-1.08, -sign * arc, -.58 * sign * width, 'YXZ')).premultiply(chest)
        hand.quaternion.slerp(this.turn, release)
        open = smoothstep(release, 0, .83)
      }
      if (this.deadman > 0) {
        const release = smoothstep(this.deadman, .02, .63)
        open = release
        this.point.set(.447 * sign, .45, .132).add(shoulder)
        hand.position.lerp(this.point, release)
        this.turn.setFromEuler(this.angles.set(.14, -.51 * sign, -.67 * sign))
        hand.quaternion.slerp(this.turn, release)
      }
      if (this.lost) {
        // Uncurl first. The loaded hand follows the bar a short way, then
        // the arms flare to brace for impact. Reach back as the cord reels in.
        const loose = smoothstep(this.lost, .015, .84)
        const spread = smoothstep(s.crash, .12, .83)
        const side = sign * this.giving
        const balance = smoothstep(-s.vy, -1.7, 4.4) * smoothstep(s.y, .04, 1.3)
        open = Math.max(open, smoothstep(this.lost, 0, .21))
        this.point.set(sign * (.56 + .092 * spread - .102 * balance),
          .42 - .124 * side - .26 * spread + .304 * side * balance,
          -.305 + .164 * side + .218 * spread - .21 * side * balance)
          .applyQuaternion(this.torso.quaternion)
        hand.position.lerp(this.point, loose)
        const tug = .116 * Math.sin(this.lost * Math.PI)
        hand.position.addScaledVector(this.tow, tug)
        this.turn.setFromEuler(this.angles.set(-.89 - .55 * spread, -.77 * sign,
          sign * (.48 - .36 * spread), 'YXZ')).premultiply(this.torso.quaternion)
        hand.quaternion.slerp(this.turn, loose)
      } else if (s.crash > 0) {
        open = Math.max(open, s.crash)
        this.point.set(.43 * sign, -.14, -.23).add(shoulder)
        hand.position.lerp(this.point, smoothstep(s.crash, .015, .52))
      }
      if (hand instanceof THREE.Mesh && hand.morphTargetInfluences) hand.morphTargetInfluences[0] = open
      if (this.free || pass || this.glide) {
        hand.position.sub(shoulder).clampLength(0, .658).add(shoulder)
      }
      this.pole.set(.58 * sign, -.94, .41 - .63 * this.extension)
      if (!leading && this.glide > 0) {
        this.pole.lerp(this.point.set(.34 * sign, -.46, .97).applyQuaternion(this.torso.quaternion), this.glide)
      }
      if (this.free) {
        // Elbows trail the load and flare apart during the pull. A passing
        // elbow points behind the shell to clear the arm on the other side.
        const chest = this.torso.quaternion
        this.delta.copy(hand.position).applyQuaternion(this.turn.copy(chest).invert())
        const behind = smoothstep(this.delta.z, -.32, .094)
        const low = smoothstep(.55 - this.delta.y, 0, .29) * smoothstep(-this.delta.z, .16, .32)
          * smoothstep(sign * this.delta.x, -.13, .086)
        // The elbow follows the outside of the ribs as the wrist crosses
        // the chest. Folding straight back here would invert the IK plane.
        this.point.set(sign * (1.16 + .32 * behind - .66 * low), -.88 + .46 * behind - .34 * release,
          -.49 + 1.86 * behind + 1.3 * low).applyQuaternion(chest)
        this.pole.lerp(this.point, this.free)
      }
      arm.pose(shoulder, hand.position, this.pole)
    }
  }
}
