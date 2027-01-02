import { decide, type Fallback, type Usage } from '../bot';
import { startLocalMatch, type SeatResponse, type Submission } from '../local-api';
import { pack, setup } from '../pack';
import { hash } from '../replay';
import type { Decision, Event, Kind, Observation, Outcome, Seat } from '../types';
import { fields, observation } from '../connected/wire';
import { required } from '../required';
import { rush, tactical } from './policies';

/** One trusted call per decision. Adapters own model credentials and must disable retries. */
export type Controller =
  | 'tactical'
  | 'rush'
  | {
      kind: 'local' | 'paid';
      request: (view: Observation, signal: AbortSignal, history: readonly Event[]) => unknown;
    };
interface Options {
  seeds: readonly number[];
  controllers?: readonly [Controller, Controller];
  timeoutMs?: number;
  paid?: { allow: true; maxRequests: number };
}
type Side = 'left' | 'right';
type Row = Decision & {
  controller: Side;
  round: number;
  kind: Kind;
  legalCount: number;
  elapsedMs: number;
  failure: Fallback | null;
  usage: Usage | null;
  acceptedRevision: number;
  events: string[];
};
interface Game {
  seed: number;
  first: Seat;
  seats: Record<Seat, Side>;
  decisions: Row[];
  result: Outcome | null;
  trace: string;
  vp: Record<Seat, number>;
}

const content = hash(pack);
const protocol = 'command.seat/1';
const maxDecisions = 1024;

function seatResponse(
  value: unknown,
): value is Pick<SeatResponse, 'format' | 'match' | 'content' | 'view' | 'history'> {
  return (
    fields(value) &&
    value['format'] === protocol &&
    typeof value['match'] === 'string' &&
    value['content'] === content &&
    observation(value['view']) &&
    Array.isArray(value['history'])
  );
}

