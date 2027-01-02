import { opponentNames, type Difficulty } from './opponents'
import {
  exportJournal, filterAttempts, handoffLine, listText, outcomeLabel, PLAYTEST_MODES,
  type Filters, type Guide, type PlayKind, type PlaytestStore, type ScoreInput, type StoredAttempt,
} from './playtest'
import { turnNames, type TurnMode } from './victory'
import { $, dialog, esc } from './ui'
import './playtest.css'

export type HomeActions = {
  exit: () => void
  skip: () => void
  replay: () => void
  exercise: (mode: TurnMode) => void
  match: (mode: TurnMode) => void
  journal: () => void
  newSeries: () => void
  reset: () => void
}
export type ScoreActions = {
  save: (input: ScoreInput) => void
  skip: () => void
  retry: () => void
  next: () => void
  menu: () => void
  exit: () => void
}

const problemText = {
  unavailable: 'Browser storage is unavailable. Playtest can continue in this tab, and Skip still works. Nothing is uploaded.',
  full: 'Browser storage is full. Export Playtest history, then clear it. The waiting match was not changed.',
  unreadable: 'Saved Playtest history could not be read. It was left in place. Reset Playtest data if you want to start again. The waiting match was not changed.',
}

function row(buttons: string) {
  return `<div class="playtest-actions">${buttons}</div>`
}

