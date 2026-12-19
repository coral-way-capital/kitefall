import type * as THREE from 'three'
import type { Ocean } from './ocean'
import type { RideState } from './sim'
import { CourseView } from './cross/view'
import { centerAt, gates } from './cross/layout'

const missPenalty = 5
const clearance = 1

/** A timed slalom. The scoring path has no dependency on a WebGL context. */
export class Course {
  readonly count = gates.length
  cleared = 0
  passed = 0
  penalty = 0
  feedback = ''

  private view?: CourseView
  private shown = false
  private last = { x: 0, y: 0, z: 0, time: 0 }

  get visible() { return this.shown }
  set visible(active: boolean) {
    this.shown = active
    if (this.view) this.view.group.visible = active
  }

  get finished() { return this.passed === this.count }

  attach(scene: THREE.Scene, ocean: Ocean) {
    if (!this.view) this.view = new CourseView(scene, ocean)
    this.view.group.visible = this.shown
  }

  reset() {
    this.cleared = this.passed = this.penalty = 0
    this.feedback = ''
    this.last = { x: 0, y: 0, z: 0, time: 0 }
  }

  step(s: RideState) {
    // Intersect the actual track with the gate plane. This works for quick
    // landings between frames and counts a crossing only once on either tack.
    const last = this.last
    while (!this.finished && s.x > last.x && s.x >= gates[this.passed].x) {
      const gate = gates[this.passed]
      const t = (gate.x - last.x) / (s.x - last.x)
      const z = last.z + t * (s.z - last.z)
      const height = last.y + t * (s.y - last.y)
      const time = last.time + t * (s.time - last.time)
      const outside = Math.abs(z - centerAt(gate, time)) > gate.width / 2 - 0.53
      const missed = outside || s.phase === 'crash' || (gate.jump && height < clearance)
      this.passed++
      if (missed) {
        const reason = outside ? 'Outside flags' : s.phase === 'crash' ? 'Wipeout' : 'Clipped the tube'
        this.feedback = reason + ' · +' + missPenalty + ' s'
        this.penalty += missPenalty
      } else {
        this.cleared++
        this.feedback = (gate.jump ? 'Jump' : 'Gate ' + this.passed) + ' clear'
      }
    }
    last.x = s.x
    last.y = s.y
    last.z = s.z
    last.time = s.time
  }

  cue(s: RideState): string {
    if (this.finished) return 'Finish'
    if (s.phase === 'turn') return 'Switching tack'
    if (s.phase === 'crash') return 'Recovering…'
    if (s.tack < 0 || s.vx < 0) return 'Turn around'
    const gate = gates[this.passed]
    const dx = Math.max(0, gate.x - s.x)
    const dz = centerAt(gate, s.time) - s.z
    const label = gate.jump ? 'Jump' : this.passed + 1 === this.count ? 'Finish' : 'Gate'
    const distance = Math.ceil(dx) + ' m'
    // Steering in flight rotates the board but can't change the crossing line.
    // Prompt the next carve after touchdown to avoid catching an edge.
    if (s.phase === 'air') return 'Level out · ' + label + ' ' + distance
    const offLine = Math.abs(dz) > gate.width * 0.26
    const direction = dz < 0 ? '← Left' : '→ Right'
    // Holding the edge slows the board. Keep showing the jump controls once
    // loaded, even if the estimated time to the gate briefly increases.
    if (gate.jump && (s.charge > 0 || dx <= Math.max(14, 2.1 * s.speed))) {
      const lowPop = s.unhooked || s.kiteAngle < 60
      const launchRange = Math.max(5, (lowPop ? 0.75 : 1.02) * s.vx)
      const action = dx <= launchRange && s.charge > 0 ? 'Release' : 'Hold edge'
      return (offLine ? direction + ' · ' : '') + action + ' · ' + distance
    }
    const correction = offLine ? direction + ' ' + Math.round(Math.abs(dz)) + ' m · ' : ''
    return correction + label + ' ' + distance
  }

  draw(s: RideState) {
    if (this.shown) this.view?.draw(s)
  }
}
