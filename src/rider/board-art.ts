import { stamp } from '../brand/ink'

type Surface = CanvasRenderingContext2D
type Paint = string | CanvasGradient
const midnight = '#071934'
const depth = '#063955'
const turquoise = '#00b6b4'
const foam = '#b9fff0'
const sand = '#fff0c7'

function fill(c: Surface, color: Paint, path: string) {
  c.fillStyle = color
  c.fill(new Path2D(path))
}

function wash(c: Surface, y1: number, y2: number, ...colors: string[]) {
  const gradient = c.createLinearGradient(0, y1, 0, y2)
  colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color))
  return gradient
}

/** A bent coconut palm cut from one dark screen. Each leaf tapers along
 * a quadratic spine, with long irregular slits on the windward edge. */
function palm(c: Surface) {
  const ink = '#08182b'
  fill(c, ink, 'M-22 268 Q-1 144 70 80 L78 82 Q16 157 5 270 Z')
  c.save()
  c.translate(74, 82)
  for (const [end, high, lift, spread] of [
    [-101, -56, -86, 13], [-110, 8, -39, 14], [-89, 51, -6, 14], [-56, 76, 12, 11],
    [25, -85, -73, 13], [91, -43, -76, 12], [132, 17, -34, 15], [87, 69, -1, 14],
    [40, 80, 23, 10],
  ]) {
    c.save()
    if (end < 0) c.scale(-1, 1)
    const length = Math.abs(end)
    const y = (t: number) => (2 * lift * (1 - t) + high * t) * t
    c.beginPath()
    c.moveTo(0, 0)
    c.quadraticCurveTo(length * 0.5, lift - spread * 1.2, length, high)
    for (let i = 16; i > 0; i--) {
      const t = i / 16
      const width = spread * (1 - t * t)
      const gap = i % 4 === 1 ? 0.85 : 0.37
      c.lineTo(length * t + width * 0.62, y(t) + width)
      c.lineTo(length * (t - 0.02), y(t - 0.02) + width * (1 - gap))
      c.lineTo(length * (t - 0.06) + width * 0.56, y(t - 0.06) + width * 0.92)
    }
    c.closePath()
    c.fillStyle = ink
    c.fill()
    c.restore()
  }
  c.restore()
}

function sunset(c: Surface, primary: string) {
  c.fillStyle = wash(c, 0, 208, primary, primary, '#ff7360')
  c.fillRect(0, 0, 326, 320)
  // The lower half of the sun separates into the first bands of water.
  c.save()
  c.beginPath()
  c.ellipse(135, 147, 102, 113, 0, 0, Math.PI * 2)
  c.clip()
  c.fillStyle = wash(c, 30, 194, '#fff6b0', '#ffbe37', '#ff7846')
  c.fillRect(0, 0, 280, 123)
  for (let i = 0; i < 6; i++) c.fillRect(0, 125 + i * 11, 280, 9 - i)
  c.restore()
  fill(c, depth, 'M0 175 L46 174 98 177 142 174 167 176 246 172 337 175 V321 H0 Z')
  fill(c, turquoise, 'M0 202 Q41 194 97 200 L80 204 Q158 198 258 211 Q155 207 114 216 L151 218 Q63 219 0 244 Z')
  fill(c, '#ffb442', 'M83 181 H193 L111 184 Z M114 188 H170 L126 191 Z M128 195 H151 L145 197 Z')
  fill(c, foam, 'M11 204 L52 200 43 203 77 202 51 206 Z M137 210 L211 208 187 211 Z')
  palm(c)
  fill(c, midnight, 'M-1 240 Q16 225 40 229 L35 232 Q86 230 127 254 Q181 276 291 268 V324 H-1 Z')
  fill(c, '#f9ffe5', 'M173 93 Q181 91 190 99 Q193 90 204 89 Q196 92 191 104 Z M210 71 Q217 71 223 75 Q225 69 233 67 Q226 71 224 78 Z')
}

/** A breaking wave in four inks. Broad shapes survive moving-camera shots,
 * while the thin spray and the hollow of the wave show up in the studio. */
