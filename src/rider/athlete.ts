import * as THREE from 'three'
import { Form, accent, black, lime, panel, shade, skin, suit, white, type Point } from './forms'

export function buildTorso() {
  const suitTop = new Form()
  const profile: Parameters<Form['loft']>[0] = [
    [-.102, .03, .03], [-.08, .126, .082], [-.03, .165, .117, .015],
    [.04, .164, .114, .014], [.125, .151, .103], [.20, .15, .103],
    [.222, .153, .106], [.226, .155, .107], [.26, .166, .115],
    [.31, .184, .123], [.37, .20, .131, -.008], [.42, .216, .129, -.01],
    [.47, .226, .108], [.495, .202, .093], [.526, .125, .081, -.005],
    [.54, .08, .068, -.01], [.542, .001, .001],
  ]
  suitTop.loft(profile, (x, y, z) => {
    if (y < .225) return suit
    if (Math.abs(x) > .158 && y < .425) return shade
    return z < -.06 && y < .34 ? shade : accent
  }, 32)

  // Conform both slashes of the print to the chest and shoulder blades.
  for (const side of [-1, 1]) {
    function print(color: number, coords: [number, number][]) {
      const outline = coords.map(([x, y]) => new THREE.Vector2(x, y))
      const points: number[] = []
      const indices: number[] = []
      const divisions = 7
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(outline, [])) {
        for (let i = 0; i <= divisions; i++) {
          for (let j = 0; i + j <= divisions; j++) {
            const start = points.length / 3
            const next = start + divisions - i + 1
            const p = outline[a].clone().multiplyScalar(1 - (i + j) / divisions)
              .addScaledVector(outline[b], i / divisions).addScaledVector(outline[c], j / divisions)
            const r = profile.findIndex(row => row[0] > p.y)
            const from = profile[r - 1]
            const to = profile[r]
            const blend = (p.y - from[0]) / (to[0] - from[0])
            const width = THREE.MathUtils.lerp(from[1], to[1], blend)
            const depth = THREE.MathUtils.lerp(from[2], to[2], blend)
            const center = THREE.MathUtils.lerp(from[3] || 0, to[3] || 0, blend)
            points.push(side * p.x, p.y, center + side * (.0027 + depth * Math.sqrt(1 - (p.x / width) ** 2)))
            if (i + j < divisions) indices.push(start, next, start + 1)
            if (i + j + 1 < divisions) indices.push(start + 1, next, next + 1)
          }
        }
      }
      const decal = new THREE.BufferGeometry()
      decal.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      decal.setIndex(indices)
      decal.computeVertexNormals()
      suitTop.add(decal, color)
    }
    print(black, [[-.142, .351], [.029, .43], [-.022, .374], [.006, .387],
      [-.11, .275], [-.061, .372]])
    print(white, [[-.036, .368], [.148, .467], [.046, .364], [.068, .377],
      [-.061, .257], [.004, .382]])
  }

  for (const side of [-1, 1]) {
    suitTop.pipe([
      [side * .080, .519, .061], [side * .151, .47, .081],
      [side * .128, .363, .092], [side * .112, .297, .085], [side * .112, .229, .069],
    ], .003, shade, 5)
    suitTop.pipe([
      [side * .072, .518, -.076], [side * .148, .461, -.091],
      [side * .11, .37, -.118], [side * .10, .238, -.083],
    ], .0035, shade, 5)
  }

  // Neoprene neck gasket, neck, compression wrinkles above the spreader bar.
  suitTop.loft([
    [.498, .076, .066], [.53, .070, .063], [.571, .064, .06, -.011],
    [.627, .063, .055, -.025],
  ], skin)
  suitTop.loft([
    [.515, .092, .087], [.54, .081, .076, -.006], [.552, .071, .066, -.008],
    [.553, .066, .060, -.008],
  ], black)
  for (const y of [.235, .25, .258]) {
    suitTop.pipe([[-.12, y, .064], [-.049, y - .009, .106], [.012, y, .108]], .004, shade, 5)
  }

  // Wide contoured hardshell harness, webbing, metal latch and safety hook.
  suitTop.loft([
    [.012, .154, .113, .004], [.032, .179, .13, .009],
    [.074, .183, .135, .009], [.14, .178, .132, .009],
    [.182, .172, .125, .009], [.205, .161, .118, .009], [.21, .145, .105],
  ], (x, y, z) => y < .04 || y > .18 || z < 0 ? black : Math.abs(x) > .15 ? suit : panel, 32)
  for (const y of [.075, .152]) {
    suitTop.loft([
      [y - .015, .185, .141, .008], [y + .015, .185, .141, .008],
    ], black, 32)
  }
  for (const side of [-1, 1]) {
    suitTop.block([.139 * side, .111, -.090], [.046, .098, .027], panel, [0, -.73 * side, 0])
    suitTop.block([.14 * side, .112, -.105], [.025, .067, .012], black, [0, -.73 * side, 0])
    suitTop.pipe([[side * .158, .15, .083], [side * .094, .11, .134], [0, .085, .149]], .01, 0x435266)
    suitTop.pipe([[side * .164, .134, .069], [side * .094, .088, .133], [0, .065, .149]], .004, lime)
  }
  suitTop.block([0, .109, -.139], [.216, .075, .027], black)
  suitTop.block([0, .109, -.155], [.163, .035, .015], 0x76869b)
  suitTop.pipe([[0, .113, -.153], [0, .102, -.19], [0, .078, -.187]], .011, 0xb4c4c8)
  suitTop.block([0, .117, .15], [.058, .057, .016], black)
  suitTop.block([0, .118, .16], [.025, .008, .003], white)
  return suitTop.mesh('Kitefall / jersey + shell harness')
}

