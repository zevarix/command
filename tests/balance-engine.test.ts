import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { balancedPack, openingBonus } from '../src/balance';
import { apply, create, legal, observe } from '../src/engine';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { second } from '../src/second-pack';
import type { Action, Kind, Pack, Piece, State } from '../src/types';
import { skirmishPack, victoryOptions } from '../src/victory';

const windward = loadManifest(second);
const elimination = (base: Pack, trial = true) =>
  skirmishPack(base, { ...victoryOptions(base), mode: 'elimination', rounds: 20 }, 'full', trial);
const battle = elimination(pack);

function order(content: Pack, state: State, kind: Kind, cell?: number) {
  const action = legal(content, state).find(
    (a) => a.kind === kind && (cell === undefined || cell === a.cell),
  );
  assert.ok(action, 'Expected ' + kind + ' at ' + (cell ?? 'any cell'));
  return action;
}
function send(content: Pack, state: State, action: Action) {
  return apply(content, state, {
    revision: state.revision,
    seat: state.decision,
    action: action.id,
  });
}
function act(state: State, kind: Kind, cell?: number, content = battle) {
  return send(content, state, order(content, state, kind, cell)).state;
}

for (const base of [pack, windward]) {
  void test(
    base.map.id +
      ' gives only the second side extra opening CP, preserves the shuffle and normal banking',
    () => {
      const trial = skirmishPack(base, victoryOptions(base), 'full', true);
      const baseline = skirmishPack(base, victoryOptions(base), 'full');
      const removal = elimination(base);
      assert.equal(openingBonus(baseline), 0);
      assert.equal(openingBonus(removal), 0);
      assert.deepEqual(removal.map.deployment, base.map.deployment);
      for (const first of ['A', 'B']) {
        const later = first === 'A' ? 'B' : 'A';
        const start = setup(3, Object.keys(base.decks), first);
        const before = create(baseline, start);
        const state = create(trial, start);
        assert.equal(fixtureAt(state.players, first).cp, 5);
        assert.equal(fixtureAt(state.players, later).cp, base === windward ? 7 : 6);
        assert.deepEqual(create(removal, start), before);
        assert.deepEqual(before.players[first], state.players[first]);
        assert.deepEqual(before.players[later], { ...state.players[later], cp: 5 });
        fixtureAt(state.players, later).cp = 1;
        const next = act(act(state, 'pass', undefined, trial), 'pass', undefined, trial);
        assert.equal(next.round, 2);
        assert.equal(next.first, first);
        assert.equal(fixtureAt(next.players, later).cp, 6);
        assert.equal(fixtureAt(next.players, first).cp, 7);
      }
    },
  );
}

void test('Windward VP restricts both deployment rows while leaving A, D and G traversable', () => {
  const content = skirmishPack(windward, victoryOptions(windward), 'full', true);
  assert.deepEqual(content.map.deployment, { A: [1, 2, 4, 5], B: [29, 30, 32, 33] });
  assert.deepEqual(content.map.tiles, windward.map.tiles);
  assert.deepEqual(windward.map.deployment['A'], [0, 1, 2, 3, 4, 5, 6]);
  for (const seat of ['A', 'B'] as const) {
    const s = create(content, setup(12, Object.keys(content.decks), seat));
    const deployment = legal(content, s).filter((a) => a.kind === 'deploy');
    assert.deepEqual([...new Set(deployment.map((a) => a.cell))], content.map.deployment[seat]);
    const offset = seat === 'A' ? 0 : 28;
    for (const [home, destination] of [
      [1, 0],
      [2, 3],
      [5, 6],
    ] as const) {
      const placed = act(s, 'deploy', offset + home, content);
      const next = act(act(placed, 'pass', undefined, content), 'pass', undefined, content);
      const ready = act(next, 'activate', offset + home, content);
      assert.equal(order(content, ready, 'move', offset + destination).cell, offset + destination);
    }
  }
});

void test('balance rejects unsupported packs and modes without mutating the installed pack', () => {
  assert.throws(() => balancedPack(pack));
  const base = skirmishPack(pack, victoryOptions(pack), 'full');
  assert.throws(() => balancedPack({ ...base, id: 'custom.duel' }));
  assert.throws(() => balancedPack({ ...base, rules: { ...base.rules, facing: true } }));
  assert.throws(() =>
    balancedPack({ ...base, rules: { ...base.rules, id: 'command.duel.orbit.dock' } }),
  );
  assert.equal(pack.rules.balance, undefined);
});

