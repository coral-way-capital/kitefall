import { modes, number, spots, type Mode, type Spot } from '../catalog'
import { gates } from '../cross/layout'
import { prepareInk, stamp } from '../brand/ink'
import { gameHost } from '../online/links'

export interface CardData {
  mode: Mode
  spot: Spot
  event: string
  score: number
  peak: number
  best: string
  place?: number
  cleared?: number
  penalty?: number
}

type Ink = CanvasRenderingContext2D
const paper = '#fcfdf9'
const lime = '#dcff37'
const muted = '#a3c1d8'
const navy = '#051529'
const left = 58
const right = 1080 - left
const angle = -Math.tan(12 * Math.PI / 180)
const headline = (size: number) => '400 ' + size + 'px Anton, Impact, sans-serif'
const body = (size: number, weight = 750) => weight + ' ' + size + 'px Inter, Arial, sans-serif'

function text(ctx: Ink, line: string, x: number, y: number, color: string, font: string,
  align: CanvasTextAlign = 'left', maxWidth = 970, tracking = 0) {
  ctx.save()
  ctx.textAlign = align
  ctx.fillStyle = color
  ctx.font = font
  if (tracking) ctx.letterSpacing = tracking + 'px'
  ctx.fillText(line, x, y, maxWidth)
  ctx.restore()
}

function slant(ctx: Ink, x: number, y: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.transform(1, 0, angle, 1, 0, 0)
}

function masthead(ctx: Ink, data: CardData) {
  const location = spots[data.spot]
  slant(ctx, left - 6, 130)
  ctx.font = headline(92)
  ctx.letterSpacing = '-1.9px'
  ctx.fillStyle = paper
  ctx.fillText('KITE', 0, 0)
  ctx.fillStyle = lime
  ctx.fillText('FALL', ctx.measureText('KITE').width + 2, 0)
  ctx.restore()
  text(ctx, modes[data.mode].name.toUpperCase(), right, 86, lime, body(28, 850), 'right', 475, 3)
  text(ctx, location.name + ', ' + location.region, right, 128, paper, body(29, 650), 'right', 510)
}

function result(ctx: Ink, data: CardData) {
  const cross = data.mode === 'cross'
  const finish = !cross || data.score > 0
  const place = data.place && data.place > 0 && finish ? Math.floor(data.place) : 0
  const score = !finish ? 'DNF' : cross ? data.score.toFixed(2) : number.format(data.score)
  const unit = !finish ? '' : cross ? 'S' : 'PTS'
  const name = data.event.trim()
  const event = name && name.toUpperCase() !== modes[data.mode].name.toUpperCase() ? name :
    !finish ? 'Race result' : cross ? 'Race time' : 'Session score'
  slant(ctx, left, 839)
  ctx.fillStyle = lime
  ctx.fillRect(0, -24, 11, 24)
  ctx.fillRect(17, -24, 5, 24)
  ctx.restore()
  text(ctx, event.toUpperCase(), left + 39, 839, paper, body(30, 825), 'left', place ? 710 : 910, 2)
  slant(ctx, left - 10, 1025)
  ctx.font = headline(179)
  const width = Math.min(place ? 550 : 765, ctx.measureText(score).width)
  text(ctx, score, 0, 0, paper, ctx.font, 'left', width)
  text(ctx, unit, width + 19, 0, lime, headline(64))
  ctx.restore()
  if (place) {
    const ending = [11, 12, 13].includes(place % 100) ? 'TH' : ['TH', 'ST', 'ND', 'RD'][place % 10] || 'TH'
    text(ctx, 'PLACE', right, 839, muted, body(24), 'right', 225, 3)
    slant(ctx, right - 25, 1025)
    text(ctx, String(place), -67, 0, lime, headline(157), 'right', 151)
    text(ctx, ending, 0, -78, lime, headline(49), 'right', 60)
    ctx.restore()
  }
}

