import { cardById } from './rules/cards';
import { required } from './required';
import { apply, observe } from './engine';
import { coordinate } from './debrief';
import { shotForecast } from './intel';
import { Match } from './replay';
import type { Action, Observation, Pack, Seat, State } from './types';

// Drafts start with the local seat's observation. Neither the opponent's hand
// nor either draw pile is present, even transiently. Ending a turn is never
// a draft order, so the simulation cannot draw or score a private reserve.
function position(v: Observation): State {
  const { self, hand, players } = v;
  const { revision, round, first, active, decision, passes, pieces, blocked } = v;
  const seats = Object.entries(players).map(([seat, p]): [Seat, State['players'][string]] => {
    const { id, deck, team, cp, vp, discard, reacted } = p;
    return [
      seat,
      { id, deck, team, cp, vp, discard, reacted, hand: seat === self ? [...hand] : [], pile: [] },
    ];
  });
  return {
    revision,
    round,
    first,
    active,
    decision,
    passes,
    pieces,
    blocked,
    players: Object.fromEntries(seats),
    ...(v.activation ? { activation: v.activation } : {}),
    ...(v.pending ? { pending: v.pending } : {}),
    ...(v.followUp ? { followUp: v.followUp } : {}),
    ...(v.autoGuardUsed ? { autoGuardUsed: v.autoGuardUsed } : {}),
    ...(v.lateWipe ? { lateWipe: v.lateWipe } : {}),
    ...(v.outcome ? { outcome: v.outcome } : {}),
  };
}

function request(view: Observation, order: Action) {
  const legal = view.legal.find((a) => a.id === order.id);
  // IDs are scoped to a decision and can coincide on different unit previews.
  if (!legal || JSON.stringify(legal) !== JSON.stringify(order))
    throw Error('Order changed. Choose again.');
  return legal;
}

function step(pack: Pack, seat: Seat, state: State, order: Action) {
  const a = request(observe(pack, state, seat), order);
  if (
    ![
      'activate',
      'move',
      'ability',
      'guard',
      'finish',
      'deploy',
      'tactic',
      'face',
      'attack',
    ].includes(a.kind)
  )
    throw Error('Only your own orders can be planned.');
  // Show the undefended result on the preview board, independent of whether
  // the other player could respond. Never issue a decline for another seat.
  const enemy = Object.values(state.players).find((p) => p.id !== seat)!;
  const canReact = a.kind === 'attack' && !enemy.reacted;
  const source = canReact
    ? { ...state, players: { ...state.players, [enemy.id]: { ...enemy, reacted: true } } }
    : state;
  const next = apply(pack, source, { revision: state.revision, seat, action: a.id }).state;
  if (canReact) required(next.players[enemy.id], 'reacting player').reacted = false;
  if (next.decision !== seat || next.pending || next.round !== state.round || next.outcome)
    throw Error('Orders stop at the handoff.');
  return next;
}

function responsePossible(pack: Pack, view: Observation, a: Action) {
  if (a.kind !== 'attack') return false;
  // Share the public forecast, including Shield Link adjacency and spent
  // cards. Never use the defender's hand to choose the length of a plan.
  const forecast = shotForecast(pack, view, a);
  return !forecast || forecast.options.length > 0;
}

