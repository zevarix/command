import { required } from '../src/required';
import { pathToFileURL } from 'node:url';
import { choose } from '../src/bot';
import { apply, create, observe } from '../src/engine';
import { directionalPack } from '../src/facing';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { second } from '../src/second-pack';
import { skirmishPack, victoryOptions } from '../src/victory';

type Sample = 'vp' | 'elimination' | 'directional' | 'holdout';
type Arm = 'baseline' | 'historical' | 'forecast' | 'playtest' | 'per-round';
type Board = 'relay' | 'wind';
const packs = { relay: pack, wind: loadManifest(second) };

export function shuffles(sample: Sample): number[] {
  const batch = (n: number, factor: number, offset: number) =>
    Array.from({ length: n }, (_, i) => (Math.imul(i + 1, factor) + offset) >>> 0);
  if (sample === 'directional') return batch(128, 1, 1000);
  if (sample === 'elimination') return batch(80, 2654435761, 9387126);
  if (sample === 'holdout') return batch(160, 2246822519, 9387126);
  return batch(160, 2654435761, 20261231).concat(batch(192, 2246822519, 3879093));
}

// Only the playtest arm uses the live preset unchanged. Experimental
// interventions stay inside this process, outside saves and recordings.
function scenario(board: Board, sample: Sample, arm: Arm) {
  const base = packs[board];
  const settings = victoryOptions(base);
  const elimination = sample === 'elimination' || sample === 'holdout';
  if (elimination) {
    settings.mode = 'elimination';
    settings.rounds = 20;
  }
  const facing = sample === 'directional';
  const adjusted = arm === 'historical';
  const perRound = arm === 'per-round';
  const preset = arm === 'playtest' || perRound;
  const forecast = arm === 'forecast' || preset;
  if (perRound && sample !== 'elimination') throw Error('Expected original Elimination shuffles');
  if (sample === 'holdout' && !forecast)
    throw Error('Holdout is reserved for forecasting Tactical');
  if (facing && forecast) throw Error('Directional armor has no live balance preset');
  const content = skirmishPack(facing ? directionalPack(base) : base, settings, 'full', preset);
  const windVP = board === 'wind' && !elimination;
  if (adjusted && windVP) {
    const lanes = [1, 2, 4, 5];
    content.map = { ...content.map, deployment: { A: lanes, B: lanes.map((x) => x + 28) } };
  }
  return {
    content,
    forecast,
    perRound,
    hiddenGuard: adjusted && elimination,
    bonus: adjusted && !elimination ? (windVP ? 2 : 1) : 0,
  };
}

type Side = 'A' | 'B';
function game(config: ReturnType<typeof scenario>, seed: number, first: Side, swap: boolean) {
  const { content, forecast, perRound, hiddenGuard, bonus } = config;
  const other = first === 'A' ? 'B' : 'A';
  const decks = Object.keys(content.decks);
  let state = create(content, setup(seed, swap ? decks.reverse() : decks, first));
  if (bonus) {
    state = structuredClone(state);
    required(state.players[other], 'second player').cp += bonus;
  }
  let guardedAt = 0;
  let lostFirst = 0,
    lostSecond = 0;
  while (!state.outcome) {
    const { decision: seat, round, revision } = state;
    if (revision >= 2048) throw Error('Unfinished game for seed ' + seed);
    const action = choose(content, observe(content, state, seat), 'standard', forecast);
    // The original experiment applied Guard *after* the bot picked a
    // target. Even a redundant Guard spent the allowance in that study.
    if (
      hiddenGuard &&
      seat === first &&
      action.kind === 'attack' &&
      (action.damage ?? 0) > 1 &&
      guardedAt !== round
    ) {
      state = structuredClone(state);
      required(
        state.pieces.find((p) => p.id === action.target),
        'attack target',
      ).guard = true;
      guardedAt = round;
    }
    const next = apply(content, state, { revision, seat, action: action.id }).state;
    if (round <= 3 && next.pieces.length < state.pieces.length) {
      for (const piece of state.pieces) {
        if (next.pieces.some((p) => p.id === piece.id)) continue;
        if (piece.owner === first) lostFirst++;
        else lostSecond++;
      }
    }
    // Restore the pre-playtest rule in the forecast sensitivity check only.
    // apply() produced a fresh state before either bot sees the next round.
    if (perRound && next.round !== round) delete next.autoGuardUsed;
    state = next;
  }
  const winner = state.outcome.winner;
  return { first, swap, winner, rounds: state.round, lostFirst, lostSecond };
}

export function quartet(board: Board, sample: Sample, arm: Arm, seed: number) {
  const config = scenario(board, sample, arm);
  const games = [];
  for (const first of ['A', 'B'] as const) {
    for (const swap of [false, true]) games.push(game(config, seed, first, swap));
  }
  return { board, sample, arm, seed, games };
}

