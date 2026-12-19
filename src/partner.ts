import { icon } from './icons'
import { panel } from './menu'
import darkLogo from './brand/double-echo-horizontal-dark.svg?inline'
import lightLogo from './brand/double-echo-horizontal-light.svg?inline'
import mark from './brand/double-echo-mark-dark.svg?inline'
import tropical from './brand/instituto-tropical.png?inline'
import yuckite from './brand/yuckite.png?inline'

// Keep the campaign constant. Never include a rider, invitation or score in a referral.
export const gameAddress = 'https://coralwaycapital.com/kitefall/'
const campaign = '?utm_source=kitefall&utm_medium=sponsorship&utm_campaign=world_tour'

export function partnerLine(credit = 'Presented by') {
  return `<button class="partner-line" data-do="sponsor" aria-label="${credit} Coral Way Capital">
    <img src="${mark}" width="24" height="24" alt=""/>
    <span>${credit} <strong>Coral Way Capital</strong></span>${icon('share')}</button>`
}

export function localSponsors() {
  return `<button data-do="sponsor" class="playon-credit">
    <small>Progreso · Yucatán</small>
    <b>Instituto Tropical</b><i></i><b>Yuckite</b> ${icon('share')}</button>`
}

export function partnerPanel() {
  const es = navigator.language.startsWith('es')
  const base = 'https://coralwaycapital.com/' + (es ? '' : 'en/')
  const caseURL = 'https://coralwaycapital.com/' + (es ? 'casos/desarrolladoras-inmobiliarias/' : 'cases/commercial-follow-up/en/')
  const link = 'target="_blank" rel="noopener noreferrer"'
  panel('Our partners', `<div class="partner-intro">
    <picture>
      <source media="(prefers-color-scheme: light)" srcset="${lightLogo}"/>
      <img src="${darkLogo}" alt="Coral Way Capital"/>
    </picture>
    <div class="partner-kicker">${es ? 'Patrocinador de Kitefall' : 'Kitefall presenting partner'}</div>
    <h3>${es ? 'Menos trabajo manual para tu equipo.' : 'Give your team time back.'}</h3>
    <p>${es ? 'Coral Way Capital desarrolla sistemas de IA para dar seguimiento a consultas y revisar documentos. Tu equipo conserva el control de las decisiones.' :
      'Coral Way Capital builds AI systems for sales follow-up and document review. Your team stays in charge of the decisions.'}</p>
    <a href="${base}${campaign}&utm_content=meeting#assessment" ${link} class="partner-cta">${es ? 'Habla con el equipo' : 'Talk to the team'}${icon('share')}</a>
    <a class="partner-note" href="${caseURL}${campaign}&utm_content=case" ${link}>${es ? 'Ver un ejemplo de seguimiento comercial' : 'See how sales follow-up works'}${icon('right')}</a>
    </div>
    <div class="home-shores">
      <div class="partner-kicker">${es ? 'Patrocinadores locales' : 'Local sponsors'} · Progreso, Yucatán</div>
      <a ${link} href="https://www.yuckite.com/${es ? '' : 'en/'}precios#:~:text=Instituto%20Tropical">
        <span class="beach-logo"><img src="${tropical}" alt=""/></span><span>Instituto Tropical<small>Kite Beach Club · El Playón</small></span>${icon('share')}</a>
      <a ${link} href="https://www.yuckite.com/${es ? '' : 'en'}">
        <span class="beach-logo"><img src="${yuckite}" alt=""/></span><span>Yuckite<small>${es ? 'Clases de kitesurf y wingfoil' : 'Kitesurf & wingfoil school'}</small></span>${icon('share')}</a>
    </div>`)
}