// Only this transport sees a seat credential. Match IDs and authorization
// headers never enter model inputs or the private comparison report.
function connect(host: Awaited<ReturnType<typeof startLocalMatch>>) {
  let match: string | undefined;
  async function exchange(seat: Seat, move?: Decision): Promise<unknown> {
    const body = move && ({ ...move, match: match!, content } satisfies Submission);
    const result = await fetch(host.origin + (move ? '/v1/decision' : '/v1/seat'), {
      method: move ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        Authorization: 'Bearer ' + host.tokenFor(seat),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!result.ok) throw Error('Local seat unavailable');
    const response: unknown = await result.json();
    return response;
  }
  return {
    async read(seat: Seat, revision: number) {
      const state = await exchange(seat);
      if (!seatResponse(state)) throw Error('Incompatible seat');
      match ??= state.match;
      if (
        !match ||
        state.match !== match ||
        state.view.self !== seat ||
        state.view.revision !== revision
      )
        throw Error('Incompatible seat');
      return state;
    },
    async play(move: Decision) {
      const receipt = await exchange(move.seat, move);
      if (!fields(receipt) || receipt['revision'] !== move.revision + 1)
        throw Error('Invalid receipt');
      return move.revision + 1;
    },
  };
}

// Snapshot the policy and billing mode once. Changing the input object during
// a run cannot silently raise the ceiling or reclassify a paid controller.
function policy(value: Controller) {
  if (value === 'tactical' || value === 'rush')
    return { kind: value, request: value === 'tactical' ? tactical : rush } as const;
  const { kind, request } = value;
  if ((kind !== 'local' && kind !== 'paid') || typeof request !== 'function')
    throw Error('Invalid controller');
  return { kind, request };
}

/** Unranked, on the owner's machine. Nothing starts on import. */
export async function runControllers(options: Options) {
  const seeds = [...options.seeds];
  const timeoutMs = options.timeoutMs ?? 1000;
  if (
    seeds.length < 1 ||
    seeds.length > 32 ||
    new Set(seeds).size !== seeds.length ||
    seeds.some((seed) => !Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff)
  )
    throw Error('Expected 1–32 distinct unsigned 32-bit seeds');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000)
    throw Error('Invalid deadline');
  const [left, right] = options.controllers ?? ['tactical', 'rush'];
  const policies = { left: policy(left), right: policy(right) };
  const metered = Object.values(policies).some((p) => p.kind === 'paid');
  const maxRequests = options.paid?.maxRequests ?? 0;
  if (
    metered &&
    (options.paid?.allow !== true ||
      !Number.isInteger(maxRequests) ||
      maxRequests < 1 ||
      maxRequests > 4096)
  )
    throw Error('Paid requests require explicit consent and a limit of 1–4096');
  let paidRequests = 0;
  const games: Game[] = [];
  const excluded = new Set<number>();
  const decks = ['response', 'security'];
  let stopped: 'budget' | null = null;

  async function play(seed: number, first: Seat, seats: Game['seats']) {
    const host = await startLocalMatch(pack, setup(seed, decks, first));
    const decisions: Row[] = [];
    try {
      const client = connect(host);
      let state = await client.read(first, 0);
      while (!state.view.outcome) {
        const { view, history } = state;
        if (view.revision >= maxDecisions) throw Error('Decision limit exceeded');
        const controller = required(seats[view.self], 'controller seat');
        const { kind, request } = policies[controller];
        if (kind === 'paid') {
          if (paidRequests >= maxRequests) {
            stopped = 'budget';
            excluded.add(seed);
            break;
          }
          paidRequests++; // Reserve before invocation, including faults and timeouts.
        }
        const previous = history.length;
        const { decision, elapsedMs, fallback, usage } = await decide(
          view,
          (input, signal) => request(input, signal, history),
          timeoutMs,
        );
        if (fallback) excluded.add(seed);
        const action = view.legal.find((a) => a.id === decision.action)!;
        const acceptedRevision = await client.play(decision);
        state = await client.read(view.self, acceptedRevision);
        if (!state.view.outcome && state.view.decision !== view.self)
          state = await client.read(state.view.decision, acceptedRevision);
        decisions.push({
          ...decision,
          controller,
          round: view.round,
          kind: action.kind,
          legalCount: view.legal.length,
          elapsedMs,
          failure: fallback ?? null,
          usage: usage ?? null,
          acceptedRevision,
          events: state.history.slice(previous).map((e) => e.kind),
        });
      }
      const { outcome, players } = state.view;
      // Only accepted inputs affect replay. Exclude wall time and optional telemetry.
      const commands = decisions.map(({ seat, revision, action }) => ({ seat, revision, action }));
      const trace = hash({ content, seed, first, decks, commands });
      games.push({
        seed,
        first,
        seats,
        decisions,
        trace,
        result: outcome ?? null,
        vp: { A: required(players['A'], 'player A').vp, B: required(players['B'], 'player B').vp },
      });
    } finally {
      await host.close();
    }
  }

  schedule: for (const seed of seeds) {
    for (const first of ['A', 'B']) {
      for (const seats of [
        { A: 'left', B: 'right' },
        { A: 'right', B: 'left' },
      ] as const) {
        await play(seed, first, seats);
        if (stopped) break schedule;
      }
    }
  }
  const scored = games.filter((game) => !excluded.has(game.seed));
  function summary(side: Side) {
    const rows = games.flatMap((g) => g.decisions.filter((d) => d.controller === side));
    const latency = rows.map((row) => row.elapsedMs).sort((a, b) => a - b);
    const failures = { invalid: 0, stale: 0, timeout: 0, error: 0 };
    for (const row of rows) if (row.failure) failures[row.failure]++;
    const wins = scored.filter((g) => g.result?.winner && g.seats[g.result.winner] === side).length;
    const draws = scored.filter((g) => g.result?.winner === null).length;
    return {
      kind: policies[side].kind,
      wins,
      draws,
      losses: scored.length - wins - draws,
      decisions: rows.length,
      failures,
      p95Ms: latency[Math.ceil(latency.length * 0.95) - 1] ?? null,
    };
  }
  return {
    format: 'command.controllers/1',
    protocol,
    ranked: false,
    private: true,
    pack: pack.id + '@' + pack.version,
    rules: pack.rules.id + '@' + pack.rules.version,
    map: pack.map.id + '@' + pack.map.version,
    content,
    decks,
    seeds,
    timeoutMs,
    maxDecisions,
    paidRequests,
    maxRequests: metered ? maxRequests : 0,
    stopped,
    excludedSeeds: [...excluded],
    scoredGames: scored.length,
    left: summary('left'),
    right: summary('right'),
    games,
  };
}
