import * as THREE from 'three'
import { canopyGeometry } from '../kite'
import { Form, accent, type Point } from '../rider/forms'

const white = 0xfaf8e9
const navy = 0x112b3d
const graphite = 0x21303b

function panel(columns: number, rows: number, point: (u: number, v: number) => Point) {
  const surface = new THREE.PlaneGeometry(1, 1, columns, rows)
  const position = surface.getAttribute('position')
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      position.setXYZ(j * (columns + 1) + i, ...point(i / columns, j / rows))
    }
  }
  surface.computeVertexNormals()
  return surface
}

export function channelMarker() {
  const mark = new Form()
  function ring(base: number, top: number, bottomRadius: number, topRadius: number, color: number) {
    const band = new THREE.CylinderGeometry(topRadius, bottomRadius, top - base, 10)
    mark.add(band.translate(0, (top + base) / 2, 0), color)
  }
  ring(-0.27, 0.13, 0.29, 0.41, 0x912515)
  ring(0.13, 0.32, 0.41, 0.34, accent)
  ring(0.32, 0.53, 0.34, 0.28, white)
  ring(0.53, 0.88, 0.28, 0.16, accent)
  ring(0.88, 1.02, 0.11, 0.11, white)
  ring(1.02, 1.1, 0.13, 0.08, accent)
  return mark.mesh('Channel buoy').geometry
}

export function otherRider() {
  const rider = new Form()
  rider.block([0, 0.065, 0], [1.46, 0.06, 0.39], accent, [0.48, 0, 0.08])
  rider.block([0, 0.096, 0], [1.13, 0.07, 0.40], graphite, [0.48, 0, 0.08])
  rider.loft([
    [0.64, 0.17, 0.12, 0.28, -0.06],
    [0.89, 0.16, 0.13, 0.36, -0.12],
    [1.19, 0.24, 0.13, 0.47, -0.13],
    [1.34, 0.09, 0.1, 0.49, -0.1],
  ], (_, y) => y > 1.1 ? accent : navy, 6)
  rider.add(new THREE.IcosahedronGeometry(1).scale(0.136, 0.17, 0.128).translate(-0.08, 1.46, 0.45), 0xc28c63)
  rider.add(new THREE.IcosahedronGeometry(1).scale(0.15, 0.12, 0.14).translate(-0.08, 1.55, 0.46), graphite)
  for (const side of [-1, 1]) {
    const hip: Point = [side * 0.14 - 0.06, 0.71, 0.32]
    const knee: Point = [side * 0.29, 0.41, 0.028]
    const hand: Point = [side * 0.12 + 0.2, 1.21, -0.12]
    rider.pipe([hip, knee], 0.094, navy, 5)
    rider.pipe([knee, [side * 0.32, 0.1, 0]], 0.071, graphite, 5)
    rider.pipe([[side * 0.21 - 0.12, 1.22, 0.48], hand], 0.052, navy, 5)
  }
  rider.block([0.2, 1.21, -0.12], [0.56, 0.035, 0.04], white)
  return rider.mesh('Rider').geometry
}

export function otherKite() {
  const fabric = canopyGeometry(24, 4)
  const leadingEdge: THREE.Vector3[] = []
  const position = fabric.getAttribute('position')
  for (let i = 0; i <= 24; i++) leadingEdge.push(new THREE.Vector3().fromBufferAttribute(position, i))
  const sail = new Form()
  sail.add(fabric, (x, y) => {
    const stripe = Math.abs(x) + y * 0.35
    if (stripe > 2.72 || stripe < 0.13) return navy
    if (stripe > 1.98 && stripe < 2.45) return white
    return accent
  })
  sail.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leadingEdge), 20, 0.114, 5, false), navy)
  return sail.mesh('Distant canopy').geometry
}

export function yacht() {
  const boat = new Form()
  // The transom is broad and low. A curved sheer line rises towards the bow.
  function rail(u: number, v: number): Point {
    const width = 1.7 * (0.66 + 0.82 * u) * (1 - u ** 2.25)
    return [-5.1 + 10.6 * u, 0.88 + 0.30 * u ** 3, width * v]
  }
  for (const side of [-1, 1]) {
    boat.add(panel(9, 5, (u, v) => {
      const [x, y, z] = rail(u, side)
      return [x * (0.9 + 0.1 * v), y - 1.5 * (1 - v), z * (0.34 + 0.66 * Math.sqrt(v))]
    }), (_, y) => y < 0.12 ? 0xa0422a : y > 0.48 && y < 0.79 ? navy : white)
  }
  boat.add(panel(9, 1, (u, v) => rail(u, 2 * v - 1)), 0xceb99b)
  boat.block([-4.96, 0.43, 0], [0.07, 0.92, 1.90], white, [0, 0, 0.25])
  boat.block([-0.54, 1.04, 0], [4.45, 0.45, 1.73], white)
  boat.block([-0.65, 1.35, 0], [3.95, 0.23, 1.60], navy)
  boat.block([-0.65, 1.51, 0], [4.08, 0.12, 1.71], white)
  boat.pipe([[0.4, 1.46, 0], [0.24, 13.2, 0]], 0.075, graphite, 6)
  boat.pipe([[-4.62, 2.10, -0.38], [0.4, 2.10, 0]], 0.067, graphite, 5)
  boat.pipe([[0.24, 13, 0], [5.35, 1.10, 0]], 0.024, 0x68737a, 4)

  for (const side of [-1, 1]) {
    const mainsail = side < 0
    const top = mainsail ? 12.9 : 11.72
    const foot = mainsail ? 2.18 : 1.68
    const width = mainsail ? 4.83 : 4.46
    // Give both sails a visible belly and a little twist at the clew.
    boat.add(panel(7, 14, (u, v) => {
      const taper = (1 - 0.98 * v) ** (mainsail ? 0.77 : 1)
      const x = 0.4 - 0.16 * v + side * (0.065 + width * u * taper)
      const y = foot + v * (top - foot) + (mainsail ? 0.21 : -0.34) * u * taper
      const z = -taper * (0.65 * Math.sin(Math.PI * u) + u * (mainsail ? 0.38 : 0.11))
      return [x, y, z]
    }), (x, y) => {
      if (mainsail && y > 10.85) return accent
      if (mainsail && y > 10.05) return navy
      if (x > 0.6 && y < 1.94) return accent
      return x < 0 ? white : 0xdedfcf
    })
  }
  return boat.mesh('Sloop').geometry
}

