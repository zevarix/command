import { required } from '../src/required';
import { pathToFileURL } from 'node:url';
import { choose, decide } from '../src/bot';
import type { Difficulty, Fallback, Provider, Usage } from '../src/bot';
import { apply, create, observe } from '../src/engine';
import { pack, setup } from '../src/pack';
import { hash } from '../src/replay';
import type { Seat } from '../src/types';

const timeoutMs = 1000;
const maxDecisions = 1024;
const round = (n: number) => Number(n.toFixed(4));

export function fixtures(seed: number, left: Difficulty, right: Difficulty) {
  const games = [];
  // Seat, deck and first move are independent factors. Never count an identical
  // rerun of a deterministic policy as extra evidence.
  for (const decks of [
    ['response', 'security'],
    ['security', 'response'],
  ]) {
    for (const first of ['A', 'B'] as const) {
      games.push({ seed, first, decks, bots: { A: left, B: right } });
      if (left !== right) games.push({ seed, first, decks, bots: { A: right, B: left } });
    }
  }
  return games;
}

type Fixture = ReturnType<typeof fixtures>[number];
type Result = Fixture & {
  winner: Seat | null;
  vp: Record<Fixture['first'], number>;
  rounds: number;
  decisions: number;
  stateHash: string;
  fallbacks: number;
};

function results(games: Result[], seat: (g: Result) => Fixture['first']) {
  let wins = 0,
    draws = 0,
    differential = 0;
  const scores = new Map<number, number[]>();
  for (const game of games) {
    const us = seat(game);
    const won = game.winner === us;
    const draw = game.winner === null;
    if (won) wins++;
    if (draw) draws++;
    differential += game.vp[us] - game.vp[us === 'A' ? 'B' : 'A'];
    const group = scores.get(game.seed) ?? [];
    group.push(won ? 1 : draw ? 0.5 : 0);
    scores.set(game.seed, group);
  }
  // Games drawn from the same shuffle are correlated. Estimate uncertainty
  // across whole seed groups, keeping both seats and both initiative orders.
  const points = [...scores.values()].map(
    (group) => group.reduce((s, v) => s + v, 0) / group.length,
  );
  const n = points.length;
  const mean = points.reduce((s, v) => s + v, 0) / n;
  const ss = points.reduce((s, v) => s + (v - mean) ** 2, 0);
  const radius = 1.96 * Math.sqrt(ss / (n * (n - 1)));
  return {
    wins,
    draws,
    losses: games.length - wins - draws,
    meanVpMargin: games.length ? round(differential / games.length) : null,
    score: n ? round(mean) : null,
    approx95:
      n > 1 && ss > 0
        ? [round(Math.max(0, mean - radius)), round(Math.min(1, mean + radius))]
        : null,
  };
}

