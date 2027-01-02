import { required } from '../required';
import { randomInt, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { Leg, lock, qualifiedPack, type Side } from './leg';

export { lock };
type Pool = 'human' | 'ai';
interface Entrant {
  id: string;
  pool: Pool;
}
type Reason = 'clock' | 'integrity' | 'conduct';
interface Series {
  id: string;
  pool: Pool;
  legs: [Leg, ...Leg[]];
  closed: number[];
  case?: { reporter: string; reason: Reason; ruling?: 'confirm' | 'void' };
}
interface Order {
  match: string;
  leg: number;
  revision: number;
  action: string;
}

function account(leg: Leg, id: string): Side {
  if (leg.players.A === id) return 'A';
  if (leg.players.B === id) return 'B';
  throw Error('Not a participant');
}

function verdict(series: Series) {
  const { legs, closed } = series;
  const results = legs.map((leg, i) =>
    required(leg.result(required(closed[i], 'leg closing time')), 'closed leg result'),
  );
  const last = required(results.at(-1), 'series result');
  const scoreA =
    last.reason === 'completed'
      ? results.reduce(
          (sum, game) =>
            sum + (game.winner === null ? 0.5 : Number(game.winner === legs[0].players.A)),
          0,
        ) / results.length
      : Number(last.winner === legs[0].players.A);
  const held = series.case && !series.case.ruling;
  const counted = last.reason !== 'no contest' && series.case?.ruling !== 'void' && !held;
  return {
    id: series.id,
    pool: series.pool,
    players: legs[0].players,
    results,
    scoreA: last.reason === 'no contest' ? null : scoreA,
    counted,
    review: series.case?.ruling ?? (held ? 'pending' : 'none'),
  };
}

/** Trusted, in-process authority for one closed season. Only give a competitor
 * their own seat handle. The organizer owns the roster, transport and clock. */
export class Competition {
  readonly #pack = qualifiedPack();
  readonly #roster = new Map<string, Pool>();
  readonly #waiting = new Set<string>();
  readonly #active = new Map<string, Series>();
  readonly #finished = new Map<string, Series>();
  readonly #clock: () => number;
  #last = 0;

  constructor(verifiedRoster: Entrant[], clock = () => Math.floor(performance.now())) {
    if (verifiedRoster.length > 8) throw Error('Season full');
    for (const { id, pool } of verifiedRoster) {
      if (
        typeof id !== 'string' ||
        !/^[a-zA-Z0-9_.-]{1,48}$/.test(id) ||
        !['human', 'ai'].includes(pool) ||
        this.#roster.has(id)
      )
        throw Error('Invalid or duplicate competitor');
      this.#roster.set(id, pool);
    }
    this.#clock = clock;
  }

  #now() {
    const at = this.#clock();
    if (!Number.isSafeInteger(at) || at < this.#last) throw Error('Invalid server time');
    this.#last = at;
    return at;
  }

  #finish(series: Series, at: number) {
    const leg = series.legs.at(-1)!;
    if (!leg.result(at)) return;
    const { result, players } = leg.audit(at);
    const { A, B } = players;
    series.closed.push(at);
    if (series.pool === 'ai' && series.legs.length === 1 && result.reason === 'completed') {
      const next = new Leg(this.#pack, leg.seed, { A: B, B: A }, at, leg.limit);
      for (const side of ['A', 'B'] as const) {
        if (leg.lost[side] !== undefined)
          next.record({ at, kind: 'lost', side: side === 'A' ? 'B' : 'A' });
      }
      series.legs.push(next);
      return;
    }
    this.#active.delete(A);
    this.#active.delete(B);
    this.#finished.set(series.id, series);
  }

  // Run on a timer even if no player sends another command.
  tick() {
    const at = this.#now();
    for (const series of new Set(this.#active.values())) this.#finish(series, at);
    return at;
  }

  #join(id: string, pool: Pool, ticket: typeof lock) {
    const at = this.tick();
    if (!isDeepStrictEqual(ticket, lock)) throw Error('Qualified season ticket required');
    if (this.#active.has(id) || this.#waiting.has(id)) throw Error('Already entered');
    const previous = new Set<string>();
    for (const { legs } of this.#finished.values()) {
      const { A, B } = legs[0].players;
      if (A === id) previous.add(B);
      if (B === id) previous.add(A);
    }
    const other = [...this.#waiting].find(
      (name) => this.#roster.get(name) === pool && !previous.has(name),
    );
    if (!other) {
      if (
        ![...this.#roster].some(
          ([name, category]) => name !== id && category === pool && !previous.has(name),
        )
      )
        throw Error('No eligible opponents left');
      this.#waiting.add(id);
      return;
    }
    const players = randomInt(2) ? { A: id, B: other } : { A: other, B: id };
    const leg = new Leg(
      this.#pack,
      randomInt(2 ** 32),
      players,
      at,
      pool === 'human' ? 90_000 : 30_000,
    );
    const series: Series = { id: randomUUID(), pool, legs: [leg], closed: [] };
    this.#waiting.delete(other);
    this.#active.set(other, series);
    this.#active.set(id, series);
  }

  #current(id: string, match: string, leg: number) {
    const at = this.tick();
    const series = this.#active.get(id);
    if (match !== series?.id || series.legs.length !== leg) throw Error('No such active leg');
    const current = series.legs.at(-1)!;
    return { at, series, current, side: account(current, id) };
  }

  #closed(match: string) {
    const series = this.#finished.get(match);
    if (!series) throw Error('Unknown closed series');
    return series;
  }

  // Organizer only. Bind these operations to authenticated sessions, never a
  // player-supplied identity, pool, clock, seed, transcript or result.
  seat(id: string) {
    const pool = this.#roster.get(id);
    if (!pool) throw Error('Unknown competitor');
    return Object.freeze({
      join: (ticket: typeof lock) => this.#join(id, pool, ticket),
      cancel: () => this.#waiting.delete(id),
      read: () => {
        const at = this.tick();
        const series = this.#active.get(id);
        if (!series)
          return { status: this.#waiting.has(id) ? ('waiting' as const) : ('idle' as const) };
        const current = series.legs.at(-1)!;
        const side = account(current, id);
        return {
          status: 'playing' as const,
          match: series.id,
          pool,
          leg: series.legs.length,
          remaining: current.due - at,
          disconnected: current.lost[side] !== undefined,
          view: current.game.view(side),
        };
      },
      order: (input: Order) => {
        const { match, leg, revision, action } = input;
        if (!isDeepStrictEqual(input, { match, leg, revision, action }))
          throw Error('Unexpected order fields');
        const { at, series, current, side } = this.#current(id, match, leg);
        current.record({ at, kind: 'order', command: { revision, seat: side, action } });
        this.#finish(series, at);
      },
      dispute: (match: string, reason: Reason) => {
        const series = this.#closed(match);
        account(series.legs[0], id);
        if (series.case || !['clock', 'integrity', 'conduct'].includes(reason))
          throw Error('Invalid dispute');
        series.case = { reporter: id, reason };
      },
    });
  }

  // Call only on transport events from the organizer.
  connection(id: string, match: string, leg: number, online: boolean) {
    const { at, series, current, side } = this.#current(id, match, leg);
    current.record({ at, kind: online ? 'back' : 'lost', side });
    this.#finish(series, at);
  }

  /** Includes hidden data. The trusted reviewer replays the queue's own
   * evidence independently of either contestant's account of the result. */
  review(match: string) {
    const series = this.#closed(match);
    const legs = series.legs.map((leg, i) =>
      leg.audit(required(series.closed[i], 'leg closing time')),
    );
    return structuredClone({ lock, legs, case: series.case, verdict: verdict(series) });
  }

  rule(match: string, decision: 'confirm' | 'void') {
    const appeal = this.#closed(match).case;
    if (!appeal || appeal.ruling || !['confirm', 'void'].includes(decision))
      throw Error('No eligible review');
    // No manual winner overrides. A broken record can always be voided.
    if (decision === 'confirm') this.review(match);
    appeal.ruling = decision;
  }

  results(pool: Pool) {
    this.tick();
    return structuredClone(
      [...this.#finished.values()].filter((s) => s.pool === pool).map(verdict),
    );
  }

  // Always derive ratings in close order. Voiding an earlier result also
  // corrects every later expected score, without applying a result twice.
  standings(pool: Pool) {
    const table = new Map(
      [...this.#roster]
        .filter(([, p]) => pool === p)
        .map(([id]) => [id, { id, rating: 1500, played: 0 }]),
    );
    for (const { players, counted, scoreA } of this.results(pool)) {
      if (!counted || scoreA === null) continue;
      const a = table.get(players.A)!,
        b = table.get(players.B)!;
      const expected = 1 / (1 + 10 ** ((b.rating - a.rating) / 400));
      const change = Math.round(24 * (scoreA - expected));
      a.rating += change;
      b.rating -= change;
      a.played++;
      b.played++;
    }
    return [...table.values()]
      .map((row) => ({ ...row, provisional: row.played < 3 }))
      .sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
}