function breaker(c: Surface) {
  fill(c, midnight, 'M666 281 Q770 252 812 182 C862 102 904 48 1025 36 V323 H658 Z')
  fill(c, '#096985', 'M674 303 C833 249 838 128 914 112 Q852 178 919 203 C955 223 990 194 1027 190 V321 H672 Z')
  fill(c, turquoise, 'M689 278 Q824 219 850 141 C905 16 1009 57 1027 111 L1027 157 C984 64 904 116 888 168 Q858 254 716 300 Z')
  fill(c, '#59e1ce', 'M744 255 Q817 223 847 152 Q840 173 838 175 Q867 110 908 92 Q877 119 854 167 Q832 226 744 255 Z')
  fill(c, depth, 'M883 241 C931 237 987 221 995 172 Q1003 205 982 218 Q1004 204 1028 157 V326 H799 Z')
  fill(c, foam, 'M844 150 Q861 98 897 78 L887 80 Q917 55 948 57 L944 53 Q987 52 1007 78 L1003 67 Q1023 81 1028 112 L1028 148 Q1013 136 1012 124 L1009 133 Q995 88 957 95 Q976 88 985 96 Q956 76 919 91 L933 80 Q876 101 844 150')
  fill(c, midnight, 'M934 150 Q959 122 977 141 Q967 137 962 145 Q949 163 964 175 Q942 171 953 144 Q947 143 934 150')
  fill(c, turquoise, 'M875 243 Q976 224 963 141 Q989 178 960 205 C999 174 994 126 963 113 Q1018 132 992 197 Q979 238 875 243')
  fill(c, foam, 'M980 252 Q1003 248 1027 222 L1027 257 Q988 290 935 289 Q967 283 982 271 Q898 296 805 284 Q926 286 980 252')
  c.fillStyle = foam
  for (let i = 0; i < 27; i++) {
    const x = 864 + i * 5.5
    const y = 49 + 0.0055 * (x - 951) ** 2 - 21 * Math.sin(i * 4.76) ** 2
    c.beginPath()
    c.ellipse(x, y, 0.8 + i % 3, 0.6 + i % 2, -0.68, 0, Math.PI * 2)
    c.fill()
  }
}

function face(c: Surface, primary: string, deck: boolean) {
  c.save()
  c.beginPath()
  c.rect(0, 0, 1024, 320)
  c.clip()
  c.fillStyle = primary
  c.fillRect(0, 0, 1024, 320)
  // Give the large mark more breathing room on the base. The sun runs
  // behind the central panel, as if the swell were about to hide it.
  c.save()
  if (!deck) c.scale(.89, 1)
  sunset(c, primary)
  c.restore()
  const sky = wash(c, 0, 285, '#103955', midnight, '#04203b')
  fill(c, sky, deck
    ? 'M324 -1 H798 L669 321 H105 Q249 257 259 140 Z'
    : 'M248 -1 H918 Q826 83 779 233 L686 321 H74 Q168 260 188 130 Z')
  fill(c, 'rgba(255,255,255,.05)', deck
    ? 'M380 0 H579 L399 321 H271 Z'
    : 'M338 0 H446 L256 321 H159 Z')
  // The long swell ties the two tips together below the sponsor panel.
  fill(c, depth, 'M-1 249 C166 319 262 235 425 263 Q646 283 844 173 Q796 300 916 324 H-1 Z')
  fill(c, '#087691', 'M0 276 Q151 322 342 266 Q258 297 197 303 C445 275 639 318 784 218 L671 321 H0 Z')
  fill(c, primary, 'M-1 307 C260 342 453 246 639 293 Q730 328 807 214 H1030 V328 H-1 Z')
  fill(c, foam, 'M39 287 C164 316 252 276 318 276 Q268 284 214 296 Q124 309 39 287 M539 268 Q659 259 750 225 Q659 264 539 268')
  breaker(c)
  fill(c, midnight, 'M354 320 Q586 273 827 303 L957 324 Z')
  fill(c, primary, 'M868 320 Q968 299 1025 283 V320 Z')
  fill(c, sand, 'M652 313 L734 300 L703 310 L809 306 L762 312 Z')
  // Fine diagonal laminate grain is confined to the ink below the logo.
  c.fillStyle = 'rgba(244,255,255,.048)'
  for (let x = -320; x < 1024; x += 6) {
    c.beginPath()
    c.moveTo(x, 320)
    c.lineTo(x + 240, 0)
    c.lineTo(x + 240.95, 0)
    c.fill()
  }
  c.restore()

  if (deck) {
    stamp(c, 'tropical', 512, 67, 264, 70)
    c.save()
    c.fillStyle = sand
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = '700 13px Archivo, Arial, sans-serif'
    c.letterSpacing = '2px'
    c.fillText('YUCATÁN   /   139 × 42', 512, 226, 215)
    c.restore()
  } else {
    stamp(c, 'tropical', 512, 141, 568, 149)
  }
  c.fillStyle = primary
  c.fillRect(0, 0, 1024, 4)
  c.fillRect(0, 316, 1024, 4)
  c.fillRect(0, 0, 6, 320)
  c.fillRect(1018, 0, 6, 320)
}

/** Deck above, base below in one sRGB atlas. Print toward the rider on
 * the deck and toward a camera in front of the rider on the underside.
 * The base reverses X so its lettering reads upright during a grab. */
export function paintBoard(canvas: HTMLCanvasElement, color: string) {
  const c = canvas.getContext('2d')
  if (!c) return
  c.save()
  c.scale(canvas.width / 1024, canvas.height / 640)
  face(c, color, true)
  c.translate(1024, 320)
  c.scale(-1, 1)
  face(c, color, false)
  c.restore()
}