export function buildHead() {
  const head = new Form()
  head.loft([
    [-.12, .018, .023, -.064], [-.113, .038, .047, -.052], [-.095, .06, .066, -.033],
    [-.075, .072, .08, -.014], [-.047, .073, .087, -.009], [-.019, .082, .097, -.002],
    [-.002, .081, .092, .002], [.016, .079, .101, .002], [.044, .081, .099, .003], [.074, .075, .087, .011],
    [.10, .058, .064, .013], [.118, .01, .006, .017],
  ], (_, y, z) => {
    if (y < -.09 || (y < -.045 && z > -.054)) return 0x613c30
    if (y < -.06 || (y < -.027 && z > -.053)) return 0xa0664d
    return skin
  }, 24)
  head.loft([
    [-.046, .011, .008, -.098], [-.036, .016, .014, -.105],
    [-.03, .013, .014, -.107], [.012, .006, .009, -.097],
  ], 0xd38a59, 10)
  head.pipe([[-.023, -.064, -.091], [0, -.064, -.098], [.023, -.064, -.091]], .0022, 0x62322a, 5)
  head.oval([0, -.07, -.094], [.016, .004, .004], 0xc57359)

  for (const side of [-1, 1]) {
    head.oval([side * .081, -.022, .007], [.015, .032, .02], skin)
    head.oval([side * .092, -.02, .006], [.004, .022, .013], 0xb47456)
    head.oval([side * .034, -.003, -.084], [.019, .0076, .008], 0x633524, [0, -.473 * side, .08 * side])
    head.oval([side * .034, -.004, -.086], [.015, .005, .007], 0xe9d6b6, [0, -.49 * side, .08 * side])
    head.oval([side * .033, -.003, -.092], [.0054, .0059, .004], 0x251b19)
    head.pipe([[side * .012, .006, -.098], [side * .037, .013, -.089], [side * .061, .011, -.067]], .0053, 0x38211b, 6)
    head.pipe([[side * .003, -.052, -.099], [side * .016, -.054, -.096], [side * .026, -.062, -.09]], .0034, 0x70422e, 5)
  }

  head.oval([0, .068, .019], [.096, .078, .112], 0x2a1b16, [.07, 0, -.08], 16)
  head.oval([0, .012, .064], [.082, .093, .054], 0x271d19, [0, 0, 0], 14)
  for (let i = -6; i <= 6; i++) {
    const h = .107 - .00153 * i * i
    const x = i * .014
    const color = [0x3a2317, 0x452d22, 0x301f19, 0x533320][(i + 6) % 4]
    head.oval([x, h, .009], [.02, .029, .113 - .0012 * i * i], color,
      [-.09 + .18 * Math.sin(i * 2), .26 + .1 * Math.sin(i), i * -.18], 9)
    const lock: Point[] = [
      [x - .022, h - .04, -.081], [x - .014, h + .019, -.053],
      [x + .014, h + .03 + .009 * Math.sin(i), .017], [x + .023, h - .006, .087],
    ]
    head.pipe(lock, .005 + .003 * Math.cos(i), i % 3 === 0 ? 0x533422 : color, 5)
    head.oval([x * .81, .03 + .017 * Math.sin(i), .098 - i * i * .001], [.029, .071, .024], color,
      [-.35 + Math.sin(i * 6) * .25, -.46, -.39 + .3 * Math.sin(i * 4)], 8)
  }
  for (let i = 0; i < 7; i++) {
    const x = i * .018 - .057
    head.pipe([[x + .03, .104, -.019], [x + .007, .105, -.08], [x - .024, .065, -.09 + .003 * i],
      [x - .031, .034 + .017 * Math.sin(i * 2), -.088 + .004 * i]], .009, 0x321e17, 6)
  }
  return head.mesh('Rider / face + wet hair', .55)
}

export function buildHand(side: number) {
  const grip = new Form()
  grip.loft([
    [-.037, .012, .011, .016], [-.025, .032, .019, .02],
    [-.009, .04, .022, .019], [.009, .042, .023, .017],
    [.022, .041, .02, .015], [.03, .038, .015, .012],
    [.035, .016, .008, .01], [.036, 0, 0, .01],
  ], skin, 16)
  for (let i = 0; i < 4; i++) {
    const x = (.029 - .019 * i) * side
    const offset = Math.sin(i) * .004
    grip.oval([x, .019 + offset, .023], [.012, .015, .015], 0xe2986d)
    grip.pipe([[x, .016 + offset, .03], [x, .033 + offset, .011], [x, .025, -.017], [x, -.007, -.026]], .0095, 0xe29e71, 8)
    grip.oval([x, -.008, -.025], [.009, .01, .01], 0xd4875f)
    grip.oval([x, -.008, -.034], [.006, .007, .002], 0xf0b894)
  }
  grip.oval([-.035 * side, -.014, .008], [.015, .021, .028], 0xdc9468, [.46, side * .22, 0])
  grip.oval([-.025 * side, -.018, -.021], [.013, .015, .022], 0xe09c6c, [.2, -side * .47, 0])
  return grip.mesh('Rider / glove-free grip')
}

export function buildFoot(side: number) {
  const foot = new Form()
  foot.oval([0, .027, .053], [.044, .036, .072], skin)
  foot.oval([0, .037, -.021], [.049, .041, .088], skin, [.24, 0, 0])
  foot.oval([0, .029, -.068], [.054, .029, .054], skin)
  for (let i = 0; i < 5; i++) {
    foot.oval([side * (-.043 + i * .021), .017, -.122 + i * .004],
      [.013 - .001 * i, .015 - .001 * i, .026], 0xd48d5e, [0, 0, 0], 7)
  }
  return foot.mesh('Rider / foot')
}
