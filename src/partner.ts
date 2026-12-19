import { icon } from './icons'
import { panel } from './menu'
import echo from './brand/double-echo-mark-dark.svg?inline'
import tropical from './brand/instituto-tropical.png?inline'
import yuckite from './brand/yuckite.png?inline'

// Only the static campaign identifies the source of a visit. Keep the
// player's name, room, and scores out of sponsor links.
const campaign = '?utm_source=kitefall&utm_medium=sponsorship&utm_campaign=world_tour'

export function kitLink() {
  return `<button class="kit-credit" data-do="sponsor">${icon('kit')}${navigator.language.startsWith('es') ? 'Patrocinadores' : 'Kit partners'}</button>`
}

/** Optional credits, reached through the equipment studio or the podium. */
export function partnerPanel() {
  const es = navigator.language.startsWith('es')
  const base = 'https://coralwaycapital.com/' + (es ? '' : 'en/')
  const caseURL = 'https://coralwaycapital.com/' + (es ? 'casos/desarrolladoras-inmobiliarias/' : 'cases/commercial-follow-up/en/')
  const link = 'target="_blank" rel="noopener noreferrer"'
  panel(es ? 'Detrás del equipo' : 'Behind the kit', `<div class="team-credits">
    <section>
      <div class="team-art team-jersey"><img src="${echo}" alt=""/></div>
      <div class="team-info">
        <small>${es ? 'Camiseta' : 'Race jersey'}</small>
        <h3>Coral Way Capital</h3>
        <p>${es ? 'Automatización de ventas y revisión de documentos con IA.' : 'AI tools for sales follow-up and document review.'}</p>
        <div class="team-contact">
          <a class="partner-cta" href="${base}${campaign}&utm_content=meeting#assessment" ${link}>${es ? 'Contacto' : 'Talk to the team'} ${icon('share')}</a>
          <a href="${caseURL}${campaign}&utm_content=case" ${link}>${es ? 'Ver proyecto' : 'Case study'} ${icon('share')}</a>
        </div>
      </div>
    </section>
    <a ${link} href="https://www.yuckite.com/${es ? '' : 'en/'}precios#:~:text=Instituto%20Tropical">
      <div class="team-art team-board"><img src="${tropical}" alt=""/></div>
      <div class="team-info">
        <small>${es ? 'Tabla' : 'Board'} · Progreso</small>
        <h3>Instituto Tropical</h3>
        <p>Kite Beach Club · El Playón</p>
      </div>
      ${icon('share')}
    </a>
    <a ${link} href="https://www.yuckite.com/${es ? '' : 'en'}">
      <div class="team-art team-kite"><img src="${yuckite}" alt=""/></div>
      <div class="team-info">
        <small>${es ? 'Cometa' : 'Kite'} · Progreso</small>
        <h3>Yuckite</h3>
        <p>${es ? 'Escuela de kitesurf y wingfoil' : 'Kitesurf & wingfoil school'}</p>
      </div>
      ${icon('share')}
    </a>
  </div>`)
}
