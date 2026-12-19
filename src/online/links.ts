export const gameHost = 'kitefall.coralwaycapital.com'
export const gameAddress = 'https://' + gameHost + '/'

/** Both public routes use one judge. A link from an older tab should
 * still work, while new invites advertise the dedicated game hostname.
 * Keep a self-hosted copy or a development server on its own origin. */
export function inviteBase(path: URL | null) {
  if (!path) return gameAddress
  if (path.pathname === '/kitefall/' && (path.origin === 'https://coralwaycapital.com' ||
    path.origin === 'https://www.coralwaycapital.com')) return gameAddress
  return path.href
}