export function showPlaytestHome(store: PlaytestStore, guide: Guide, handlers: HomeActions) {
  const journal = store.load()
  const suggested = store.suggestion()
  const series = journal.series
  const warning = store.problem ? `<p class="playtest-warning" role="alert">${problemText[store.problem]}</p>` : ''
  const guideBlock = guide === 'new' ? `<section class="playtest-guide">
      <h3>Start with Alternating</h3>
      <p>Alternating is the normal default. Standard combat stays on. Deploy Bulwark beside two ready units and see who acts next before you commit the card. ${esc(handoffLine.classic)} You can skip this introduction.</p>
      ${row('<button type="button" class="primary" id="pt-start">Try Alternating</button><button type="button" id="pt-skip">Skip</button><button type="button" id="pt-exit">Exit</button>')}
    </section>` : ''
  const locked = series ? `<p>Series in progress · You are seat ${series.human} · Opening seat ${series.first} · ${esc(opponentNames[series.opponent])}. Remaining: ${series.remaining.map(mode => turnNames[mode]).join(', ') || 'none'}.</p>` : `
    <div class="playtest-setup">
      <label>You play<select id="pt-human" aria-label="Your seat"><option value="A">Seat A</option><option value="B">Seat B</option></select></label>
      <label>Opens<select id="pt-first" aria-label="Opening seat"><option value="A">Seat A</option><option value="B">Seat B</option></select></label>
      <label>Opponent<select id="pt-opponent" aria-label="Opponent">${Object.entries(opponentNames).map(([id, name]) => `<option value="${id}" ${id === 'standard' ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>
    </div>`
  const cards = PLAYTEST_MODES.map(mode => {
    const next = !series || series.remaining[0] === mode
    const later = !!series && series.remaining.includes(mode) && series.remaining[0] !== mode
    const done = !!series && !series.remaining.includes(mode)
    const status = !series ? (mode === suggested ? 'Suggested start' : 'Quick exercise or full match') : done ? 'Played this series' : later ? 'Later this series' : 'Next full match'
    return `<article>
      <h3>${esc(turnNames[mode])}</h3>
      <p>${esc(handoffLine[mode])}</p>
      <small>${status}</small>
      ${row(`<button type="button" data-mode="${mode}" data-kind="exercise">Quick deployment</button>${next && !done ? `<button type="button" class="primary" data-mode="${mode}" data-kind="match">Full match</button>` : ''}`)}
    </article>`
  }).join('')
  dialog('Playtest', `<section class="playtest">
    <small>Local · Unranked · Your match stays paused</small>
    <p>Compare Alternating, Reinforce & Order and Full Command. A quick deployment is not a duel result. Full matches use one Relay Station 07 deal per series. Balance trial stays off.</p>
    ${warning}${guideBlock}
    ${guide==='new'?'':`<div class="playtest-modes">${cards}</div>${locked}`}
    ${row(`${guide === 'new' ? '' : `<button type="button" id="pt-journal">Journal</button>${series ? '<button type="button" id="pt-new">New series</button>' : ''}<button type="button" id="pt-replay">Replay introduction</button>`}${store.problem === 'unreadable' ? '<button type="button" id="pt-reset">Reset Playtest data</button>' : ''}${guide === 'new' ? '' : '<button type="button" id="pt-exit-2">Exit</button>'}`)}
  </section>`)
  const root = document.querySelector<HTMLElement>('.playtest')!
  root.dataset.human = series?.human ?? 'A'
  root.dataset.first = series?.first ?? 'A'
  root.dataset.opponent = series?.opponent ?? 'standard'
  const remember = () => {
    root.dataset.human = (root.querySelector('#pt-human') as HTMLSelectElement | null)?.value ?? root.dataset.human
    root.dataset.first = (root.querySelector('#pt-first') as HTMLSelectElement | null)?.value ?? root.dataset.first
    root.dataset.opponent = (root.querySelector('#pt-opponent') as HTMLSelectElement | null)?.value ?? root.dataset.opponent
  }
  for (const id of ['#pt-human', '#pt-first', '#pt-opponent']) root.querySelector(id)?.addEventListener('change', remember)
  root.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest('button')
    if (!button || !root.contains(button)) return
    if (button.id === 'pt-start') handlers.exercise('classic')
    else if (button.id === 'pt-skip') handlers.skip()
    else if (button.id === 'pt-exit' || button.id === 'pt-exit-2') handlers.exit()
    else if (button.id === 'pt-journal') handlers.journal()
    else if (button.id === 'pt-new') handlers.newSeries()
    else if (button.id === 'pt-replay') handlers.replay()
    else if (button.id === 'pt-reset') handlers.reset()
    else if (button.dataset.mode === 'classic' || button.dataset.mode === 'reinforce' || button.dataset.mode === 'full') {
      if (button.dataset.kind === 'exercise') handlers.exercise(button.dataset.mode)
      else handlers.match(button.dataset.mode)
    }
  })
}

export function readHomeChoice() {
  const root = document.querySelector<HTMLElement>('.playtest')
  const opponent = root?.dataset.opponent ?? 'standard'
  return {
    human: root?.dataset.human === 'B' ? 'B' as const : 'A' as const,
    first: root?.dataset.first === 'B' ? 'B' as const : 'A' as const,
    opponent: (opponent in opponentNames ? opponent : 'standard') as Difficulty,
  }
}

export function showScorecard(attempt: StoredAttempt, kind: PlayKind, reason: string, nextLabel: string | null, warning: string | null, handlers: ScoreActions) {
  const saved = attempt.scored
  const fun = (n: number) => `<label><input type="radio" name="fun" value="${n}" ${attempt.fun === n ? 'checked' : ''} ${saved ? 'disabled' : ''}> ${n}${n === 1 ? ' · Not fun' : n === 5 ? ' · Very fun' : ''}</label>`
  const question = (name: string, label: string, allowNa: boolean) => `<label>${label}<select name="${name}" ${saved ? 'disabled' : ''}>
      <option value="">Skip</option><option value="yes">Yes</option><option value="sometimes">Sometimes</option><option value="no">No</option>${allowNa ? '<option value="na">Not applicable</option>' : ''}
    </select></label>`
  dialog('Playtest scorecard', `<form class="playtest scorecard" id="pt-score">
    <small>${kind === 'exercise' ? 'Quick exercise' : 'Full match'} · ${esc(turnNames[attempt.mode])} · ${esc(outcomeLabel(attempt.outcome))}</small>
    <p>${esc(reason || 'The result is already saved. Rating it is optional.')}</p>
    ${warning ? `<p class="playtest-warning" role="alert">${esc(warning)}</p>` : ''}
    <p>Missing answers stay blank. They are not treated as zero.</p>
    <fieldset><legend>How fun was that?</legend><div class="fun-scale" role="radiogroup" aria-label="Fun from 1 not fun to 5 very fun">${[1, 2, 3, 4, 5].map(fun).join('')}</div></fieldset>
    ${question('understand', 'Did you understand when your turn would end?', false)}
    ${question('intended', 'Did you accomplish what you intended during your turn?', false)}
    ${question('respond', 'Did you have enough opportunities to respond to your opponent?', kind === 'exercise')}
    ${question('again', 'Would you play this ruleset again?', false)}
    <label>Optional note<input name="note" maxlength="160" value="${esc(attempt.note)}" ${saved ? 'disabled' : ''} autocomplete="off"></label>
    <p role="status">${saved ? 'Saved on this device. Sending it again will not add another response.' : 'Stored on this device only.'}</p>
    <p role="alert"></p>
    ${row(`${saved ? '' : '<button type="submit" class="primary">Save answers</button><button type="button" id="pt-skip-score">Skip</button>'}
      ${kind === 'exercise' ? '<button type="button" id="pt-retry">Retry this deployment</button>' : ''}
      ${nextLabel ? `<button type="button" id="pt-next">${esc(nextLabel)}</button>` : ''}
      <button type="button" id="pt-back">All choices</button><button type="button" id="pt-leave">Exit</button>`)}
  </form>`)
  const form = $('pt-score') as HTMLFormElement
  for (const name of ['understand', 'intended', 'respond', 'again'] as const) {
    const field = form.elements.namedItem(name)
    const value = attempt[name]
    if (field instanceof HTMLSelectElement && value) field.value = value
  }
  form.onsubmit = event => {
    event.preventDefault()
    if (saved) return
    const data = new FormData(form)
    if (!data.get('fun')) {
      form.querySelector('[role=alert]')!.textContent = 'Choose a fun rating to save this response, or skip it.'
      return
    }
    try {
      handlers.save({
        fun: Number(data.get('fun')),
        understand: String(data.get('understand') ?? '') as ScoreInput['understand'],
        intended: String(data.get('intended') ?? '') as ScoreInput['intended'],
        respond: String(data.get('respond') ?? '') as ScoreInput['respond'],
        again: String(data.get('again') ?? '') as ScoreInput['again'],
        note: String(data.get('note') ?? ''),
      })
    } catch (error) {
      form.querySelector('[role=alert]')!.textContent = (error as Error).message
    }
  }
  document.getElementById('pt-skip-score')?.addEventListener('click', handlers.skip)
  document.getElementById('pt-retry')?.addEventListener('click', handlers.retry)
  document.getElementById('pt-next')?.addEventListener('click', handlers.next)
  $('pt-back').onclick = handlers.menu
  $('pt-leave').onclick = handlers.exit
}

function containsSeed(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(containsSeed)
  return Object.entries(value).some(([key, item]) => key === 'seed' || key === 'pile' || key === 'hand' || key === 'tape' || containsSeed(item))
}

function download(attempts: readonly StoredAttempt[], notes: boolean) {
  const payload = exportJournal(attempts, notes ? 'included' : 'omitted')
  if (containsSeed(payload)) throw Error('Export included private match data.')
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'Command-playtest.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export function showJournal(store: PlaytestStore, back: () => void, cleared: () => void) {
  let filters: Filters = { mode: 'all', outcome: 'all', role: 'all' }
  let confirm = false
  let includeNotes = true
  const draw = () => {
    const journal = store.load()
    const rows = filterAttempts(journal.attempts, filters)
    const warning = store.problem ? `<p class="playtest-warning" role="alert">${problemText[store.problem]}</p>` : ''
    const select = (name: keyof Filters, label: string, options: [string, string][]) =>
      `<label>${label}<select data-filter="${name}" aria-label="${label}">${options.map(([value, text]) => `<option value="${value}" ${filters[name] === value ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`
    const body = rows.length ? rows.slice().reverse().map(item => `<li><p>${esc(listText(item))}</p>${item.note ? `<p class="playtest-note">${esc(item.note)}</p>` : ''}</li>`).join('') :
      `<li class="playtest-empty">${journal.attempts.length ? 'No results match these filters.' : 'No Playtest results yet.'}</li>`
    dialog('Playtest journal', `<section class="playtest journal">
      <p>Ratings stay on this device until you export them. Clearing site data also removes this journal. It does not change your match save, shelf, campaign, recordings or Workshop draft.</p>
      ${warning}
      <div class="playtest-filters">
        ${select('mode', 'Turn structure', [['all', 'All structures'], ...PLAYTEST_MODES.map(mode => [mode, turnNames[mode]] as [string, string])])}
        ${select('outcome', 'Outcome', [['all', 'All outcomes'], ['win', 'Wins'], ['loss', 'Losses'], ['draw', 'Draws'], ['exercise', 'Exercises'], ['interrupted', 'Interrupted'], ['unscored', 'Unscored']])}
        ${select('role', 'Opening role', [['all', 'Opened or responded'], ['opened', 'You opened'], ['responded', 'You responded']])}
        <button type="button" id="pt-reset-filters">Reset filters</button>
      </div>
      <ul>${body}</ul>
      <label class="playtest-notes"><input type="checkbox" id="pt-notes" ${includeNotes ? 'checked' : ''}> Include notes in the export</label>
      ${row('<button type="button" id="pt-export-all">Export all</button><button type="button" id="pt-export-filter">Export filtered</button><button type="button" id="pt-journal-back">Back</button>')}
      ${confirm ? `<p role="alert">Delete every Playtest result on this device? This cannot be undone.</p>${row('<button type="button" id="pt-clear-no">Cancel</button><button type="button" id="pt-clear-yes">Delete Playtest history</button>')}` : '<button type="button" id="pt-clear">Clear Playtest history</button>'}
    </section>`)
    const root = document.querySelector('.journal')!
    root.querySelectorAll<HTMLSelectElement>('[data-filter]').forEach(field => {
      field.onchange = () => {
        filters = { ...filters, [field.dataset.filter!]: field.value } as Filters
        draw()
      }
    })
    $('pt-reset-filters').onclick = () => { filters = { mode: 'all', outcome: 'all', role: 'all' }; draw() }
    $('pt-notes').onchange = () => { includeNotes = ($('pt-notes') as HTMLInputElement).checked }
    $('pt-export-all').onclick = () => download(journal.attempts, includeNotes)
    $('pt-export-filter').onclick = () => download(rows, includeNotes)
    $('pt-journal-back').onclick = back
    document.getElementById('pt-clear')?.addEventListener('click', () => { confirm = true; draw() })
    document.getElementById('pt-clear-no')?.addEventListener('click', () => { confirm = false; draw() })
    document.getElementById('pt-clear-yes')?.addEventListener('click', () => { store.clearHistory(); confirm = false; cleared() })
  }
  draw()
}
