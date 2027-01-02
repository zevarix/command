import { cardById } from './rules/cards';
import { required } from './required';
import type { Action, Observation, Pack, Piece } from './types';
import { distance, objectives, paths, visible } from './geometry';
import { aspect, aspectModifier } from './facing';
import { mobile } from './rules/choices';
import { hasDeployed, hitPoints } from './rules/elimination';

export type Timing = 'current' | 'refresh';
export interface Threat {
  piece: Piece;
  via: 'direct' | 'move' | 'brace';
  from: number;
}

// In Full Command the opening side cannot act again after handing over.
// A pass in alternating play does not have that effect.
export function nextWindow(pack: Pack, v: Observation, seat: string): Timing {
  return pack.rules.turns === 'full' && v.passes > 0 && v.first === seat ? 'refresh' : 'current';
}

function* opportunities(pack: Pack, v: Observation, seat: string, timing: Timing) {
  const refresh = timing === 'refresh';
  if (
    v.outcome ||
    (refresh && v.round >= pack.rules.rounds) ||
    (!refresh && nextWindow(pack, v, seat) === 'refresh')
  )
    return;
  const walls = refresh ? [] : v.blocked;
  const obstacles = [...walls, ...v.pieces.map((p) => p.cell)];
  for (const p of v.pieces) {
    if (p.owner !== seat) continue;
    const a = !refresh && v.activation?.piece === p.id ? v.activation : undefined;
    if (!refresh && !p.ready && !a) continue;
    const ap = a?.ap ?? (p.disrupted ? 1 : 2);
    if (ap < 1) continue;
    const card = cardById(pack.cards, p.card);
    const steps = Math.max(1, card.mov - Number(!!(a ? a.slowed : p.slowed)));
    const cells =
      !a?.moved && card.mov > 0
        ? [...paths(pack.map, obstacles, p.cell, steps, card.effect === 'hover').keys()]
        : [];
    yield { p, a, ap, card, cells, walls };
  }
}

// A single attack from a legal origin with no intervening card plays or
// second unit. Prefer immediate fire, then bracing, then one shortest move.
// This tests empty cells too, so a commander can inspect an intended move.
export function threatMap(
  pack: Pack,
  v: Observation,
  seat: string,
  timing = nextWindow(pack, v, seat),
) {
  const result = new Map<number, Threat[]>();
  const { map } = pack;
  const allies = new Set(v.pieces.filter((p) => p.owner === seat).map((p) => p.cell));
  for (const { p, a, ap, card, cells, walls } of opportunities(pack, v, seat, timing)) {
    if (!card.atk || a?.attacked) continue;
    const range =
      card.rng + Number(timing === 'current' && p.module === 'homing') + Number(!!a?.braced);
    const brace = ap > 1 && card.effect === 'brace' && !a?.ability;
    for (let target = 0; target < map.tiles.length; target++) {
      if (allies.has(target) || walls.includes(target) || map.tiles[target] === 'wall') continue;
      const canHit = (from: number, r: number) =>
        from !== target && distance(map, from, target) <= r && visible(map, walls, from, target);
      let via: Threat['via'] = 'direct',
        from = p.cell;
      if (!canHit(from, range)) {
        if (ap < 2) continue;
        if (brace && canHit(from, range + 1)) via = 'brace';
        else {
          const move = cells.find((n) => canHit(n, range));
          if (move === undefined) continue;
          from = move;
          via = 'move';
        }
      }
      const list = result.get(target) ?? [];
      list.push({ piece: p, via, from });
      result.set(target, list);
    }
  }
  return result;
}

export function reachableSites(
  pack: Pack,
  v: Observation,
  seat: string,
  timing = nextWindow(pack, v, seat),
) {
  const result = new Set<number>(),
    sites = objectives(pack.map);
  for (const { cells, card } of opportunities(pack, v, seat, timing)) {
    if (mobile(card)) for (const cell of sites) if (cells.includes(cell)) result.add(cell);
  }
  return result;
}

export function threatLayers(pack: Pack, v: Observation, enemy: string) {
  const now = threatMap(pack, v, enemy, 'current');
  const next = threatMap(pack, v, enemy, 'refresh');
  const marks = new Map<number, 'now' | 'next'>();
  for (const cell of next.keys()) marks.set(cell, 'next');
  for (const cell of now.keys()) marks.set(cell, 'now');
  return { now, next, marks };
}

