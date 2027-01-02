import type { Mode } from './autosave'
import { create } from './engine'
import { standardPack, setup } from './pack'
import { Match } from './replay'
import type { Transcript } from './replay'
import type { Action, Seat } from './types'
import { skirmishPack, turnNames, victoryOptions, type TurnMode } from './victory'
import { isOpponent, type Difficulty } from './opponents'

/** Local playtest records. This module never reads or writes the match autosave. */
export const JOURNAL_KEY = 'command.playtest.journal/1'
export const SESSION_KEY = 'command.playtest.session/1'
export const JOURNAL_FORMAT = 'command.playtest.journal/1'
export const EXPORT_FORMAT = 'command.playtest.export/1'
export const SESSION_FORMAT = 'command.playtest.session/1'
export const SCENARIO = 'relay-station-07'
export const PLAYTEST_MODES = ['classic', 'reinforce', 'full'] as const
export const INTRO_SEED = 819
export const handoffLine: Record<TurnMode, string> = {
  classic: 'Alternating hands over after a card or one unit.',
  reinforce: 'Reinforce & Order allows up to one ready unit after deployment.',
  full: 'Full Command keeps control until End turn, with reactions still possible.',
}
const MAX_ATTEMPTS = 300
const MAX_NOTE = 160

export type Outcome = 'win' | 'loss' | 'draw' | 'exercise' | 'interrupted'
export type Answer = '' | 'yes' | 'sometimes' | 'no' | 'na'
export type Guide = 'new' | 'skipped' | 'completed'
export type PlayKind = 'exercise' | 'match'
export type StorageProblem = 'unavailable' | 'full' | 'unreadable'
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export type Attempt = {
  id: string
  seriesId: string
  sequence: number
  kind: PlayKind
  mode: TurnMode
  scenario: typeof SCENARIO
  build: string
  map: string
  goal: number
  rounds: number
  human: Seat
  openingSeat: Seat
  wentFirst: boolean
  opponent: Difficulty
  outcome: Outcome
  fun: number | null
  understand: Answer
  intended: Answer
  respond: Answer
  again: Answer
  note: string
  scored: boolean
  at: string
}
/** Seed stays on the device so a comparison can be repeated. Export strips it. */
export type StoredAttempt = Attempt & { seed: number }
export type Series = {
  id: string
  seed: number
  first: Seat
  human: Seat
  opponent: Difficulty
  order: TurnMode[]
  remaining: TurnMode[]
  goal: number
  rounds: number
}
export type Journal = {
  format: typeof JOURNAL_FORMAT
  guide: Guide
  nextStart: number
  series: Series | null
  drillId: string | null
  drillModes: TurnMode[]
  attempts: StoredAttempt[]
}
export type PlaySession = {
  format: typeof SESSION_FORMAT
  kind: PlayKind
  mode: TurnMode
  seriesId: string
  human: Seat
  opponent: Difficulty
  attemptId: string | null
  hold: boolean
  reason: string
  tape: Transcript
}
export type ScoreInput = {
  fun: number
  understand?: Answer
  intended?: Answer
  respond?: Answer
  again?: Answer
  note?: string
}
export type Filters = { mode: TurnMode | 'all'; outcome: Outcome | 'unscored' | 'all'; role: 'opened' | 'responded' | 'all' }

const answers = new Set<Answer>(['', 'yes', 'sometimes', 'no', 'na'])
const outcomes = new Set<Outcome>(['win', 'loss', 'draw', 'exercise', 'interrupted'])
const empty = (): Journal => ({
  format: JOURNAL_FORMAT, guide: 'new', nextStart: 0, series: null, drillId: null, drillModes: [], attempts: [],
})

export function playtestPack(mode: TurnMode) {
  if (!PLAYTEST_MODES.includes(mode)) throw Error('Unknown turn mode.')
  const content = skirmishPack(standardPack, victoryOptions(standardPack), mode, false)
  if (content.rules.balance || content.rules.facing || content.rules.elimination) {
    throw Error('Playtest keeps standard combat, armor and victory rules.')
  }
  return content
}

