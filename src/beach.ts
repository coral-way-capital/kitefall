import * as THREE from 'three'
import type { Spot } from './catalog'
import type { Coast } from './coast'
import type { RideState } from './sim'
import { Batch, shoreMaterial } from './beach/batch'
import { lagoon } from './beach/lagoon'
import { cape, tarifa } from './beach/towns'

export class Beach {
  private readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), shoreMaterial())
  private spot?: Spot
  private origin = 0

  constructor(private readonly scene: THREE.Scene, private readonly coast: Coast) {
    this.mesh.name = 'Beach and landmarks'
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }

  configure(spot: Spot) {
    if (this.spot === spot) return
    this.spot = spot
    this.origin = this.coast.beachZ(0)
    const shapes = new Batch(this.coast)
    const populate = { lagoon, cape, sunset: tarifa }
    populate[spot](shapes)
    this.mesh.geometry.dispose()
    this.mesh.geometry = shapes.geometry()
    this.mesh.material.uniforms.uSunset.value = Number(spot === 'sunset')
    if (this.scene.fog) this.mesh.material.uniforms.uHorizon.value.copy(this.scene.fog.color)
  }

  update(s: RideState) {
    this.mesh.position.z = this.coast.beachZ(0) - this.origin
    this.mesh.material.uniforms.uRiderX.value = s.x
    this.mesh.material.uniforms.uTime.value = s.time
  }
}
