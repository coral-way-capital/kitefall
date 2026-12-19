import type { BarSchool, Attempt } from './school/bar'
import { firstRide, type FirstStep } from './school/first'
import { TouchDeck } from './mobile/deck'
import { icon } from './icons'
import { formatTime, modes, number } from './catalog'
import type { Device, Trick } from './catalog'
import { caps, displaySpeed, el, label, visible } from './menu'
import { blindLanding, edgeLabel, flightLabel, hookName, level, passReady, releaseReady } from './school/lines'
import { coach, demoSignal, sequence } from './school/cues'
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
  // The thick arc marks the useful elevation for this tack. The full
  // window stays available for loops, redirects and manual kite control.
  if (s.phase === 'ride' && (s.charge || s.unhooked)) {
    const centre = s.unhooked ? 1.5 * Math.PI + s.tack * .76 : 1.5 * Math.PI
    const width = s.unhooked ? .20 : .175
    ctx.lineWidth = 4
    ctx.strokeStyle = s.unhooked ? '#ffac79' : lime
    ctx.beginPath()
    ctx.arc(x, y, r - 1, centre - width, centre + width)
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
  ctx.quadraticCurveTo((x + kx) / 2, (y + ky) / 2 + 17 * s.slack, kx, ky)
  ctx.lineWidth = 1.3 + 1.3 * s.tension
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

export function showDemo(frame: Frame, trick: Trick, device: Device, progress: number) {
  const time = frame.state.time - 85 / 60
  html('demo-action', demoSignal(trick, device, time, frame.state))
  html('recipe', sequence(trick, device, time))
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

function hint(s: RideState, session: Session, device: Device, assist: boolean, goal?: Trick) {
  const key = (a: string) => caps(a, device)
  const join = '<span class="join">·</span>'
  if (s.phase === 'crash') return 'Recovering…'
  if (s.phase === 'turn') return 'Switching tack'
  const downwind = key(s.tack > 0 ? 'left' : 'right')
  if (s.hookBlocked) return downwind + ' Bear off to free the hook'
  if (s.hookBlend > 0 && s.hookBlend < 1 && !s.charge) {
    return s.unhooked ? 'Taking the load in your hands' : 'Settling into the harness'
  }
  if (s.charge > 0) {
    if (s.unhooked && s.kiteAngle > 55) return key('down') + ' Lower the kite'
    if (!s.unhooked && !assist && s.kiteAngle < 74 && s.charge > .27) return key('up') + ' Send to twelve'
    if (s.charge > .92 && s.load < .64 && !s.stalling && s.sheet >= .35) {
      return key(s.tack > 0 ? 'right' : 'left') + ' Cut upwind'
    }
    return ''
  }
  if (s.phase === 'air') {
    if (s.barLost) return 'Bar lost · Let the leash catch it'
    if (blindLanding(s)) return 'Land blind · Regrip as the board settles'
    if (goal && s.unhooked === (goal.group === 'Freestyle')) return coach(s, goal, device)
    if (s.boardOff && s.vy < 0 && s.y < 8) return `Release ${key('boardOff')} to put the board on`
    if (device === 'touch' && !s.unhooked && s.airTime < .66 && !s.loops && !s.loopProgress) return key('loop') + ' Tap now for a megaloop'
    if (s.unhooked) {
      if (s.passMissed && !s.passWindow) return s.kiteAngle > 58 ? 'Next pop · keep the kite low' : 'Bring your feet under you'
      if (s.passProgress) return s.passProgress < .60 ? 'Bar close to the hip' : 'Catch with the other hand'
      if (s.passQueued) return s.tension > .64 ? 'Waiting for slack' : 'Pulling to the hip'
      if (s.vy < -2 || s.passes) return assist ? 'Point the board downwind' : downwind + ' Ride out downwind'
      if (passReady(s)) return key('pass') + ' Pass now'
      if (s.kiteAngle > 58) return 'High kite · lines tight'
      return key('pull') + ' Pull to hip'
    }
    if (s.y < 9 && s.vy < 0 && !assist && s.kiteAngle > 73 && !s.loopProgress) return key('down') + ' Redirect the kite'
    if (s.y < 5 && s.vy < 0) return assist ? 'Level out for landing' : downwind + ' Ride downwind'
    if (s.loopProgress) return s.loopProgress < 0.55 ? 'Power stroke' : 'Kite climbing · prepare for the catch'
    if (s.vy < 0 && !s.helis && s.y > 7) return key('loop') + ' Heliloop to soften the landing'
    if (s.loops) return `${key('grab')} Grab${join}${key('boardOff')} Board off${join}${key('back')} Roll`
    return `${key('loop')} Loop${join}${key('back')}${key('front')} Roll${join}${key('grab')} Grab`
  }
  if (session.mode === 'style' && !s.unhooked) return key('unhook') + ' Unhook to score'
  if (session.mode === 'big' && s.unhooked) return key('unhook') + ' Hook in to score'
  if (goal && s.unhooked !== (goal.group === 'Freestyle')) return device === 'touch'
    ? (s.unhooked ? 'Tap Hook' : 'Tap Unhook') : key('unhook') + (s.unhooked ? ' Hook in' : ' Unhook')
  if (s.unhooked && s.armLoad > .40) {
    return downwind + ' Bear off or ' + (device === 'touch' ? 'tap Hook' : key('unhook') + ' hook in')
  }
  if (s.unhooked) return s.kiteAngle > 55 ? key('down') + ' Keep the kite low' : `Short edge ${key('edge')} · Release for a raley`
  if (!assist) return `Hold ${key('edge')} and raise the kite ${key('kite')} before release`
  if (device === 'touch' && !session.landed && session.elapsed < 22) return `Hold ${key('edge')} · Release at full power`
  if (!session.landed && session.elapsed < 22) return `Hold ${key('edge')} to load the edge, release to jump`
  if (device === 'touch') return 'Hold Edge, then release at full power'
  return `${key('steer')} Carve${join}${key('edge')} Jump${join}${key('unhook')} Unhook${join}${key('tack')} Turn`
}

function continueLesson(stage?: FirstStep) {
  const next = stage ? firstRide[stage.index + 1]?.lesson.name || 'Free ride' : 'Next trick'
  return `<button data-do="practice-next" class="new-move" title="Next (Y)">${next} ${icon('right')}</button>`
}

export class Instruments {
  private readonly deck = new TouchDeck()
  private readonly line = el('line-tension')
  private readonly lineFill = this.line.querySelector('b')!
  private readonly grip = this.line.querySelector('i')!
  private dial = el<HTMLCanvasElement>('dial').getContext('2d')!
  private size = ''
  private stampUntil = 0
  private messageUntil = 0
  private message = ''
  private lastTrick = ''
  private learned = false
  private stage?: FirstStep
  private school?: BarSchool

  start(session: Session, size: number, practice?: Trick, stage?: FirstStep, school?: BarSchool) {
    this.school = school
    this.stage = stage
    this.stampUntil = 0
    this.lastTrick = ''
    this.learned = false
    visible('replay-last', false)
    visible('result-stamp', false)
    visible('trick', false)
    visible('training', Boolean(practice || school))
    visible('timer', session.mode !== 'free')
    visible('heat-marks', ['big', 'style'].includes(session.mode))
    label('mode-name', school ? school.title : stage ? `First ride · ${stage.index+1}/${firstRide.length}` : practice ? 'Practice' : modes[session.mode].name)
    this.size = size + ' m²'
    label('size-no',this.size)
    this.message = session.mode === 'free' ? '' : modes[session.mode].description
    this.messageUntil = 4.5
  }

  announcement(message: string, until: number) {
    this.message = message
    this.messageUntil = until
  }

  landing(event: Landing, note: string, session: Session, practice?: Trick, attempt?: Attempt) {
    visible('replay-last', true)
    const stamp = el('result-stamp')
    const failed = event.type === 'crash'
    stamp.hidden = false
    stamp.classList.toggle('crash', failed)
    const matched = practice && !failed && practice.match(event)
    if (matched) this.learned = true
    const completed = matched && this.stage?.index === firstRide.length - 1
    const quality = attempt?.done ? 'Step complete' : attempt && !failed ? 'Try again' :
      completed ? 'First ride complete' : matched ? 'Trick landed' : failed ? 'Wipeout' : event.quality + ' landing'
    const stats = `${event.peak.toFixed(1)} m · ${event.airTime.toFixed(2)} s`
    const points = !failed && session.eligible(event) && session.mode !== 'cross'
      ? (session.mode === 'free' ? '+' : '') + number.format(event.points) + '  ·  ' : ''
    stamp.innerHTML = `
      <small>${quality}</small><div class="stamp-name">${event.name}</div>
      <div class="stamp-score">${points}${stats}</div>
      ${note ? '<div class="stamp-note"></div>' : ''}
      ${matched ? continueLesson(this.stage) : ''}`
    if (note) stamp.querySelector('.stamp-note')!.textContent = note
    this.stampUntil = session.elapsed + (attempt ? 2.7 : practice ? 4.5 : failed ? 2.6 : 3)
  }

  update(s: RideState, session: Session, settings: Settings, device: Device, replay: boolean,
    race: Course, ghost: PaceGhost, practice?: Trick) {
    const cross = session.mode === 'cross'
    const touch = device === 'touch'
    const boost = this.school?.index === 0
    const lesson = this.school?.guide(s,device,settings.assist)
    const flying = s.phase === 'air'
    const charging = s.charge > 0
    const stamp = !flying && !charging && session.elapsed < this.stampUntil
    el('game').classList.toggle('touch', touch)
    el('game').classList.toggle('waterline', settings.camera === 'Waterline')
    visible('touch', touch)
    if (touch) {
      const guide = settings.hints && (!!practice || session.mode === 'free' && !session.landed && session.elapsed < 24)
      this.deck.update(s, guide, practice, lesson ? lesson.focus || '' : undefined, boost, cross)
    }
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
    label('size-no',this.size + (s.trim > .5 ? ' PWR' : s.trim < -.5 ? ' DEP' : ''))
    scale('speed-ticks', s.speed / 21)
    this.dial.canvas.hidden = touch && flying
    if (!this.dial.canvas.hidden) drawWindow(this.dial, s)
    label('hook', hookName(s))
    el('hook').classList.toggle('free', s.hookBlend >= .5)
    this.line.classList.toggle('arms', s.hookBlend >= .5)
    this.line.classList.toggle('light', passReady(s))
    this.lineFill.style.transform = `scaleX(${s.tension})`
    this.grip.style.left = (s.hookBlend >= .5 ? 1 - s.barReach : s.sheet) * 100 + '%'
    visible('air-stats', flying)
    visible('edge-charge', charging)
    visible('result-stamp', stamp)
    visible('trick', flying && !cross)
    visible('training', Boolean(practice || this.school) && !flying && !stamp)
    if (this.school) {
      label('mode-name',this.school.title)
      html('training',`<b>${this.school.name ?? 'Completed'}</b>`)
    } else if (practice && !flying) {
      html('training', `<b>${this.learned ? '✓ ' : ''}${practice.name}</b><span>${sequence(practice, device)}</span>${this.learned && !charging ? continueLesson(this.stage) : ''}`)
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
    if (this.stage && touch && s.phase === 'ride' && !s.hookBlocked && !charging && practice && !this.learned &&
      s.unhooked === (practice.group === 'Freestyle') && settings.hints && settings.assist) {
      message = this.stage.cue
    }
    if (cross && settings.hints) {
      message = message.replace('Hold edge', 'Hold ' + caps('edge', device))
        .replace('Turn around', caps('tack', device) + ' Turn around')
      if (session.elapsed < 3.3 && !charging && s.phase === 'ride') {
        message = caps('steer', device) + ' Carve · ' + message
      }
    }
    html('tip', lesson ? lesson.text : message)
    if (charging) {
      const ready = releaseReady(s,boost,cross)
      const ramp = !cross && s.kicker >= 0.25 && ready
      el('edge-charge').classList.toggle('ready', ready)
      el('edge-charge').classList.toggle('kicker', ramp)
      el('edge-charge').classList.toggle('lost-power', s.stalling)
      label('edge-label', edgeLabel(s,cross,boost))
      scale('edge-level', s.load)
    }
    if (flying) {
      label('altitude', s.y.toFixed(1))
      label('air-time', s.airTime.toFixed(2) + ' s')
      const title = s.passProgress && !s.passes && !s.passMissed ? 'Handle pass' : s.trick || (s.unhooked ? 'Unhooked Pop' : 'Straight Air')
      if (title !== this.lastTrick) {
        label('trick-name', title)
        this.lastTrick = title
      }
      label('air-label', flightLabel(s))
      scale('air-pull', level(s))
      el('trick').classList.toggle('arms', s.unhooked)
      el('trick').classList.toggle('light', passReady(s) && !s.passes)
    } else this.lastTrick = ''
  }
}