export function relayCell(file: string, rank: number) {
  const width = standardPack.map.width
  const column = file.charCodeAt(0) - 65
  if (file.length !== 1 || column < 0 || column >= width || rank < 1 || rank > standardPack.map.height) {
    throw Error('Unknown deployment tile.')
  }
  return column + (rank - 1) * width
}

function issue(game: Match, ready: (action: Action) => boolean) {
  const view = game.view()
  const action = view.legal.find(ready)
  if (!action) throw Error('Playtest setup could not find a legal order.')
  game.play({ seat: view.decision, revision: view.revision, action: action.id })
}

/** Legal path to the shared round-three deployment. Piece ids may differ by mode. */
export function introductoryMatch(mode: TurnMode) {
  const game = new Match(playtestPack(mode), setup(INTRO_SEED, ['response', 'security'], 'A'))
  const deploy = (card: string, file: string, rank: number) =>
    issue(game, action => action.kind === 'deploy' && action.card === card && action.cell === relayCell(file, rank))
  const pass = () => issue(game, action => action.kind === 'pass')
  if (mode === 'full') {
    deploy('R01', 'C', 1)
    deploy('R02', 'E', 1)
    pass()
    deploy('S01', 'C', 7)
    deploy('S02', 'E', 7)
    pass()
  } else {
    deploy('R01', 'C', 1)
    deploy('S01', 'C', 7)
    deploy('R02', 'E', 1)
    deploy('S02', 'E', 7)
    pass()
    pass()
  }
  let guard = 0
  while (game.view().round < 3) {
    pass()
    if (++guard > 6) throw Error('Playtest setup did not reach round three.')
  }
  return game
}

export function visiblePosition(mode: TurnMode) {
  const game = introductoryMatch(mode)
  const view = game.view('A')
  return {
    round: view.round,
    decision: view.decision,
    first: view.first,
    cp: view.players.A.cp,
    hand: view.hand.slice(),
    pieces: view.pieces.map(piece => ({
      owner: piece.owner, card: piece.card, cell: piece.cell, ready: piece.ready,
    })).sort((a, b) => a.owner.localeCompare(b.owner) || a.card.localeCompare(b.card) || a.cell - b.cell),
  }
}

export function dealFingerprint(mode: TurnMode, seed: number, first: Seat) {
  const content = playtestPack(mode)
  const state = create(content, setup(seed, ['response', 'security'], first))
  return {
    turns: content.rules.turns ?? 'classic' as TurnMode,
    balance: !!content.rules.balance,
    facing: !!content.rules.facing,
    elimination: !!content.rules.elimination,
    goal: content.rules.goal,
    rounds: content.rules.rounds,
    map: content.map.id,
    first: state.first,
    cp: [state.players.A.cp, state.players.B.cp],
    hands: [state.players.A.hand.slice(), state.players.B.hand.slice()],
    piles: [state.players.A.pile.slice(), state.players.B.pile.slice()],
    pieces: state.pieces.length,
    decks: ['response', 'security'],
  }
}

export type Beat = { decision: string; followUp?: true; pending?: unknown }
/** True when the human's order has handed the quick exercise to the opponent. */
export function handedOff(mode: TurnMode, before: Beat, after: Beat) {
  if (mode !== 'classic' && mode !== 'reinforce' && mode !== 'full') return false
  if (after.pending || before.pending || before.decision !== 'A') return false
  // Activating the follow-up unit clears followUp before Finish. Any order that
  // actually gives the opponent the decision ends the exercise.
  return after.decision !== 'A'
}

export function seriesOrder(start: TurnMode): TurnMode[] {
  return [start, ...PLAYTEST_MODES.filter(mode => mode !== start)]
}

