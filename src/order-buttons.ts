import { cardById } from './rules/cards';
import { esc, icon, pos } from './ui';
import { pack } from './presentation';
import type { Action, Piece } from './types';
import { aspect, aspectModifier } from './facing';

export function hitAngle(a: Action, pieces: readonly Piece[]) {
  const source = pieces.find((p) => p.id === a.piece),
    victim = pieces.find((p) => p.id === a.target);
  if (!source || !victim?.facing) return '';
  const angle = aspect(victim, source.cell, pack.map.width),
    n = aspectModifier(victim, source.cell, pack.map.width);
  return angle + ' ' + (n > 0 ? '+' : '−') + Math.abs(n);
}

const guard =
  'Take 1 less damage on the next hit this round, to a minimum of 1. Splash damage bypasses Guard.';
function describe(
  a: Action,
  pieces: readonly Piece[],
  end: boolean,
  facing: boolean,
): [string, string, string] {
  const target = pieces.find((p) => p.id === a.target);
  const actor = pieces.find((p) => p.id === a.piece);
  const cost = a.card ? cardById(pack.cards, a.card).cost + ' CP' : '1 AP';
  const angle = hitAngle(a, pieces);
  switch (a.kind) {
    case 'face':
      return [
        'north',
        'Free',
        'Turn this unit and end its turn. Front −1 damage, sides +1, rear +2.',
      ];
    case 'attack':
      return [
        'aim',
        cost,
        'Deal ' +
          a.damage +
          ' damage before reactions.' +
          (a.autoGuard ? ' Includes −1 from automatic Guard.' : '') +
          (angle ? ' Includes ' + angle + ' damage.' : '') +
          (a.secondary ? ' The second target also takes 1 damage.' : ''),
      ];
    case 'guard':
      return ['shield', cost, guard];
    case 'move':
      return ['move', cost, 'Move to ' + pos(a.cell!) + ' once this turn.'];
    case 'finish':
      if (pack.rules.turns === 'full')
        return [
          'finish',
          '',
          'End this unit’s orders. ' +
            (facing
              ? 'Choose a facing, then keep command.'
              : 'Your other ready units can still act.'),
        ];
      return [
        'finish',
        '',
        'Give up any remaining AP. ' +
          (facing ? 'Choose a facing before handing over.' : 'Your opponent acts next.'),
      ];
    case 'pass':
      if (pack.rules.turns === 'full')
        return [
          'flag',
          '',
          'Give up remaining orders. After both sides end their turn, the round ends.',
        ];
      if (a.label === 'Skip order')
        return [
          'pass',
          '',
          'Give up the extra unit order after deploying. Your opponent acts next. This does not count as a pass.',
        ];
      return pack.rules.elimination
        ? end
          ? [
              'flag',
              '',
              'Second pass. Check for elimination and change initiative. At the round cap, most pieces wins, then most HP.',
            ]
          : ['pass', '', 'Give your opponent a turn. If they pass too, check for elimination.']
        : end
          ? ['flag', '', 'Second pass. Score occupied sites and switch who goes first next round.']
          : ['pass', '', 'Give your opponent a turn. If they pass too, held sites score.'];
    case 'decline':
      return ['decline', '0 CP', 'Take ' + a.damage + ' damage. Keep your card and your reaction.'];
    case 'react':
      return [
        'shield',
        a.card ? cost : '0 CP',
        'Take ' +
          a.damage +
          ' damage. Uses your one reaction this round.' +
          (a.card ? ' Discards this card.' : ''),
      ];
    case 'tactic':
      return [
        cardById(pack.cards, a.card!).effect === 'heal' ? 'repair' : 'bolt',
        cost,
        cardById(pack.cards, a.card!).text,
      ];
    case 'deploy':
      return ['deploy', cost, 'Deploy on ' + pos(a.cell!) + '. This unit is ready next round.'];
    case 'ability': {
      const effect = actor && cardById(pack.cards, actor.card).effect;
      switch (effect) {
        case 'mark':
          return ['mark', cost, 'The next friendly attack on this enemy gets +1 ATK this round.'];
        case 'protect':
          return [
            'protect',
            cost,
            'Give an adjacent ally Guard. It takes 1 less damage on the next hit this round, to a minimum of 1. Splash damage bypasses Guard.',
          ];
        case 'repair':
          return [
            'repair',
            cost,
            'Restore ' +
              (target ? Math.min(2, cardById(pack.cards, target.card).hp - target.hp) : 'up to 2') +
              ' HP to this ally.',
          ];
        case 'generate':
          return [
            'deploy',
            '1 AP + 1 CP',
            'Use a charge to create a token. It is ready next round.',
          ];
        case 'brace':
          return ['shield', cost, 'Gain Guard and +1 range on your next shot this turn.'];
      }
    }
  }
  return ['bolt', cost, a.label];
}

export function orderButton(
  a: Action,
  pieces: readonly Piece[],
  label = a.label,
  style = '',
  key = '',
  drill = false,
  end = false,
  facing = false,
) {
  const [symbol, cost, body] = describe(a, pieces, end, facing);
  const attr = key
    ? 'data-do="' + key + '"'
    : (drill ? 'data-drill-action' : 'data-action') + '="' + a.id + '" data-kind="' + a.kind + '"';
  const hint = key === 'splash' ? 'Choose a second target for 1 extra damage.' : body;
  const name =
    (key === 'splash'
      ? 'Spread shot'
      : end
        ? 'End round'
        : a.kind === 'finish'
          ? 'Finish'
          : a.label) + (cost ? ' · ' + cost : '');
  const value =
    drill && a.damage !== undefined ? '<span>' + cost + ' · ' + a.damage + ' damage</span>' : '';
  return `<button ${attr} data-order="${symbol}" ${a.facing ? 'data-facing="' + a.facing + '" aria-label="' + esc(a.label) + '"' : ''} data-tip-name="${esc(name)}" data-tip="${esc(hint)}"
  class="${style}">${icon(symbol)}${esc(label)}${value}</button>`;
}
