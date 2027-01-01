import { missionName } from './campaign'
import { objectives } from './geometry'
import type { Match } from './replay'
import { mobile } from './rules/choices'
import { hitPoints } from './rules/elimination'
import type { BoardMap, Cell, Observation, Outcome, Pack, Seat } from './types'
import { skirmishMission } from './victory'

export interface DebriefSite {
  cell: Cell
  label: string
  relay: boolean
  owner: Seat | null
  vp: number
}

export interface DebriefRound {
  round: number
  /** Cursors before the first decision and after the scoring pass. */
  start: number
  end: number
  first: Seat
  before: Record<Seat, number>
  after: Record<Seat, number>
  gained: Record<Seat, number>
  sites: DebriefSite[]
  /** Lost pieces this round and CP actually awarded for the following round. */
  forces: Record<Seat, { count: number; hp: number; lost: number; relay: number }>
}

export interface Debrief {
  mode: 'vp' | 'elimination'
  goal: number
  cap: number
  mission?: string
  modified: boolean
  branch?: number
  rounds: DebriefRound[]
  outcome?: Outcome
  reason: string
}

export function coordinate(map: BoardMap, cell: Cell) {
  return String.fromCharCode(65 + cell % map.width) + (Math.floor(cell / map.width) + 1)
}

function closeRound(
  pack: Pack, start: Observation, end: Observation, lost: Record<Seat, number>, scored: Set<Cell>,
): DebriefRound {
  const sites = objectives(pack.map).map(cell => {
    const piece = end.pieces.find(p => p.cell === cell)
    const owner = piece && mobile(pack.cards[piece.card]) ? piece.owner : null
    return {
      cell, label: coordinate(pack.map,cell), relay: pack.map.tiles[cell] === 'relay',
      owner, vp: Number(scored.has(cell)),
    }
  })
  const vp = (view: Observation) => ({ A: view.players.A.vp, B: view.players.B.vp })
  const before = vp(start), after = vp(end)
  function force(seat: Seat) {
    const army = end.pieces.filter(p => p.owner === seat)
    // On the terminal pass, no income phase follows, even if the relay is held.
    const relay = Number(!end.outcome && sites.some(s => s.relay && s.owner === seat))
    return { count: army.length, hp: hitPoints(army), lost: lost[seat], relay }
  }
  return {
    round: start.round, start: start.revision, end: end.revision, first: start.first,
    before, after, gained: { A: after.A - before.A, B: after.B - before.B },
    sites, forces: { A: force('A'), B: force('B') },
  }
}

function explain(round: DebriefRound, result: Outcome, rules: Pack['rules']) {
  const { winner } = result
  const { forces, after, gained, sites } = round
  const other = winner === 'A' ? 'B' : 'A'
  const pieces = (n: number) => n + (n === 1 ? ' piece' : ' pieces')
  if (rules.elimination) {
    if (!winner) return 'Both sides finished with ' + pieces(forces.A.count) + ' and ' + forces.A.hp + ' HP each.'
    const lead = forces[winner], rival = forces[other]
    if (result.reason === 'Elimination') return 'Only ' + winner + ' had pieces left when round ' + round.round + ' ended.'
    if (lead.count === rival.count) {
      return 'Both sides had ' + pieces(lead.count) + '. ' + winner + ' won on HP, ' + lead.hp + ' to ' + rival.hp + '.'
    }
    return winner + ' had ' + pieces(lead.count) + ' to ' + other + '’s ' + rival.count + ' at the round limit.'
  }
  if (result.reason === 'Point goal') {
    const goal = rules.goal + ' VP target'
    if (!winner) return 'Both sides reached the ' + goal + ' with ' + after.A + ' VP each.'
    if (after[other] >= rules.goal) {
      return 'Both sides reached the ' + goal + '. ' + winner + ' won on total VP, ' + after[winner] + ' to ' + after[other] + '.'
    }
    const labels = sites.filter(site => site.owner === winner && site.vp).map(site => site.label)
    const list = labels.length < 3 ? labels.join(' and ') : labels.slice(0,-1).join(', ') + ' and ' + labels.at(-1)
    return winner + ' scored ' + gained[winner] + ' VP at ' + list + ' to reach the ' + goal + '.'
  }
  if (!winner) return 'Round ' + round.round + ' ended with ' + after.A + ' VP each.'
  return winner + ' led ' + after[winner] + '–' + after[other] + ' when round ' + round.round + ' ended.'
}

/**
 * Derive only completed rounds from the spectator view. A replay can stop
 * mid-round, including inside a reaction, without revealing later decisions.
 */
export function debrief(game: Match, through = game.length): Debrief {
  if (!Number.isSafeInteger(through) || through < 0 || through > game.length) throw Error('Invalid debrief cursor')
  const pack = game.contentPack()
  const { rules } = pack
  const rounds: DebriefRound[] = []
  let start = game.at(0,'spectator')
  let previous = start
  let lost: Record<Seat, number> = { A: 0, B: 0 }
  for (let revision = 1; revision <= through; revision++) {
    const next = game.at(revision,'spectator')
    // Count removed pieces, including tokens and simultaneous splash losses.
    // End-of-round army size alone would miss reinforcements and casualties.
    for (const piece of previous.pieces) {
      if (!next.pieces.some(p => p.id === piece.id)) lost[piece.owner]++
    }
    previous = next
    if (next.round === start.round && !next.outcome) continue
    const scored = new Set<Cell>()
    for (const event of game.events(revision,revision - 1)) {
      if (event.kind === 'score' && event.cell !== undefined) scored.add(event.cell)
    }
    rounds.push(closeRound(pack,start,next,lost,scored))
    start = next
    lost = { A: 0, B: 0 }
  }
  const outcome = previous.outcome
  const mission = missionName(pack) ?? skirmishMission(pack)
  const branch = game.branch?.revision
  return {
    mode: rules.elimination ? 'elimination' : 'vp', goal: rules.goal, cap: rules.rounds,
    ...(mission && { mission }),
    modified: pack.id.startsWith('custom.') || rules.id.includes('.skirmish.') || !!rules.facing,
    ...(branch !== undefined && branch <= through && { branch }),
    rounds,
    ...(outcome && { outcome: { ...outcome } }),
    reason: outcome ? explain(rounds.at(-1)!,outcome,rules) : 'In progress',
  }
}