export function filterAttempts(attempts: readonly StoredAttempt[], filters: Filters) {
  return attempts.filter(attempt => {
    if (filters.mode !== 'all' && attempt.mode !== filters.mode) return false
    if (filters.outcome === 'unscored') {
      if (attempt.fun !== null) return false
    } else if (filters.outcome !== 'all' && attempt.outcome !== filters.outcome) return false
    if (filters.role === 'opened' && !attempt.wentFirst) return false
    if (filters.role === 'responded' && attempt.wentFirst) return false
    return true
  })
}

const seatOk = (seat: unknown): seat is Seat => seat === 'A' || seat === 'B'
const modeOk = (mode: unknown): mode is TurnMode => mode === 'classic' || mode === 'reinforce' || mode === 'full'
const answerOk = (value: unknown): value is Answer => typeof value === 'string' && answers.has(value as Answer)

function validAttempt(value: unknown): value is StoredAttempt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as StoredAttempt
  return typeof item.id === 'string' && item.id.length > 0 && item.id.length < 80 &&
    typeof item.seriesId === 'string' && modeOk(item.mode) &&
    (item.kind === 'exercise' || item.kind === 'match') &&
    item.scenario === SCENARIO && typeof item.build === 'string' && typeof item.map === 'string' &&
    Number.isSafeInteger(item.goal) && Number.isSafeInteger(item.rounds) &&
    Number.isSafeInteger(item.sequence) && item.sequence > 0 &&
    seatOk(item.human) && seatOk(item.openingSeat) && typeof item.wentFirst === 'boolean' &&
    isOpponent(item.opponent) && outcomes.has(item.outcome) &&
    (item.fun === null || item.fun >= 1 && item.fun <= 5) &&
    answerOk(item.understand) && answerOk(item.intended) && answerOk(item.respond) && answerOk(item.again) &&
    typeof item.note === 'string' && item.note.length <= MAX_NOTE && typeof item.scored === 'boolean' &&
    typeof item.at === 'string' && Number.isSafeInteger(item.seed) && item.seed >= 0 && item.seed <= 0xffffffff &&
    item.scored === (item.fun !== null)
}

function validSeries(value: unknown): value is Series {
  if (value === null) return false
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const series = value as Series
  return typeof series.id === 'string' && Number.isSafeInteger(series.seed) && seatOk(series.first) &&
    seatOk(series.human) && isOpponent(series.opponent) && Array.isArray(series.order) &&
    series.order.every(modeOk) && Array.isArray(series.remaining) && series.remaining.every(modeOk) &&
    Number.isSafeInteger(series.goal) && Number.isSafeInteger(series.rounds)
}

export function parseJournal(raw: string): Journal | undefined {
  try {
    const data = JSON.parse(raw) as Journal
    if (!data || data.format !== JOURNAL_FORMAT || (data.guide !== 'new' && data.guide !== 'skipped' && data.guide !== 'completed') ||
        !Number.isSafeInteger(data.nextStart) || data.nextStart < 0 || data.nextStart > 2 ||
        (data.series !== null && !validSeries(data.series)) ||
        (data.drillId !== null && typeof data.drillId !== 'string') ||
        !Array.isArray(data.drillModes) || data.drillModes.some(mode => !modeOk(mode)) ||
        !Array.isArray(data.attempts) || data.attempts.length > MAX_ATTEMPTS || data.attempts.some(item => !validAttempt(item))) {
      return
    }
    return data
  } catch { return }
}

export type ExportFile = {
  format: typeof EXPORT_FORMAT
  notes: 'included' | 'omitted'
  comparisons: {
    id: string
    kind: PlayKind
    modeOrder: TurnMode[]
    human: Seat
    openingSeat: Seat
    opponent: Difficulty
    scenario: typeof SCENARIO
    settings: { map: string; armor: 'standard'; combat: 'standard'; victory: 'vp'; goal: number; rounds: number; balance: false }
  }[]
  results: (Omit<Attempt, 'note'> & { note?: string })[]
}

