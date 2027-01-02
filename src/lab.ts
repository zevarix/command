import { embedded } from './autosave';
import { choose } from './bot';
import { apply, create, observe } from './engine';
import { directionalPack } from './facing';
import { loadManifest, type Manifest } from './manifest';
import { isOpponent, type Difficulty } from './opponents';
import { setup } from './pack';
import { hash } from './replay';
import type { Pack } from './types';
import { skirmishPack, type TurnMode, type VictoryOptions } from './victory';

export const maxSeeds = 32;
export interface LabOptions extends VictoryOptions {
  decks: [string, string];
  bots: [Difficulty, Difficulty];
  turns: TurnMode;
  armor: 'standard' | 'facing';
  trial: boolean;
  seed: number;
  count: number;
}
type Side = 'A' | 'B';
export interface LabGame {
  seed: number;
  first: Side;
  decks: [string, string];
  winner: Side | null;
  reason: string;
  rounds: number;
  orders: number;
}
export interface LabReport {
  format: 'command.lab/1';
  pack: string;
  custom?: Manifest;
  content: string;
  rules: string;
  options: LabOptions;
  games: LabGame[];
  summary: ReturnType<typeof summarize>;
}
export function summarize(games: LabGame[]) {
  let first = 0,
    second = 0,
    draws = 0,
    rounds = 0;
  const wins = { A: 0, B: 0 };
  const factions: Record<string, number> = {};
  for (const game of games) {
    rounds += game.rounds;
    for (const deck of game.decks) factions[deck] ??= 0;
    if (!game.winner) {
      draws++;
      continue;
    }
    wins[game.winner]++;
    const deck = game.decks[game.winner === 'A' ? 0 : 1];
    factions[deck] = (factions[deck] ?? 0) + 1;
    if (game.winner === game.first) first++;
    else second++;
  }
  return {
    first,
    second,
    draws,
    wins,
    factions,
    firstShare: games.length ? (first + draws / 2) / games.length : null,
    meanRounds: games.length ? rounds / games.length : null,
  };
}
function integer(n: number, lo: number, hi: number) {
  if (!Number.isSafeInteger(n) || n < lo || n > hi)
    throw Error('Choose a whole number from ' + lo + ' to ' + hi + '.');
}
function scenario(base: Pack, o: LabOptions) {
  integer(o.seed, 0, 0xffffffff);
  integer(o.count, 1, maxSeeds);
  integer(o.rounds, 1, 20);
  integer(o.goal, 1, 30);
  if (
    o.decks.length !== 2 ||
    !o.decks.every((k) => Object.hasOwn(base.decks, k)) ||
    o.bots.length !== 2 ||
    !o.bots.every(isOpponent)
  )
    throw Error('Choose two decks and two computer opponents.');
  if (
    !['classic', 'full', 'reinforce'].includes(o.turns) ||
    !['vp', 'elimination'].includes(o.mode) ||
    !['standard', 'facing'].includes(o.armor) ||
    typeof o.trial !== 'boolean'
  )
    throw Error('Unknown lab settings.');
  const custom = embedded(base);
  const victory = { mode: o.mode, rounds: o.rounds, goal: o.goal };
  const facing = o.armor === 'facing';
  if (!custom) {
    const pack = skirmishPack(facing ? directionalPack(base) : base, victory, o.turns, o.trial);
    return { pack };
  }
  if (o.trial) throw Error('The trial is only available for bundled maps.');
  // Validate and copy the saved Workshop draft. Lab variants have a private
  // simulation identity and can never reach the recording or save resolver.
  const pack = loadManifest(custom);
  pack.rules = {
    ...pack.rules,
    id: 'command.lab.workshop',
    goal: o.goal,
    rounds: o.rounds,
    ...(o.mode === 'elimination' ? { elimination: true } : {}),
    ...(o.turns === 'classic' ? {} : { turns: o.turns }),
  };
  return { pack: facing ? directionalPack(pack) : pack, custom };
}

export function gamesPerSeed(decks: [string, string]) {
  // Identical decks make the swapped assignment an exact duplicate.
  return decks[0] === decks[1] ? 2 : 4;
}

// Yield after every order. The interactive caller sets a time budget per
// frame and can cancel before another simulation step starts.
export function* simulate(
  base: Pack,
  options: LabOptions,
): Generator<LabGame | undefined, LabReport> {
  const o = structuredClone(options);
  const { pack, custom } = scenario(base, o);
  const games: LabGame[] = [];
  for (let i = 0; i < o.count; i++) {
    const seed = (o.seed + i) >>> 0;
    for (let swap = 0; swap < gamesPerSeed(o.decks) / 2; swap++) {
      const [x, y] = o.decks;
      const decks: [string, string] = swap ? [y, x] : [x, y];
      for (const first of ['A', 'B'] as const) {
        let s = create(pack, setup(seed, decks, first));
        while (!s.outcome) {
          if (s.revision >= 2048) throw Error('Order limit reached for seed ' + seed + '.');
          const seat = s.decision;
          const a = choose(pack, observe(pack, s, seat), o.bots[seat === 'A' ? 0 : 1]);
          s = apply(pack, s, { seat, revision: s.revision, action: a.id }).state;
          yield;
        }
        const game: LabGame = {
          seed,
          first,
          decks,
          winner: s.outcome.winner as Side | null,
          rounds: s.round,
          orders: s.revision,
          reason: s.outcome.reason,
        };
        games.push(game);
        yield game;
      }
    }
  }
  return {
    format: 'command.lab/1',
    pack: pack.id + '@' + pack.version,
    ...(custom ? { custom } : {}),
    content: hash(pack),
    rules: pack.rules.id + '@' + pack.rules.version,
    options: o,
    games,
    summary: summarize(games),
  };
}
