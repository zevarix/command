import { cardById } from './rules/cards';
import { required } from './required';
import { objectives, paths } from './geometry';
import { threatMap } from './intel';
import { mobile } from './rules/choices';
import type { Observation, Pack, Piece } from './types';

/** CP left at the scoring boundary. Reactions or another order can still
 * change the amount. Never promise a next round if the match can end. */
export function bankForecast(pack: Pack, round: number, cp: number) {
  const last = round >= pack.rules.rounds;
  const saved = last ? 0 : Math.min(cp, pack.rules.bank);
  return { cp, limit: pack.rules.bank, saved, excess: cp - saved, last };
}

export function openRoutes(pack: Pack, view: Observation, ready: Piece[]) {
  const blocked = [...view.blocked, ...view.pieces.map((p) => p.cell)];
  const sites = objectives(pack.map).filter(
    (cell) =>
      !blocked.includes(cell) &&
      (!pack.rules.elimination ||
        (pack.map.tiles[cell] === 'relay' && view.round < pack.rules.rounds)),
  );
  const routes: { cell: number; unit: Piece }[] = [];
  for (const unit of ready) {
    const card = cardById(pack.cards, unit.card);
    if (!mobile(card) || !sites.length) continue;
    const budget = Math.max(1, card.mov - Number(!!unit.slowed));
    const reach = paths(pack.map, blocked, unit.cell, budget, card.effect === 'hover');
    for (const cell of sites) {
      if (reach.has(cell) && !routes.some((r) => r.cell === cell)) routes.push({ cell, unit });
    }
  }
  return routes;
}

/** Use only the active player's legal options and the visible board. */
export function advise(pack: Pack, view: Observation) {
  const pass = view.legal.find((a) => a.kind === 'pass');
  if (view.decision !== view.self || !pass || view.outcome || view.pending || view.activation)
    return;
  const player = required(view.players[view.self], 'advised player');
  const budget = bankForecast(pack, view.round, player.cp);
  const available = new Set(
    view.legal.filter((a) => a.kind === 'deploy' || a.kind === 'tactic').map((a) => a.card),
  );
  const playable = view.hand.filter((id) => available.has(id));
  const covers = view.hand.filter((id) => cardById(pack.cards, id).effect === 'cover');
  const ready = view.pieces.filter((p) =>
    view.legal.some((a) => a.kind === 'activate' && a.piece === p.id),
  );
  const routes = openRoutes(pack, view, ready);
  const closes = view.passes > 0 && !view.followUp;
  const enemy = Object.keys(view.players).find((s) => s !== view.self)!;
  const exposed: { cell: number; attacker: Piece }[] = [];
  // A second pass goes straight to scoring. The opponent cannot contest
  // our sites again this round, even if they have ready units.
  if (!closes) {
    const held = objectives(pack.map).filter(
      (cell) =>
        (!pack.rules.elimination || (pack.map.tiles[cell] === 'relay' && !budget.last)) &&
        view.pieces.some(
          (p) => p.cell === cell && p.owner === view.self && mobile(cardById(pack.cards, p.card)),
        ),
    );
    if (held.length) {
      const threats = threatMap(pack, view, enemy, 'current');
      for (const cell of held) {
        const threat = threats.get(cell)?.[0];
        if (threat) exposed.push({ cell, attacker: threat.piece });
      }
    }
  }
  const reserve =
    !closes && !player.reacted && covers.some((id) => cardById(pack.cards, id).cost <= player.cp);
  return { budget, ready, playable, covers, reserve, routes, exposed, closes, pass };
}

export type Advice = NonNullable<ReturnType<typeof advise>>;
