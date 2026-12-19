import * as THREE from 'three'
import type { Spot } from './catalog'
import type { Coast } from './coast'
import type { RideState } from './sim'
import { Batch, BeachView, shoreMaterial } from './beach/batch'
import { lagoon } from './beach/lagoon'
import { progreso, puerto } from './beach/progreso'
import { cape, tarifa } from './beach/towns'

export class Beach {
  private readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), shoreMaterial())
  private pier?: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private spot?: Spot
  private origin = 0
  private view?: BeachView

  constructor(private readonly scene: THREE.Scene, private readonly coast: Coast, private readonly mobile = false) {
    this.mesh.name = 'Beach and landmarks'
    this.mesh.frustumCulled = false
    scene.add(this.mesh)
  }

  configure(spot: Spot) {
    if (this.spot === spot) return
    this.spot = spot
    this.origin = this.coast.beachZ(0)
    const shapes = new Batch(this.coast)
    const populate = { lagoon, cape, sunset: tarifa, progreso }
    populate[spot](shapes)
    this.mesh.geometry.dispose()
    this.mesh.geometry = shapes.geometry()
    if (this.mobile) this.view = new BeachView(this.mesh.geometry)
    this.mesh.material.uniforms.uSunset.value = Number(spot === 'sunset')
    if (this.scene.fog) this.mesh.material.uniforms.uHorizon.value.copy(this.scene.fog.color)
    if (spot === 'progreso' && !this.pier) {
      const pier = new THREE.Mesh(puerto(this.coast), shoreMaterial())
      pier.name = 'Muelle de Progreso'
      pier.material.uniforms.uHorizon.value.copy(this.mesh.material.uniforms.uHorizon.value)
      this.scene.add(pier)
      this.pier = pier
    }
    if (this.pier) this.pier.visible = spot === 'progreso'
  }

  update(s: RideState, camera: THREE.PerspectiveCamera) {
    this.mesh.position.z = this.coast.beachZ(0) - this.origin
    this.view?.clip(this.mesh, camera, s.x)
    this.mesh.material.uniforms.uRiderX.value = s.x
    this.mesh.material.uniforms.uTime.value = s.time
    if (this.pier?.visible) {
      const x = s.x + 442 - 93 * Math.sin(s.x * 0.002)
      this.pier.position.set(x, 0, this.coast.beachZ(x) - 11)
    }
  }
}
