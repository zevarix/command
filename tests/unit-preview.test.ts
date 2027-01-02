import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { recording } from './recordings';
import { test } from 'node:test';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import type { Action, Kind, Observation } from '../src/types';

function option(view: Observation, kind: Kind, cell?: number, card?: string) {
  const action = view.legal.find(
    (a) => a.kind === kind && (cell === undefined || a.cell === cell) && (!card || card === a.card),
  );
  assert.ok(action, 'Missing ' + kind + ' at revision ' + view.revision);
  return action;
}

function play(game: Match, kind: Kind, cell?: number, card?: string) {
  const view = game.view();
  const action = option(view, kind, cell, card);
  return game.play({ seat: view.self, revision: view.revision, action: action.id });
}

function twoUnits() {
  const game = new Match(pack, setup(41));
  play(game, 'pass');
  play(game, 'deploy', 45, 'S01');
  play(game, 'pass');
  play(game, 'deploy', 46, 'S04');
  play(game, 'pass');
  play(game, 'pass');
  return game;
}

void test('switching or abandoning a unit preview is free, immutable and seat scoped', () => {
  const game = twoUnits();
  const before = game.snapshot();
  const view = game.view();
  const left = option(view, 'activate', 45);
  const right = option(view, 'activate', 46);
  const preview = game.previewUnit(left);
  assert.equal(preview.self, 'B');
  assert.equal(preview.revision, before.revision + 1);
  assert.equal(preview.activation?.piece, left.piece);
  assert.equal(preview.activation?.ap, 2);
  assert.deepEqual(preview.hand, view.hand);
  assert.ok(
    !('hand' in fixtureAt(preview.players, 'A')) && !('pile' in fixtureAt(preview.players, 'B')),
  );
  const piece = fixtureAt(preview.pieces, 0);
  assert.throws(() => {
    piece.hp = 0;
  });
  assert.throws(() => option(preview, 'move').path!.push(0));
  assert.equal(game.previewUnit(right).activation?.piece, right.piece);
  assert.deepEqual(game.previewUnit(left), preview);
  assert.deepEqual(game.view(), view);
  assert.deepEqual(game.snapshot(), before);
  assert.ok(game.view().pieces.every((p) => p.ready));
  play(game, 'pass');
  assert.equal(game.decision, 'A');
});

void test('first move, guard or ability produces the exact two original replay decisions', () => {
  for (const kind of ['move', 'guard', 'ability'] as const) {
    const game = new Match(pack, setup(41, undefined, 'B'));
    play(game, 'pass');
    play(game, 'deploy', 3, 'R06');
    play(game, 'pass');
    play(game, 'pass');
    const original = Match.restore(pack, game.snapshot());
    const start = option(game.view(), 'activate');
    const preview = game.previewUnit(start);
    const order = option(preview, kind);
    const first = play(original, 'activate');
    assert.deepEqual(preview, original.view());
    const second = play(original, kind, order.cell);
    const recorded = game.playUnit(structuredClone(start), structuredClone(order));
    assert.deepEqual(recorded, [first, second]);
    fixtureAt(recorded, 0).events.length = 0;
    assert.deepEqual(game.exportPrivate(), original.exportPrivate());
    assert.deepEqual(game.at(game.length - 1), preview);
    assert.deepEqual(game.view(), original.view());
    assert.equal(game.view().activation?.ap, 1);
    assert.equal(Match.load(pack, game.exportPrivate()).id, original.id);
    assert.deepEqual(game.fork(game.length - 1).view(), preview);
    assert.throws(() => game.playUnit(start, order));
    assert.deepEqual(game.snapshot(), original.snapshot());
    play(game, 'finish');
    assert.equal(game.decision, 'B');
  }
});

void test('a first shot keeps the archived attack and defender reaction boundary intact', () => {
  const source = Match.load(pack, recording('relay-07'));
  const game = source.fork(13);
  const start = option(game.view(), 'activate', 38);
  const preview = game.previewUnit(start);
  const attack = option(preview, 'attack', 24);
  assert.equal(preview.self, 'B');
  assert.deepEqual(game.playUnit(start, attack), source.exportPrivate().steps.slice(13, 15));
  assert.deepEqual(game.view(), source.at(15));
  assert.equal(game.decision, 'A');
  assert.equal(game.view().active, 'B');
  assert.deepEqual(game.view('B').legal, []);
  assert.throws(() => game.previewUnit(option(game.view(), 'react')));
  assert.equal(game.length, 15);
  play(game, 'react');
  assert.deepEqual(game.view(), source.at(16));
});

void test('malformed, stale, mismatched and finish orders cannot commit even an activation', () => {
  const game = twoUnits();
  const before = game.snapshot();
  const view = game.view();
  const start = option(view, 'activate', 45);
  const other = option(view, 'activate', 46);
  const pass = option(view, 'pass');
  const preview = game.previewUnit(start);
  const move = option(preview, 'move');
  const wrongUnit = option(game.previewUnit(other), 'move');
  assert.equal(wrongUnit.id, move.id); // The same revision and index can describe two different moves.
  for (const bad of [
    null,
    {},
    pass,
    { ...pass, kind: 'activate' },
    { ...start, kind: 'pass' },
    { ...start, id: 'expired' },
    { ...start, piece: other.piece },
    { ...start, seat: 'A' },
  ]) {
    assert.throws(() => game.previewUnit(bad as Action));
    assert.throws(() => game.playUnit(bad as Action, move));
  }
  for (const bad of [
    null,
    {},
    start,
    pass,
    wrongUnit,
    option(preview, 'finish'),
    { ...move, path: [] },
    { ...move, cell: 0 },
    { ...move, kind: 'attack' },
    { ...move, damage: 50 },
    { ...move, id: 'expired' },
  ]) {
    assert.throws(() => game.playUnit(start, bad as Action));
    assert.deepEqual(game.snapshot(), before);
    assert.deepEqual(game.view(), view);
  }
  play(game, 'pass');
  const after = game.snapshot();
  assert.throws(() => game.previewUnit(start));
  assert.throws(() => game.playUnit(start, move));
  assert.deepEqual(game.snapshot(), after);
});

void test('one remaining recording slot cannot accept half of an order', () => {
  const extended = { ...pack, rules: { ...pack.rules, rounds: 1100 } };
  const game = new Match(extended, setup(41));
  play(game, 'pass');
  play(game, 'deploy', 45, 'S01');
  while (game.length < 2047) play(game, 'pass');
  const start = option(game.view(), 'activate');
  const move = option(game.previewUnit(start), 'move');
  const id = game.id;
  assert.throws(() => game.playUnit(start, move), /limit/);
  assert.equal(game.id, id);
  assert.equal(game.length, 2047);
  assert.equal(game.view().activation, undefined);
  play(game, 'pass');
  assert.equal(game.length, 2048);
});
