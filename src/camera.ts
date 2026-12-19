import * as THREE from 'three'
import type { CameraName } from './catalog'
import type { RideState } from './sim'
import type { Rider } from './rider'
import type { Ocean } from './ocean'
import { canopyRim, kiteAxes, lineLength } from './kite'

const { damp, clamp, smoothstep } = THREE.MathUtils

export class FollowCamera {
  readonly camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.06, 4000)
  touchFraming = false
  private theta = 0
  private rise = 0
  private range = 0
  private tilt = 0
  private roll = 0
  private offset = 0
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
    const air = smoothstep(s.y, 0, s.unhooked ? 1.5 : 6)
    const lens = this.camera
    const portrait = clamp((1.3 - lens.aspect) * 1.25, 0, 1)
    const airborneLoop = s.loopProgress > 0 || s.loops > 0
    const groundYaw = s.heading - (s.tack < 0 ? Math.PI : 0)
    const forward = Math.min(1, s.speed / 10) * s.tack
    const hook = Number(s.unhooked)
    const twist = s.tack * Math.sin(s.loopProgress * Math.PI * 2)
    let yaw = forward * (0.68 + 0.3 * portrait - (s.unhooked ? 1.26 : 0.33) * air) - groundYaw * 0.44
    let distance = 5.05 + 0.85 * portrait + 0.25 * s.charge + air * (airborneLoop ? 0.3 : -1.19) - hook * 0.24
    let rise = 1.02 + 0.11 * water + air * (s.unhooked ? 0.32 : 0.62)
    let tilt = 0.225 - 0.375 * air - 0.043 * hook - 0.093 * portrait * (1 - air)
    let shift = forward * (0.56 - 0.4 * air) * (1 - 0.55 * portrait)
    let fov = 69 + 5 * portrait + Math.min(4, s.speed * 0.23) - s.charge * 3 - air * 17
    const bob = 0.017 * Math.sin(7.35 * t) + 0.009 * Math.cos(t * 13.7)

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
      tilt = 0
    } else if (camera === 'Wide') {
      yaw = forward * 0.42
      distance = 19.5 + 12.5 * portrait + 1.5 * air
      rise = 2.6 + 0.27 * s.y
      tilt = shift = 0
      fov = 58 + portrait * 9
    } else if (camera === 'Rail') {
      yaw = Math.PI + 0.57 * forward + 0.33 * Math.sin(t * 0.55) - 0.22 * groundYaw
      distance = 3.85 + 0.4 * air + portrait * (.55 + .38 * air) + .51 * s.superman
      rise = 0.67 + 0.27 * air + 0.17 * Math.sin(t * 0.89)
      tilt = 0.07 - 0.055 * air - .12 * s.superman
      shift = -forward * 0.28
      fov = 51 + 4 * portrait
    } else if (camera === 'Helmet') {
      yaw = forward * 1.08 - groundYaw * 0.65
      rise = 0
      tilt = 0.11 - 0.41 * air + Math.max(0, s.vy) * 0.018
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
      const scale = Math.sqrt(size / 9)
      this.sail.copy(rider.harness).addScaledVector(this.look, lineLength(size))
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
      kiteAxes(s, this.look, this.right, this.point)
      const scale = Math.sqrt(size / 9)
      lens.up.set(0, .81, 1).normalize()
      lens.position.copy(rider.harness).addScaledVector(this.look, lineLength(size) - .12 * scale)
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
      lens.position.copy(rider.harness).addScaledVector(this.look, 4.05 + portrait)
        .addScaledVector(this.right, 0.35)
      this.target.copy(rider.harness)
      this.target.y -= 0.10
      if (portrait > 0) this.target.lerp(rider.board, portrait * .18 * s.superman)
    } else if (helmet) {
      const inverted = Math.max((1 - Math.cos(s.roll)) * .5, s.deadman ?? 0, s.superman ?? 0)
      let offset = 0.149 + 0.54 * inverted
      const swing = Math.max(s.unhooked ? smoothstep(s.y, 0, .88) : 0, smoothstep(inverted, .02, .26),
        smoothstep(1 - Math.cos(s.spinYaw ?? 0), .15, .83))
      if (swing > 0) {
        // The horizon stays upright through handle passes and inverted
        // raleys. Keep the lens in front of gear crossing the eye line.
        const clearance = (part: THREE.Vector3, margin: number) => {
          const forward = (part.x - rider.head.x) * this.look.x + (part.z - rider.head.z) * this.look.z
          return (forward + margin) * clamp((1.2 - Math.abs(part.y - rider.head.y)) / 0.6, 0, 1)
        }
        offset += swing * (Math.max(offset, clearance(rider.board, 0.46), clearance(rider.harness, 0.31)) - offset)
      }
      lens.position.copy(rider.head).addScaledVector(this.look, offset)
      lens.position.y = Math.max(water + 0.19, lens.position.y + 0.14)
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
    }
    const floor = ocean.height(lens.position.x, lens.position.z, t) + 0.19
    lens.position.y = Math.max(floor, lens.position.y)
    const wide = camera === 'Wide' && !this.orbit && !racing
    if (wide) {
      // Bisect the apparent arc of the lines, with a little more weight on
      // the rider. Smooth the pan separately from the rig's fast rotation.
      this.sail.set(s.kx, s.ky, s.kz).multiplyScalar(20 + (size - 9) * 0.42).add(rider.harness)
      this.target.subVectors(rider.harness, lens.position).normalize()
      this.point.subVectors(this.sail, lens.position).normalize()
      this.target.lerp(this.point, 0.455).normalize()
      this.focus.lerp(this.target, 1 - Math.exp(-9 * dt)).normalize()
      this.target.addVectors(lens.position, this.focus)
    }
    lens.lookAt(this.target)
    lens.rotateZ(this.roll)
    lens.updateMatrixWorld()
    lens.zoom = 1
    // Shift the optical centre above the thumb controls without changing
    // the rider's perspective or moving the lens closer to the water.
    const lift = this.touchFraming && !this.orbit && !helmet
      ? .058 * (1 - smoothstep(lens.aspect, .52, .9)) : 0
    const headroom = 1 - 2 * lift / .91
    if (canopy) {
      const scale = Math.sqrt(size / 9)
      const extent = (center: THREE.Vector3, r: number) => {
        const p = this.focus.copy(center).applyMatrix4(lens.matrixWorldInverse)
        return Math.max((Math.abs(p.x) + r) / lens.aspect, (Math.abs(p.y) + r) / headroom) / Math.max(.1, -p.z - r * .3)
      }
      let edge = rider.silhouette(extent)
      kiteAxes(s, this.look, this.right, this.point)
      for (const rim of canopyRim) {
        this.target.copy(this.sail).addScaledVector(this.right, rim.x * scale)
          .addScaledVector(this.point, rim.y * scale).addScaledVector(this.look, rim.z * scale)
        edge = Math.max(edge, extent(this.target, .18 * scale))
      }
      const zoom = Math.min(1, .913 * Math.tan(lens.fov * Math.PI / 360) / edge)
      lens.zoom = this.wideZoom = Math.min(zoom, damp(this.wideZoom, zoom, 4.5, dt))
    } else if (wide) {
      // Protect both ends of the lines even on a narrow phone, including
      // the wingtips and board. Zoom out immediately and ease back in.
      const extent = (subject: THREE.Vector3, radius: number) => {
        const p = this.point.copy(subject).applyMatrix4(lens.matrixWorldInverse)
        return Math.max((Math.abs(p.x) + radius) / lens.aspect, (Math.abs(p.y) + radius) / headroom) / Math.max(0.1, -p.z)
      }
      const edge = Math.max(extent(rider.harness, 1.6) / 0.72, extent(this.sail, 3.7) / 0.92)
      const zoom = Math.min(1, Math.tan(lens.fov * Math.PI / 360) / edge)
      lens.zoom = this.wideZoom = Math.min(zoom, damp(this.wideZoom, zoom, 4, dt))
    } else if (!this.orbit && (camera === 'Waterline' || (!racing || this.touchFraming) &&
      (camera === 'Rail' || camera === 'Chase' || camera === 'Lines' || camera === 'Wide'))) {
      // Allow for perspective when a released hand or foot moves toward
      // the lens. Ease back in only after the rider has made the catch.
      const edge = rider.silhouette((part, margin) => {
        const p = this.point.copy(part).applyMatrix4(lens.matrixWorldInverse)
        return Math.max((Math.abs(p.x) + margin) / lens.aspect, (Math.abs(p.y) + margin) / headroom) / Math.max(.1, -p.z - margin * .33)
      })
      const zoom = Math.min(1, .936 * Math.tan(lens.fov * Math.PI / 360) / edge)
      lens.zoom = this.actionZoom = Math.min(zoom, damp(this.actionZoom, zoom, 3.4, dt))
    }
    if (lift > 0) lens.setViewOffset(lens.aspect, 1, 0, lift, lens.aspect, 1)
    else if (lens.view?.enabled) lens.clearViewOffset()
    else lens.updateProjectionMatrix()
  }
}