// Freeze the visible board and award only the points it currently earns.
// Elimination can depend on a private reserve, so avoid calling a wipe a win.
export function scoreProjection(pack: Pack, v: Observation) {
  const { rules, map, cards } = pack;
  const [a, b] = Object.keys(v.players);
  if (!a || !b) throw Error('Expected two players');
  const cap = v.round >= rules.rounds;
  const coverage = (s: string) => ({
    shots: threatMap(pack, v, s, 'current'),
    reachable: reachableSites(pack, v, s, 'current'),
  });
  const A = coverage(a),
    B = coverage(b);
  const sites = objectives(map)
    .filter((cell) => !rules.elimination || map.tiles[cell] === 'relay')
    .map((cell) => {
      const holder = v.pieces.find((p) => p.cell === cell);
      const owner = holder && mobile(cardById(cards, holder.card)) ? holder.owner : undefined;
      const shot = owner === a ? B.shots.has(cell) : owner === b ? A.shots.has(cell) : false;
      const reach = holder
        ? []
        : [...(A.reachable.has(cell) ? [a] : []), ...(B.reachable.has(cell) ? [b] : [])];
      return { cell, owner, occupied: !!holder, shot, reach, relay: map.tiles[cell] === 'relay' };
    });
  const side = (seat: string) => {
    const force = v.pieces.filter((p) => p.owner === seat);
    const claimed = sites.filter((site) => site.owner === seat);
    const vp = required(v.players[seat], 'player').vp;
    const gain = rules.elimination || v.outcome ? 0 : claimed.length;
    return {
      seat,
      count: force.length,
      hp: hitPoints(force),
      vp,
      gain,
      total: vp + gain,
      relay: claimed.some((site) => site.relay),
    };
  };
  const left = side(a),
    right = side(b);
  const ending =
    cap || !!v.outcome || (!rules.elimination && Math.max(left.total, right.total) >= rules.goal);
  const margin = rules.elimination
    ? left.count - right.count || left.hp - right.hp
    : left.total - right.total;
  const leading = margin > 0 ? a : margin < 0 ? b : null;
  const empty = rules.elimination
    ? [left, right].find((s) => !s.count && hasDeployed(pack, v, s.seat))?.seat
    : undefined;
  return { sites, left, right, ending, leading, cap, empty };
}

// The legal attack already includes the actual incoming damage. Read only
// public board data for modifiers and potential responses. At the reaction
// prompt the defender can inspect their own enumerated choices.
export function shotForecast(pack: Pack, v: Observation, action?: Action) {
  const pending = v.pending;
  const attacker = v.pieces.find((p) => p.id === (pending?.attacker ?? action?.piece));
  const target = v.pieces.find((p) => p.id === (pending?.target ?? action?.target));
  const damage = pending?.damage ?? action?.damage;
  if (!attacker || !target || damage === undefined || (!pending && action?.kind !== 'attack'))
    return;
  const { cards, map, rules } = pack;
  const gun = cardById(cards, attacker.card);
  const victim = cardById(cards, target.card);
  const auto = !!(pending?.autoGuard ?? action?.autoGuard);
  const secondary = v.pieces.find((p) => p.id === (pending?.secondary ?? action?.secondary));
  const angle = rules.facing ? aspect(target, attacker.cell, map.width) : undefined;
  const modifier = angle ? aspectModifier(target, attacker.cell, map.width) : 0;
  const marked = target.marked === attacker.owner;
  const terrain = map.tiles[target.cell] === 'cover';
  const ignores =
    attacker.module === 'homing' ||
    (gun.effect === 'rush' && v.activation?.piece === attacker.id && v.activation.moved === 1);
  const cover = terrain && !ignores;
  // A pending automatic Guard already set target.guard for Shield Link.
  const guard = !!target.guard && !auto;
  const defense = required(v.players[target.owner], 'defending player');
  const options: { name: string; damage: number; cost: number; possible: boolean }[] = [];
  if (pending && v.self === target.owner) {
    for (const a of v.legal) {
      if (
        a.kind !== 'react' ||
        a.damage === undefined ||
        options.some((o) => o.name === a.label && o.damage === a.damage)
      )
        continue;
      options.push({
        name: a.label,
        cost: a.card ? cardById(cards, a.card).cost : 0,
        damage: a.damage,
        possible: false,
      });
    }
  } else if (!defense.reacted) {
    const link =
      !guard &&
      !auto &&
      v.pieces.some(
        (p) =>
          p.owner === target.owner &&
          cardById(cards, p.card).effect === 'link' &&
          distance(map, p.cell, target.cell) === 1,
      );
    if (link)
      options.push({
        name: 'Shield link',
        cost: 0,
        damage: Math.max(1, damage - 1),
        possible: false,
      });
    const deck = pack.decks[defense.deck] ?? [];
    const count = (ids: string[], card: string) => ids.filter((id) => id === card).length;
    const coverCard = deck
      .map((id) => cardById(cards, id))
      .find(
        (c) =>
          c.effect === 'cover' &&
          c.cost <= defense.cp &&
          count(deck, c.id) > count(defense.discard, c.id),
      );
    if (coverCard && defense.handCount)
      options.push({
        name: coverCard.name,
        cost: coverCard.cost,
        damage: Math.max(1, damage - 2),
        possible: true,
      });
  }
  const minimum = Math.min(damage, ...options.map((o) => o.damage));
  const after = Math.max(0, target.hp - damage);
  const best = Math.max(0, target.hp - minimum);
  return {
    attacker,
    target,
    secondary,
    damage,
    after,
    best,
    options,
    auto,
    guard,
    marked,
    angle,
    modifier,
    atk: gun.atk,
    armor: victim.arm,
    cover,
    ignored: terrain && ignores,
    reacted: defense.reacted,
  };
}
