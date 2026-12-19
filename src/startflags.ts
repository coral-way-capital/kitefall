import * as THREE from 'three'
import type { Spot } from './catalog'
import { start } from './cross/layout'
import type { Ocean } from './ocean'
import { Form, type Point } from './rider/forms'
import type { RideState } from './sim'

/** All three prints share a narrow atlas, kept separate from the course
 * markers so they can never be mistaken for a scoring gate. */
function artwork() {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 3 * 256
  canvas.height = 1024
  const ctx = canvas.getContext('2d')!
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  // Share the inline image modules used by the partner panel. Browser builds
  // resolve the URLs at build time. The simulation never decodes image files.
  const prints = import.meta.glob<string>(['./brand/instituto-tropical.png', './brand/yuckite.png'], {
    eager: true, query: '?inline', import: 'default',
  })
  const marks = import.meta.glob<string>('./brand/double-echo-mark-dark.svg', {
    eager: true, query: '?raw', import: 'default',
  })
  const xml = new DOMParser().parseFromString(marks['./brand/double-echo-mark-dark.svg'], 'image/svg+xml')
  const mark = xml.querySelector('svg')!
  const wordmarks = ['instituto-tropical', 'yuckite'].map(name => {
    const image = new Image()
    image.src = prints['./brand/' + name + '.png']
    return image
  })
  function draw() {
    for (let i = 0; i < 3; i++) {
      ctx.save()
      ctx.translate(256 * i, 0)
      ctx.beginPath()
      ctx.rect(0, 0, 256, 1024)
      ctx.clip()
      ctx.fillStyle = ['#13221d', '#004c57', '#ffd958'][i]
      ctx.fillRect(0, 0, 256, 1024)
      ctx.fillStyle = ['#ff784f', '#f6bd55', '#035865'][i]
      ctx.fillRect(0, 0, 256, 43)
      ctx.fillRect(0, 905, 256, 119)
      if (i) {
        // A striped Yucatán sun above the local sponsors' names.
        ctx.save()
        ctx.beginPath()
        ctx.arc(128, 155, 71, 0, Math.PI * 2)
        ctx.clip()
        ctx.fillRect(48, 83, 160, 74)
        for (let y = 163; y <= 223; y += 19) ctx.fillRect(48, y, 160, 12)
        ctx.restore()
      } else {
        // Trace the supplied Double Echo at texture resolution.
        ctx.save()
        ctx.translate(21, 45)
        ctx.scale(3.32, 3.32)
        ctx.lineWidth = 5
        ctx.lineCap = 'square'
        ctx.strokeStyle = '#f2e9d8'
        for (const path of mark.querySelectorAll('path')) ctx.stroke(new Path2D(path.getAttribute('d')!))
        const dot = mark.querySelector('rect')!
        ctx.fillStyle = dot.getAttribute('fill')!
        ctx.fillRect(dot.x.baseVal.value, dot.y.baseVal.value, dot.width.baseVal.value, dot.height.baseVal.value)
        ctx.restore()
      }
      ctx.fillStyle = ['#f2e9d8', '#fff6de', '#063142'][i]
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.save()
      ctx.translate(128, 565)
      ctx.rotate(-Math.PI / 2)
      if (!i) {
        ctx.font = 'bold 104px Archivo, Arial, sans-serif'
        ctx.fillText('CORAL WAY', 0, -46, 610)
        ctx.font = 'bold 76px Archivo, Arial, sans-serif'
        ctx.fillText('C A P I T A L', 0, 51, 540)
      } else if (wordmarks[i - 1].naturalWidth) {
        const image = wordmarks[i - 1]
        const h = 642 * image.naturalHeight / image.naturalWidth
        if (i === 2) {
          ctx.fillStyle = '#fffef7'
          ctx.beginPath()
          ctx.roundRect(-341, -108, 674, 216, 14)
          ctx.fill()
        }
        ctx.drawImage(image, -321, -h / 2, 642, h)
      } else {
        ctx.font = i === 1 ? '126px Anton, sans-serif' : '178px Anton, sans-serif'
        ctx.fillText(i === 1 ? 'Instituto Tropical' : 'Yuckite', 0, 0, 614)
      }
      ctx.restore()
      ctx.fillStyle = 'rgba(255,255,255,.25)'
      ctx.fillRect(9, 0, 2, 1024)
      ctx.fillRect(242, 0, 2, 1024)
      ctx.restore()
    }
    texture.needsUpdate = true
  }
  draw()
  void Promise.allSettled([document.fonts.ready, ...wordmarks.map(image => image.decode())]).then(draw)
  return texture
}

const rows = 30
const spans = 5
const foot = 1.06
const height = 4.23
const mast = (t: number) => -.077 * t - .111 * t ** 2 - .645 * t ** 13

function anchor() {
  const base = new Form()
  base.loft([
    [-.22, .28, .28], [.025, .47, .47], [.12, .47, .47], [.15, .46, .46],
    [.23, .44, .44], [.245, .44, .44], [.42, .38, .38], [.455, .36, .36],
    [.47, .36, .36], [.54, .30, .30], [.62, .14, .14], [.66, .07, .07],
    [.67, 0, 0],
  ], (_, y) => y < .14 || y > .59 ? 0x092336 : y > .23 && y < .455 ? 0xfb6734 : 0xfff3cb, 14)
  const points: Point[] = [[0, .56, 0]]
  for (let i = 0; i <= rows; i += 2) points.push([0, foot + height * i / rows, mast(i / rows)])
  base.pipe(points, .023, 0x071c29, 5)
  const mesh = base.mesh('Mooring')
  mesh.material.dispose()
  return mesh.geometry
}