export function freighter() {
  const ship = new Form()
  ship.block([0, -0.9, 0], [110, 6, 16.5], 0x8c3124)
  ship.block([-0.4, 4.3, 0], [112, 5.6, 17.2], navy)
  ship.block([54.4, 5.2, 0], [7.8, 6, 15.1], navy, [0, 0, 0.38])
  ship.block([-41, 12.5, 0], [13.2, 11.4, 14.5], 0xeae4d4)
  ship.block([-40.4, 17.3, 0], [15.6, 1.96, 16.2], graphite)
  ship.block([-40.4, 18.6, 0], [16.1, 0.79, 16.6], white)
  ship.block([-50.0, 14.0, 0], [4.1, 12.2, 5], 0x91371b)
  ship.block([-50.0, 20.8, 0], [4.2, 2.2, 5.2], graphite)
  ship.pipe([[-40, 18, 0], [-40, 24, 0]], 0.34, graphite, 4)
  const containers = [0x865345, 0x32545c, 0x953b26, 0x9b7849, 0x38516b]
  for (let i = 0; i < 12; i++) {
    const x = i * 6.73 - 28
    ship.block([x, 9.2, 0], [6.56, 4.26, 15.2], containers[i % containers.length])
    if (i % 5 !== 0) ship.block([x, 12.6, 0], [6.56, 2.4, 13.6], containers[(i + 2) % containers.length])
  }
  for (const x of [-18, 8, 34]) {
    ship.block([x, 14, 0], [2.35, 14.5, 2.4], 0xb7aa87)
    ship.pipe([[x, 21, 0], [x + 13, 15, 0]], 0.64, 0xae9768, 4)
  }
  return ship.mesh('Cargo ship').geometry
}

export function gull() {
  const bird = new Form()
  bird.add(new THREE.IcosahedronGeometry(1).scale(0.28, 0.083, 0.085), white)
  bird.block([0.22, 0.018, 0], [0.14, 0.04, 0.042], 0xe8ba58)
  for (const side of [-1, 1]) {
    bird.add(panel(6, 1, (u, v) => [
      -0.13 + 0.25 * v * (1 - u ** 2) + 0.11 * Math.sin(Math.PI * u),
      0.17 * Math.sin(Math.PI * u) - 0.065 * u,
      0.81 * u * side,
    ]), (_, __, z) => Math.abs(z) > 0.60 ? graphite : 0xe2e6e7)
  }
  return bird.mesh('Gull').geometry
}

// Extended neck and trailing legs distinguish a cruising flamingo from a gull.
export function flamingo() {
  const bird = new Form()
  const rose = 0xff8098, coral = 0xff3f65
  bird.add(new THREE.IcosahedronGeometry(1).scale(0.42, 0.145, 0.135), rose)
  bird.pipe([[0.23, 0, 0], [0.52, 0.09, 0], [0.89, 0.08, 0], [1.13, 0.15, 0]], 0.058, rose, 4)
  bird.add(new THREE.IcosahedronGeometry(1).scale(0.14, 0.115, 0.10).translate(1.16, 0.14, 0), 0xffbcca)
  bird.pipe([[1.25, 0.13, 0], [1.37, 0.08, 0], [1.38, -0.02, 0]], 0.044, graphite, 4)
  for (const sign of [-1, 1]) {
    bird.pipe([[-0.12, -0.052, sign * 0.04], [-1.32, -0.15, sign * 0.069]], 0.027, 0xfe5f84, 3)
    bird.add(panel(8, 3, (u, v) => [
      -0.32 - u * 0.17 + 0.55 * v * (1 - u ** 2) + 0.13 * Math.sin(u * Math.PI),
      0.16 * Math.sin(Math.PI * u) - 0.09 * u,
      1.14 * u * sign,
    ]), (x, _, z) => x < -0.19 || Math.abs(z) > 0.97 ? 0x191626 : coral)
  }
  return bird.mesh('Flamingo').geometry
}
