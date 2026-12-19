import * as THREE from 'three'
import type { CameraName } from './catalog'
import type { RideState } from './sim'
import type { Rider } from './rider'
import type { Ocean } from './ocean'
import { canopyRim, kiteAxes, kiteCenter, kitePose, lineBow } from './kite'

const { damp, clamp, lerp, smoothstep } = THREE.MathUtils

export class FollowCamera {
  readonly camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.06, 4000)
  touchFraming = false
  /** Fraction of frame height covered by the interactive replay graph. */
  reviewInset = 0
  private reviewZoom = 1
  private reviewCenter = 0
  private lastInset = 0
  private theta = 0
  private rise = 0
  private range = 0
  private tilt = 0
  private roll = 0
  private offset = 0
  private transfer = 0
  private extension = 0
  private lastTime = -1
  private mode: CameraName = 'Chase'
  private readonly target = new THREE.Vector3()
  private readonly look = new THREE.Vector3()
  private readonly right = new THREE.Vector3()
  private readonly sail = new THREE.Vector3()
  private readonly focus = new THREE.Vector3()
  private readonly point = new THREE.Vector3()
  private wideZoom = 1
  private actionZoom = 1
  private wingSide = 1
  private userYaw = 0
  private userPitch = 0
  private userZoom = 1
  private orbit = false

  reset() {
    this.lastTime = -1
    this.userYaw = 0
    this.userPitch = 0
    this.userZoom = 1
    this.orbit = false
  }

  drag(x: number, y: number) {
    this.userYaw -= x * 5
    this.userPitch = clamp(this.userPitch + y * 3, -0.5, 1.2)
    this.orbit = true
  }

  zoom(delta: number) {
    this.userZoom = clamp(this.userZoom * Math.exp(delta * 0.001), 0.37, 3.5)
    this.orbit = true
  }

  position(s: RideState, rider: Rider, camera: CameraName, motion: boolean, ocean: Ocean, racing: boolean, size = 9) {
    const water = ocean.height(s.x, s.z, s.time)
    const t = s.time
    const change = t - this.lastTime
    const fresh = this.lastTime < 0 || change < 0 || change > 0.3 || camera !== this.mode
    if (camera !== this.mode) this.reset()
    this.lastTime = t
    this.mode = camera
    const dt = fresh ? 10 : change
    // The body switches load within a fraction of a second. Let the
    // outside camera follow that change without whipping through the arc
    // on the one frame when touchdown clears the stored edge load.
    this.transfer = damp(this.transfer, s.hookBlend, 10, dt)
    const arms = camera === 'Helmet' ? s.hookBlend : this.transfer
    const air = lerp(smoothstep(s.y, 0, 6), smoothstep(s.y, 0, 1.35), arms)
    const extension = Math.max(s.load * (1 - s.compression), air)
    this.extension = Math.max(extension, damp(this.extension, extension, 5, dt))
    const lens = this.camera
    const portrait = clamp((1.3 - lens.aspect) * 1.25, 0, 1)
    const airborneLoop = s.loopProgress > 0 || s.loops > 0
    const groundYaw = s.heading - (s.tack < 0 ? Math.PI : 0)
    const forward = Math.min(1, s.speed / 10) * s.tack
    const twist = s.tack * Math.sin(s.loopProgress * Math.PI * 2)
    let yaw = forward * (0.68 + 0.3 * portrait - .33 * air) - groundYaw * 0.44
    let distance = 5.05 + 0.85 * portrait + 0.25 * s.charge + air * (airborneLoop ? 0.3 : -1.19)
    let rise = 1.02 + 0.11 * water + air * 0.62
    let tilt = 0.225 - 0.375 * air - 0.093 * portrait * (1 - air)
    let shift = forward * (0.56 - 0.4 * air) * (1 - 0.55 * portrait)
    let fov = 69 + 5 * portrait + Math.min(4, s.speed * 0.23) - s.charge * 3 - air * 17
    const bob = 0.017 * Math.sin(7.35 * t) + 0.009 * Math.cos(t * 13.7)

    if (camera === 'Chase' && !racing) {
      // Move broadside as the rider loads, *before* the short pop. Looking
      // straight up the wake hides the transfer behind the released board.
      const send = smoothstep(s.kiteAngle, 54, 84) * s.tension
      const pass = air * Math.max(s.barPull, s.slack * .72)
      const angle = .12 + .06 * portrait - .97 * this.extension - .24 * s.barPull * air
      yaw = lerp(yaw, forward * angle - groundYaw * .28, arms)
      distance = lerp(distance + .16 * send, 4.12 + 1.22 * portrait - .4 * air - .31 * pass, arms)
      rise = lerp(rise, .94 + .09 * water - .72 * air + .19 * pass, arms)
      tilt = lerp(tilt + .027 * send * (1 - air), .084 - .046 * air, arms)
      shift = lerp(shift, forward * (.37 - .24 * air) * (1 - .52 * portrait), arms)
      fov = lerp(fov, 61 + 7 * portrait - 8 * air - 4 * pass, arms)
    }
    if (camera === 'Chase' && !racing && s.loopProgress > 0) {
      // Pull back as the kite dives. Lead its arc while keeping the rider close
      // enough to see a grab or an inversion through the power stroke.
      const dive = smoothstep(s.loopProgress, 0, 0.22) * (1 - smoothstep(s.loopProgress, 0.72, 1))
      const follow = dive * (1 - smoothstep(s.kiteAngle, 58, 88))
      const low = motion ? follow * air * (1 - smoothstep(s.kiteAngle, 40, 70)) : 0
      distance += (1.85 + 1.4 * portrait) * dive
      fov += (10 + 17 * portrait) * dive
      // At the bottom of a loop the rider and the canopy cross in projection.
      // Dip below the board for a clear silhouette against the sky.
      rise -= 3.25 * low
      tilt += 0.21 * follow * air + 0.12 * low
      shift += (2.6 + 0.55 * portrait) * s.kx * follow
      yaw += (0.3 * s.kx - 0.15 * s.tack) * follow
    } else if (camera === 'Waterline') {
      // A water photographer planing alongside the tail. Stay low over
      // the wake and let the board rise above the lens as the edge releases.
      const carve = motion ? .13 * s.steer + .083 * Math.sin(t * .84) : 0
      yaw = forward * (racing ? 1.27 : .46 + .22 * s.charge - .65 * air) - groundYaw * .54 + carve
      distance = 2.37 + .38 * portrait + .7 * air + .63 * Number(racing)
      rise = .41 - .69 * air - .082 * s.charge
      fov = 48 + 7 * portrait + 2.6 * s.charge
      shift = forward * (.23 - .19 * air) * (1 - .63 * portrait)
      if (!racing) {
        yaw -= forward * arms * (.44 + .45 * this.extension - .27 * air)
        rise += .34 * arms * air
      }
      tilt = 0
    } else if (camera === 'Wide') {
      yaw = forward * (0.42 - .69 * arms)
      distance = 19.5 + 12.5 * portrait + 1.5 * air
      rise = 2.6 + 0.27 * s.y
      tilt = shift = 0
      fov = 58 + portrait * 9
    } else if (camera === 'Rail') {
      yaw = Math.PI + 0.57 * forward + 0.33 * Math.sin(t * 0.55) - 0.22 * groundYaw
      // The reverse angle puts the hand-off on the near side of the hip.
      if (!racing) yaw = lerp(yaw, Math.PI - forward * (.21 + .43 * this.extension), arms)
      distance = 3.85 + 0.4 * air + portrait * (.55 + .38 * air) + .51 * s.superman
      if (!racing) distance -= .72 * air * arms
      rise = 0.67 + 0.27 * air + 0.17 * Math.sin(t * 0.89)
      tilt = 0.07 - 0.055 * air - .12 * s.superman
      shift = -forward * 0.28
      fov = 51 + 4 * portrait
    } else if (camera === 'Helmet') {
      yaw = forward * 1.08 - groundYaw * 0.65
      rise = 0
      tilt = lerp(.11 - .41 * air + Math.max(0, s.vy) * .018, .10 - .155 * air + .08 * s.barPull, arms)
      distance = 0
      fov = 100 + portrait * 12
      shift = 0
    } else if (camera === 'Lines') {
      fov = 51 + portrait * 22
      distance = 4.6
    } else if (camera === 'Wingtip') {
      fov = 48 + portrait * 19
      distance = 14
    } else if (camera === 'Canopy') {
      fov = 49 + 23 * portrait
      distance = 21
    } else if (camera === 'Drone') {
      // A moving, slightly offset crane keeps the riders ahead in frame
      // and shows the gates and wake when the pack is abreast.
      const drift = motion && !racing ? Math.sin(t * .23) * .32 : 0
      yaw = s.tack * (racing ? Math.PI * .5 : 1.22) - groundYaw * (racing ? .32 : .69) + drift
      distance = (racing ? 16.5 : 12.8) + portrait * 7 + 2.8 * air
      rise = (racing ? 10.4 : 7.8) + 1.2 * portrait - Math.min(s.y * .31, 4.3)
      tilt = (racing ? -.41 : -.39) + .17 * air
      shift = 0
      fov = 56 + portrait * 12
    }
    if (racing && (camera === 'Chase' || camera === 'Wide' || camera === 'Helmet')) {
      // Gate directions are relative to the course, even as a jump pulls
      // the rider downwind. Pan with carves, then return to the course axis.
      yaw = Math.PI * 0.5 * s.tack - groundYaw * (1 - air) * 0.33
      tilt = camera === 'Helmet' ? -0.08 : -0.065 - 0.23 * air
      shift = 0
      if (camera !== 'Helmet') {
        rise += 1.4 + air * 1.3 - portrait * (0.62 + air * 0.45)
        distance = camera === 'Wide' ? 12 : 5.38 + 0.45 * portrait
        fov += 11 * portrait
      }
    }
    if (motion) {
      rise += (1 - air) * bob + s.compression * 0.12
      fov += 6 * Math.sin(Math.PI * s.loopProgress) + 0.095 * Math.max(0, s.vy)
    }
    const bank = motion ? -0.044 * s.steer + 0.025 * twist + 0.046 * s.crash : 0
    const previousYaw = this.theta
    this.theta = damp(this.theta, yaw, 5, dt)
    const dive = camera === 'Chase' && s.loopProgress > 0 && !racing
    this.tilt = damp(this.tilt, tilt, dive ? 7.5 : 4.4, dt)
    this.rise = damp(this.rise, rise, dive ? 7.5 : 5, dt)
    this.range = damp(this.range, distance, 4.5, dt)
    this.roll = damp(this.roll, bank, 7, dt)
    this.offset = damp(this.offset, shift, 12, dt)
    lens.fov = damp(lens.fov, fov, 5, dt)
    const azimuth = this.theta + this.userYaw
    this.look.set(Math.sin(azimuth), 0, -Math.cos(azimuth))
    this.right.set(-this.look.z, 0, this.look.x)
    const helmet = camera === 'Helmet' && !this.orbit
    rider.setHelmet(helmet)
    lens.up.set(0, 1, 0)
    const canopy = camera === 'Canopy' && !this.orbit
    if (canopy) {
      // Follow from outside the arc of the lines. Transport the camera
      // axes independently of the full turns of the kite, so the rider
      // stays below the wing even at the bottom of a double loop.
      const bank = motion ? .54 * Math.sin(s.kiteBank) : 0
      kiteAxes(s, this.look, this.right, this.point, bank)
      kiteCenter(s, rider, size, this.sail, this.look)
      const scale = Math.sqrt(size / 9)
      const orbit = motion ? Math.sin(t * .68) * 1.18 : 0
      const reach = motion ? .78 * Math.cos(.61 * t) : 0
      lens.position.copy(this.sail).addScaledVector(this.look, (7.74 + reach) * scale)
        .addScaledVector(this.right, orbit).addScaledVector(this.point, (5.26 + .31 * portrait) * scale)
      lens.position.y = Math.max(lens.position.y, ocean.height(lens.position.x, lens.position.z, t) + .51)
      lens.up.lerp(this.point.negate(), .70).normalize()
      this.target.subVectors(this.sail, lens.position).normalize()
      this.point.subVectors(rider.harness, lens.position).normalize()
      this.target.lerp(this.point, .431).normalize().add(lens.position)
    } else if (camera === 'Waterline' && !this.orbit) {
      const radius = this.range
      this.target.copy(rider.harness).multiplyScalar(.53)
        .addScaledVector(rider.board, .255).addScaledVector(rider.head, .215)
      lens.position.copy(this.target).addScaledVector(this.look, -radius)
      lens.position.y = s.y + this.rise + water * (1 - air)
      this.target.addScaledVector(this.right, this.offset)
    } else if (camera === 'Wingtip' && !this.orbit) {
      // Offset the lens from the wingtip by the radius of the inflated
      // frame. Stay on the same wing when the rider switches tack.
      if (fresh) this.wingSide = s.tack
      kitePose(s, rider, size, this.sail, this.look, this.right, this.point)
      const scale = Math.sqrt(size / 9)
      lens.up.set(0, .81, 1).normalize()
      lens.position.copy(this.sail).addScaledVector(this.look, -.12 * scale)
        .addScaledVector(this.right, this.wingSide * (3.91 - portrait * .52) * scale)
        .addScaledVector(this.point, -1.17 * scale)
      this.target.copy(rider.harness)
      this.target.y -= .09
    } else if (camera === 'Lines' && !this.orbit) {
      // A stabilized action camera just to one side of the front lines.
      // A downwind component keeps the horizon stable as the kite reaches 12.
      lens.up.set(0, 0.82, 1).normalize()
      this.look.set(s.kx, s.ky, s.kz)
      this.right.crossVectors(lens.up, this.look).normalize()
      lineBow(s, this.point)
      lens.position.copy(rider.harness).lerp(rider.barCenter, .56 * arms)
        .addScaledVector(this.look, 4.05 + portrait)
        .addScaledVector(this.right, 0.35).addScaledVector(this.point, .39)
      this.target.copy(rider.harness)
      this.target.y -= 0.10
      if (portrait > 0) this.target.lerp(rider.board, portrait * .18 * s.superman)
    } else if (helmet) {
      // A long forward offset would pass through the gloves on a regrab.
      // Sit on the crown of the helmet through the roll, clear of the
      // shoulders, while the horizon stays level.
      lens.position.subVectors(rider.head, rider.harness).setLength(.18 - .06 * arms)
        .add(rider.head).addScaledVector(this.look, .106 - .016 * arms)
      lens.position.y = Math.max(water + .19, lens.position.y)
      this.target.copy(lens.position).add(this.look)
      this.target.y += Math.tan(this.tilt)
    } else {
      const radius = Math.max(this.range, 3) * this.userZoom
      const d = radius * Math.cos(this.userPitch)
      const base = s.y + water * (1 - air)
      lens.position.set(s.x, base, s.z).addScaledVector(this.look, -d)
      lens.position.y = Math.max(water + 0.33, base + this.rise + radius * Math.sin(this.userPitch))
      this.target.set(s.x, this.orbit ? base + 0.85 : base + this.rise + d * Math.tan(this.tilt), s.z)
      if (!this.orbit) this.target.addScaledVector(this.right, this.offset)
      if (camera === 'Chase' && !this.orbit && !racing && arms > 0) {
        // Keep the hands and the tail in frame as the rider stretches out,
        // then centre the hip when the bar comes in for a blind transfer.
        this.point.copy(rider.harness).multiplyScalar(.45)
          .addScaledVector(rider.board, .25).addScaledVector(rider.head, .14)
          .addScaledVector(rider.barCenter, .16).addScaledVector(this.right, .38 * this.offset)
        this.target.lerp(this.point, .76 * arms * Math.max(air, .47 * this.extension))
      }
    }
    const floor = ocean.height(lens.position.x, lens.position.z, t) + 0.19
    lens.position.y = Math.max(floor, lens.position.y)
    const wide = camera === 'Wide' && !this.orbit && !racing
    if (wide) {
      // Bisect the apparent arc of the lines, with a little more weight on
      // the rider. Smooth the pan separately from the rig's fast rotation.
      kitePose(s, rider, size, this.sail, this.look, this.right, this.point)
      this.sail.addScaledVector(this.look, -1)
      this.target.subVectors(rider.harness, lens.position).normalize()
      this.point.subVectors(this.sail, lens.position).normalize()
      this.target.lerp(this.point, 0.455).normalize()
      // Carry the framing around with the camera. Damping the orbit itself
      // a second time pushes the sail out to the edge on a phone.
      this.focus.applyAxisAngle(lens.up, previousYaw - this.theta)
      this.focus.lerp(this.target, 1 - Math.exp(-9 * dt)).normalize()
      this.target.addVectors(lens.position, this.focus)
    }
    lens.lookAt(this.target)
    lens.rotateZ(this.roll)
    lens.updateMatrixWorld()
    lens.zoom = 1
    // Shift the optical centre above the thumb controls without changing
    // the rider's perspective or moving the lens closer to the water.
    let lift = this.touchFraming && !this.orbit && !helmet
      ? .058 * (1 - smoothstep(lens.aspect, .52, .9)) : 0
    const headroom = 1 - 2 * lift / .91
    // The graph can open or close while paused, with no elapsed time.
    const fitStep = this.lastInset === this.reviewInset ? dt : 10
    if (this.reviewInset > 0) {
      const inset = Math.min(.7, this.reviewInset)
      // Manual orbit owns the crop. In first person keep the bar and the
      // horizon up above the graph without trying to frame our own head.
      if (this.orbit || helmet) {
        if (helmet) lens.zoom = 1 - .55 * inset
        lift = inset * .5
      } else {
        lift = this.fitReview(inset, s, rider, size, canopy || wide, fitStep)
      }
    } else if (canopy) {
      const extent = (center: THREE.Vector3, r: number) => {
        const p = this.focus.copy(center).applyMatrix4(lens.matrixWorldInverse)
        return Math.max((Math.abs(p.x) + r) / lens.aspect, (Math.abs(p.y) + r) / headroom) / Math.max(.1, -p.z - r * .3)
      }
      const edge = Math.max(rider.silhouette(extent), this.wingExtent(s, rider, size, extent))
      const zoom = Math.min(1, .913 * Math.tan(lens.fov * Math.PI / 360) / edge)
      lens.zoom = this.wideZoom = Math.min(zoom, damp(this.wideZoom, zoom, 4.5, fitStep))
    } else if (wide) {
      // Protect both ends of the lines even on a narrow phone, including
      // the wingtips and board. Zoom out immediately and ease back in.
      const extent = (subject: THREE.Vector3, radius: number) => {
        const p = this.point.copy(subject).applyMatrix4(lens.matrixWorldInverse)
        return Math.max((Math.abs(p.x) + radius) / lens.aspect, (Math.abs(p.y) + radius) / headroom) / Math.max(0.1, -p.z)
      }
      const edge = Math.max(extent(rider.harness, 1.6) / 0.72, extent(this.sail, 3.7) / 0.92)
      const zoom = Math.min(1, Math.tan(lens.fov * Math.PI / 360) / edge)
      lens.zoom = this.wideZoom = Math.min(zoom, damp(this.wideZoom, zoom, 4, fitStep))
    } else if (!this.orbit && (camera === 'Waterline' || (!racing || this.touchFraming) &&
      (camera === 'Rail' || camera === 'Chase' || camera === 'Lines' || camera === 'Wide'))) {
      // Allow for perspective when a released hand or foot moves toward
      // the lens. Ease back in only after the rider has made the catch.
      const edge = rider.silhouette((part, margin) => {
        const p = this.point.copy(part).applyMatrix4(lens.matrixWorldInverse)
        return Math.max((Math.abs(p.x) + margin) / lens.aspect, (Math.abs(p.y) + margin) / headroom) / Math.max(.1, -p.z - margin * .33)
      })
      const zoom = Math.min(1, .936 * Math.tan(lens.fov * Math.PI / 360) / edge)
      lens.zoom = this.actionZoom = Math.min(zoom, damp(this.actionZoom, zoom, 3.4, fitStep))
    }
    this.lastInset = this.reviewInset
    if (lift !== 0) lens.setViewOffset(lens.aspect, 1, 0, lift, lens.aspect, 1)
    else if (lens.view?.enabled) lens.clearViewOffset()
    else lens.updateProjectionMatrix()
  }

  private wingExtent(s: RideState, rider: Rider, size: number, extent: (v: THREE.Vector3, r: number) => number) {
    kitePose(s, rider, size, this.sail, this.look, this.right, this.point)
    const scale = Math.sqrt(size / 9)
    let edge = 0
    for (const rim of canopyRim) {
      this.target.copy(this.sail).addScaledVector(this.right, rim.x * scale)
        .addScaledVector(this.point, rim.y * scale).addScaledVector(this.look, rim.z * scale)
      edge = Math.max(edge, extent(this.target, .18 * scale))
    }
    return edge
  }

  /** A side-on raley often needs only a vertical shift. Measure both ends
   * of the pose independently so an off-centre rider can keep that scale. */
  private fitReview(inset: number, s: RideState, rider: Rider, size: number, fullSail: boolean, dt: number) {
    const lens = this.camera
    let low = Infinity, high = -Infinity
    const extent = (center: THREE.Vector3, radius: number) => {
      const p = this.target.copy(center).applyMatrix4(lens.matrixWorldInverse)
      const depth = Math.max(.1, -p.z)
      const margin = radius * (1 + Math.abs(p.y) / depth) / Math.max(.1, depth - radius)
      low = Math.min(low, p.y / depth - margin)
      high = Math.max(high, p.y / depth + margin)
      return (Math.abs(p.x) + radius) / (lens.aspect * Math.max(.1, depth - radius * .33))
    }
    let width = rider.silhouette(extent)
    if (fullSail) width = Math.max(width, this.wingExtent(s, rider, size, extent))
    const tangent = Math.tan(lens.fov * Math.PI / 360)
    const room = .93 * (1 - inset)
    const zoom = Math.min(1, .93 * tangent / width, 2 * room * tangent / (high - low))
    lens.zoom = this.reviewZoom = Math.min(zoom, damp(this.reviewZoom, zoom, 4.5, dt))
    const scale = lens.zoom / tangent
    this.reviewCenter = clamp(damp(this.reviewCenter, inset, 8, dt),
      inset - room - low * scale, inset + room - high * scale)
    return this.reviewCenter * .5
  }
}
