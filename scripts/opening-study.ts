/** Offline, paired experiments only. No alternate state is saved as a v1 recording. */
import { required } from '../src/required';
import { pathToFileURL } from 'node:url';
import { choose } from '../src/bot';
import { apply, create, observe } from '../src/engine';
import { pack, setup } from '../src/pack';
import { hash } from '../src/replay';
import { fixtures } from './benchmark';

type Fixture = ReturnType<typeof fixtures>[number];
const other = (seat: string) => (seat === 'A' ? 'B' : 'A');
const rounded = (value: number) => Number(value.toFixed(6));
const mean = (values: number[]) => values.reduce((sum, n) => sum + n, 0) / values.length;

export function play(fixture: Fixture, bonus: 0 | 1) {
  const { seed, decks, first, bots } = fixture;
  const second = other(first);
  let state = create(pack, setup(seed, decks, first));
  required(state.players[second], 'second player').cp += bonus;
  const start = [
    required(state.players[first], 'opening player').cp,
    required(state.players[second], 'second player').cp,
  ];
  const opening: string[] = [];
  let secondDeploys = 0,
    passes = 0,
    passesWithPlay = 0;
  let secondCard = '',
    firstCard = '',
    secondColumn = '';
  let secondBank = 0,
    secondD4 = 0;
  const relay = pack.map.tiles.indexOf('relay');
  while (!state.outcome) {
    if (state.revision >= 1024) throw Error('Decision limit for seed ' + seed);
    const view = observe(pack, state, state.decision);
    const bot = view.self === 'A' ? bots.A : bots.B;
    const action = choose(pack, view, bot);
    if (state.round === 1) {
      const col =
        action.cell === undefined ? '' : String.fromCharCode(65 + (action.cell % pack.map.width));
      const square =
        action.cell === undefined ? '' : '@' + col + (1 + Math.floor(action.cell / pack.map.width));
      opening.push(view.self + ' ' + (action.card ?? action.kind) + square);
      if (action.kind === 'pass') {
        passes++;
        if (view.legal.some((a) => a.kind !== 'pass')) passesWithPlay++;
        if (state.passes === 1)
          secondBank = Math.min(
            pack.rules.bank,
            required(state.players[second], 'second player').cp,
          );
      }
      if (action.kind === 'deploy') {
        if (view.self === second) {
          secondDeploys++;
          secondCard ||= required(action.card, 'deployed card');
          secondColumn ||= col;
        } else firstCard ||= required(action.card, 'deployed card');
      }
    }
    const next = apply(pack, state, {
      seat: view.self,
      revision: view.revision,
      action: action.id,
    });
    if (state.round === 2 && next.events.some((e) => e.kind === 'score' && e.cell === relay)) {
      secondD4 = Number(
        state.pieces.some((piece) => piece.cell === relay && piece.owner === second),
      );
    }
    state = next.state;
  }
  const winner = state.outcome.winner;
  return {
    start,
    opening,
    firstCard,
    secondCard,
    secondColumn,
    secondDeploys,
    secondBank,
    passes,
    passesWithPlay,
    secondD4,
    firstScore: winner === null ? 0.5 : Number(winner === first),
    responseScore:
      winner === null ? 0.5 : Number(required(state.players[winner], 'winner').deck === 'response'),
    firstVpMargin:
      required(state.players[first], 'opening player').vp -
      required(state.players[second], 'second player').vp,
    rounds: state.round,
    decisions: state.revision,
    stateHash: hash(state),
  };
}

export function pairedSeed(seed: number) {
  return [
    ...fixtures(seed, 'standard', 'standard'),
    ...fixtures(seed, 'easy', 'easy'),
    ...fixtures(seed, 'standard', 'easy'),
  ].map((fixture) => {
    const { first, bots } = fixture;
    const policy = first === 'A' ? [bots.A, bots.B] : [bots.B, bots.A];
    return {
      fixture,
      order: policy.join('/'),
      baseline: play(fixture, 0),
      challenger: play(fixture, 1),
    };
  });
}

type Pair = ReturnType<typeof pairedSeed>[number];
type Game = ReturnType<typeof play>;

