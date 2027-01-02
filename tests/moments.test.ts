import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../src/bot';
import { beginMission } from '../src/campaign';
import { coordinate, debrief } from '../src/debrief';
import { directionalPack } from '../src/facing';
import { assertCustom, loadManifest } from '../src/manifest';
import { moments } from '../src/moments';
import { pack, setup } from '../src/pack';
import { Match, type Transcript } from '../src/replay';
import { second } from '../src/second-pack';
import { skirmishPack, victoryOptions } from '../src/victory';
import cover from './fixtures/relay-07.json' with { type: 'json' };
import decline from './fixtures/relay-07-decline.json' with { type: 'json' };

function complete(game: Match, pass = false) {
  const content = game.contentPack();
  while (!game.result) {
    const v = game.view();
    const action = pass ? v.legal.find((a) => a.kind === 'pass')! : choose(content, v);
    game.play({ revision: game.length, seat: v.decision, action: action.id });
  }
  return game;
}

// Any accidental access to a private tape, seed, future draw or legal option
// is a failure, even if the final copy happens not to print it.
function spectator(game: Match): Match {
  return new Proxy(game, {
    get(target, field) {
      if (field === 'result' || field === 'length' || field === 'branch') return target[field];
      if (field === 'contentPack') return () => target.contentPack();
      if (field === 'events')
        return (end: number, start: number) =>
          target.events(end, start).map(({ kind, cell }) => ({ kind, cell, text: 'hidden' }));
      if (field === 'at')
        return (at: number, seat: string) => {
          assert.equal(seat, 'spectator');
          return new Proxy(target.at(at, seat), {
            get(view, key): unknown {
              assert.ok(key !== 'legal' && key !== 'hand');
              return Reflect.get(view, key);
            },
          });
        };
      throw Error('Unexpected replay access ' + String(field));
    },
  });
}

function check(game: Match) {
  const original = game.exportPrivate();
  const { map, rules } = game.contentPack();
  const ledger = debrief(game);
  for (const seat of ['A', 'B'] as const) {
    const ranked = moments(game, seat);
    assert.ok(ranked.length > 0 && ranked.length <= 3);
    assert.equal(new Set(ranked.map((m) => m.revision)).size, ranked.length);
    assert.equal(new Set(ranked.map((m) => m.detail)).size, ranked.length);
    assert.deepEqual(moments(spectator(game), seat), ranked);
    assert.deepEqual(moments(game, seat, ledger), ranked);
    for (const moment of ranked) {
      const { revision, kind, cell, round } = moment;
      assert.deepEqual(Object.keys(moment).sort(), [
        'cell',
        'detail',
        'kind',
        'revision',
        'round',
        'seat',
        'title',
      ]);
      assert.ok(cell !== undefined && cell >= 0 && cell < map.tiles.length);
      assert.ok(moment.title.includes(coordinate(map, cell)));
      assert.equal(moment.seat, seat);
      assert.ok(revision >= 0 && revision < game.length);
      const fork = game.fork(revision);
      const point = fork.view();
      assert.equal(point.decision, seat);
      assert.equal(point.round, round);
      assert.equal(!!point.pending, kind === 'defense');
      assert.ok(Boolean(point.pending) || !point.activation);
      if (rules.elimination) {
        assert.ok(!['site', 'pass'].includes(kind));
        assert.doesNotMatch(moment.title + ' ' + moment.detail, /scor|vp|site/i);
      }
      const alternative = point.legal.find(
        (a) => a.id !== fixtureAt(original.steps, revision).command.action,
      );
      assert.ok(alternative);
      fork.play({ revision, seat, action: alternative.id });
      assert.equal(fork.length, revision + 1);
    }
  }
  assert.deepEqual(game.exportPrivate(), original);
}

void test('both relay lines highlight the same pending defense, with free selection for the attacker', () => {
  for (const tape of [cover, decline]) {
    const game = Match.load(pack, tape as Transcript);
    const defense = fixtureAt(moments(game, 'A'), 0);
    assert.equal(defense.revision, 15);
    assert.equal(defense.title, 'Defend D4');
    assert.match(defense.detail, /3 damage with 3 HP/);
    assert.equal(fixtureAt(moments(game, 'B'), 0).revision, 13);
    const deploy = moments(game, 'A').find((m) => m.kind === 'deploy');
    assert.equal(deploy?.revision, tape === cover ? 17 : undefined);
    assert.ok(moments(game, 'A').some((m) => m.round >= 5));
    check(game);
  }
});