export function exportJournal(attempts: readonly StoredAttempt[], notes: 'included' | 'omitted'): ExportFile {
  const groups = new Map<string, StoredAttempt[]>()
  for (const attempt of attempts) {
    const list = groups.get(attempt.seriesId) ?? []
    list.push(attempt)
    groups.set(attempt.seriesId, list)
  }
  return {
    format: EXPORT_FORMAT,
    notes,
    comparisons: [...groups].map(([id, list]) => ({
      id,
      kind: list[0].kind,
      modeOrder: list.map(item => item.mode),
      human: list[0].human,
      openingSeat: list[0].openingSeat,
      opponent: list[0].opponent,
      scenario: SCENARIO,
      settings: {
        map: list[0].map, armor: 'standard', combat: 'standard', victory: 'vp',
        goal: list[0].goal, rounds: list[0].rounds, balance: false,
      },
    })),
    results: attempts.map(({ seed: _seed, note, ...attempt }) => notes === 'included' ? { ...attempt, note } : attempt),
  }
}

export function outcomeLabel(outcome: Outcome) {
  return { win: 'Win', loss: 'Loss', draw: 'Draw', exercise: 'Exercise', interrupted: 'Interrupted' }[outcome]
}

export function listText(attempt: StoredAttempt) {
  const fun = attempt.fun === null ? 'Unscored' : 'Fun ' + attempt.fun
  const role = attempt.wentFirst ? 'Opened' : 'Responded'
  return [
    turnNames[attempt.mode],
    attempt.kind === 'exercise' ? 'Quick exercise' : 'Full match',
    outcomeLabel(attempt.outcome),
    'Seat ' + attempt.human,
    'Opening ' + attempt.openingSeat,
    role,
    fun,
  ].join(' · ')
}

type Draft = {
  kind: PlayKind
  mode: TurnMode
  seriesId: string
  human: Seat
  openingSeat: Seat
  opponent: Difficulty
  outcome: Outcome
  build: string
  map: string
  goal: number
  rounds: number
  seed: number
}