function unit(card: string, owner: string, cell: number): Piece {
  return { id: 'p' + cell, card, owner, cell, hp: fixtureAt(pack.cards, card).hp, ready: true };
}
function fight() {
  const s = create(battle, setup(42, undefined, 'B'));
  fixtureAt(s.players, 'A').hand = ['R01'];
  fixtureAt(s.players, 'B').hand = ['S01'];
  s.pieces = [unit('S03', 'B', 23), unit('R01', 'A', 24), unit('S01', 'B', 17)];
  return s;
}

void test('preview and resolution use the same reduced damage, once per match for the side moving second', () => {
  const start = act(fight(), 'activate', 23);
  const shot = order(battle, start, 'attack');
  assert.equal(shot.damage, 2);
  assert.equal(shot.autoGuard, true);
  assert.equal(start.autoGuardUsed, undefined);
  const { state, events } = send(battle, start, shot);
  assert.deepEqual(
    events.map((e) => e.kind),
    ['attack', 'guard', 'damage', 'status'],
  );
  assert.match(fixtureAt(events, 1).text, /A uses automatic Guard at D4/);
  assert.equal(fixtureAt(state.pieces, 1).hp, 2);
  assert.equal(fixtureAt(state.pieces, 1).guard, undefined);
  assert.equal(fixtureAt(state.players, 'A').reacted, false);
  assert.equal(state.autoGuardUsed, true);
  const spectator = observe(battle, state, 'spectator');
  assert.equal(spectator.autoGuardUsed, true);
  assert.deepEqual(spectator.hand, []);
  assert.deepEqual(spectator.legal, []);
  const next = act(act(state, 'finish'), 'activate', 17);
  const secondShot = order(battle, next, 'attack');
  assert.equal(secondShot.damage, 2);
  assert.equal(secondShot.autoGuard, undefined);
  const round2 = act(act(act(next, 'finish'), 'pass'), 'pass');
  assert.equal(round2.round, 2);
  assert.equal(round2.autoGuardUsed, true);
  const laterShot = order(battle, act(round2, 'activate', 23), 'attack');
  assert.equal(laterShot.autoGuard, undefined);
  assert.equal(laterShot.damage, 3);
  const reply = act(act(fight(), 'pass'), 'activate', 24);
  const incoming = order(battle, reply, 'attack', 17);
  assert.equal(incoming.damage, 2);
  assert.equal(incoming.autoGuard, undefined);
});

void test('automatic Guard prevents Shield Link stacking but a card reaction is still optional', () => {
  const s = fight();
  fixtureAt(s.players, 'A').hand.push('N02');
  s.pieces.push(unit('R05', 'A', 25));
  const start = act(s, 'activate', 23);
  const plain = elimination(pack, false);
  const original = act(start, 'attack', 24, plain);
  assert.equal(original.pending?.damage, 3);
  assert.ok(legal(plain, original).some((a) => a.label === 'Shield link'));
  assert.ok(!('autoGuardUsed' in original));
  const pending = act(start, 'attack', 24);
  assert.equal(pending.decision, 'A');
  assert.equal(pending.pending?.autoGuard, true);
  assert.equal(pending.pending?.damage, 2);
  assert.equal(fixtureAt(pending.pieces, 1).guard, true);
  assert.equal(pending.autoGuardUsed, true);
  assert.deepEqual(
    legal(battle, pending).map((a) => [a.label, a.damage]),
    [
      ['Cover Protocol', 1],
      ['Decline', 2],
    ],
  );
  const covered = act(pending, 'react');
  assert.equal(covered.decision, 'B');
  assert.equal(covered.activation?.ap, 1);
  assert.equal(fixtureAt(covered.pieces, 1).hp, 3);
  assert.equal(fixtureAt(covered.pieces, 1).guard, undefined);
  assert.equal(fixtureAt(covered.players, 'A').cp, 4);
  assert.equal(fixtureAt(covered.players, 'A').reacted, true);
  const declined = act(pending, 'decline');
  assert.equal(fixtureAt(declined.pieces, 1).hp, 2);
  assert.equal(fixtureAt(declined.players, 'A').reacted, false);
  assert.equal(fixtureAt(declined.players, 'A').cp, 5);
});