function cloth() {
  const points: number[] = []
  const uv: number[] = []
  const triangles: number[] = []
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const width = (1.25 - 1.18 * (1 - t) ** 6) * (1 - .98 * t ** 15)
    for (let i = 0; i <= spans; i++) {
      const u = i / spans
      const a = points.length / 3
      const b = a + spans + 1
      points.push(0, foot + height * t, mast(t) - (1 - u) * width)
      uv.push(u, t)
      if (j < rows && i < spans) triangles.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(triangles)
  return geometry
}

function sailMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uArt: { value: artwork() }, uTime: { value: 0 }, uFade: { value: 1 }, uLocal: { value: 0 },
    },
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: /* glsl */ `
      varying vec2 panel;
      varying float printId, shade;
      uniform float uTime, uLocal;
      void main() {
        vec3 p = position;
        panel = uv;
        printId = uLocal * (1. + floor(float(gl_InstanceID) * .5));
        float wave = sin(7. * uv.y + 5.8 * uTime + float(gl_InstanceID) * 1.92);
        float billow = (1. - uv.x) * sin(3.14159 * uv.y);
        p.x += billow * (.23 * uv.x + .135 * wave);
        p.y += billow * .035 * wave;
        shade = .92 + billow * .17 * wave + .076 * sin(4.8 * uv.x);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 panel;
      varying float printId, shade;
      uniform sampler2D uArt;
      uniform float uFade;
      void main() {
        float u = gl_FrontFacing ? panel.x : 1. - panel.x;
        vec2 st = vec2((printId + .02 + .96 * u) / 3., panel.y);
        vec3 ink = texture2D(uArt, st).rgb;
        gl_FragColor = vec4(ink * shade, uFade);
        #include <colorspace_fragment>
      }
    `,
  })
}

/** Visual markers only. Both pairs sit outside the start arch and between
 * parallel rider lanes. The extra Progreso pair carries the second local name. */
export class StartFlags {
  private readonly group = new THREE.Group()
  private readonly pose = new THREE.Matrix4()
  private readonly rotation = new THREE.Euler()
  private poles?: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  private banners?: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>

  constructor(scene: THREE.Scene, private readonly ocean: Ocean) {
    this.group.visible = false
    this.group.name = 'Launch flags'
    scene.add(this.group)
  }

  clear() { this.group.visible = false }

  update(s: RideState, spot: Spot, active: boolean, eye?: THREE.Vector3) {
    const distance = (s.x - start.x) ** 2 + s.z ** 2
    if (!active || distance >= 65 ** 2) return this.clear()
    if (!this.poles || !this.banners) {
      this.poles = new THREE.InstancedMesh(anchor(), new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: .5, transparent: true,
      }), 4)
      this.banners = new THREE.InstancedMesh(cloth(), sailMaterial(), 4)
      for (const mesh of [this.poles, this.banners]) {
        mesh.frustumCulled = false
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        this.group.add(mesh)
      }
    }
    this.group.visible = true
    const local = spot === 'progreso'
    const uniforms = this.banners.material.uniforms
    const fade = 1 - THREE.MathUtils.smoothstep(Math.sqrt(distance), 40, 65)
    this.poles.material.opacity = uniforms.uFade.value = fade
    this.poles.material.depthWrite = this.banners.material.depthWrite = fade === 1
    uniforms.uLocal.value = Number(local)
    uniforms.uTime.value = s.time
    const n = local ? 4 : 2
    for (let i = 0; i < n; i++) {
      const side = i % 2 === 0 ? -1 : 1
      const x = start.x - (local && i < 2 ? 8.4 : .65)
      const z = 15.25 * side + .56 + .12 * Math.sin(s.time * .82 + i)
      const water = this.ocean.height(x, z, s.time)
      this.rotation.set(.026 * Math.cos(1.3 * s.time + i), -.44 * side + .05 * Math.sin(s.time + i),
        .028 * Math.sin(1.64 * s.time + i), 'YXZ')
      this.pose.makeRotationFromEuler(this.rotation).setPosition(x, water, z)
      // Reserve the index even when a rider veers into the mooring. The
      // atlas index of the other sail must not change during a near miss.
      // A wide or orbiting camera can pass behind a buoy. Keep the
      // rider visible even when a flag lies on the camera's sightline.
      let occluded = false
      if (eye) {
        const dx = eye.x - s.x, dz = eye.z - s.z
        const t = THREE.MathUtils.clamp(((x-s.x)*dx + (z-s.z)*dz) / Math.max(.01,dx*dx+dz*dz),0,1)
        const heightAt = THREE.MathUtils.lerp(s.y + 1,eye.y,t)
        occluded = heightAt < water + height + 1.8 &&
          (s.x + dx*t - x) ** 2 + (s.z + dz*t - z) ** 2 < 2.55 ** 2
      }
      if (occluded || (s.x - x) ** 2 + (s.z - z) ** 2 < 1.9 ** 2) this.pose.setPosition(x, -12, z)
      this.poles.setMatrixAt(i, this.pose)
      this.banners.setMatrixAt(i, this.pose)
    }
    this.poles.count = this.banners.count = n
    this.poles.instanceMatrix.needsUpdate = this.banners.instanceMatrix.needsUpdate = true
  }
}
