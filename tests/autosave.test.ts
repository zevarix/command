import { required } from '../src/required';
import { fixtureAt, jsonRoundTrip } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Autosave, capture, saveKey } from '../src/autosave';
import { Match } from '../src/replay';
import { pack, setup } from '../src/pack';
import fixture from './fixtures/relay-07.json' with { type: 'json' };
import type { Transcript } from '../src/replay';

const modes = { A: 'easy', B: 'human' } as const;
const fresh = () => new Match(pack, setup(275));
function local() {
  const data = new Map<string, string>();
  const slot = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, raw: string) => {
      data.set(key, raw);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  const open = () => new Autosave(() => slot);
  return { data, slot, open };
}

void test('save verifies the game at the decision boundary and keeps both controllers', () => {
  const { open, data } = local();
  const game = fresh();
  const save = open();
  assert.equal(save.read(pack), undefined);
  game.play({ seat: 'A', revision: 0, action: fixtureAt(game.view().legal, 0).id });
  save.write({ game, modes });
  const saved = open().read(pack)!;
  assert.deepEqual(saved.game.exportPrivate(), game.exportPrivate());
  assert.deepEqual(saved.modes, modes);
  const raw = data.get(saveKey)!;
  const built = jsonRoundTrip(capture({ game, modes }), raw);
  for (const bad of [
    'invalid JSON',
    '',
    JSON.stringify({ ...built, format: 'command.autosave/2' }),
    JSON.stringify({ ...built, modes: { A: 'unknown', B: 'human' } }),
    JSON.stringify({ ...built, position: { ...built.position, hash: 'bad' } }),
  ]) {
    data.set(saveKey, bad);
    const tab = open();
    assert.equal(tab.read(pack), undefined);
    assert.equal(tab.problem, 'incompatible');
    tab.write({ game: fresh(), modes });
    assert.equal(data.get(saveKey), bad);
  }
});

void test('unknown content preserves the existing save and offers the earlier solo recording', () => {
  const { open, data } = local();
  const game = fresh();
  const old = { ...pack, version: 'other' };
  for (const controls of [modes, { A: 'human', B: 'human' } as const]) {
    open().write({ game, modes: controls });
    const prior = data.get(saveKey);
    const tab = open();
    assert.equal(tab.read(old), undefined);
    assert.equal(tab.problem, 'incompatible');
    assert.match(tab.requirements(), /command.duel@1.*stargazer.foundations@0.1.0/);
    assert.deepEqual(tab.recovery(), controls.A === 'human' ? undefined : game.exportPrivate());
    tab.write({ game: new Match(old, setup(1)), modes });
    assert.equal(data.get(saveKey), prior);
    assert.equal(tab.clear(), true);
    assert.equal(data.has(saveKey), false);
  }
});

void test('a stale tab cannot replace or clear a newer game, including after a failed write', () => {
  const { open, slot, data } = local();
  const game = fresh(),
    first = open();
  first.write({ game, modes });
  const second = open();
  second.read(pack);
  const raw = data.get(saveKey);
  const write = slot.setItem;
  slot.setItem = () => {
    throw Error('Quota exceeded');
  };
  first.write({ game: new Match(pack, setup(99)), modes });
  assert.equal(first.problem, 'write');
  assert.equal(data.get(saveKey), raw);
  slot.setItem = write;
  first.write({ game: new Match(pack, setup(99)), modes });
  assert.equal(first.problem, null);
  second.write({ game, modes });
  assert.equal(second.problem, 'changed');
  assert.equal(second.clear(), false);
  assert.equal(open().read(pack)!.game.seed, 99);
  const blocked = new Autosave(() => {
    throw Error('Blocked');
  });
  assert.equal(blocked.read(pack), undefined);
  blocked.write({ game, modes });
  assert.equal(blocked.problem, 'unavailable');
  assert.equal(blocked.clear(), false);
});

void test('a saved branch verifies the original, including the source decision', () => {
  const { open, data } = local();
  const original = Match.load(pack, fixture as Transcript);
  const game = original.fork(15);
  open().write({ game, modes, original });
  const restored = open().read(pack)!;
  assert.deepEqual(restored.game.view().pending, game.view().pending);
  assert.equal(restored.original!.id, original.id);
  const raw = jsonRoundTrip(
    capture({ game, modes, original }),
    required(data.get(saveKey), 'stored autosave'),
  );
  raw.original = fresh().snapshot();
  data.set(saveKey, JSON.stringify(raw));
  assert.equal(open().read(pack), undefined);
});
