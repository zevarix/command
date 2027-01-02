import { cardById } from './cards';
import { required } from '../required';
import type { Observation, Outcome, Pack, Piece, Seat, State } from '../types';
import { Choices } from './choices';

// A defeated deployment enters the public discard. Tactics alone do not
// establish a foothold, and all generated tokens require an existing piece.
export function hasDeployed(pack: Pack, view: Observation | State, seat: Seat): boolean {
  return (
    view.pieces.some((p) => p.owner === seat) ||
    required(view.players[seat], 'deployed player').discard.some(
      (id) => cardById(pack.cards, id).type !== 'tactic',
    )
  );
}

export function hitPoints(army: Piece[]) {
  return army.reduce((n, p) => n + p.hp, 0);
}

export function eliminationResult(pack: Pack, state: State): Outcome | undefined {
  const [a, b] = Object.keys(state.players);
  if (a === undefined || b === undefined) throw Error('Missing players');
  const left = state.pieces.filter((p) => p.owner === a);
  const right = state.pieces.filter((p) => p.owner === b);
  if ((left.length === 0) !== (right.length === 0)) {
    const empty = left.length ? b : a;
    if (hasDeployed(pack, state, empty)) {
      const player = required(state.players[empty], 'elimination candidate');
      // An empty army must have a chance to reinforce. Never assume a player
      // could buy a unit just because one remains in the deck.
      const piece = (id: string) => cardById(pack.cards, id).type !== 'tactic';
      const reserves =
        player.hand.some(piece) ||
        (player.hand.length < pack.rules.handCap && player.pile.some(piece));
      // In Full Command the first seat cannot respond to a wipe after End turn.
      // A reserve in hand then represents a future choice, never a missed one.
      const canDeploy =
        !state.lateWipe &&
        new Choices(pack, { ...state, decision: empty })
          .enumerate()
          .some((o) => o.kind === 'deploy');
      if (!reserves || canDeploy) {
        return { winner: left.length ? a : b, reason: 'Elimination' };
      }
    }
  }
  if (state.round < pack.rules.rounds) return;
  if (left.length !== right.length) {
    return { winner: left.length > right.length ? a : b, reason: 'More pieces' };
  }
  const margin = hitPoints(left) - hitPoints(right);
  if (margin) return { winner: margin > 0 ? a : b, reason: 'More HP' };
  return { winner: null, reason: 'Round limit' };
}