export class PlaytestStore {
  problem: StorageProblem | null = null
  #journal = empty()
  #loaded = false
  constructor(
    private storage: () => Store = () => localStorage,
    private now: () => string = () => new Date().toISOString(),
    private id: () => string = () => crypto.randomUUID(),
    private seed: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0],
  ) {}

  load() {
    if (this.#loaded) return this.#journal
    this.#loaded = true
    let raw: string | null
    try { raw = this.storage().getItem(JOURNAL_KEY) }
    catch { this.problem = 'unavailable'; return this.#journal }
    if (raw === null) return this.#journal
    const parsed = parseJournal(raw)
    if (!parsed) { this.problem = 'unreadable'; return this.#journal }
    this.#journal = parsed
    this.problem = null
    return this.#journal
  }

  #persist() {
    if (this.problem === 'unreadable' || this.problem === 'unavailable') return false
    try {
      const raw = JSON.stringify(this.#journal)
      this.storage().setItem(JOURNAL_KEY, raw)
      this.problem = null
      return true
    } catch (error) {
      this.problem = error instanceof DOMException && (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED')
        ? 'full' : 'unavailable'
      return false
    }
  }

  suggestion() {
    return PLAYTEST_MODES[this.load().nextStart] ?? 'classic'
  }

  setGuide(guide: Guide) {
    this.load()
    this.#journal.guide = guide
    this.#persist()
  }

  beginMatch(mode: TurnMode, human: Seat, first: Seat, opponent: Difficulty) {
    this.load()
    const current = this.#journal.series
    if (current && current.remaining.includes(mode) && current.human === human && current.first === first && current.opponent === opponent) {
      return current
    }
    if (current) throw Error('Finish or start a new series before changing sides or the deal.')
    const pack = playtestPack(mode)
    const series: Series = {
      id: this.id(), seed: this.seed(), first, human, opponent, order: seriesOrder(mode),
      remaining: seriesOrder(mode), goal: pack.rules.goal, rounds: pack.rules.rounds,
    }
    this.#journal.series = series
    this.#persist()
    return series
  }

  newSeries() {
    this.load()
    const current = this.#journal.series
    this.#journal.series = null
    if (current) this.#journal.nextStart = (PLAYTEST_MODES.indexOf(current.order[0]) + 1) % PLAYTEST_MODES.length
    this.#persist()
  }

  drillSeries() {
    this.load()
    const done = PLAYTEST_MODES.every(mode => this.#journal.drillModes.includes(mode))
    if (!this.#journal.drillId || done) {
      this.#journal.drillId = this.id()
      this.#journal.drillModes = []
      this.#persist()
    }
    return this.#journal.drillId
  }

  record(draft: Draft) {
    this.load()
    if (this.#journal.attempts.length >= MAX_ATTEMPTS) {
      this.problem = 'full'
      throw Error('Playtest history is full. Export it, then clear history.')
    }
    const siblings = this.#journal.attempts.filter(item => item.seriesId === draft.seriesId)
    const attempt: StoredAttempt = {
      ...draft,
      id: this.id(),
      sequence: siblings.length + 1,
      scenario: SCENARIO,
      wentFirst: draft.human === draft.openingSeat,
      fun: null, understand: '', intended: '', respond: '', again: '', note: '', scored: false,
      at: this.now(),
    }
    this.#journal.attempts.push(attempt)
    if (draft.kind === 'exercise' && !this.#journal.drillModes.includes(draft.mode)) this.#journal.drillModes.push(draft.mode)
    if (draft.kind === 'match' && draft.outcome !== 'interrupted' && this.#journal.series?.id === draft.seriesId) {
      this.#journal.series.remaining = this.#journal.series.remaining.filter(mode => mode !== draft.mode)
      if (!this.#journal.series.remaining.length) {
        this.#journal.nextStart = (PLAYTEST_MODES.indexOf(this.#journal.series.order[0]) + 1) % PLAYTEST_MODES.length
        this.#journal.series = null
      }
    }
    this.#persist()
    return attempt
  }

  score(id: string, input: ScoreInput) {
    this.load()
    const attempt = this.#journal.attempts.find(item => item.id === id)
    if (!attempt || attempt.scored) return attempt
    if (!Number.isInteger(input.fun) || input.fun < 1 || input.fun > 5) throw Error('Choose a fun rating from 1 to 5.')
    const take = (value: Answer | undefined) => value && answers.has(value) ? value : ''
    attempt.fun = input.fun
    attempt.understand = take(input.understand)
    attempt.intended = take(input.intended)
    attempt.respond = take(input.respond)
    attempt.again = take(input.again)
    attempt.note = (input.note ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE)
    attempt.scored = true
    this.#persist()
    return attempt
  }

  clearHistory() {
    this.load()
    this.#journal.attempts = []
    this.#persist()
  }

  /** Forget a damaged Playtest slot. Does not remove any other browser key. */
  resetSlot() {
    try {
      this.storage().removeItem(JOURNAL_KEY)
      this.storage().removeItem(SESSION_KEY)
    } catch { this.problem = 'unavailable'; return false }
    this.#journal = empty()
    this.problem = null
    this.#loaded = true
    return true
  }

  readSession(): PlaySession | undefined {
    try {
      const raw = this.storage().getItem(SESSION_KEY)
      if (!raw) return
      const data = JSON.parse(raw) as PlaySession
      if (data?.format !== SESSION_FORMAT || !modeOk(data.mode) || (data.kind !== 'exercise' && data.kind !== 'match') ||
          !seatOk(data.human) || !isOpponent(data.opponent) || typeof data.seriesId !== 'string' ||
          data.tape?.format !== 'command.local/1') return
      return data
    } catch { return }
  }

  writeSession(session: PlaySession) {
    try {
      this.storage().setItem(SESSION_KEY, JSON.stringify(session))
      return true
    } catch (error) {
      this.problem = error instanceof DOMException && error.name === 'QuotaExceededError' ? 'full' : 'unavailable'
      return false
    }
  }

  clearSession() {
    try { this.storage().removeItem(SESSION_KEY); return true }
    catch { this.problem = 'unavailable'; return false }
  }
}
