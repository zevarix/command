import assert from 'node:assert/strict'
import { test } from 'node:test'
import { choose } from '../src/bot'
import { setup } from '../src/pack'
import { Match } from '../src/replay'
import { saveKey } from '../src/autosave'
import {
  INTRO_SEED, JOURNAL_KEY, PLAYTEST_MODES, PlaytestStore, dealFingerprint, exportJournal,
  filterAttempts, handedOff, introductoryMatch, playtestPack, relayCell, visiblePosition,
  type StoredAttempt,
} from '../src/playtest'
import { turnNames, type TurnMode } from '../src/victory'

class Memory {
  map = new Map<string, string>()
  fail = false
  quota = false
  getItem(key: string) {
    if (this.fail) throw Error('blocked')
    return this.map.has(key) ? this.map.get(key)! : null
  }
  setItem(key: string, value: string) {
    if (this.quota) {
      const error = new DOMException('full', 'QuotaExceededError')
      throw error
    }
    if (this.fail) throw Error('blocked')
    this.map.set(key, value)
  }
  removeItem(key: string) {
    if (this.fail) throw Error('blocked')
    this.map.delete(key)
  }
}

function play(game: Match, ready: (action: { kind: string; card?: string; cell?: number; piece?: string; label?: string }) => boolean) {
  const view = game.view()
  const action = view.legal.find(ready)
  assert.ok(action, 'missing legal order')
  const before = { decision: view.decision, followUp: view.followUp, pending: view.pending }
  game.play({ seat: view.decision, revision: view.revision, action: action.id })
  return before
}

function deployBulwark(game: Match) {
  return play(game, action => action.kind === 'deploy' && action.card === 'R05' && action.cell === relayCell('D', 1))
}

test('the introductory deployment matches across all three turn structures', () => {
  const positions = PLAYTEST_MODES.map(mode => visiblePosition(mode))
  assert.deepEqual(positions[1], positions[0])
  assert.deepEqual(positions[2], positions[0])
  const position = positions[0]
  assert.equal(position.round, 3)
  assert.equal(position.decision, 'A')
  assert.equal(position.first, 'A')
  assert.equal(position.cp, 7)
  assert.ok(position.hand.includes('R05'))
  assert.deepEqual(position.pieces.map(piece => [piece.owner, piece.card, piece.ready]), [
    ['A', 'R01', true], ['A', 'R02', true], ['B', 'S01', true], ['B', 'S02', true],
  ])
  for (const mode of PLAYTEST_MODES) {
    const pack = playtestPack(mode)
    assert.equal(!!pack.rules.balance, false)
    assert.equal(!!pack.rules.facing, false)
    assert.equal(pack.rules.goal, 8)
    assert.equal(pack.rules.rounds, 8)
  }
  assert.equal(turnNames.classic, 'Alternating')
  assert.equal(turnNames.reinforce, 'Reinforce & Order')
  assert.equal(turnNames.full, 'Full Command')
})

test('deployment, skip, early end turn and preview follow each mode', () => {
  const classic = introductoryMatch('classic')
  const length = classic.length
  const previewPiece = classic.view().pieces.find(piece => piece.card === 'R01')!
  const activate = classic.view().legal.find(action => action.kind === 'activate' && action.piece === previewPiece.id)!
  const preview = classic.previewUnit(activate)
  assert.equal(classic.length, length)
  assert.ok(preview.legal.some(action => action.kind === 'guard'))
  deployBulwark(classic)
  assert.equal(classic.decision, 'B')
  assert.equal(classic.view().pieces.find(piece => piece.card === 'R05')!.ready, false)

  const reinforce = introductoryMatch('reinforce')
  deployBulwark(reinforce)
  const follow = reinforce.view()
  assert.equal(follow.decision, 'A')
  assert.equal(follow.followUp, true)
  assert.deepEqual(follow.legal.map(action => action.kind).filter(kind => kind !== 'activate'), ['pass'])
  assert.equal(follow.legal.find(action => action.kind === 'pass')!.label, 'Skip order')
  const readyCards = new Set(follow.pieces.filter(piece => piece.ready && piece.owner === 'A').map(piece => piece.card))
  assert.deepEqual([...readyCards].sort(), ['R01', 'R02'])
  assert.equal(follow.pieces.find(piece => piece.card === 'R05')!.ready, false)
  const skipped = reinforce.fork(reinforce.length)
  play(skipped, action => action.kind === 'pass')
  assert.equal(skipped.decision, 'B')
  assert.equal(skipped.view().passes, 0)
  assert.equal(handedOff('reinforce', { decision: 'A', followUp: true }, { decision: 'B' }), true)
  assert.equal(handedOff('reinforce', { decision: 'A' }, { decision: 'B' }), true)
  assert.equal(handedOff('reinforce', { decision: 'A', followUp: true }, { decision: 'A', followUp: true }), false)
  const actor = follow.pieces.find(piece => piece.card === 'R01')!
  const start = follow.legal.find(action => action.kind === 'activate' && action.piece === actor.id)!
  const ordered = reinforce.previewUnit(start)
  reinforce.playUnit(start, ordered.legal.find(action => action.kind === 'guard')!)
  play(reinforce, action => action.kind === 'finish')
  assert.equal(reinforce.decision, 'B')
  assert.equal(reinforce.view().legal.some(action => action.kind === 'activate' && action.piece !== actor.id && reinforce.view().pieces.find(piece => piece.id === action.piece)?.owner === 'A'), false)

  const full = introductoryMatch('full')
  deployBulwark(full)
  assert.equal(full.decision, 'A')
  assert.equal(full.view().legal.find(action => action.kind === 'pass')!.label, 'End turn')
  const early = full.fork(full.length)
  play(early, action => action.kind === 'pass')
  assert.equal(early.decision, 'B')
  assert.equal(early.view().pieces.filter(piece => piece.owner === 'A' && piece.ready).length, 2)
  const first = full.view().pieces.find(piece => piece.card === 'R02')!
  const second = full.view().pieces.find(piece => piece.card === 'R01')!
  const opening = full.view().legal.find(action => action.kind === 'activate' && action.piece === first.id)!
  const guarded = full.previewUnit(opening)
  full.playUnit(opening, guarded.legal.find(action => action.kind === 'guard')!)
  play(full, action => action.kind === 'finish')
  assert.equal(full.decision, 'A')
  assert.ok(full.view().legal.some(action => action.kind === 'activate' && action.piece === second.id))
  assert.equal(handedOff('full', { decision: 'A' }, { decision: 'A' }), false)
})

