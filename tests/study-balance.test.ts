import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, estimate, quartet, shuffles } from '../scripts/balance-study';
import { pack } from '../src/pack';
import { second } from '../src/second-pack';
import { hash } from '../src/replay';

void test('the #43 samples reproduce both VP batches, Elimination and separate armor controls', () => {
  const seeds = shuffles('vp');
  assert.equal(seeds.length, 352);
  assert.equal(new Set(seeds).size, 352);
  assert.equal(seeds[0], 2674696992);
  assert.equal(seeds[160], 2246822519 + 3879093);
  assert.equal(shuffles('elimination').length, 80);
  assert.equal(shuffles('elimination')[0], 2654435761 + 9387126);
  const holdout = shuffles('holdout');
  assert.equal(holdout.length, 160);
  assert.equal(holdout[0], 2246822519 + 9387126);
  assert.equal(
    new Set([...seeds, ...shuffles('elimination'), ...holdout, ...shuffles('directional')]).size,
    720,
  );
  assert.throws(() => quartet('relay', 'holdout', 'per-round', 1), /original Elimination/);
  assert.deepEqual(
    shuffles('directional'),
    Array.from({ length: 128 }, (_, i) => 1001 + i),
  );
  assert.throws(() => quartet('relay', 'directional', 'playtest', 1), /Directional/);
});

void test('one shuffle is four correlated games with the same seats and factions on both sides of each pair', () => {
  const seed = fixtureAt(shuffles('vp'), 0);
  const control = quartet('relay', 'vp', 'baseline', seed);
  const trial = quartet('relay', 'vp', 'historical', seed);
  assert.deepEqual(
    control.games.map((g) => [g.first, g.swap, g.winner]),
    [
      ['A', false, null],
      ['A', true, 'B'],
      ['B', false, 'A'],
      ['B', true, null],
    ],
  );
  assert.deepEqual(
    trial.games.map((g) => g.winner),
    ['B', 'A', 'B', 'A'],
  );
  const report = compare([[control, trial]]);
  assert.equal(report.control.games, 4);
  assert.equal(report.control.drawPercent, 50);
  assert.deepEqual(report.control.deckWins, { response: 2, security: 0 });
  assert.deepEqual(report.control.seatWins, { A: 1, B: 1 });
  assert.deepEqual(report.control.meanLostThroughRound3, { first: 0.5, second: 0.5 });
  assert.deepEqual(report.control.firstShare, { percent: 25, halfWidth95: null });
  assert.equal(report.pairedShift.percent, 25);
  assert.throws(
    () =>
      compare([
        [control, trial],
        [control, trial],
      ]),
    /duplicate/,
  );
  assert.throws(() => compare([[control, { ...trial, seed: 9 }]]), /Mismatched/);
  assert.deepEqual(estimate([0, 0.5, 1]), { percent: 50, halfWidth95: 56.58 });
});

void test('historical, forecast and live Windward trials keep the installed packs intact', () => {
  const before = hash([pack, second]);
  for (const mode of ['vp', 'elimination'] as const) {
    const seed = fixtureAt(shuffles(mode), 0);
    const forecast = quartet('wind', mode, 'forecast', seed);
    const live = quartet('wind', mode, 'playtest', seed);
    const historical = quartet('wind', mode, 'historical', seed);
    assert.deepEqual(live, quartet('wind', mode, 'playtest', seed));
    assert.deepEqual(forecast, quartet('wind', mode, 'forecast', seed));
    assert.equal(historical.games.length, 4);
    const { trial } = compare([[forecast, live]]);
    assert.equal(trial.games, trial.first + trial.second + trial.draws);
    assert.equal(
      fixtureAt(trial.deckWins, 'kite') + fixtureAt(trial.deckWins, 'tide') + trial.draws,
      4,
    );
    assert.ok(trial.meanRounds > 0 && trial.meanRounds <= (mode === 'vp' ? 6 : 20));
  }
  assert.equal(hash([pack, second]), before);
});

void test('the forecasting comparison keeps once per match distinct from the per-round experiment', () => {
  const seed = fixtureAt(shuffles('elimination'), 0);
  const results = (arm: 'forecast' | 'playtest' | 'per-round') =>
    quartet('relay', 'elimination', arm, seed).games.map((game) => [game.winner, game.rounds]);
  assert.deepEqual(results('forecast'), [
    ['B', 20],
    ['A', 18],
    ['B', 18],
    ['A', 20],
  ]);
  assert.deepEqual(results('per-round'), [
    ['B', 17],
    ['A', 20],
    ['B', 20],
    ['A', 17],
  ]);
  assert.deepEqual(results('playtest'), [
    ['A', 20],
    ['B', 18],
    ['A', 18],
    ['B', 20],
  ]);
});
