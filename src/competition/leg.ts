import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pack, setup } from '../pack';
import { Match } from '../replay';
import type { Decision, Pack } from '../types';

// The trusted tournament host controls both the build and the allowlist. A
// fingerprint supplied by a player never selects executable code or a deck.
export const lock = Object.freeze({
  format: 'command.ranked/1',
  season: 'relay-1',
  pack: 'stargazer.foundations@0.1.0',
  rules: 'command.duel@1',
  map: 'relay-07@1',
  content: '911261e8b1c1c2b2fb489c066d531ec3fd6cc20f6537ec90324d0e10786940fc',
  sources: '0d5ede2f2f05dcad0e59676ba48b3e7b8b0502d85bc81a0ebdca734308def56e',
});

function sha(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function qualifiedPack() {
  const files = [
    'balance',
    'engine',
    'rules/setup',
    'rules/choices',
    'rules/elimination',
    'rules/cards',
    'required',
    'geometry',
    'facing',
    'replay',
    'pack',
  ];
  const sources = files.map((path) =>
    readFileSync(new URL('../' + path + '.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
  );
  const copy = structuredClone(pack);
  if (sha(sources) !== lock.sources || sha(copy) !== lock.content)
    throw Error('Ranked build needs qualification');
  return copy;
}

export type Side = 'A' | 'B';
type Entry =
  | { at: number; kind: 'order'; command: Decision }
  | { at: number; kind: 'lost' | 'back'; side: Side };
interface Verdict {
  winner: string | null;
  reason: 'completed' | 'idle' | 'disconnect' | 'no contest';
}

// Only the trusted host owns a Leg. Never send the tape, seed or clock log
// across the seat boundary. All times are monotonic server milliseconds.
export class Leg {
  readonly game: Match;
  readonly entries: Entry[] = [];
  readonly lost: Partial<Record<Side, number>> = {};
  readonly drops = { A: 0, B: 0 };
  due: number;
  constructor(
    readonly pack: Pack,
    readonly seed: number,
    readonly players: Record<Side, string>,
    readonly start: number,
    readonly limit: number,
  ) {
    this.game = new Match(pack, setup(seed));
    this.due = start + limit;
  }

  deadline(side: Side) {
    return Math.min(this.lost[side] ?? Infinity, this.game.decision === side ? this.due : Infinity);
  }

  result(at: number): Verdict | undefined {
    const final = this.game.result;
    if (final)
      return {
        winner: final.winner ? this.players[final.winner as Side] : null,
        reason: 'completed',
      };
    const a = this.deadline('A'),
      b = this.deadline('B');
    if (at < Math.min(a, b)) return;
    if (a === b) return { winner: null, reason: 'no contest' };
    const loser = a < b ? 'A' : 'B';
    return {
      winner: this.players[loser === 'A' ? 'B' : 'A'],
      reason: this.lost[loser] === undefined ? 'idle' : 'disconnect',
    };
  }

  record(event: Entry) {
    const { at } = event;
    if (at < (this.entries.at(-1)?.at ?? this.start) || this.result(at))
      throw Error('Expired decision');
    if (event.kind === 'order') {
      if (this.lost[this.game.decision as Side] !== undefined)
        throw Error('Reconnect before playing');
      this.game.play(event.command);
      this.due = at + this.limit;
    } else if (event.kind === 'lost') {
      if (this.lost[event.side] !== undefined) throw Error('Already disconnected');
      this.lost[event.side] = at + (++this.drops[event.side] > 3 ? 0 : 20_000);
    } else {
      if (this.lost[event.side] === undefined) throw Error('Already connected');
      delete this.lost[event.side];
    }
    this.entries.push(event);
  }

  // Rebuild both the clock and every engine step before counting a result.
  audit(at: number) {
    const check = new Leg(this.pack, this.seed, this.players, this.start, this.limit);
    for (const event of this.entries) check.record(event);
    const result = check.result(at);
    const tape = this.game.exportPrivate();
    if (
      !result ||
      this.game.branch ||
      !isDeepStrictEqual(check.game.exportPrivate(), tape) ||
      !isDeepStrictEqual(result, this.result(at))
    )
      throw Error('Adjudication failed');
    return {
      result,
      tape,
      players: this.players,
      start: this.start,
      end: at,
      limit: this.limit,
      entries: this.entries,
    };
  }
}
