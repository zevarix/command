import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capture, cloudbreak } from '../src/autosave';
import { choose } from '../src/bot';
import { gamesPerSeed, maxSeeds, simulate, summarize, type LabOptions } from '../src/lab';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { second } from '../src/second-pack';
import type { Pack } from '../src/types';
import { skirmishPack } from '../src/victory';

const config: LabOptions = {
  decks: ['response', 'security'],
  bots: ['aggressive', 'defensive'],
  turns: 'full',
  mode: 'vp',
  goal: 8,
  rounds: 8,
  armor: 'standard',
  trial: true,
  seed: 0xffffffff,
  count: 2,
};

function run(p: Pack, o: LabOptions) {
  const simulation = simulate(p, o);
  for (;;) {
    const step = simulation.next();
    if (step.done) return step.value;
  }
}

void test('Lab pairs the same seeds across deck assignments and initiative, verified against real Match tapes', () => {
  const report = run(pack, config);
  assert.deepEqual(report, run(pack, config));
  assert.equal(report.games.length, 8);
  assert.deepEqual(
    report.games.map((g) => g.seed),
    [0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff, 0, 0, 0, 0],
  );
  assert.deepEqual(
    report.games.slice(0, 4).map((g) => [g.first, ...g.decks]),
    [
      ['A', 'response', 'security'],
      ['B', 'response', 'security'],
      ['A', 'security', 'response'],
      ['B', 'security', 'response'],
    ],
  );
  const variant = skirmishPack(pack, { mode: 'vp', goal: 8, rounds: 8 }, 'full', true);
  for (const row of report.games) {
    const m = new Match(variant, setup(row.seed, row.decks, row.first));
    while (!m.result && m.length < 2048) {
      const v = m.view(),
        action = choose(variant, v, report.options.bots[v.self === 'A' ? 0 : 1]);
      m.play({ seat: v.self, revision: v.revision, action: action.id });
    }
    assert.equal(row.winner, m.result!.winner);
    assert.equal(row.orders, m.length);
    assert.equal(row.rounds, m.view().round);
  }
  const s = report.summary;
  assert.equal(s.wins.A + s.wins.B + s.draws, 8);
  assert.equal(fixtureAt(s.factions, 'response') + fixtureAt(s.factions, 'security') + s.draws, 8);
  assert.equal(s.firstShare, (s.first + 0.5 * s.draws) / 8);
});

void test('Mirror matches avoid duplicated games and draws count as half', () => {
  const result = run(cloudbreak, {
    ...config,
    rounds: 1,
    decks: ['kite', 'kite'],
    bots: ['objective', 'adaptive'],
  });
  assert.equal(gamesPerSeed(result.options.decks), 2);
  assert.equal(result.summary.firstShare, 0.5);
  assert.equal(result.summary.draws, 4);
  assert.deepEqual(result.summary.factions, { kite: 0 });
  assert.equal(summarize([]).firstShare, null);
});

void test('Simulation validates Workshop definitions and leaves the original game and pack untouched', () => {
  const custom = loadManifest({ ...second, id: 'custom.couriers' });
  const session = {
    game: new Match(custom, setup(7, ['kite', 'tide'])),
    modes: { A: 'human' as const, B: 'easy' as const },
  };
  const before = JSON.stringify([capture(session), custom]);
  const options: LabOptions = {
    ...config,
    decks: ['kite', 'tide'],
    bots: ['opportunist', 'objective'],
    mode: 'elimination',
    armor: 'facing',
    turns: 'reinforce',
    trial: false,
    count: 1,
  };
  const iterator = simulate(custom, options);
  assert.equal(iterator.next().done, false);
  for (const step of iterator) {
    assert.equal(step, undefined);
    break;
  }
  assert.equal(iterator.next().done, true);
  const r = run(custom, options);
  assert.deepEqual(r, run(loadManifest(r.custom!), r.options));
  assert.equal(JSON.stringify([capture(session), custom]), before);
  assert.equal(r.games.length, 4);
  assert.throws(() => run({ ...custom, map: { ...custom.map, width: 80 } }, options), /width/);
  assert.throws(() => run(custom, { ...options, trial: true }), /bundled/);
});

void test('Lab rejects invalid opponents, seed ranges, unknown decks and out-of-bounds runs', () => {
  for (const changes of [
    { bots: ['human', 'easy'] },
    { bots: ['toString', 'easy'] },
    { decks: ['x', 'kite'] },
    { count: 0 },
    { count: maxSeeds + 1 },
    { count: 2.5 },
    { rounds: 21 },
    { goal: 31 },
    { seed: -1 },
    { seed: NaN },
    { seed: 0x100000000 },
    { armor: 'facing' },
    { turns: 'unknown' },
    { mode: 'unknown' },
  ]) {
    assert.throws(() => run(pack, { ...config, ...changes } as LabOptions));
  }
});
