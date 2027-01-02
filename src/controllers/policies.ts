import { cardById } from '../rules/cards';
import { choose, type Provider } from '../bot';
import { distance, objectives } from '../geometry';
import { pack } from '../pack';
import type { Action } from '../types';

export const tactical: Provider = (view) => ({
  seat: view.self,
  revision: view.revision,
  action: choose(pack, view).id,
});

/** A second policy with no search. Close on a scoring tile and hold it. */
export const rush: Provider = (view) => {
  const goals = objectives(pack.map);
  const steps = (cell: number) => Math.min(...goals.map((goal) => distance(pack.map, cell, goal)));
  const priority = (a: Action) => {
    switch (a.kind) {
      case 'activate':
        return 50 - steps(a.cell!);
      case 'deploy':
        return 20 + cardById(pack.cards, a.card!).mov * 2 - steps(a.cell!);
      case 'tactic':
        return 1;
      case 'attack':
        return 50 + a.damage!;
      case 'move': {
        const from = view.pieces.find((piece) => piece.id === a.piece)!.cell;
        return 5 * (steps(from) - steps(a.cell!));
      }
      case 'ability':
        return 2;
      case 'guard':
        return 1;
      case 'react':
        return view.pending!.damage - a.damage!;
      case 'decline':
        return 0.5;
      default:
        return 0;
    }
  };
  const best = view.legal.reduce((a, b) => (priority(a) >= priority(b) ? a : b));
  return { seat: view.self, revision: view.revision, action: best.id };
};