void test('cover, armor, manual Guard and splash cannot waste the automatic Guard', () => {
  for (const use of ['manual', 'cover', 'armor', 'splash']) {
    const s = fight();
    if (use === 'manual') fixtureAt(s.pieces, 1).guard = true;
    if (use === 'cover') s.pieces = [unit('S01', 'B', 8), unit('R01', 'A', 9)];
    if (use === 'armor') s.pieces = [unit('S01', 'B', 23), unit('R05', 'A', 24)];
    if (use === 'splash') {
      s.pieces = [unit('S01', 'B', 23), unit('R05', 'A', 24), unit('R01', 'A', 25)];
      fixtureAt(s.pieces, 0).module = 'spread';
    }
    const start = act(s, 'activate', fixtureAt(s.pieces, 0).cell);
    const shot = order(battle, start, 'attack', fixtureAt(s.pieces, 1).cell);
    assert.equal(shot.damage, use === 'manual' ? 2 : 1);
    assert.equal(shot.autoGuard, undefined);
    const hit = send(battle, start, shot).state;
    assert.equal(hit.autoGuardUsed, undefined);
    if (use === 'splash') assert.equal(fixtureAt(hit.pieces, 2).hp, 3);
    if (use === 'manual') {
      const next = act(act(hit, 'finish'), 'activate', 17);
      assert.equal(order(battle, next, 'attack', 24).autoGuard, true);
    }
  }
});

void test('direct damage reduction leaves the spread hit intact and late wipes keep the same reserve window', () => {
  const s = fight();
  fixtureAt(s.pieces, 0).module = 'spread';
  s.pieces.push(unit('R02', 'A', 25));
  const hit = act(act(s, 'activate', 23), 'attack', 24);
  assert.equal(fixtureAt(hit.pieces, 1).hp, 2);
  assert.equal(fixtureAt(hit.pieces, 3).hp, 2);
  assert.equal(hit.autoGuardUsed, true);
  const duel = fight();
  duel.pieces = [unit('R01', 'A', 24), unit('S01', 'B', 23)];
  fixtureAt(duel.pieces, 1).hp = 2;
  const wipe = act(act(act(duel, 'pass'), 'activate'), 'attack');
  assert.equal(wipe.lateWipe, true);
  assert.equal(wipe.autoGuardUsed, undefined);
  const next = act(act(wipe, 'finish'), 'pass');
  assert.equal(next.outcome, undefined);
  assert.equal(next.round, 2);
  assert.equal(next.lateWipe, undefined);
  assert.ok(legal(battle, next).some((a) => a.kind === 'deploy'));
});

for (const base of [pack, windward]) {
  void test(
    base.map.id + ' reload and fork retain the pending hit without charging the Guard twice',
    () => {
      const content = elimination(base);
      const relay = base === pack;
      const game = new Match(content, setup(relay ? 1 : 7, Object.keys(base.decks), 'B'));
      const issue = (kind: Kind, cell?: number, card?: string) => {
        const order = game
          .view()
          .legal.find(
            (a) =>
              a.kind === kind &&
              (cell === undefined || a.cell === cell) &&
              (card === undefined || a.card === card),
          );
        assert.ok(order, 'Expected ' + kind + ' at ' + (cell ?? 'any cell'));
        return game.play({ seat: game.decision, revision: game.length, action: order.id });
      };
      const home = relay ? 45 : 31;
      const middle = relay ? 24 : 17;
      const target = middle - 7;
      issue('deploy', home, relay ? 'S02' : 'B01');
      issue('pass');
      issue('deploy', 3, relay ? 'R06' : 'K01');
      issue('pass');
      for (const [start, end] of [
        [home, middle],
        [3, target],
      ]) {
        issue('activate', start);
        issue('move', end);
        issue('finish');
        issue('pass');
      }
      const begin = game.view().legal.find((a) => a.kind === 'activate' && a.cell === middle)!;
      const shot = game
        .previewUnit(begin)
        .legal.find((a) => a.kind === 'attack' && a.cell === target)!;
      assert.equal(shot.damage, 1);
      assert.equal(shot.autoGuard, true);
      assert.equal(game.view().autoGuardUsed, undefined);
      game.playUnit(begin, shot);
      const pending = game.view();
      assert.equal(pending.pending?.autoGuard, true);
      assert.equal(pending.autoGuardUsed, true);
      const saved = Match.load(content, game.exportPrivate());
      const fork = game.fork(game.length);
      for (const line of [saved, fork]) {
        assert.deepEqual(line.view(), pending);
        const decline = line.view().legal.find((a) => a.kind === 'decline')!;
        const resolved = line.play({
          seat: line.decision,
          revision: line.length,
          action: decline.id,
        });
        assert.equal(resolved.events.filter((e) => e.kind === 'guard').length, 0);
        assert.equal(line.view().autoGuardUsed, true);
      }
    },
  );
}