interface Line {
  state: State;
  order: Action;
  start?: Action;
  text: string;
  pause: boolean;
}
export class OrderPlan {
  readonly #origin: State;
  readonly #lines: Line[] = [];
  readonly #seat: Seat;
  readonly #pack: Pack;
  readonly #counts: Observation['players'];
  readonly #initial: Observation;
  constructor(pack: Pack, v: Observation) {
    if (
      pack.rules.turns !== 'full' ||
      v.self !== v.active ||
      v.decision !== v.self ||
      v.outcome ||
      v.pending
    )
      throw Error('Plan on your Full Command turn.');
    this.#seat = v.self;
    this.#pack = pack;
    this.#initial = v;
    this.#origin = position(v);
    this.#counts = v.players;
  }
  get size() {
    return this.#lines.length;
  }
  get lines() {
    return this.#lines.map(({ text, pause, order }) => ({ text, pause, kind: order.kind }));
  }
  get #current() {
    return this.#lines.at(-1)?.state ?? this.#origin;
  }
  #observe(state: State): Observation {
    const v = observe(this.#pack, state, this.#seat);
    // Counts on the HUD are public and no draws occur in a plan.
    return {
      ...v,
      players: Object.fromEntries(
        Object.entries(v.players).map(([id, p]) => {
          const counts = required(this.#counts[id], 'seat counts');
          return [
            id,
            {
              ...p,
              pileCount: counts.pileCount,
              handCount: id === this.#seat ? v.hand.length : counts.handCount,
            },
          ];
        }),
      ),
    };
  }
  view() {
    return this.#observe(this.#current);
  }
  preview(start: Action) {
    if (start.kind !== 'activate') throw Error('Choose a ready unit.');
    return this.#observe(step(this.#pack, this.#seat, this.#current, start));
  }
  queue(order: Action, start?: Action) {
    const pack = this.#pack;
    const view = start ? this.preview(start) : this.view();
    const a = request(view, order);
    if (
      a.kind === 'activate' ||
      (start && !['move', 'attack', 'guard', 'ability'].includes(a.kind))
    )
      throw Error('Choose an order for this unit.');
    const actor = view.pieces.find((p) => p.id === a.piece);
    const source = actor
      ? cardById(pack.cards, actor.card).name + ' ' + coordinate(pack.map, actor.cell) + ' · '
      : '';
    const destination =
      a.cell !== undefined && a.cell !== actor?.cell ? ' ' + coordinate(pack.map, a.cell) : '';
    const target = view.pieces.find((p) => p.id === a.secondary);
    const detail = target ? ' + ' + coordinate(pack.map, target.cell) : '';
    const state = step(pack, this.#seat, position(view), a);
    if (state.revision > 2048) throw Error('Recording limit reached.');
    this.#lines.push({
      state,
      order: a,
      ...(start ? { start } : {}),
      text: source + a.label + destination + detail,
      pause: responsePossible(pack, view, a),
    });
  }
  trim(length: number) {
    if (!Number.isInteger(length) || length < 0 || length > this.size)
      throw Error('Invalid plan length.');
    this.#lines.length = length;
  }
  commit(game: Match) {
    if (
      !this.size ||
      game.decision !== this.#seat ||
      game.length !== this.#initial.revision ||
      JSON.stringify(game.view()) !== JSON.stringify(this.#initial)
    )
      throw Error('Position changed. Discard this plan.');
    // Validate a complete prefix on an isolated match. A rejected order can
    // never leave an activation, save or replay partially written.
    const next = Match.restore(this.#pack, game.snapshot());
    let count = 0;
    for (const { order, start, pause } of this.#lines) {
      if (start) next.playUnit(start, order);
      else {
        request(next.view(), order);
        next.play({ revision: next.length, seat: this.#seat, action: order.id });
      }
      count++;
      if (
        pause ||
        next.result ||
        next.decision !== this.#seat ||
        next.view().pending ||
        next.view().round !== this.#initial.round
      )
        break;
    }
    return { next, count, remaining: this.size - count };
  }
}

// Only rewind an uninterrupted, fully observed order from the same human
// turn. Treat an implicit unit selection + first action as one UI gesture.
export function undoTarget(game: Match, seat: Seat, floor: number) {
  const end = game.length;
  const limit = Math.max(floor, game.branch?.revision ?? 0);
  if (end <= limit || game.result || seat !== game.decision) return;
  const now = game.view(seat);
  const before = game.at(end - 1, seat);
  if (
    now.pending ||
    before.pending ||
    before.decision !== seat ||
    now.active !== seat ||
    before.active !== seat ||
    before.round !== now.round
  )
    return;
  const events = game.events(end, end - 1);
  if (
    !events.length ||
    events.some(
      (e) =>
        ![
          'move',
          'guard',
          'finish',
          'face',
          'ability',
          'generate',
          'heal',
          'deploy',
          'tactic',
        ].includes(e.kind),
    )
  )
    return;
  const together = end - 2 >= limit && game.events(end - 1, end - 2)[0]?.kind === 'activate';
  return { revision: end - (together ? 2 : 1), text: required(events[0], 'first event').text };
}

export function undoOrder(pack: Pack, game: Match, seat: Seat, floor: number) {
  const target = undoTarget(game, seat, floor);
  if (!target) throw Error('No safe order to undo.');
  return Match.restore(pack, game.snapshot(target.revision));
}