function timing(ms: number[]) {
  ms.sort((a, b) => a - b);
  function percentile(fraction: number) {
    return round(required(ms[Math.ceil(ms.length * fraction) - 1], 'timing sample'));
  }
  return {
    count: ms.length,
    totalMs: round(ms.reduce((s, v) => s + v, 0)),
    medianMs: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}

function metrics() {
  const durations: number[] = [];
  const faults: Record<Fallback, number> = { invalid: 0, stale: 0, timeout: 0, error: 0 };
  const usage: Usage = {};
  let usageReports = 0;
  return {
    add(ms: number, fallback?: Fallback, cost?: Usage) {
      durations.push(ms);
      if (fallback) faults[fallback]++;
      if (cost) {
        usageReports++;
        for (const key of ['inputTokens', 'outputTokens', 'costUsd'] as const) {
          if (cost[key] !== undefined) usage[key] = (usage[key] ?? 0) + cost[key];
        }
      }
    },
    report: () => ({
      ...timing(durations),
      ...faults,
      fallbacks: Object.values(faults).reduce((s, v) => s + v, 0),
      usageReports,
      usage: usageReports ? usage : null,
    }),
  };
}

export async function benchmark(
  seeds: number,
  left: Difficulty = 'standard',
  right: Difficulty = 'standard',
) {
  const policies = [...new Set([left, right])];
  if (
    !Number.isInteger(seeds) ||
    seeds < 1 ||
    seeds > 256 ||
    policies.some((d) => d !== 'standard' && d !== 'easy')
  ) {
    throw new Error(
      'Usage: tsx scripts/benchmark.ts [1-256 seeds] [standard|easy] [standard|easy]',
    );
  }
  const stats = Object.fromEntries(policies.map((d) => [d, metrics()]));
  const games: Result[] = [];
  const durations: number[] = [];
  const excluded = new Set<number>();
  const cardPlays: Record<string, number> = {};
  const actions: Record<string, number> = {};
  const providers: Record<string, Provider> = {};
  for (const policy of policies) {
    providers[policy] = (view) => ({
      seat: view.self,
      revision: view.revision,
      action: choose(pack, view, policy).id,
    });
  }
  for (let seed = 1; seed <= seeds; seed++) {
    for (const fixture of fixtures(seed, left, right)) {
      const start = performance.now();
      let state = create(pack, setup(seed, fixture.decks, fixture.first));
      let fallbacks = 0;
      while (!state.outcome) {
        if (state.revision >= maxDecisions)
          throw new Error('Decision limit reached for seed ' + seed);
        const view = observe(pack, state, state.decision);
        const policy = view.self === 'A' ? fixture.bots.A : fixture.bots.B;
        const result = await decide(
          view,
          required(providers[policy], 'policy provider'),
          timeoutMs,
        );
        required(stats[policy], 'policy metrics').add(
          result.elapsedMs,
          result.fallback,
          result.usage,
        );
        if (result.fallback) {
          fallbacks++;
          excluded.add(seed);
        }
        const action = required(
          view.legal.find((a) => a.id === result.decision.action),
          'legal bot action',
        );
        state = apply(pack, state, result.decision).state;
        actions[action.kind] = (actions[action.kind] ?? 0) + 1;
        if (action.card) cardPlays[action.card] = (cardPlays[action.card] ?? 0) + 1;
      }
      durations.push(performance.now() - start);
      games.push({
        ...fixture,
        winner: state.outcome.winner,
        vp: { A: required(state.players['A'], 'A').vp, B: required(state.players['B'], 'B').vp },
        rounds: state.round,
        decisions: state.revision,
        stateHash: hash(state),
        fallbacks,
      });
    }
  }
  const scored = games.filter((g) => !excluded.has(g.seed));
  return {
    format: 'command.benchmark/1',
    source: 'offline-built-in',
    ranked: false,
    pack: pack.id + '@' + pack.version,
    rules: pack.rules.id + '@' + pack.rules.version,
    map: pack.map.id + '@' + pack.map.version,
    content: hash(pack),
    runtime: [process.version, process.platform, process.arch].join(' '),
    seeds,
    timeoutMs,
    maxDecisions,
    excludedSeeds: [...excluded],
    scoredGames: scored.length,
    matches: timing(durations),
    decisions: Object.fromEntries(
      policies.map((d) => [d, required(stats[d], 'policy metrics').report()]),
    ),
    results: {
      response: results(scored, (g) => (g.decks[0] === 'response' ? 'A' : 'B')),
      security: results(scored, (g) => (g.decks[0] === 'security' ? 'A' : 'B')),
      firstMover: results(scored, (g) => g.first),
      seatA: results(scored, () => 'A'),
      ...(left === right
        ? {}
        : Object.fromEntries(
            policies.map((d) => [d, results(scored, (g) => (g.bots.A === d ? 'A' : 'B'))]),
          )),
    },
    actions,
    cardPlays,
    games,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , count = '24', left, right] = process.argv;
  const report = await benchmark(Number(count), left as Difficulty, right as Difficulty);
  console.log(JSON.stringify(report));
  if (report.excludedSeeds.length) process.exitCode = 1;
}
