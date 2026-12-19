import * as THREE from 'three'
import type { Spot } from './catalog'
import { swell, waveHeight, waves } from './ocean/swell'
import { skyFragment, skyVertex } from './ocean/sky'
import { waterFragment, waterVertex } from './ocean/surface'
import { buildWaveMap, buildWeatherMap } from './ocean/textures'

const spots = {
  lagoon: {
    azimuth: 16, elevation: 22,
    horizon: 0xc0e6fa, lowSky: 0x389ade, zenith: 0x033274,
    deep: 0x024c73, shallow: 0x0ed4c3,
  },
  cape: {
    azimuth: 34, elevation: 30,
    horizon: 0xb2d8ef, lowSky: 0x398ecd, zenith: 0x072f67,
    deep: 0x072e50, shallow: 0x067b90,
  },
  progreso: {
    azimuth: 15, elevation: 29,
    horizon: 0xbbebf7, lowSky: 0x389feb, zenith: 0x084a9a,
    deep: 0x047b87, shallow: 0x59e5b9,
  },
  sunset: {
    azimuth: 20, elevation: 6.3,
    horizon: 0xffb773, lowSky: 0x976d88, zenith: 0x112654,
    deep: 0x132443, shallow: 0x146f84,
  },
}

const waveUniforms = waves.map(w => new THREE.Vector4(w.kx, w.kz, w.omega, w.amplitude))

const segments = { low: 88, mobile: 120, high: 208 }
type Detail = keyof typeof segments

function seaGrid(segments: number) {
  const geometry = new THREE.PlaneGeometry(2, 2, segments, segments)
  const position = geometry.getAttribute('position')
  // Centimetre-scale resolution near the board, kilometres to the horizon.
  const space = (v: number) => v * (12 + 9 * v * v + 64 * v ** 8 + 2900 * v ** 24)
  for (let i = 0; i < position.count; i++) {
    position.setXYZ(i, space(position.getX(i)), 0, -space(position.getY(i)))
  }
  geometry.deleteAttribute('normal')
  geometry.deleteAttribute('uv')
  return geometry
}

export class Ocean {
  readonly sun = new THREE.Vector3()
  readonly horizon = new THREE.Color()
  readonly weatherMap = buildWeatherMap()
  private spot: Spot = 'lagoon'
  private readonly uniforms = {
    uSun: { value: this.sun },
    uHorizon: { value: this.horizon },
    uLowSky: { value: new THREE.Color() },
    uZenith: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color() },
    uShallow: { value: new THREE.Color() },
    uWaves: { value: waveUniforms },
    uSwell: { value: 1 },
    uWeather: { value: this.weatherMap },
    uRipples: { value: buildWaveMap() },
    uRider: { value: new THREE.Vector3() },
    uKite: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uWind: { value: 24 },
    uTwilight: { value: 0 },
    uStorm: { value: 0 },
    uGulf: { value: 0 },
  }
  private readonly water: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>

  constructor(scene: THREE.Scene, detail: Detail = 'high') {
    const sky = new THREE.Mesh(
      // One row extends below the horizon to cover camera roll at wave crests.
      new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 12 / 23),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: this.uniforms,
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
      }),
    )
    // Draw the sky after opaque geometry to skip fragments under the water.
    sky.renderOrder = 100
    sky.frustumCulled = false
    sky.name = 'Atmosphere'
    this.water = new THREE.Mesh(
      seaGrid(segments[detail]),
      new THREE.ShaderMaterial({
        defines: { WAVE_COUNT: waves.length },
        uniforms: this.uniforms,
        vertexShader: waterVertex,
        fragmentShader: waterFragment,
      }),
    )
    this.water.frustumCulled = false
    this.water.name = 'Ocean'
    scene.add(sky, this.water)
    this.configure('lagoon', detail)
  }

  configure(spot: Spot, quality: Detail) {
    this.spot = spot
    const preset = spots[spot]
    const pitch = THREE.MathUtils.degToRad(preset.elevation)
    const yaw = THREE.MathUtils.degToRad(preset.azimuth)
    this.sun.set(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), -Math.cos(pitch) * Math.sin(yaw))
    this.horizon.set(preset.horizon)
    const u = this.uniforms
    u.uLowSky.value.set(preset.lowSky)
    u.uZenith.value.set(preset.zenith)
    u.uDeep.value.set(preset.deep)
    u.uShallow.value.set(preset.shallow)
    u.uSwell.value = swell[spot]
    u.uTwilight.value = Number(spot === 'sunset')
    u.uStorm.value = Number(spot === 'cape')
    u.uGulf.value = Number(spot === 'progreso')

    if (this.water.geometry.parameters.widthSegments !== segments[quality]) {
      this.water.geometry.dispose()
      this.water.geometry = seaGrid(segments[quality])
    }
    // Keep bilinear filtering within each mip on the lighter meshes.
    const filter = quality === 'high' ? THREE.LinearMipmapLinearFilter : THREE.LinearMipmapNearestFilter
    for (const map of [this.weatherMap, u.uRipples.value]) {
      if (map.minFilter === filter) continue
      map.minFilter = filter
      map.needsUpdate = true
    }
  }

  update(time: number, camera: THREE.PerspectiveCamera, rider: THREE.Vector3, kite: THREE.Vector3, wind: number) {
    const u = this.uniforms
    u.uTime.value = time
    u.uWind.value = wind
    u.uRider.value.copy(rider)
    u.uKite.value.copy(kite)
    const center = this.water.position
    center.copy(rider).lerp(camera.position, 0.32)
    center.y = 0
  }

  height(x: number, z: number, time: number) {
    return waveHeight(this.spot, x, z, time)
  }
}