function detail(ctx: Ink, data: CardData) {
  const race = data.mode === 'cross'
  const label = body(23, 770)
  text(ctx, race ? 'GATES CLEARED' : 'BEST TRICK', left, 1109, muted, label, 'left', 663, 2.4)
  text(ctx, race ? 'PENALTY' : 'PEAK HEIGHT', right, 1109, muted, label, 'right', 264, 2.4)
  const line = race
    ? data.cleared === undefined ? '—' : data.cleared + ' / ' + gates.length
    : data.best.trim().toUpperCase() || '—'
  const stat = race
    ? data.penalty === undefined ? '—' : '+' + data.penalty + ' S'
    : data.peak.toFixed(1) + ' M'
  const width = 697
  slant(ctx, left - 4, 1186)
  ctx.font = headline(60)
  const size = Math.min(60, 60 * width / Math.max(1, ctx.measureText(line).width))
  if (size >= 38 || !line.includes(' ')) {
    text(ctx, line, 0, 0, paper, headline(Math.max(38, size)), 'left', width)
  } else {
    // Preserve full trick chains. Balance two lines by their ink widths.
    ctx.font = headline(36)
    const split = line.split(' ')
    let first = line, second = '', best = Infinity
    for (let i = 1; i < split.length; i++) {
      const a = split.slice(0, i).join(' ')
      const b = split.slice(i).join(' ')
      const breakCost = line.includes(' + ') && !b.startsWith('+') ? 210 : 0
      const error = Math.abs(ctx.measureText(a).width - ctx.measureText(b).width) + breakCost
      if (error < best) { first = a; second = b; best = error }
    }
    text(ctx, first, 0, -29, paper, ctx.font, 'left', width)
    text(ctx, second, 0, 14, paper, ctx.font, 'left', width)
  }
  ctx.restore()
  slant(ctx, right - 9, 1186)
  text(ctx, stat, 0, 0, paper, headline(60), 'right', 244)
  ctx.restore()
}

function footer(ctx: Ink, progreso: boolean) {
  const y = 1284
  ctx.fillStyle = lime
  ctx.beginPath()
  ctx.moveTo(left, y - 14)
  ctx.lineTo(left + 23, y)
  ctx.lineTo(left, y + 14)
  ctx.fill()
  text(ctx, gameHost, left + 37, y + 10, paper, body(29, 695), 'left', 425)

  stamp(ctx, 'cwc', progreso ? 631 : right - 92, y, 182, 48)
  if (!progreso) return
  if (!stamp(ctx, 'tropical', 806, y, 123, 32)) text(ctx, 'Instituto Tropical', 806, y + 6, paper, body(18), 'center', 124)
  ctx.fillStyle = '#fffcf3'
  ctx.beginPath()
  ctx.roundRect(890, y - 22, 132, 44, 5)
  ctx.fill()
  if (!stamp(ctx, 'yuckite', 956, y, 114, 25)) text(ctx, 'Yuckite', 956, y + 7, navy, body(20), 'center')
}

/** Render the captured frame immediately so the game can resume drawing
 * while the embedded fonts and partner artwork finish decoding. */
export async function renderCard(photo: HTMLCanvasElement, data: CardData): Promise<HTMLCanvasElement> {
  const card = document.createElement('canvas')
  card.width = 1080
  card.height = 1350
  const ctx = card.getContext('2d', { alpha: false })!
  ctx.fillStyle = navy
  ctx.fillRect(0, 0, card.width, card.height)
  if (photo.width && photo.height) {
    const side = Math.min(photo.width, photo.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(photo, (photo.width - side) * .5, (photo.height - side) * .5, side, side, 0, 0, 1080, 1080)
  }
  const shade = ctx.createLinearGradient(0, 0, 0, 1080)
  shade.addColorStop(0, '#041225df')
  shade.addColorStop(.13, '#04122581')
  shade.addColorStop(.255, '#04122500')
  shade.addColorStop(.60, '#05152900')
  shade.addColorStop(.71, '#05152945')
  shade.addColorStop(.82, '#051529df')
  shade.addColorStop(.975, navy)
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 1080, 1080)
  await Promise.all([
    prepareInk(),
    Promise.allSettled([headline(92), body(29), '700 20px Archivo'].map(font => document.fonts.load(font))),
  ])
  masthead(ctx, data)
  result(ctx, data)
  detail(ctx, data)
  ctx.fillStyle = '#bed7ef48'
  for (const y of [1062, 1220]) ctx.fillRect(left, y, right - left, 2)
  footer(ctx, data.spot === 'progreso')
  return card
}
