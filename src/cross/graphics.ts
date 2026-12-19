import * as THREE from 'three'
import { Form } from '../rider/forms'
import { stamp } from '../brand/ink'

const lime = '#d9ff38'
const ink = '#0b1721'
const coral = '#ff4726'
const white = '#fffdf0'

function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  return element.getContext('2d')!
}

function print(context: CanvasRenderingContext2D) {
  const map = new THREE.CanvasTexture(context.canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function checks(ctx: CanvasRenderingContext2D, columns: number, rows: number, size: number) {
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      ctx.fillStyle = (row + col) % 2 ? ink : white
      ctx.fillRect(col * size, row * size, size, size)
    }
  }
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, rotation: number, color: string) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(-62, 58)
  ctx.lineTo(0, -6)
  ctx.lineTo(62, 58)
  ctx.lineTo(62, -4)
  ctx.lineTo(0, -68)
  ctx.lineTo(-62, -4)
  ctx.fill()
  ctx.restore()
}

/** Both sides of a gate share one map, with inward-pointing arrows. */
export function flagPrint(number: number, jump: boolean, finish: boolean, scale = 1) {
  const ctx = canvas(384 * scale, 640 * scale)
  ctx.scale(scale, scale)
  const fill = jump ? coral : lime
  for (let side = 0; side < 2; side++) {
    ctx.save()
    ctx.translate(192 * side, 0)
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, 192, 640)
    ctx.fillStyle = ink
    ctx.fillRect(0, 0, 192, 294)
    ctx.fillRect(0, 589, 192, 51)
    ctx.textAlign = 'center'
    ctx.font = 'bold 152px Anton, Impact, sans-serif'
    ctx.fillStyle = jump ? white : fill
    if (number) ctx.fillText(String(number).padStart(2, '0'), 96, 240, 158)
    if (finish || number === 0) checks(ctx, 6, number ? 2 : 9, 32)
    const dir = jump ? 0 : side ? -Math.PI / 2 : Math.PI / 2
    for (const y of [385, 510]) arrow(ctx, 96, y, dir, jump ? white : ink)
    ctx.fillStyle = 'rgba(0,20,33,0.22)'
    ctx.fillRect(side ? 0 : 180, 0, 12, 640)
    ctx.restore()
  }
  return print(ctx)
}

export function ribbonPrint(finish: boolean) {
  const ctx = canvas(1920, 160)
  ctx.fillStyle = finish ? ink : lime
  ctx.fillRect(0, 0, 1920, 160)
  ctx.fillStyle = finish ? white : ink
  ctx.font = 'bold 118px Anton, Impact, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText(finish ? 'FINISH' : 'START', 960, 126, 510)
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.translate(side > 0 ? 1520 : 0, 0)
    if (finish) {
      // Register the jersey emblem on the inside edge of each finish flag.
      // Keep the central FINISH label, directional arrows and checks clear.
      if (side > 0) ctx.translate(160, 0)
      checks(ctx, 6, 4, 40)
      stamp(ctx, 'echo', side > 0 ? -75 : 315, 80, 98, 98)
    } else checks(ctx, 10, 4, 40)
    ctx.restore()
    arrow(ctx, 960 + 404 * side, 80, -side * Math.PI / 2, finish ? lime : ink)
  }
  return print(ctx)
}

export function inflatable() {
  const ctx = canvas(2048, 96)
  ctx.fillStyle = coral
  ctx.fillRect(0, 0, 2048, 96)
  for (let i = 0; i < 14; i++) {
    if (i >= 5 && i < 9) continue
    const x = 49 + i * 150
    ctx.fillStyle = white
    ctx.beginPath()
    ctx.moveTo(x, 96)
    ctx.lineTo(x + 42, 96)
    ctx.lineTo(x + 92, 0)
    ctx.lineTo(x + 50, 0)
    ctx.fill()
  }
  ctx.fillStyle = ink
  ctx.fillRect(805, 0, 438, 96)
  ctx.fillStyle = white
  ctx.font = 'bold 75px Anton, Impact, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('JUMP', 1024, 76)
  const shading = ctx.createLinearGradient(0, 0, 0, 96)
  shading.addColorStop(0, 'rgba(255,246,211,0.18)')
  shading.addColorStop(0.36, 'rgba(255,255,255,0)')
  shading.addColorStop(1, 'rgba(12,17,31,0.58)')
  ctx.fillStyle = shading
  ctx.fillRect(0, 0, 2048, 96)
  const tube = new THREE.CylinderGeometry(0.44, 0.44, 20, 18).rotateX(Math.PI / 2)
  const { position, uv } = tube.attributes
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, 0.5 + position.getZ(i) / 20, 0.5 + position.getY(i) / 0.88)
  }
  return new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ map: print(ctx) }))
}

export function gatePost() {
  const form = new Form()
  const dark = 0x0c1823
  const float = 0xfffdf4
  form.add(new THREE.CylinderGeometry(0.63, 0.71, 0.60, 14).translate(0, 0.12, 0), float)
  form.add(new THREE.CylinderGeometry(0.45, 0.63, 0.53, 14).translate(0, 0.685, 0), float)
  form.add(new THREE.CylinderGeometry(0.516, 0.56, 0.13, 14).translate(0, 0.71, 0), dark)
  form.add(new THREE.CylinderGeometry(0.31, 0.45, 0.19, 14).translate(0, 1.03, 0), float)
  form.add(new THREE.CylinderGeometry(0.17, 0.29, 0.24, 12).translate(0, 1.19, 0), dark)
  form.add(new THREE.CylinderGeometry(0.049, 0.092, 5.49, 8).translate(0, 3.97, 0), dark)
  return form.mesh('Race marker', 0.49)
}
