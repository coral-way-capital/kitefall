import { formatTime, modes, number } from './catalog'
import type { Device, Trick } from './catalog'
import { caps, displaySpeed, el, label, visible } from './menu'
import { icon } from './icons'
import type { RideState, Landing } from './sim'
import type { Session, Settings } from './session'
import type { Frame } from './film'
import type { PaceGhost } from './cross/ghost'
import type { Course } from './cross'

const lime = '#dcff37'

function drawWindow(ctx: CanvasRenderingContext2D, s: RideState) {
  const x = 101
  const y = 96
  const r = 74
  const angle = Math.atan2(s.ky, s.kx)
  const power = 1 - Math.abs(s.kz) * 0.54
  const kx = x + Math.cos(angle) * r * power
  const ky = y - Math.sin(angle) * r * power
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  ctx.clearRect(0, 0, 202, 116)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(x, y, r, Math.PI, 2 * Math.PI)
  ctx.closePath()
  ctx.fillStyle = 'rgba(3,20,42,.36)'
  ctx.fill()
  ctx.lineWidth = 1.4
  ctx.strokeStyle = '#ffffffa8'
  ctx.stroke()
  for (let i = 0; i < 19; i++) {
    const rad = i * Math.PI / 18
    const l = i % 3 ? 3 : 7
    ctx.beginPath()
    ctx.moveTo(x + Math.cos(rad) * r, y - Math.sin(rad) * r)
    ctx.lineTo(x + Math.cos(rad) * (r - l), y - Math.sin(rad) * (r - l))
    ctx.stroke()
  }
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 12px Inter, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('12', x, 14)
  ctx.fillText('9', 13, y + 4)
  ctx.fillText('3', 189, y + 4)
  ctx.strokeStyle = s.unhooked ? '#ff7943' : lime
  ctx.fillStyle = ctx.strokeStyle
  ctx.beginPath()
  ctx.arc(x, y, 3, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(kx, ky)
  ctx.lineWidth = 1.55
  ctx.stroke()
  ctx.save()
  ctx.translate(kx, ky)
  ctx.rotate(-s.kiteBank)
  ctx.beginPath()
  ctx.moveTo(-11, 4)
  ctx.quadraticCurveTo(0, -12, 11, 4)
  ctx.lineTo(8, 6)
  ctx.quadraticCurveTo(0, -3, -8, 6)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

export function recipe(trick: Trick, device: Device, frame?: Frame) {
  const held = new Set<string>()
  if (frame) {
    const { input, state } = frame
    if (input.edge) held.add('edge')
    if (input.loop || state.loopProgress) held.add('loop')
    if (state.unhooked) held.add('unhook')
    if (input.grab) held.add('grab')
    if (input.pass || state.passProgress) held.add('pass')
    if (input.boardOff) held.add('boardOff')
    if (input.roll) held.add(input.roll > 0 ? 'front' : 'back')
  }
  return trick.actions.map((a, index) => {
    let active = held.has(a)
    if (frame && (a === 'pass' || a === 'loop') && trick.actions.indexOf(a) !== trick.actions.lastIndexOf(a)) {
      const { state, input } = frame
      const second = a === 'pass' ? state.passes > 0 || state.passProgress > 0.36 : state.loops > 0 || state.loopProgress > 0.7
      active = !!input[a] && second === (index === trick.actions.lastIndexOf(a))
    }
    return caps(a, device, active)
  }).join(icon('next'))
}

export function showDemo(frame: Frame, trick: Trick, device: Device, progress: number) {
  const { input, state } = frame
  const tag = (name: string, text: string) => `<div>${caps(name, device)} ${device === 'touch' && ['unhook', 'loop', 'grab'].includes(name) ? '' : text}</div>`
  const active: string[] = []
  if (state.unhooked && state.time < 0.83) active.push(tag('unhook', 'Unhook'))
  if (input.edge) active.push(tag('edge', 'Hold edge'))
  if (state.phase === 'air' && state.airTime < 0.3) active.push(tag('edge', 'Release'))
  if (trick.id === 'double' && input.loop) active.push(tag('loop', state.airTime > 1 ? 'Loop again' : 'Loop'))
  else if (trick.id !== 'double' && (input.loop || state.loopProgress)) active.push(tag('loop', 'Loop'))
  else if (trick.id === 'late' && state.loops && state.phase === 'air' && !state.roll) active.push('Catch')
  if (input.roll || Math.abs(Math.sin(state.roll * 0.5)) > 0.07) {
    active.push(state.roll < 0 ? tag('back', 'Back roll') : tag('front', 'Front roll'))
  }
  if (trick.id === 'double-pass' && input.pass) active.push(tag('pass', state.airTime > 0.4 ? 'Pass again' : 'First pass'))
  else if (trick.id !== 'double-pass' && (input.pass || state.passProgress)) active.push(tag('pass', 'Handle pass'))
  if (input.grab) active.push(tag('grab', 'Grab'))
  if (input.boardOff) active.push(tag('boardOff', 'Board off'))
  if (state.phase === 'ride' && state.peak > 0) active.push('Ride away')
  html('demo-action', active.join(''))
  html('recipe', recipe(trick, device, frame))
  scale('demo-level', progress)
}

function html(id: string, value: string) {
  const node = el(id)
  if (node.dataset.html !== value) {
    node.innerHTML = value
    node.dataset.html = value
  }
}

function scale(id: string, n: number) {
  el(id).style.transform = `scaleX(${Math.min(1, Math.max(0, n))})`
}

function coach(s: RideState, lesson: Trick, device: Device) {
  const { id, actions } = lesson
  const tap = (button: string, text: string) => caps(button, device) + ' ' + text
  const repeat = id === 'double' && s.loops < 2
  if (s.boardOff > 0 && s.vy < 0) return 'Release ' + caps('boardOff', device) + ' to put the board on'
  if (s.vy < 0 && s.y < (s.unhooked ? 0.9 : 3.2)) return 'Level out for landing'
  if (id === 'heli') {
    if (s.vy > -0.45) return 'Wait for the descent'
    if (!s.helis && !s.loopProgress) return tap('loop', 'Heliloop now')
  }
  if (id !== 'heli' && actions.includes('loop') && !s.loopProgress && (!s.loops || repeat)) {
    return tap('loop', s.loops ? 'Second loop' : 'Loop now')
  }
  if (id === 'late' && !s.loops) return 'Wait for the catch'
  if (actions.includes('back') && !s.roll) return tap('back', 'Tap for a back roll')
  if (actions.includes('front') && !s.roll) return tap('front', s.unhooked ? 'Start the S-bend' : 'Tap for a front roll')
  if (id === 'double-pass' && !s.passes && s.passProgress > 0.25) return tap('pass', 'Tap again for the second pass')
  if (actions.includes('pass') && !s.passes && !s.passProgress) {
    return tap('pass', 'Pass the bar')
  }
  if (id === 'grab') return s.vy < 0 ? 'Release the grab' : 'Hold ' + tap('grab', 'for a tail grab')
  if (id === 'board' && !s.boardRemoved) return 'Hold ' + tap('boardOff', 'to take the board off')
  if (s.loopProgress) return s.loopProgress < 0.55 ? 'Power stroke' : 'Kite climbing'
  if (s.passProgress) return 'Bar at the hip'
  return s.vy > 0 ? 'Keep your balance' : 'Spot your landing'
}

function hint(s: RideState, session: Session, device: Device, assist: boolean, goal?: Trick) {
  const key = (a: string) => caps(a, device)
  const join = '<span class="join">·</span>'
  if (s.phase === 'crash') return 'Recovering…'
  if (s.phase === 'turn') return 'Switching tack'
  if (s.charge > 0) {
    if (!assist && s.kiteAngle < 74 && !s.unhooked) return key('kite') + ' Send high'
    if (!assist && s.kiteAngle > 53 && s.unhooked) return key('kite') + ' Lower the kite'
    return ''
  }
  if (s.phase === 'air') {
    if (goal && s.unhooked === (goal.group === 'Freestyle')) return coach(s, goal, device)
    if (s.boardOff && s.vy < 0 && s.y < 8) return `Release ${key('boardOff')} to put the board on`
    if (s.unhooked) return s.vy < -2 ? 'Spot your landing' : `${key('pass')} Pass${join}${key('front')} S-bend${join}${key('back')} Roll`
    if (s.y < 5 && s.vy < 0) return assist ? 'Level out for landing' : 'Point the board downwind'
    if (s.loopProgress) return s.loopProgress < 0.55 ? 'Power stroke' : 'Kite climbing · prepare for the catch'
    if (s.vy < 0 && !s.helis && s.y > 7) return key('loop') + ' Heliloop to soften the landing'
    if (s.loops) return `${key('grab')} Grab${join}${key('boardOff')} Board off${join}${key('back')} Roll`
    return `${key('loop')} Loop${join}${key('back')}${key('front')} Roll${join}${key('grab')} Grab`
  }
  if (session.mode === 'style' && !s.unhooked) return key('unhook') + ' Unhook to score'
  if (session.mode === 'big' && s.unhooked) return key('unhook') + ' Hook in to score'
  if (goal && s.unhooked !== (goal.group === 'Freestyle')) return device === 'touch'
    ? (s.unhooked ? 'Tap Hook' : 'Tap Unhook') : key('unhook') + (s.unhooked ? ' Hook in' : ' Unhook')
  if (s.unhooked) return `Hold ${key('edge')} to load, release for a raley`
  if (!assist) return `Hold ${key('edge')} and raise the kite ${key('kite')} before release`
  if (!session.landed && session.elapsed < 22) return `Hold ${key('edge')} to load the edge, release to jump`
  if (device === 'touch') return 'Hold Edge, then release at full power'
  return `${key('steer')} Carve${join}${key('edge')} Jump${join}${key('unhook')} Unhook${join}${key('tack')} Turn`
}

export class Instruments {
  private dial = el<HTMLCanvasElement>('dial').getContext('2d')!
  private stampUntil = 0
  private messageUntil = 0
  private message = ''
  private lastTrick = ''
  private learned = false

  start(session: Session, size: number, practice?: Trick) {
    this.stampUntil = 0
    this.lastTrick = ''
    this.learned = false
    visible('replay-last', false)
    visible('result-stamp', false)
    visible('trick', false)
    visible('training', Boolean(practice))
    visible('timer', session.mode !== 'free')
    visible('heat-marks', ['big', 'style'].includes(session.mode))
    label('mode-name', practice ? 'Practice' : modes[session.mode].name)
    label('size-no', size + ' m²')
    this.message = session.mode === 'free' ? '' : modes[session.mode].description
    this.messageUntil = 4.5
  }

  announcement(message: string, until: number) {
    this.message = message
    this.messageUntil = until
  }

  landing(event: Landing, note: string, session: Session, practice?: Trick) {
    visible('replay-last', true)
    const stamp = el('result-stamp')
    const failed = event.type === 'crash'
    stamp.hidden = false
    stamp.classList.toggle('crash', failed)
    const matched = practice && !failed && practice.match(event)
    if (matched) this.learned = true
    const quality = matched ? 'Trick landed' : failed ? 'Wipeout' : event.quality + ' landing'
    const stats = `${event.peak.toFixed(1)} m · ${event.airTime.toFixed(2)} s`
    const points = !failed && session.eligible(event) && session.mode !== 'cross'
      ? (session.mode === 'free' ? '+' : '') + number.format(event.points) + '  ·  ' : ''
    stamp.innerHTML = `
      <small>${quality}</small><div class="stamp-name">${event.name}</div>
      <div class="stamp-score">${points}${stats}</div>
      ${note ? '<div class="stamp-note">' + note + '</div>' : ''}`
    this.stampUntil = session.elapsed + (failed ? 2.6 : 3)
  }

  update(s: RideState, session: Session, settings: Settings, device: Device, replay: boolean,
    race: Course, ghost: PaceGhost, practice?: Trick) {
    const cross = session.mode === 'cross'
    const touch = device === 'touch'
    const flying = s.phase === 'air'
    const charging = s.charge > 0
    const stamp = !flying && !charging && session.elapsed < this.stampUntil
    el('game').classList.toggle('touch', touch)
    visible('touch', touch)
    visible('touch-off', !s.unhooked)
    visible('touch-pass', s.unhooked)
    label('touch-unhook', s.unhooked ? 'Hook' : 'Unhook')
    visible('replay-last', replay)
    label('score-total', cross ? race.cleared + '/' + race.count : number.format(session.score))
    visible('combo', !cross && s.combo > 1)
    visible('split', cross)
    if (cross) {
      const diff = settings.ghost ? ghost.delta : undefined
      const gap = diff === undefined ? '' : `<span class="${diff > 0.05 ? 'behind' : 'ahead'}">${diff > 0 ? '+' : ''}${diff.toFixed(2)} s</span>`
      const clock = session.elapsed < 3 && settings.ghost && ghost.bestTime
        ? 'Best ' + ghost.bestTime.toFixed(2) + ' s' : (session.elapsed + race.penalty).toFixed(2) + ' s'
      html('split', `<span>${clock}</span>${session.elapsed >= 3 ? gap : ''}`)
    }
    label('combo', '×' + Number(s.combo.toFixed(2)))
    label('speed-no', String(displaySpeed(s.speed, settings.knots)))
    label('speed-unit', settings.knots ? 'kn' : 'km/h')
    label('wind-no', Math.round(s.wind) + ' kn')
    scale('speed-ticks', s.speed / 21)
    this.dial.canvas.hidden = touch && flying
    drawWindow(this.dial, s)
    label('hook', s.unhooked ? 'Unhooked' : 'Hooked in')
    el('hook').classList.toggle('free', s.unhooked)
    visible('air-stats', flying)
    visible('edge-charge', charging)
    visible('result-stamp', stamp)
    visible('trick', flying && !cross)
    visible('training', Boolean(practice) && !flying && !stamp)
    if (practice && !flying) {
      html('training', `<b>${this.learned ? '✓ ' : ''}${practice.name}</b><span>${recipe(practice, device)}</span>`)
    }
    if (session.mode !== 'free') {
      el('timer').classList.toggle('urgent', session.remaining < 15)
      label('timer', !cross && session.overtime && flying ? 'Last jump' : formatTime(session.remaining))
      if (!cross) {
        html('heat-marks', [0, 1, 2].map(i => {
          const item = session.counting[i]
          return item ? `<span class="counted">${number.format(item.points)}</span>` : '<span>—</span>'
        }).join(''))
      }
    }
    if (charging || flying) {
      if (this.message === modes[session.mode].description) this.messageUntil = 0
    }
    const banner = session.elapsed < this.messageUntil && !stamp ? this.message : ''
    label('session-note', banner)
    let message = cross ? race.cue(s) : settings.hints ? hint(s, session, device, settings.assist, practice) : ''
    if (cross && settings.hints) {
      message = message.replace('Hold edge', 'Hold ' + caps('edge', device))
        .replace('Turn around', caps('tack', device) + ' Turn around')
      if (session.elapsed < 3.3 && !charging && s.phase === 'ride') {
        message = caps('steer', device) + ' Carve · ' + message
      }
    }
    html('tip', message)
    if (charging) {
      const ready = s.charge >= 0.93 && !s.stalling
      const ramp = !cross && s.kicker >= 0.25 && ready
      el('edge-charge').classList.toggle('ready', ready)
      el('edge-charge').classList.toggle('kicker', ramp)
      el('edge-charge').classList.toggle('lost-power', s.stalling)
      const power = (s.stalling ? 'Fading ' : 'Load ') + Math.round(s.charge * 100) + '%'
      label('edge-label', ramp ? 'Kicker · Release' : ready ? (cross ? 'Loaded' : 'Release now') : power)
      scale('edge-level', s.charge)
    }
    if (flying) {
      label('altitude', s.y.toFixed(1))
      label('air-time', s.airTime.toFixed(2) + ' s')
      const title = s.trick || (s.unhooked ? 'Raley' : 'Straight Air')
      if (title !== this.lastTrick) {
        const takeoff = s.kicker >= 0.2 ? 'Wave kicker' : s.unhooked ? 'Unhooked' : 'In flight'
        el('trick').innerHTML = `<small>${takeoff}</small><div class="trick-title">${title}</div>`
        this.lastTrick = title
      }
    } else this.lastTrick = ''
  }
}
