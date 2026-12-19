import { tricks } from '../catalog'

/** A short route through the existing lessons. Each landing still has to
 * qualify under the normal trick rules. Only the solo flight clock slows. */
export const firstRide = [
  { id:'boost', speed:1, cue:'Hold Edge until it turns white. Let go to jump.' },
  { id:'mega', speed:.5, cue:'Release Edge, then tap Loop as you rise.' },
  { id:'combo', speed:.5, cue:'After takeoff, tap Loop then Back.' },
  { id:'kgb', speed:.25, cue:'Pop low. Tap Back, then Pass as the lines go slack.' },
].map((stage, index) => ({ ...stage, index, lesson:tricks.find(t=>t.id===stage.id)! }))

export type FirstStep = typeof firstRide[number]

export function lessonLink(search: string) {
  const params = new URLSearchParams(search)
  if (params.has('room') || params.has('play')) return
  const id = params.get('trick')
  return id ? tricks.find(t=>t.id === id) : undefined
}
