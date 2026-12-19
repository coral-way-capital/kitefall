import { download } from './capture'
import { icon } from './icons'
import { el, panel, toast } from './menu'
import { mergeProgress, progressFile, readProgress, type Progress } from './progress'
import type { Book } from './school/book'
import type { Records } from './session'
import type { Passport } from './tour/circuit'

/** Keep the selected save local to this visit. Closing the dialog discards
 * the preview, even if a file is still being read. */
export function transferPanel(records: Records, passport: Passport, book: Book, done: () => void) {
  panel('Transfer progress', `<div class="transfer">
    <p>Save your records, learned tricks, favorites and World Tour medals. Open the file in Kitefall on another device or at a different address.</p>
    <div class="panel-bottom">
      <button class="primary" id="progress-save">${icon('download')} Save file</button>
      <button class="secondary" id="progress-open">${icon('upload')} Open file</button>
    </div>
    <input id="progress-file" type="file" accept=".json,application/json" hidden/>
    <div id="progress-review" hidden>
      <div class="stats" aria-live="polite">
        <div><b id="progress-tricks"></b><span>Tricks</span></div>
        <div><b id="progress-stars"></b><span>Favorites</span></div>
        <div><b id="progress-tour"></b><span>Tour stops</span></div>
      </div>
      <p>Merging keeps your best scores, fastest race times and strongest medals. Totals keep the higher count.</p>
      <button class="primary" id="progress-merge">${icon('check')} Merge into my records</button>
    </div>
    <div id="progress-message" role="status" hidden></div>
    <small>Files stay on your device. Online profiles, leaderboards and race ghosts stay separate.</small>
  </div>`)
  const chooser = el<HTMLInputElement>('progress-file')
  const review = el('progress-review')
  const message = el('progress-message')
  const open = el<HTMLButtonElement>('progress-open')
  const apply = el<HTMLButtonElement>('progress-merge')
  let pending: Progress | undefined
  el('progress-save').onclick = () => {
    try {
      download(progressFile(records,passport,book),'progress')
    } catch {
      message.textContent = 'This save could not be exported. Your records are unchanged.'
      message.hidden = false
    }
  }
  open.onclick = () => chooser.click()
  chooser.onchange = async () => {
    const file = chooser.files?.[0]
    if (!file) return
    chooser.value = ''
    pending = undefined
    review.hidden = message.hidden = true
    open.disabled = true
    try {
      const save = await readProgress(file)
      if (!chooser.isConnected) return
      pending = save
      el('progress-tricks').textContent = String(save.records.learned.length)
      el('progress-stars').textContent = String(save.stars.length)
      el('progress-tour').textContent = String(Object.keys(save.medals).length)
      review.hidden = false
      apply.scrollIntoView({ block:'nearest' })
    } catch {
      message.textContent = 'Choose a valid Kitefall progress file. Your records are unchanged.'
      message.hidden = false
    } finally {
      open.disabled = false
    }
  }
  apply.onclick = () => {
    if (!pending) return
    const stored = mergeProgress(pending, records, passport, book)
    pending = undefined
    done()
    toast(stored ? 'Progress merged' : 'Merged for this session. Save a file before closing this tab.', stored ? 2500 : 6000)
  }
}
