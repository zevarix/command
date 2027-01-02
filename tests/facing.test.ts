import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose, decide } from '../src/bot';
import { apply, create, legal, observe } from '../src/engine';
import { aspect, aspectModifier, directionalPack } from '../src/facing';
import { pack, setup } from '../src/pack';
import { hash, Match, type Transcript } from '../src/replay';
import type { Action, Facing, Kind, Piece, State } from '../src/types';
import cover from './fixtures/relay-07.json' with { type: 'json' };
import decline from './fixtures/relay-07-decline.json' with { type: 'json' };

const variant = directionalPack(pack);
function duel(facing: Facing = 'N', ap = 1) {
  const s = create(variant, setup(41));
  fixtureAt(s.players, 'A').hand = [];
  fixtureAt(s.players, 'B').hand = [];
  s.pieces = [
    { id: 'gun', owner: 'A', card: 'S03', cell: 24, hp: 6, ready: false, facing: 'N' },
    { id: 'target', owner: 'B', card: 'R01', cell: 17, hp: 4, ready: true, facing },
  ];
  s.activation = { piece: 'gun', ap };
  return s;
}
function find(s: State, kind: Kind, fields: Partial<Action> = {}) {
  const a = legal(variant, s).find(
    (o) =>
      o.kind === kind &&
      Object.keys(fields).every((k) => o[k as keyof Action] === fields[k as keyof Action]),
  );
  assert.ok(a, 'missing ' + kind);
  return a;
}
function play(s: State, kind: Kind, fields: Partial<Action> = {}) {
  const a = find(s, kind, fields);
  return apply(variant, s, { seat: s.decision, revision: s.revision, action: a.id }).state;
}
function compassOnly(s: State) {
  assert.equal(s.decision, 'A');
  assert.equal(s.activation?.ap, 0);
  assert.deepEqual(
    legal(variant, s).map((a) => [a.kind, a.facing]),
    ['N', 'E', 'S', 'W'].map((d) => ['face', d]),
  );
  assert.equal(observe(variant, s, 'B').legal.length, 0);
}

void test('directional rules are opt-in and keep both published tapes unchanged', () => {
  assert.equal(pack.rules.facing, undefined);
  assert.notEqual(variant.rules.id, pack.rules.id);
  assert.equal(directionalPack(variant), variant);
  assert.equal(hash(pack), cover.content);
  for (const raw of [cover, decline]) {
    const tape = raw as Transcript;
    assert.deepEqual(Match.load(pack, tape).exportPrivate(), tape);
    assert.throws(() => Match.load(variant, tape), /Incompatible/);
  }
});

void test('the dominant axis determines front or rear, exact diagonals are sides', () => {
  const target: Piece = { ...fixtureAt(duel().pieces, 1), cell: 22 };
  for (const [facing, front, rear] of [
    ['N', 41, 3],
    ['S', 3, 41],
    ['E', 33, 11],
    ['W', 11, 33],
  ] as const) {
    target.facing = facing;
    assert.equal(aspect(target, front, 9), 'front');
    assert.equal(aspect(target, rear, 9), 'rear');
    for (const cell of [12, 14, 30, 32]) assert.equal(aspect(target, cell, 9), 'side');
  }
  delete target.facing;
  assert.equal(aspect(target, 31, 9), undefined);
  assert.equal(aspectModifier(target, 31, 9), 0);
});

void test('front, sides and rear adjust primary damage before the floor, stacking with ordinary defenses', () => {
  for (const [facing, damage] of [
    ['N', 2],
    ['E', 4],
    ['W', 4],
    ['S', 5],
  ] as const) {
    const s = duel(facing);
    assert.equal(find(s, 'attack').damage, damage);
    const done = play(s, 'attack');
    assert.equal(done.pieces.find((p) => p.id === 'target')?.hp ?? 0, Math.max(0, 4 - damage));
    compassOnly(done);
  }
  const s = duel();
  const defender = fixtureAt(s.pieces, 1);
  defender.card = 'R05';
  defender.guard = true;
  fixtureAt(s.pieces, 0).cell = 16;
  defender.cell = 9;
  assert.equal(find(s, 'attack').damage, 1);
  defender.facing = 'S';
  assert.equal(find(s, 'attack').damage, 2);
  defender.marked = 'A';
  assert.equal(find(s, 'attack').damage, 3);
});

