import { required } from '../src/required';
import { fixtureAt, jsonRoundTrip } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Autosave, capture, matchPack, saveKey } from '../src/autosave';
import { Shelf, makeSlot, openSlot, parseEntry, compatible, locked } from '../src/shelf';
import { standardPack, setup } from '../src/pack';
import { directionalPack } from '../src/facing';
import { Match } from '../src/replay';
import { Practice } from '../src/practice';
import type { Kind } from '../src/types';

const modes = { A: 'human', B: 'standard' } as const;
const hotseat = { A: 'human', B: 'human' } as const;
const variant = directionalPack(standardPack);
const standard = () => new Match(standardPack, setup(275));
const key = variant.rules.id + '@' + variant.rules.version;

function local() {
  const data = new Map<string, string>();
  const storage = {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
  return { data, open: () => new Autosave(() => storage), shelf: new Shelf(() => storage) };
}
function play(game: Match, kind: Kind) {
  const order = game
    .view()
    .legal.find(
      (a) =>
        a.kind === kind &&
        (kind !== 'deploy' || a.card === 'R02') &&
        (kind !== 'face' || a.facing === 'E'),
    );
  assert.ok(order, 'Expected ' + kind);
  game.play({ seat: game.decision, revision: game.length, action: order.id });
}
function pending() {
  const game = new Match(variant, setup(275));
  for (const kind of ['deploy', 'pass', 'pass', 'pass', 'activate', 'finish'] as const)
    play(game, kind);
  assert.equal(game.view().activation?.ap, 0);
  assert.equal(game.view().legal.length, 4);
  return game;
}

void test('resume selects installed rules at the facing choice and after choosing a direction', () => {
  const { open, data } = local();
  const game = pending();
  assert.deepEqual(matchPack(key), variant);
  assert.equal(matchPack(standard().exportPrivate().rules), standardPack);
  assert.throws(() => matchPack(key + '0'), /Incompatible/);
  open().write({ game, modes });
  const tab = open(),
    saved = tab.read()!;
  assert.deepEqual(saved.game.view(), game.view());
  assert.deepEqual(saved.modes, modes);
  play(saved.game, 'face');
  tab.write(saved);
  const restored = open().read(standardPack)!;
  assert.equal(fixtureAt(restored.game.view().pieces, 0).facing, 'E');
  assert.deepEqual(restored.game.exportPrivate(), saved.game.exportPrivate());
  const foreign = jsonRoundTrip(capture(saved), required(data.get(saveKey), 'stored autosave'));
  foreign.position.tape.rules = key + '0';
  const previous = JSON.stringify(foreign);
  data.set(saveKey, previous);
  const incompatible = open();
  assert.equal(incompatible.read(), undefined);
  assert.equal(incompatible.problem, 'incompatible');
  assert.deepEqual(incompatible.recovery(), foreign.position.tape);
  incompatible.write({ game: standard(), modes });
  assert.equal(data.get(saveKey), previous);
});

void test('the shelf can retain both variants, a facing branch and a standard drill together', () => {
  const { shelf, open } = local();
  const original = pending(),
    cursor = original.length;
  play(original, 'face');
  while (!original.result) play(original, 'pass');
  const child = original.fork(cursor);
  const session = { game: child, original, modes };
  open().write(session);
  assert.deepEqual(open().read()!.original!.exportPrivate(), original.exportPrivate());
  shelf.add(makeSlot('Branch', session));
  shelf.keep({ game: original, modes: hotseat }, cursor);
  shelf.keep({ game: original, modes: hotseat }, cursor);
  shelf.keep({ game: standard(), modes }, null);
  shelf.add(makeSlot('Practice', new Practice('hold')));
  assert.equal(shelf.rows().length, 4);
  for (const row of shelf.rows()) {
    const slot = parseEntry(row.raw);
    assert.equal(compatible(slot), true);
    const restored = openSlot(slot);
    if (restored instanceof Practice) {
      assert.equal(slot.rules, standard().exportPrivate().rules);
      assert.equal(
        compatible({ ...slot, rules: key, content: original.exportPrivate().content }),
        false,
      );
    } else if (restored.original) {
      assert.deepEqual(restored.game.view(), child.view());
      assert.equal(restored.original.id, original.id);
      assert.equal(slot.rules, key);
    } else if (restored.game.result) {
      assert.equal(restored.game.id, original.id);
      assert.equal(restored.cursor, cursor);
      assert.equal(locked(row), false);
    } else assert.equal(restored.game.id, standard().id);
  }
});

void test('cross-variant substitutions fail closed for saved branches and unfinished hotseat copies', () => {
  const { open, data, shelf } = local();
  const game = pending();
  shelf.add(makeSlot('Shared', { game, modes: hotseat }));
  const row = fixtureAt(shelf.rows(), 0);
  assert.equal(locked(row), true);
  const e = parseEntry(row.raw);
  if (!('save' in e.data)) throw Error();
  e.content = e.data.save.position.tape.content = standard().exportPrivate().content;
  assert.equal(compatible(e), false);
  assert.throws(() => openSlot(e), /matching rules/);
  assert.equal(locked({ ...row, slot: e, raw: JSON.stringify(e) }), true);
  const original = standard();
  while (!original.result) play(original, 'pass');
  const session = { game: game.fork(0), modes: hotseat };
  open().write(session);
  const altered = jsonRoundTrip(capture(session), required(data.get(saveKey), 'stored autosave'));
  assert.ok(altered.position.tape.parent);
  altered.original = original.snapshot();
  altered.position.tape.parent.recording = original.id;
  data.set(saveKey, JSON.stringify(altered));
  const tab = open();
  assert.equal(tab.read(), undefined);
  assert.equal(tab.problem, 'incompatible');
  assert.equal(tab.recovery(), undefined);
});

void test('a tab cannot reapply standard selection or overwrite a newer variant on the same initial board', () => {
  const { open } = local();
  const current = open(),
    stale = open();
  const storage = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      sessionStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    },
  });
  try {
    current.write({ game: standard(), modes });
    stale.read();
    current.remember({ tile: null, selected: null, cardIndex: 2, replay: null });
    assert.equal(stale.focus()?.cardIndex, 2);
    current.write({ game: new Match(variant, setup(275)), modes });
    const next = open();
    assert.equal(next.read()!.game.exportPrivate().rules, key);
    assert.equal(next.focus(), undefined);
    current.remember({ tile: null, selected: null, cardIndex: 1, replay: null });
    assert.equal(next.focus()?.cardIndex, 1);
    assert.equal(stale.focus(), undefined);
    stale.write({ game: standard(), modes });
    assert.equal(stale.problem, 'changed');
    assert.equal(open().read()!.game.exportPrivate().rules, key);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
