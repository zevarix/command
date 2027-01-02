import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advise, bankForecast } from '../src/advisor';
import { choose } from '../src/bot';
import { create, observe } from '../src/engine';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { skirmishPack, victoryOptions } from '../src/victory';

const full = skirmishPack(pack, victoryOptions(pack), 'full');

void test('The advisor distinguishes the CP bank from ready units and reaction reserves on a real turn', () => {
  const game = new Match(full, setup(1));
  while (game.length < 75) {
    const v = game.view();
    game.play({ revision: v.revision, seat: v.self, action: choose(full, v).id });
  }
  const before = game.exportPrivate();
  const v = game.view(),
    report = advise(full, v)!;
  assert.equal(v.round, 5);
  assert.deepEqual(report.budget, { cp: 8, limit: 2, saved: 2, excess: 6, last: false });
  assert.equal(report.playable.length, 4);
  assert.deepEqual(report.covers, ['N02']);
  assert.equal(report.reserve, true);
  assert.equal(report.ready.length, 5);
  assert.deepEqual(
    report.routes.map((r) => r.cell),
    [21],
  );
  assert.deepEqual(
    report.exposed.map((r) => r.cell),
    [24],
  );
  for (const route of report.routes) {
    const unit = v.legal.find((o) => o.kind === 'activate' && o.piece === route.unit.id)!;
    assert.ok(game.previewUnit(unit).legal.some((o) => o.kind === 'move' && o.cell === route.cell));
  }
  assert.deepEqual(before, game.exportPrivate());
  assert.equal(advise(full, game.view('spectator')), undefined);
  assert.equal(advise(full, game.view('B')), undefined);
  const start = v.legal.find((o) => o.kind === 'activate')!;
  assert.equal(advise(full, game.previewUnit(start)), undefined);
});

void test('Both seats get legal plays only, with correct warnings on skips and final rounds', () => {
  for (const seat of ['A', 'B'])
    for (const mode of ['classic', 'reinforce', 'full'] as const) {
      const packForMode = skirmishPack(pack, victoryOptions(pack), mode);
      const state = create(packForMode, setup(9, undefined, seat));
      const me = fixtureAt(state.players, seat);
      const advice = () => advise(packForMode, observe(packForMode, state, seat))!;
      me.hand = ['N02'];
      assert.equal(advice().playable.length, 0);
      assert.equal(advice().reserve, true);
      state.passes = 1;
      assert.equal(advice().closes, true);
      assert.equal(advice().reserve, false);
      assert.equal(advice().exposed.length, 0);
      state.passes = 0;
      me.reacted = true;
      assert.equal(advice().reserve, false);
      me.hand = [];
      me.cp = 0;
      assert.equal(advice().playable.length, 0);
      assert.equal(advice().budget.excess, 0);
      me.cp = 1;
      state.round = packForMode.rules.rounds;
      assert.deepEqual(advice().budget, { cp: 1, limit: 2, saved: 0, excess: 1, last: true });
      if (mode === 'reinforce') {
        state.followUp = true;
        me.hand = [seat === 'A' ? 'R06' : 'S01'];
        me.cp = 5;
        assert.equal(advice().playable.length, 0);
        assert.equal(advice().pass.label, 'Skip order');
      }
    }
});

void test('CP forecast uses the installed rules and never invents overflow below the limit', () => {
  const custom = { ...pack, rules: { ...pack.rules, bank: 3 } };
  assert.deepEqual(bankForecast(custom, 1, 2), {
    cp: 2,
    limit: 3,
    saved: 2,
    excess: 0,
    last: false,
  });
  assert.equal(bankForecast(custom, 1, 6).excess, 3);
});

void test('The advisor hides options during pending reactions and ignores VP-only sites in Elimination', () => {
  const elimination = skirmishPack(pack, { ...victoryOptions(pack), mode: 'elimination' }, 'full');
  const s = create(elimination, setup(1));
  s.pieces.push({ id: 'r', owner: 'A', card: 'R06', cell: 14, hp: 3, ready: true });
  const view = () => observe(elimination, s, 'A');
  assert.equal(
    advise(elimination, view())!.routes.some((r) => r.cell === 21),
    false,
  );
  fixtureAt(s.pieces, 0).cell = 17;
  assert.deepEqual(
    advise(elimination, view())!.routes.map((r) => r.cell),
    [24],
  );
  s.round = elimination.rules.rounds;
  assert.deepEqual(advise(elimination, view())!.routes, []);
  s.pieces.push({ id: 's', owner: 'B', card: 'S01', cell: 24, hp: 3, ready: false });
  s.pending = { attacker: 's', target: 'r', damage: 2 };
  assert.equal(advise(elimination, view()), undefined);
});