void test('reactions precede a last-AP facing choice and the resulting handoff is final', () => {
  const s = duel();
  fixtureAt(s.players, 'B').hand = ['N02'];
  const pending = play(s, 'attack');
  assert.equal(pending.decision, 'B');
  assert.deepEqual(
    legal(variant, pending).map((a) => a.kind),
    ['react', 'decline'],
  );
  for (const action of ['react', 'decline'] as const) {
    const turn = play(pending, action);
    compassOnly(turn);
    const east = play(turn, 'face', { facing: 'E' });
    assert.equal(fixtureAt(east.pieces, 0).facing, 'E');
    assert.equal(east.decision, 'B');
    assert.equal(east.activation, undefined);
    assert.equal(fixtureAt(east.players, 'A').cp, fixtureAt(s.players, 'A').cp);
    assert.equal(fixtureAt(east.pieces, 0).ready, false);
    assert.equal(fixtureAt(turn.pieces, 0).facing, 'N');
  }
});

void test('finishing early or exhausting AP on a move requires facing, unlike a stationary structure', () => {
  const s = duel('S', 2);
  assert.ok(!legal(variant, s).some((a) => a.kind === 'face'));
  compassOnly(play(s, 'finish'));
  const raised = play(s, 'guard');
  assert.equal(raised.activation?.ap, 1);
  const moved = play(raised, 'move');
  compassOnly(moved);
  assert.equal(fixtureAt(moved.pieces, 0).facing, 'N');
  const structure = duel();
  fixtureAt(structure.pieces, 0).card = 'S05';
  delete fixtureAt(structure.pieces, 0).facing;
  assert.equal(play(structure, 'guard').decision, 'B');
  assert.equal(play(structure, 'finish').decision, 'B');
});

void test('deployment and generation orient mobile pieces toward the opponent and leave structures neutral', () => {
  const s = create(variant, setup(41));
  fixtureAt(s.players, 'A').hand = ['R01'];
  fixtureAt(s.players, 'B').hand = ['S05'];
  let deployed = play(s, 'deploy', { cell: 3 });
  deployed = play(deployed, 'deploy', { cell: 45 });
  assert.deepEqual(
    deployed.pieces.map((p) => p.facing),
    ['N', undefined],
  );
  const fresh = play(play(deployed, 'pass'), 'pass');
  const maker = play(fresh, 'activate', { cell: 45 });
  const created = play(maker, 'ability');
  assert.equal(fixtureAt(created.pieces, 2).facing, 'S');
  assert.equal(fixtureAt(created.pieces, 2).ready, false);
  assert.equal(play(created, 'finish').decision, 'A');
});

void test('both bots prioritize a nearby attacker and a failed provider retains current facing', async () => {
  const s = play(duel(), 'finish');
  const v = observe(variant, s, 'A');
  for (const policy of ['easy', 'standard'] as const)
    assert.equal(choose(variant, v, policy).facing, 'S');
  const fallback = await decide(v, () => null);
  assert.equal(fallback.fallback, 'invalid');
  assert.equal(fallback.decision.action, find(s, 'face', { facing: 'N' }).id);
});

void test('a complete bot duel can resume and fork during facing without changing the original', () => {
  const game = new Match(variant, setup(275));
  let split = -1;
  while (!game.result && game.length < 600) {
    const v = game.view();
    const a = choose(variant, v);
    if (a.kind === 'face' && split < 0) split = game.length;
    game.play({ seat: v.self, revision: v.revision, action: a.id });
  }
  assert.ok(game.result);
  assert.ok(split > 0);
  const original = game.exportPrivate();
  assert.equal(Match.load(variant, original).id, game.id);
  assert.throws(() => Match.load(pack, original), /Incompatible/);
  const branch = game.fork(split);
  const restored = Match.restore(variant, branch.snapshot());
  assert.equal(restored.id, branch.id);
  const v = restored.view();
  const other = v.legal.find((a) => a.id !== fixtureAt(original.steps, split).command.action)!;
  restored.play({ seat: v.self, revision: v.revision, action: other.id });
  assert.equal(restored.view().pieces.find((p) => p.id === other.piece)?.facing, other.facing);
  assert.deepEqual(game.exportPrivate(), original);
});