type Quartet = ReturnType<typeof quartet>;
const mean = (numbers: number[]) => numbers.reduce((x, y) => x + y, 0) / numbers.length;
const round = (n: number) => Number(n.toFixed(3));
const score = (q: Quartet) =>
  mean(q.games.map((g) => (!g.winner ? 0.5 : g.winner === g.first ? 1 : 0)));

// Estimate variability across shuffles. Four seat/deck permutations of one
// shuffle are a single cluster, never four independent observations.
export function estimate(values: number[]) {
  const n = values.length;
  const avg = mean(values);
  const ss = values.reduce((sum, x) => sum + (x - avg) ** 2, 0);
  return {
    percent: round(avg * 100),
    halfWidth95: n < 2 ? null : round(196 * Math.sqrt(ss / (n * (n - 1)))),
  };
}

function summarize(groups: Quartet[]) {
  const games = groups.flatMap((q) => q.games);
  const { board, arm } = required(groups[0], 'first quartet');
  const [alpha, beta] = Object.keys(packs[board].decks);
  if (alpha === undefined || beta === undefined) throw Error('Expected two decks');
  const winners = games.filter((g) => g.winner !== null);
  const draws = games.length - winners.length;
  const wonFirst = winners.filter((g) => g.winner === g.first).length;
  const wonA = winners.filter((g) => g.winner === 'A').length;
  const wonAlpha = winners.filter((g) => g.winner === (g.swap ? 'B' : 'A')).length;
  return {
    arm,
    games: games.length,
    first: wonFirst,
    second: winners.length - wonFirst,
    draws,
    drawPercent: round((100 * draws) / games.length),
    seatWins: { A: wonA, B: winners.length - wonA },
    deckWins: { [alpha]: wonAlpha, [beta]: winners.length - wonAlpha },
    firstShare: estimate(groups.map(score)),
    meanRounds: round(mean(games.map((g) => g.rounds))),
    meanLostThroughRound3: {
      first: round(mean(games.map((g) => g.lostFirst))),
      second: round(mean(games.map((g) => g.lostSecond))),
    },
  };
}

export function compare(pairs: [Quartet, Quartet][]) {
  if (!pairs[0]) throw Error('Expected at least one matched shuffle');
  const [{ sample, board, arm: control }, { arm: trial }] = pairs[0];
  const seen = new Set<number>();
  for (const [a, b] of pairs) {
    if (
      a.seed !== b.seed ||
      seen.has(a.seed) ||
      a.arm !== control ||
      b.arm !== trial ||
      a.board !== board ||
      b.board !== board ||
      a.sample !== sample ||
      b.sample !== sample
    )
      throw Error('Mismatched or duplicate shuffle');
    seen.add(a.seed);
  }
  return {
    board,
    sample,
    seeds: pairs.length,
    control: summarize(pairs.map(([a]) => a)),
    trial: summarize(pairs.map(([, b]) => b)),
    pairedShift: estimate(pairs.map(([a, b]) => score(b) - score(a))),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const full = args.includes('--full');
  const details = args.includes('--pairs');
  if (
    args.some((a) => !['--full', '--pairs', '--historical', '--forecast'].includes(a)) ||
    (args.includes('--historical') && args.includes('--forecast'))
  )
    throw Error('Usage: npm run study:balance -- [--full] [--pairs] [--historical | --forecast]');
  for (const sample of ['holdout', 'elimination', 'vp', 'directional'] as const) {
    const arms: [Arm, Arm][] = [];
    if (!args.includes('--forecast') && sample !== 'holdout') arms.push(['baseline', 'historical']);
    if (!args.includes('--historical') && sample !== 'directional') {
      arms.push(['forecast', 'playtest']);
      if (sample === 'elimination') arms.push(['forecast', 'per-round']);
    }
    for (const board of ['relay', 'wind'] as const) {
      // Reuse the identical control across both forecast interventions.
      const controls = new Map<number, Quartet>();
      for (const [control, trial] of arms) {
        const pairs: [Quartet, Quartet][] = [];
        const seeds = shuffles(sample);
        for (const seed of full ? seeds : seeds.slice(0, 2)) {
          const a = controls.get(seed) ?? quartet(board, sample, control, seed);
          if (sample === 'elimination' && control === 'forecast') controls.set(seed, a);
          const b = quartet(board, sample, trial, seed);
          if (details) console.log(JSON.stringify({ seed, arms: [a, b] }));
          pairs.push([a, b]);
        }
        console.log(JSON.stringify({ full, ...compare(pairs) }));
      }
    }
  }
}
