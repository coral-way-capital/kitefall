import * as THREE from 'three'
import type { Ocean } from '../ocean'
import { buildHead, buildTorso } from './athlete'
import { boardSkin, buildLeader, buildTrim, deckHandle, floatHeight, stance, steeringAnchor } from './equipment'
import { Form, accent, black, lime, panel, skin, white } from './forms'
import { lengths, raceLimb } from './limb'

function deck() {
  const form = new Form()
  form.add(boardSkin(22, 6), (x, _, z) => {
    const stripe = x + z * .74
    return stripe < -.46 ? black : stripe < -.36 || stripe > .54 ? white : accent
  })
  for (const k of [-1, 1]) {
    const x = k * stance
    form.oval([x, .034, 0], [.108, .03, .156], panel, [0, -.215 * k, 0], 8)
    form.pipe([[x - .082, .045, 0], [x, .133, 0], [x + .082, .045, 0]], .035, black, 6)
    form.block([x, .164, 0], [.068, .008, .043], white)
    for (const side of [-1, 1]) {
      form.block([k * .573, -.003, side * .107], [.115, .064, .01], white, [0, 0, k * .13])
    }
  }
  form.pipe([[-.095, .01, 0], [-.055, .113, 0], [0, deckHandle, 0], [.055, .113, 0], [.095, .01, 0]], .016, lime, 5)
  return form.mesh('Race board')
}

function bar() {
  const form = new Form()
  for (const sign of [-1, 1]) {
    const x = sign * steeringAnchor
    form.pipe([[0, 0, 0], [x, 0, 0]], .016, sign < 0 ? 0xff3312 : black, 6)
    form.pipe([[x, -.015, 0], [x, floatHeight, 0]], .022, sign < 0 ? 0xff3312 : panel, 6)
  }
  return form.mesh('Race bar')
}

/** Assemble the complete athlete and equipment once. All online riders share it. */
export function racerGeometry() {
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const rig: number[] = []
  const triangles: number[] = []
  function add(mesh: ReturnType<Form['mesh']>, bone: number, bend?: number) {
    const { geometry, material } = mesh
    const { position, normal, color, uv } = geometry.attributes
    const start = positions.length / 3
    const kit = new Uint8Array(position.count)
    for (const i of geometry.userData.accents) kit[i] = 1
    for (const i of geometry.userData.shadows) kit[i] = 2
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i)
      positions.push(position.getX(i), y, position.getZ(i))
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      // Dyed vertices already use uKit. Pack their print coordinates into
      // the unused color slots to keep the same vertex and draw budget.
      if (bone === 0 && uv.getY(i) > 0) {
        kit[i] = 3
        colors.push(uv.getX(i), uv.getY(i), 0)
      } else colors.push(color.getX(i), color.getY(i), color.getZ(i))
      const factor = bend ? THREE.MathUtils.smoothstep(y, bend - .07, bend + .07) : 0
      rig.push(bone, bend ? bone + 1 : bone, factor, kit[i])
    }
    for (const i of geometry.index!.array) triangles.push(start + i)
    geometry.dispose()
    material.dispose()
  }
  // Keep in sync with Rider.writeMatrices.
  const torso = buildTorso(true)
  const jersey = torso.material.map
  add(torso, 0)
  add(buildHead(true), 1)
  add(deck(), 2)
  add(bar(), 3)
  add(buildTrim(true), 4)
  add(buildLeader(true), 17)
  const leash = new Form()
  leash.pipe([[0, 0, 0], [0, 1, 0]], .01, black, 5)
  add(leash.mesh('Loaded safety leash'), 18)
  for (const base of [5, 11]) {
    const hand = new Form()
    hand.oval([0, 0, .009], [.044, .046, .035], skin, [0, 0, 0], 8)
    add(hand.mesh('Hand'), base)
    const foot = new Form()
    foot.oval([0, .033, -.008], [.053, .04, .14], skin, [-.07, 0, 0], 8)
    add(foot.mesh('Foot'), base + 1)
    add(raceLimb('arm'), base + 2, lengths.arm[0])
    add(raceLimb('leg'), base + 4, lengths.leg[0])
  }
  const shape = new THREE.BufferGeometry()
  shape.userData.jersey = jersey
  if (jersey) shape.addEventListener('dispose', () => jersey.dispose())
  shape.setIndex(triangles)
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  shape.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  shape.setAttribute('rig', new THREE.Float32BufferAttribute(rig, 4))
  return shape
}

export class RacerSkin {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  readonly matrices = Array.from({ length: 19 }, () => new THREE.Matrix4())
  readonly kit = new THREE.Color()

  constructor(shape: THREE.BufferGeometry, ocean: Ocean) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        bones: { value: this.matrices },
        uKit: { value: this.kit },
        uPrint: { value: shape.userData.jersey },
        uSun: { value: ocean.sun },
        uMist: { value: ocean.horizon },
      },
      vertexShader: /* glsl */ `
        uniform mat4 bones[19];
        uniform vec3 uKit, uSun, uMist;
        attribute vec4 rig;
        attribute vec3 color;
        varying vec3 vLit, vLight;
        varying vec2 vPrint;
        void main() {
          mat4 bone = bones[int(rig.x)] * (1.0 - rig.z) + bones[int(rig.y)] * rig.z;
          vec4 world = bone * vec4(position, 1.);
          vec3 n = normalize(mat3(bone) * normal);
          vPrint = rig.w > 2.5 ? color.xy : vec2(0.);
          vec3 pigment = rig.w < .5 ? color : rig.w == 2. ? uKit * vec3(.60, .35, .45) : uKit;
          float day = smoothstep(.18, .46, uSun.y);
          vec3 key = mix(vec3(.98, .52, .28), vec3(.86, .82, .74), day);
          vec3 fill = mix(vec3(.46, .36, .39), vec3(.44, .66, .74), day) * (.85 + .23 * n.y);
          vec3 eye = world.xyz - cameraPosition;
          float clear = exp(-dot(eye, eye) * .0000011);
          vLight = (fill + key * max(0., dot(n, uSun))) * clear;
          vLit = uMist * (1. - clear) + pigment * vLight;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vLit, vLight;
        varying vec2 vPrint;
        uniform sampler2D uPrint;
        uniform vec3 uKit;
        void main() {
          vec3 lit = vLit;
          if (vPrint.y > 0.) {
            vec4 ink = texture2D(uPrint, vPrint, -.34);
            lit += (ink.rgb - uKit) * ink.a * vLight;
          }
          gl_FragColor = vec4(lit, 1.0);
          #include <colorspace_fragment>
        }
      `,
    })
    this.mesh = new THREE.Mesh(shape, mat)
    this.mesh.frustumCulled = false
    this.mesh.name = 'Race athlete'
  }
}
