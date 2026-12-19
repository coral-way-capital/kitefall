import * as THREE from 'three'
import type { Spot } from './catalog'
import type { Ocean } from './ocean'
import type { RideState } from './sim'
import { brushGeometry, canopyMap } from './coast/brush'
import { mountains, period, sectionCount, Shore } from './coast/land'
import { landFragment, landVertex, brushVertex, brushFragment } from './coast/shaders'

const palette = {
  lagoon: { sand: 0xffdfa0, plant: 0x184327, grass: 0x81a343, rock: 0x966949 },
  cape: { sand: 0xffe3b8, plant: 0x3f482e, grass: 0xa19754, rock: 0x997657 },
  progreso: { sand: 0xfff5d9, plant: 0x35502a, grass: 0x729c45, rock: 0xad9669 },
  sunset: { sand: 0xe7a363, plant: 0x433942, grass: 0xad7337, rock: 0xa5694a },
}

export class Coast {
  private readonly sections: THREE.Mesh[] = []
  private readonly skyline: THREE.Mesh
  private readonly scrub: THREE.Mesh
  private readonly material: THREE.ShaderMaterial
  private spot?: Spot
  private shore!: Shore
  private z = 0

  constructor(scene: THREE.Scene, ocean: Ocean) {
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uHorizon: { value: ocean.horizon },
        uSun: { value: ocean.sun },
        uWeather: { value: ocean.weatherMap },
        uSand: { value: new THREE.Color() },
        uPlant: { value: new THREE.Color() },
        uGrass: { value: new THREE.Color() },
        uRock: { value: new THREE.Color() },
        uCape: { value: 0 },
        uSunset: { value: 0 },
        uTime: { value: 0 },
        uRiderX: { value: 0 },
      },
      vertexShader: landVertex,
      fragmentShader: landFragment,
    })
    this.skyline = new THREE.Mesh(new THREE.BufferGeometry(), this.material)
    this.skyline.name = 'Cliffs and offshore islands'
    scene.add(this.skyline)
    this.scrub = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: {
        ...this.material.uniforms,
        uCanopy: { value: canopyMap() },
        uPeriod: { value: period },
      },
      vertexShader: brushVertex,
      fragmentShader: brushFragment,
    }))
    this.scrub.name = 'Hillside canopy'
    this.scrub.frustumCulled = false
    scene.add(this.scrub)
    for (let i = 0; i < sectionCount; i++) {
      const section = new THREE.Mesh(new THREE.BufferGeometry(), this.material)
      section.name = 'Shoreline'
      this.sections.push(section)
      scene.add(section)
    }
    this.configure('lagoon')
  }

  configure(spot: Spot) {
    if (this.spot === spot) return
    this.spot = spot
    const u = this.material.uniforms
    u.uCape.value = Number(spot === 'cape')
    u.uSunset.value = Number(spot === 'sunset')
    u.uSand.value.set(palette[spot].sand)
    u.uPlant.value.set(palette[spot].plant)
    u.uGrass.value.set(palette[spot].grass)
    u.uRock.value.set(palette[spot].rock)
    this.shore = new Shore(spot)
    this.sections.forEach((mesh, i) => {
      mesh.geometry.dispose()
      mesh.geometry = this.shore.geometry(i)
    })
    this.skyline.geometry.dispose()
    this.skyline.visible = spot !== 'progreso'
    this.skyline.geometry = this.skyline.visible ? mountains(spot) : new THREE.BufferGeometry()
    this.scrub.geometry.dispose()
    this.scrub.geometry = brushGeometry(this.shore, spot)
  }

  beachZ(x: number) {
    return this.z + this.shore.beachZ(x)
  }

  height(x: number, z: number) {
    return this.shore.height(x, z - this.z)
  }

  update(s: RideState) {
    this.z = s.z
    const u = this.material.uniforms
    u.uRiderX.value = s.x
    u.uTime.value = s.time
    this.scrub.position.z = s.z
    // Move a whole section only once it is well beyond the visible shoreline.
    this.sections.forEach((section, i) => {
      const mid = ((i + 0.5) / sectionCount - 0.5) * period
      section.position.set(Math.round((s.x - mid) / period) * period, 0, s.z)
      // Fully submerged beyond the fade distance in the shore shader.
      section.visible = Math.abs(section.position.x + mid - s.x) < 1148 + period / (2 * sectionCount)
    })
    // Compressed perspective gives distant landmarks less parallax than the
    // immediate beach without exceeding the camera's far clipping plane.
    this.skyline.position.set(s.x - 225 * Math.sin(s.x * 0.00032), 0, s.z)
  }
}