function describe(games: Game[]) {
  const average = (
    key: keyof Pick<
      Game,
      | 'firstScore'
      | 'responseScore'
      | 'firstVpMargin'
      | 'secondDeploys'
      | 'secondBank'
      | 'passes'
      | 'passesWithPlay'
      | 'secondD4'
      | 'rounds'
    >,
  ) => rounded(mean(games.map((g) => g[key])));
  function frequencies(key: 'firstCard' | 'secondCard' | 'secondColumn') {
    const counts: Record<string, number> = {};
    for (const g of games) {
      const id = g[key] || 'none';
      counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }
  return {
    games: games.length,
    firstWDL: [1, 0.5, 0].map((s) => games.filter((g) => g.firstScore === s).length),
    firstScore: average('firstScore'),
    firstVpMargin: average('firstVpMargin'),
    responseScore: average('responseScore'),
    rounds: average('rounds'),
    roundOne: {
      passes: average('passes'),
      passesWithPlay: average('passesWithPlay'),
      secondDeploys: average('secondDeploys'),
      secondBank: average('secondBank'),
      firstCard: frequencies('firstCard'),
      secondCard: frequencies('secondCard'),
      secondColumn: frequencies('secondColumn'),
    },
    roundTwoSecondScoresD4: average('secondD4'),
  };
}

// Pair before averaging. Mirrors and policy swaps from one shuffle stay together.
export function interval(values: number[]) {
  const center = mean(values);
  const variance = mean(values.map((v) => (v - center) ** 2));
  if (values.length < 2 || !variance) return { mean: rounded(center), approx95: null };
  const radius = 1.96 * Math.sqrt(variance / (values.length - 1));
  return { mean: rounded(center), approx95: [rounded(center - radius), rounded(center + radius)] };
}

function summarize(groups: Pair[][]) {
  const all = groups.flat();
  const first = (key: 'baseline' | 'challenger') =>
    interval(groups.map((group) => mean(group.map((pair) => pair[key].firstScore))));
  const difference = (
    key: 'firstScore' | 'firstVpMargin' | 'responseScore' | 'passes' | 'secondDeploys' | 'secondD4',
  ) =>
    interval(
      groups.map((group) => mean(group.map((pair) => pair.challenger[key] - pair.baseline[key]))),
    );
  return {
    pairs: all.length,
    seeds: groups.length,
    baseline: describe(all.map((p) => p.baseline)),
    challenger: describe(all.map((p) => p.challenger)),
    baselineFirst: first('baseline'),
    challengerFirst: first('challenger'),
    pairedChange: {
      firstScore: difference('firstScore'),
      firstVpMargin: difference('firstVpMargin'),
      responseScore: difference('responseScore'),
      passes: difference('passes'),
      secondDeploys: difference('secondDeploys'),
      secondD4: difference('secondD4'),
    },
    changedWinnerOrDraw: all.filter((p) => p.baseline.firstScore !== p.challenger.firstScore)
      .length,
    changedSecondCard: all.filter((p) => p.baseline.secondCard !== p.challenger.secondCard).length,
  };
}

export function study(start = 129, count = 128, details = false) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 256 ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    start + count - 1 > 0xffffffff
  )
    throw Error('Use a valid seed range and 1–256 seeds');
  const groups = Array.from({ length: count }, (_, i) => pairedSeed(start + i));
  const filter = (predicate: (p: Pair) => boolean) =>
    summarize(groups.map((g) => g.filter(predicate)));
  const orders = [...new Set(required(groups[0], 'first seed group').map((p) => p.order))];
  return {
    format: 'command.openings/1',
    ranked: false,
    content: hash(pack),
    rules: pack.rules.id + '@' + pack.rules.version,
    start,
    count,
    games: groups.flat().length * 2,
    perOrder: Object.fromEntries(orders.map((o) => [o, filter((p) => p.order === o)])),
    mixed: filter((p) => p.fixture.bots.A !== p.fixture.bots.B),
    ...(details ? { groups } : {}),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , start = '129', count = '128', option] = process.argv;
  if ((option !== undefined && option !== '--details') || process.argv.length > 5) {
    throw Error('Usage: tsx scripts/opening-study.ts [start] [count] [--details]');
  }
  console.log(JSON.stringify(study(Number(start), Number(count), option === '--details'), null, 2));
}