void test('deployment timing points to a ready unit before the handoff, at most once per side', () => {
  const game = new Match(pack, setup(1, Object.keys(pack.decks)));
  while (!game.result) {
    const { decision, legal } = game.view();
    const action = legal.find((a) => a.kind === 'deploy') ?? legal.find((a) => a.kind === 'pass')!;
    game.play({ revision: game.length, seat: decision, action: action.id });
  }
  for (const seat of ['A', 'B'] as const) {
    const deployments = moments(spectator(game), seat).filter((m) => m.kind === 'deploy');
    assert.equal(deployments.length, 1);
    const { revision, detail } = fixtureAt(deployments, 0);
    const fork = game.fork(revision);
    const ready = fork.view().legal.filter((a) => a.kind === 'activate');
    assert.equal(ready.length, seat === 'A' ? 2 : 1);
    assert.equal(fixtureAt(game.events(revision + 1, revision), 0).kind, 'deploy');
    const next = game.at(revision + 1, 'spectator').decision;
    assert.notEqual(next, seat);
    assert.ok(detail.includes('handed the turn to ' + next));
    assert.ok(
      detail.includes(
        seat + ' had ' + ready.length + (ready.length === 1 ? ' unit' : ' units') + ' ready',
      ),
    );
    const guard = fork.previewUnit(fixtureAt(ready, 0)).legal.find((a) => a.kind === 'guard')!;
    fork.playUnit(fixtureAt(ready, 0), guard);
    assert.equal(fork.length, revision + 2);
  }
});

void test('retained deployments never imply a handoff and skipping an order differs from ending a turn', () => {
  for (const turns of ['full', 'reinforce'] as const) {
    const game = new Match(skirmishPack(pack, victoryOptions(pack), turns), setup(275));
    let retained = -1;
    while (!game.result) {
      const { decision, legal, round } = game.view();
      const deploy = !game.length
        ? legal.find((a) => a.kind === 'deploy' && a.cell === 3 && a.card === 'R02')
        : round === 2 && decision === 'A' && retained < 0
          ? legal.find((a) => a.kind === 'deploy')
          : undefined;
      if (deploy && round === 2) retained = game.length;
      const action = deploy ?? legal.find((a) => a.kind === 'pass')!;
      game.play({ revision: game.length, seat: decision, action: action.id });
    }
    assert.ok(retained > 0);
    assert.equal(game.at(retained + 1, 'spectator').active, 'A');
    const picks = moments(spectator(game), 'A');
    for (const m of picks.filter((m) => m.kind === 'deploy')) {
      assert.equal(game.at(m.revision + 1, 'spectator').active, 'B');
    }
    if (turns === 'full') {
      assert.ok(picks.some((m) => m.title.includes('ending the turn')));
      for (const m of picks) assert.doesNotMatch(m.title + ' ' + m.detail, /pass|handed/i);
    } else {
      const skipped = picks.find((m) => m.revision === retained + 1)!;
      assert.match(skipped.detail, /skipped an order/);
      assert.ok(game.at(skipped.revision, 'spectator').followUp);
    }
  }
});

void test('passes are offered only with visible reach from an available unit, with no repeated prompts', () => {
  const game = Match.load(pack, cover as Transcript);
  const branch = complete(game.fork(1), true);
  const options = moments(branch, 'A');
  const pass = options.find((m) => m.kind === 'pass')!;
  assert.equal(pass.cell, 24);
  assert.match(pass.detail, /D1/);
  assert.equal(options.filter((m) => m.kind === 'pass').length, 1);
  const decision = branch.fork(pass.revision);
  const unit = decision.view().legal.find((a) => a.kind === 'activate' && a.cell === 3)!;
  const move = decision
    .previewUnit(unit)
    .legal.find((a) => a.kind === 'move' && a.cell === pass.cell);
  assert.ok(move);
  decision.playUnit(unit, move);
  assert.deepEqual(moments(branch, 'B'), []);
  assert.deepEqual(moments(complete(game.fork(0), true), 'A'), []);
  assert.deepEqual(moments(game.fork(16), 'A'), []);
  assert.deepEqual(moments(game, 'spectator' as 'A'), []);
});

void test('missions, directional Elimination and a narrow Workshop board produce legal private forks', () => {
  const custom = structuredClone(second);
  custom.id = 'custom.narrows';
  custom.map.width = 5;
  custom.map.tiles = Array.from({ length: 25 }, () => 'floor' as const);
  custom.map.tiles[12] = 'relay';
  custom.map.deployment = { A: [0, 1, 2, 3, 4], B: [20, 21, 22, 23, 24] };
  assertCustom(custom);
  const cloud = loadManifest(second);
  const elimination = skirmishPack(directionalPack(pack), {
    mode: 'elimination',
    goal: 8,
    rounds: 9,
  });
  for (const content of [cloud, loadManifest(custom), elimination]) {
    const game = complete(new Match(content, setup(7, Object.keys(content.decks))));
    check(game);
    check(complete(game.fork(fixtureAt(moments(game, 'A'), 0).revision)));
  }
  check(complete(beginMission(undefined, 7)));
});
