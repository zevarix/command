import { cardById } from './cards';
import { required } from '../required';
import type { BoardMap, Cell, Pack, Player, Setup, State } from '../types';
import { openingBonus } from '../balance';
import { inBounds, neighbors, objectives } from '../geometry';

function validateMap(map: BoardMap, seats: Setup['seats']): void {
  if (
    ![map.width, map.height].every((n) => Number.isSafeInteger(n) && n > 0) ||
    map.tiles.length !== map.width * map.height
  )
    throw Error('Invalid board dimensions');
  const terrain = new Set(['floor', 'cover', 'wall', 'objective', 'relay']);
  for (const tile of map.tiles) if (!terrain.has(tile)) throw Error('Invalid terrain');

  const sites = objectives(map);
  const homes = new Set<Cell>();
  for (const { id } of seats) {
    const home = map.deployment[id];
    if (!Array.isArray(home) || !home.length) throw Error('Missing deployment zone');
    for (const cell of home) {
      if (!inBounds(map, cell) || map.tiles[cell] === 'wall' || homes.has(cell)) {
        throw Error('Invalid or overlapping deployment zone');
      }
      homes.add(cell);
    }
    // Every scoring tile must be accessible from each side on the empty board.
    const reachable = new Set(home);
    for (const cell of reachable) {
      for (const next of neighbors(map, cell)) {
        if (map.tiles[next] !== 'wall') reachable.add(next);
      }
    }
    if (sites.some((cell) => !reachable.has(cell))) throw Error('Unreachable objective');
  }
}

/**
 * Independent deterministic stream per deck, plus an occurrence index for
 * mirrors. Swapping the two different decks leaves both draws unchanged.
 */
function stream(seed: number, deck: string, occurrence: number): (count: number) => number {
  let cursor = 2166136261;
  for (const ch of JSON.stringify([seed, deck, occurrence])) {
    cursor = Math.imul(cursor ^ ch.charCodeAt(0), 16777619);
  }
  if (!cursor) cursor = 1;
  return (count) => {
    cursor ^= cursor << 13;
    cursor ^= cursor >>> 17;
    cursor ^= cursor << 5;
    return Math.floor(((cursor >>> 0) * count) / 4294967296);
  };
}

function deal(pack: Pack, seat: Setup['seats'][number], seed: number, occurrence: number): Player {
  const { cards, decks, rules } = pack;
  const deck = decks[seat.deck];
  if (
    typeof seat.deck !== 'string' ||
    !Object.hasOwn(decks, seat.deck) ||
    !Array.isArray(deck) ||
    deck.length < 4 ||
    rules.handCap < 4
  ) {
    throw Error('Invalid deck or opening hand limit');
  }
  for (const id of deck) {
    const card = cards[id];
    if (!Object.hasOwn(cards, id) || !card || card.type === 'token' || card.cost < 1) {
      throw Error('Deck contains an invalid card');
    }
  }
  const random = stream(seed, seat.deck, occurrence);
  const pile = deck.slice();
  function shuffle() {
    for (let i = pile.length - 1; i > 0; i--) {
      const j = random(i + 1);
      const card = required(pile[i], 'deck card');
      pile[i] = required(pile[j], 'shuffled card');
      pile[j] = card;
    }
  }
  function take(predicate: (id: string) => boolean) {
    const index = pile.findIndex(predicate);
    if (index < 0) throw Error('Opening hand requires two pieces including a mobile unit');
    return required(pile.splice(index, 1)[0], 'opening card');
  }

  // Shuffle physical slots, take the first mobile unit, then the first remaining
  // piece and the next two slots. Duplicate definitions still occupy distinct slots.
  shuffle();
  const hand = [
    take((id) => cardById(cards, id).type === 'unit' && cardById(cards, id).mov > 0),
    take((id) => cardById(cards, id).type !== 'tactic'),
    ...pile.splice(0, 2),
  ];
  shuffle();
  return {
    id: seat.id,
    deck: seat.deck,
    team: seat.team,
    hand,
    pile,
    discard: [],
    cp: rules.income,
    vp: 0,
    reacted: false,
  };
}

export function create(pack: Pack, setup: Setup): State {
  const { seed, seats, first } = setup;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error('Invalid seed');
  const [a, b] = seats;
  if (
    seats.length !== 2 ||
    !a ||
    !b ||
    a.team === b.team ||
    a.id === b.id ||
    !seats.every((s) => typeof s.id === 'string' && s.id && typeof s.team === 'string' && s.team) ||
    !seats.some((s) => s.id === first)
  )
    throw Error('Expected two opposing seats and a valid first mover');
  validateMap(pack.map, seats);
  const occurrences = new Map<string, number>();
  const players = Object.fromEntries(
    seats.map((seat) => {
      const n = occurrences.get(seat.deck) ?? 0;
      occurrences.set(seat.deck, n + 1);
      return [seat.id, deal(pack, seat, seed, n)];
    }),
  );
  const bonus = openingBonus(pack);
  if (bonus) required(players[first === a.id ? b.id : a.id], 'second player').cp += bonus;
  return {
    revision: 0,
    round: 1,
    first,
    active: first,
    decision: first,
    passes: 0,
    pieces: [],
    blocked: [],
    players,
  };
}
