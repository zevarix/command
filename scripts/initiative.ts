/** Paired local experiment. Never writes to the playable pack or produces ranked recordings. */
import { required } from '../src/required';
import { choose } from '../src/bot';
import { create, apply, observe } from '../src/engine';
import { pack, setup } from '../src/pack';
import { hash } from '../src/replay';

const seeds = Number(process.argv[2] ?? 128);
if (!Number.isInteger(seeds) || seeds < 2 || seeds > 512) throw Error('Use 2–512 seeds');
function play(seed: number, first: string, decks: string[], reserve: number) {
  let state = create(pack, setup(seed, decks, first));
  required(state.players[first === 'A' ? 'B' : 'A'], 'second player').cp += reserve;
  while (!state.outcome) {
    if (state.revision >= 1024) throw Error('Overlong match');
    const v = observe(pack, state, state.decision);
    state = apply(pack, state, {
      seat: v.self,
      revision: v.revision,
      action: choose(pack, v).id,
    }).state;
  }
  const winner = state.outcome.winner;
  return {
    first: winner === null ? 0.5 : Number(winner === first),
    response:
      winner === null ? 0.5 : Number(required(state.players[winner], 'winner').deck === 'response'),
    rounds: state.round,
    decisions: state.revision,
  };
}
function interval(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const radius =
    1.96 *
    Math.sqrt(
      values.reduce((a, b) => a + (b - mean) ** 2, 0) / ((values.length - 1) * values.length),
    );
  return { mean, approx95: [mean - radius, mean + radius] };
}
type Game = ReturnType<typeof play>;
type Pair = [Game, Game];
const groups: Pair[][] = [];
for (let seed = 1; seed <= seeds; seed++) {
  const set: Pair[] = [];
  for (const decks of [
    ['response', 'security'],
    ['security', 'response'],
  ]) {
    for (const first of ['A', 'B'])
      set.push([play(seed, first, decks, 0), play(seed, first, decks, 1)]);
  }
  groups.push(set);
}
function summarize(index: 0 | 1) {
  const games = groups.flat().map((pair) => pair[index]);
  const bySeed = (key: keyof (typeof games)[number]) =>
    interval(groups.map((g) => g.reduce((sum, pair) => sum + pair[index][key], 0) / g.length));
  return {
    games: games.length,
    wins: games.filter((g) => g.first === 1).length,
    draws: games.filter((g) => g.first === 0.5).length,
    initiative: bySeed('first'),
    response: bySeed('response'),
    rounds: bySeed('rounds'),
    decisions: bySeed('decisions'),
  };
}
const difference = interval(
  groups.map((g) => g.reduce((s, p) => s + p[1].first - p[0].first, 0) / g.length),
);
console.log(
  JSON.stringify(
    {
      pack: hash(pack),
      seeds,
      baseline: summarize(0),
      secondSeatExtraOpeningPoint: summarize(1),
      difference,
    },
    null,
    2,
  ),
);
