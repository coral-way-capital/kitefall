import { modes, spots } from '../catalog'
import { icon } from '../icons'
import { button, el, panel } from '../menu'
import { partnerLine, localSponsors } from '../partner'
import { rankEntry, scoreText, intro } from '../online/cards'
import { goalText, series, type Circuit, type Passport, type Stop } from './circuit'

const stages = ['Open','Challenger','Masters','Pro']
const words = ['','Gold','Silver','Bronze','Finished']
const digits = (n: number) => String(n+1).padStart(2,'0')

export function tourPanel(pass: Passport, current: Stop) {
  const list = series.map((event,i) => {
    const won = pass.history.get(event.id)
    const medal = won && won.place < 4 ? icon('medal') : won ? icon('check') : icon('next')
    return `<button class="tour-stop" data-do="tour-select" data-stop="${i}" aria-pressed="${event === current}">
      <small>${digits(i)}</small>${icon(modes[event.mode].icon)}<span>${event.name}</span>
      ${won?.bonus ? icon('star') : ''}<b data-place="${won?.place || ''}">${medal}</b></button>`
  }).join('')
  const idx = series.indexOf(current)
  const best = pass.history.get(current.id)
  const venue = spots[current.spot]
  const progress = Math.round(pass.points / (series.length * 12) * 100)
  panel('World Tour', `<div class="tour">
    <div class="tour-progress">
      <span>${icon('map')} ${pass.history.size}/${series.length} stops</span>
      <span>${icon('medal')} ${pass.wins} gold</span>
      <span>${icon('star')} ${pass.seals} goals</span>
      <b>${pass.points} pts</b>
      <div><i style="width:${progress}%"></i></div>
    </div>
    <div class="tour-layout">
      <div class="tour-stops">${list}</div>
      <div class="tour-pick">
        <div class="tour-vista" data-at="${current.spot}">
          <div class="net-eyebrow">Stop ${digits(idx)} · ${stages[current.level - 1]}</div>
          <h3>${current.name}</h3>
          <span>${venue.name} · ${venue.region} · ${venue.wind} kn</span>
        </div>
        <div class="tour-info">
          <strong>${icon(modes[current.mode].icon)}${modes[current.mode].name}</strong>
          <p>${intro[current.mode]}<br/> Beat three computer riders for 10 points.</p>
        </div>
        <div class="tour-goal ${best?.bonus ? 'won' : ''}">${icon('star')} ${goalText(current)} <b>+2</b></div>
        ${best ? `<div class="tour-best">${words[best.place]} · ${scoreText(current.mode,best.score)}</div>` : ''}
        <div class="net-actions">
          ${button('tour-start', best ? 'Ride again' : 'Ride event', 'play','primary')}
          ${current.move ? button('tour-watch', 'Study trick', 'book') : ''}
        </div>
        ${current.spot === 'progreso' ? localSponsors() : partnerLine()}
      </div>
    </div>
    </div>`, true)
  const active = el('panel').querySelector<HTMLElement>('.tour-stop[aria-pressed=true]')!
  const listNode = active.parentElement!
  const top = active.offsetTop - listNode.offsetTop
  if (top > listNode.clientHeight - active.clientHeight) listNode.scrollTop = top - listNode.clientHeight / 2
}

export function tourResults(circuit: Circuit, pass: Passport, earned: number) {
  const { event, choice, players, run, results, bonus } = circuit
  const result = results.find(r => r.id === circuit.me)!
  const duel = !event
  const top = result.place === 1
  const title = !result.place ? 'Did not finish' :
    duel ? top ? 'Challenge won' : 'Challenger' :
    top && pass.wins === series.length ? 'Tour champion' : words[result.place]
  const scores = results.map(r => {
    const rider = players.find(p => p.id === r.id)!
    return rankEntry(r.place, rider.gear, rider.name, r.best, r.peak, r.dnf ? 'DNF' :
      scoreText(choice.mode,r.score), circuit.me === r.id)
  }).join('')
  const next = event && series.indexOf(event) < series.length - 1
  panel(title, `<div class="race-splash" data-at="${choice.spot}">
    <div class="net-eyebrow">${event?.name || 'Replay challenge'} · ${modes[choice.mode].name}</div>
    <h3>${!result.place ? 'DNF' : scoreText(choice.mode,result.score)}</h3>
    <span>${duel ? 'Practice · No leaderboard changes' : `Tour · ${pass.points} pts${earned ? ' (+' + earned + ')' : ''}`}</span>
    </div>
    <div class="rank-table">${scores}</div>
    ${event ? `<div class="tour-goal ${bonus ? 'won' : ''}">${icon(bonus ? 'check':'star')}${goalText(event)} <b>${bonus ? 'Complete' : '+2'}</b></div>` : ''}
    <div class="net-actions">
      ${duel ? button('duel-again','Retry','restart','primary') : next ? button('tour-next','Next event','right','primary') : ''}
      ${duel ? button('duel-back','Rankings','rank') : button('tour-start', 'Retry','restart',next ? 'secondary':'primary')}
    </div>
    <div class="net-results-links">
      ${!duel ? button('tour', 'Tour','map','text-btn') : ''}
      ${run.camera?.last ? button('best-replay','Replay','replay','text-btn') : ''}
      ${result.place ? button('card','Ride card','camera','text-btn') : ''}
      ${button('home','Menu','home','text-btn')}
    </div>
    ${choice.spot === 'progreso' ? localSponsors() : partnerLine()}`, false, false)
}