test('matched deals keep the opening across modes, seeds and seats', () => {
  for (const seed of [INTRO_SEED, 1, 42]) {
    for (const first of ['A', 'B'] as const) {
      const deals = PLAYTEST_MODES.map(mode => dealFingerprint(mode, seed, first))
      for (const deal of deals) {
        const { turns, ...shared } = deal
        assert.equal(turns, deals[0].turns === turns ? turns : deal.turns)
        const { turns: _turns, ...base } = deals[0]
        assert.deepEqual(shared, base)
        assert.equal(shared.balance, false)
        assert.equal(shared.facing, false)
        assert.equal(shared.pieces, 0)
        assert.equal(shared.first, first)
        assert.deepEqual(shared.decks, ['response', 'security'])
      }
      assert.deepEqual(deals.map(deal => deal.turns), ['classic', 'reinforce', 'full'])
    }
  }
})

test('round initiative is not the opening seat outside Full Command', () => {
  const game = new Match(playtestPack('classic'), setup(INTRO_SEED, ['response', 'security'], 'A'))
  let guard = 0
  while (game.view().round < 2) {
    const view = game.view()
    const action = view.legal.find(item => item.kind === 'pass')
    assert.ok(action)
    game.play({ seat: view.decision, revision: view.revision, action: action.id })
    assert.ok(++guard < 8)
  }
  assert.equal(game.exportPrivate().setup.first, 'A')
  assert.equal(game.view().first, 'B')
  const full = new Match(playtestPack('full'), setup(INTRO_SEED, ['response', 'security'], 'B'))
  assert.equal(full.exportPrivate().setup.first, 'B')
  assert.equal(full.view().first, 'B')
})

test('each turn structure can finish a matched local game', () => {
  for (const mode of PLAYTEST_MODES) {
    const content = playtestPack(mode)
    const game = new Match(content, { seed: 11, first: 'B', seats: [
      { id: 'A', team: 'A', deck: 'response' }, { id: 'B', team: 'B', deck: 'security' },
    ] })
    let steps = 0
    while (!game.result) {
      const view = game.view()
      const action = choose(content, view, 'standard')
      game.play({ seat: view.decision, revision: view.revision, action: action.id })
      assert.ok(++steps < 4000, mode + ' did not finish')
    }
    assert.ok(game.result.winner === null || game.result.winner === 'A' || game.result.winner === 'B')
  }
})

function store() {
  const memory = new Memory()
  memory.map.set(saveKey, '{"format":"command.autosave/1","keep":true}')
  memory.map.set('command.workshop.draft', 'draft')
  let n = 0
  const journal = new PlaytestStore(() => memory, () => '2027-01-02T00:00:00.000Z', () => 'id-' + ++n, () => 819)
  return { memory, journal }
}

function record(journal: PlaytestStore, mode: TurnMode, outcome: StoredAttempt['outcome'], kind: StoredAttempt['kind'] = 'match', human: 'A' | 'B' = 'A', first: 'A' | 'B' = 'A') {
  return journal.record({
    kind, mode, seriesId: 'series-1', human, openingSeat: first, opponent: 'standard', outcome,
    build: 'command.duel', map: 'relay-07', goal: 8, rounds: 8, seed: 819,
  })
}

