import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benchmark, fixtures } from '../scripts/benchmark';
import { interval, play, study } from '../scripts/opening-study';
import { pack } from '../src/pack';
import { hash } from '../src/replay';

void test('each seed pairs every deck, initiative and policy assignment without changing v1', async () => {
  const fingerprint = hash(pack);
  const report = study(129, 2, true);
  assert.equal(report.games, 64);
  assert.ok(report.groups);
  const pairs = fixtureAt(report.groups, 0);
  assert.equal(pairs.length, 16);
  assert.equal(new Set(pairs.map((p) => JSON.stringify(p.fixture))).size, 16);
  for (const pair of pairs) {
    const { first, bots } = pair.fixture;
    assert.equal(pair.order, first === 'A' ? bots.A + '/' + bots.B : bots.B + '/' + bots.A);
    assert.deepEqual(pair.baseline.start, [5, 5]);
    assert.deepEqual(pair.challenger.start, [5, 6]);
    for (const g of [pair.baseline, pair.challenger]) {
      assert.equal(fixtureAt(g.opening, 0)[0], first);
      assert.deepEqual(
        g.opening.slice(-2).map((s) => s.slice(2)),
        ['pass', 'pass'],
      );
      assert.equal(g.opening.filter((s) => s.endsWith(' pass')).length, g.passes);
      assert.ok(g.passesWithPlay <= g.passes);
      const deployments = g.opening.filter((s) => {
        const card = pack.cards[fixtureAt(s.slice(2).split('@'), 0)];
        return !s.startsWith(first) && card && card.type !== 'tactic';
      });
      assert.equal(g.secondDeploys, deployments.length);
      assert.ok(g.secondBank <= pack.rules.bank);
    }
  }
  for (const [order, summary] of Object.entries(report.perOrder)) {
    const shifts: number[] = report.groups.map((group) => {
      const matches = group.filter((p) => p.order === order);
      assert.equal(matches.length, 4);
      return (
        matches.reduce((sum, p) => sum + p.challenger.firstScore - p.baseline.firstScore, 0) / 4
      );
    });
    assert.equal(summary.pairs, 8);
    assert.deepEqual(summary.pairedChange.firstScore, interval(shifts));
  }
  assert.equal(report.mixed.pairs, 16);
  assert.equal(hash(pack), fingerprint);
  const reference = await benchmark(1, 'standard', 'easy');
  assert.deepEqual(reference.excludedSeeds, []);
  for (const [i, fixture] of fixtures(1, 'standard', 'easy').entries()) {
    const baseline = play(fixture, 0);
    assert.equal(baseline.stateHash, fixtureAt(reference.games, i).stateHash);
    assert.equal(
      baseline.firstVpMargin,
      fixtureAt(fixtureAt(reference.games, i).vp, fixture.first) -
        fixtureAt(fixtureAt(reference.games, i).vp, fixture.first === 'A' ? 'B' : 'A'),
    );
  }
});

void test('seed intervals count independent groups and reject oversized runs', () => {
  assert.deepEqual(interval([0.5]), { mean: 0.5, approx95: null });
  assert.deepEqual(interval([0.25, 0.25]), { mean: 0.25, approx95: null });
  assert.deepEqual(interval([-0.25, 0.25]), { mean: 0, approx95: [-0.49, 0.49] });
  for (const [start, count] of [
    [0, 0],
    [-1, 1],
    [1.5, 1],
    [1, 257],
    [0xffffffff, 2],
  ]) {
    assert.throws(() => study(start, count), /seed range/);
  }
});
