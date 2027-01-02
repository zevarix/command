import { cardById } from './rules/cards';
import { pack } from './presentation';
import { pos } from './ui';
import { hitAngle } from './order-buttons';
import type { Action, Piece } from './types';

// Describe only the legal targets and pieces already shown on the board.
export function mapOrder(a: Action, pieces: readonly Piece[]) {
  const card = a.card ? cardById(pack.cards, a.card) : undefined;
  const target = pieces.find((p) => p.id === a.target);
  const heal = () =>
    target ? ' · +' + Math.min(2, cardById(pack.cards, target.card).hp - target.hp) + ' HP' : '';
  switch (a.kind) {
    case 'move':
      return 'Move to ' + pos(a.cell!) + ' · 1 AP';
    case 'attack': {
      const angle = hitAngle(a, pieces);
      return (
        'Attack · ' +
        a.damage +
        ' DMG before defense · 1 AP' +
        (a.autoGuard ? ' · Auto Guard −1 included' : '') +
        (angle ? ' · ' + angle + ' included' : '') +
        (target ? ' · ' + target.hp + ' → ' + Math.max(0, target.hp - a.damage!) + ' HP' : '') +
        (a.secondary ? ' · +1 splash' : '')
      );
    }
    case 'deploy':
      return a.label + ' · ' + card!.cost + ' CP · Ready next round';
    case 'tactic': {
      const effect = card!.effect;
      const text =
        effect === 'heal'
          ? heal()
          : effect === 'homing'
            ? ' · Next shot +1 range, ignores cover'
            : effect === 'spread'
              ? ' · Next shot can hit a second enemy for 1'
              : effect === 'cargo'
                ? ' · Create ' + cardById(pack.cards, card!.creates!).name
                : effect === 'lockdown'
                  ? ' · Block this tile until round end'
                  : '';
      return a.label + ' · ' + card!.cost + ' CP' + text;
    }
    case 'ability': {
      const actor = pieces.find((p) => p.id === a.piece);
      const effect = actor && cardById(pack.cards, actor.card).effect;
      const text =
        effect === 'mark'
          ? ' · Next attack this round +1 ATK'
          : effect === 'protect'
            ? ' · Next hit this round −1 damage, minimum 1'
            : effect === 'repair'
              ? heal()
              : effect === 'generate'
                ? ' · 1 charge'
                : '';
      return a.label + ' · 1 AP' + text;
    }
    default:
      return a.label;
  }
}