test('journal keeps results local, filters them and exports without the deal', () => {
  const { memory, journal } = store()
  const exercise = record(journal, 'classic', 'exercise', 'exercise')
  const win = record(journal, 'reinforce', 'win', 'match', 'A', 'B')
  const loss = record(journal, 'full', 'loss')
  const draw = record(journal, 'classic', 'draw', 'match', 'B', 'A')
  const skipped = record(journal, 'reinforce', 'interrupted', 'match', 'B', 'B')
  journal.score(win.id, { fun: 4, understand: 'yes', note: '<b>kept</b>' })
  assert.equal(journal.score(win.id, { fun: 1 })?.fun, 4)
  assert.equal(journal.load().attempts.length, 5)
  assert.equal(exercise.kind, 'exercise')
  assert.equal(win.wentFirst, false)
  assert.equal(draw.wentFirst, false)
  assert.equal(skipped.wentFirst, true)
  assert.equal(skipped.fun, null)
  const wins = filterAttempts(journal.load().attempts, { mode: 'all', outcome: 'win', role: 'all' })
  assert.deepEqual(wins.map(item => item.id), [win.id])
  const responded = filterAttempts(journal.load().attempts, { mode: 'reinforce', outcome: 'all', role: 'responded' })
  assert.deepEqual(responded.map(item => item.id), [win.id])
  const opened = filterAttempts(journal.load().attempts, { mode: 'all', outcome: 'all', role: 'opened' })
  assert.ok(opened.some(item => item.id === exercise.id))
  assert.ok(opened.every(item => item.wentFirst))
  const unscoredOpeners = filterAttempts(journal.load().attempts, { mode: 'all', outcome: 'unscored', role: 'opened' })
  assert.ok(unscoredOpeners.every(item => item.fun === null && item.wentFirst))
  assert.equal(unscoredOpeners.some(item => item.id === win.id), false)
  const exported = exportJournal(journal.load().attempts, 'included')
  assert.equal(exported.notes, 'included')
  assert.equal(JSON.stringify(exported).includes('"seed"'), false)
  assert.equal(JSON.stringify(exported).includes('819'), false)
  assert.equal(exported.results.find(item => item.id === win.id)?.note, '<b>kept</b>')
  const quiet = exportJournal(journal.load().attempts, 'omitted')
  assert.equal(quiet.notes, 'omitted')
  assert.equal('note' in (quiet.results[0] ?? {}), false)
  assert.deepEqual(exported.comparisons[0].modeOrder, ['classic', 'reinforce', 'full', 'classic', 'reinforce'])
  journal.clearHistory()
  assert.equal(journal.load().attempts.length, 0)
  assert.equal(memory.map.get(saveKey), '{"format":"command.autosave/1","keep":true}')
  assert.equal(memory.map.get('command.workshop.draft'), 'draft')
  assert.ok(memory.map.has(JOURNAL_KEY))
  assert.equal(loss.outcome, 'loss')
})

test('a series preserves the deal and an interrupted match does not consume the mode', () => {
  const { journal } = store()
  const series = journal.beginMatch('reinforce', 'B', 'A', 'defensive')
  assert.deepEqual(series.order, ['reinforce', 'classic', 'full'])
  assert.equal(series.seed, 819)
  assert.throws(() => journal.beginMatch('classic', 'A', 'A', 'standard'))
  journal.record({
    kind: 'match', mode: 'reinforce', seriesId: series.id, human: 'B', openingSeat: 'A', opponent: 'defensive',
    outcome: 'interrupted', build: 'rules', map: 'relay-07', goal: 8, rounds: 8, seed: series.seed,
  })
  assert.deepEqual(journal.load().series?.remaining, ['reinforce', 'classic', 'full'])
  journal.record({
    kind: 'match', mode: 'reinforce', seriesId: series.id, human: 'B', openingSeat: 'A', opponent: 'defensive',
    outcome: 'draw', build: 'rules', map: 'relay-07', goal: 8, rounds: 8, seed: series.seed,
  })
  assert.deepEqual(journal.load().series?.remaining, ['classic', 'full'])
  journal.newSeries()
  assert.equal(journal.load().series, null)
  assert.equal(journal.suggestion(), 'full')
})

test('damaged or missing storage stays inside the Playtest keys', () => {
  const { memory, journal } = store()
  memory.map.set(JOURNAL_KEY, '{')
  const fresh = new PlaytestStore(() => memory, () => 't', () => 'x', () => 1)
  fresh.load()
  assert.equal(fresh.problem, 'unreadable')
  assert.equal(fresh.load().attempts.length, 0)
  fresh.setGuide('skipped')
  assert.equal(memory.map.get(JOURNAL_KEY), '{')
  assert.equal(fresh.resetSlot(), true)
  assert.equal(memory.map.has(JOURNAL_KEY), false)
  assert.equal(memory.map.get(saveKey)?.includes('autosave'), true)
  memory.fail = true
  assert.equal(journal.load().guide, 'new')
  journal.setGuide('skipped')
  assert.equal(journal.load().guide, 'skipped')
  memory.fail = false
  memory.quota = true
  const again = new PlaytestStore(() => memory, () => 't', () => 'x', () => 1)
  again.setGuide('completed')
  assert.equal(again.problem, 'full')
  assert.equal(memory.map.has(saveKey), true)
})
