import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Shelf,
  makeSlot,
  openSlot,
  parseEntry,
  compatible,
  locked,
  label,
  type Entry,
} from '../src/shelf';
import { Autosave, saveKey } from '../src/autosave';
import { Practice } from '../src/practice';
import { Match, type Transcript } from '../src/replay';
import { pack, setup } from '../src/pack';
import source from './fixtures/relay-07.json' with { type: 'json' };

const modes = { A: 'human', B: 'standard' } as const;
const solo = () => ({ game: new Match(pack, setup(275)), modes });
const match = () => Match.load(pack, source as Transcript);
function storage() {
  const data = new Map<string, string>();
  const api = {
    get length() {
      return data.size;
    },
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, v: string) => {
      data.set(key, v);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    key: (i: number) => Array.from(data.keys())[i] ?? null,
  };
  return { data, api, open: () => new Shelf(() => api) };
}
void test('the v1 autosave stays in place and a stale shelf operation cannot replace another tab’s edit', () => {
  const { open, data, api } = storage();
  new Autosave(() => api).write(solo());
  const prior = data.get(saveKey);
  const a = open(),
    b = open();
  a.add(makeSlot('Copy', solo()));
  const row = fixtureAt(a.rows(), 0);
  b.rename(fixtureAt(b.rows(), 0), 'Latest');
  assert.throws(() => a.remove(row), /another tab/);
  assert.throws(() => a.rename(row, 'Old'), /another tab/);
  assert.equal(fixtureAt(a.rows(), 0).slot?.name, 'Latest');
  a.add(makeSlot('New', solo()));
  a.remove(a.rows().find((r) => r.slot?.name === 'New')!);
  assert.equal(data.get(saveKey), prior);
  assert.equal(new Autosave(() => api).read(pack)!.game.seed, 275);
  assert.equal(b.rows().length, 1);
});
void test('exercise and recording entries round trip independently, preserving branches, sources and replay cursor', () => {
  const { open } = storage(),
    s = open();
  const p = new Practice('hold');
  p.play('15.1');
  const original = match(),
    child = original.fork(15);
  s.add(makeSlot('Practice', p));
  s.add(makeSlot('Reaction', { game: child, modes, original }));
  s.keep({ game: original, modes }, 15);
  s.keep({ game: original, modes }, 15);
  const rows = s.rows();
  assert.equal(rows.length, 3);
  for (const row of rows) {
    const e = parseEntry(row.raw);
    const result = openSlot(e);
    if (result instanceof Practice) {
      assert.equal(label(e), 'Practice');
      assert.deepEqual(result.history, ['15.1']);
      assert.equal(result.match.id, p.match.id);
    } else if (label(e) === 'Branch') {
      assert.equal(result.game.id, child.id);
      assert.equal(result.original!.id, original.id);
    } else {
      assert.equal(result.game.id, original.id);
      assert.equal(result.cursor, 15);
    }
  }
});
void test('content, rules and slot compatibility are explicit, with unchanged recovery data', () => {
  const { open, api } = storage(),
    s = open();
  const old = makeSlot('Old', solo());
  if (!('save' in old.data)) throw Error();
  old.rules = old.data.save.position.tape.rules = 'command.duel@0';
  s.add(old);
  const row = fixtureAt(s.rows(), 0);
  assert.equal(compatible(row.slot!), false);
  assert.throws(() => openSlot(row.slot!), /matching rules/);
  assert.equal(api.getItem(row.key), row.raw);
  assert.equal(row.raw, JSON.stringify(old));
  const invalid: Entry = structuredClone(old);
  assert.throws(() =>
    parseEntry(JSON.stringify({ ...invalid, data: { ...invalid.data, cursor: 'unknown' } })),
  );
  api.setItem(row.key, 'corrupt');
  assert.equal(fixtureAt(s.rows(), 0).raw, 'corrupt');
  assert.equal(fixtureAt(s.rows(), 0).slot, undefined);
});
void test('live hotseat stays private even when a damaged slot claims the match ended', () => {
  const { open, api } = storage(),
    s = open();
  const e = makeSlot('Shared', { game: match().fork(15), modes: { A: 'human', B: 'human' } });
  s.add(e);
  const row = fixtureAt(s.rows(), 0);
  assert.equal(locked(row), true);
  if (!('save' in e.data)) throw Error();
  e.data.save.position.tape.steps.at(-1)!.events.push({ kind: 'result', text: 'Draw' });
  api.setItem(row.key, JSON.stringify(e));
  assert.equal(locked(fixtureAt(s.rows(), 0)), true);
  assert.throws(() => openSlot(e));
  api.setItem(row.key, JSON.stringify({ ...e, format: 'command.slot/0' }));
  assert.equal(locked(fixtureAt(s.rows(), 0)), true);
});
void test('quota failure retains the earlier bytes and rejects an unrelated storage key', () => {
  const { open, api, data } = storage(),
    s = open();
  s.add(makeSlot('One', solo()));
  const prior = [...data.entries()];
  api.setItem = () => {
    throw Error('quota');
  };
  assert.throws(() => s.add(makeSlot('Two', solo())), /quota/);
  assert.throws(() => s.rename(fixtureAt(s.rows(), 0), 'Renamed'), /quota/);
  const existing = fixtureAt(s.rows(), 0);
  assert.throws(() => s.remove({ ...existing, key: saveKey }));
  assert.deepEqual([...data.entries()], prior);
});
