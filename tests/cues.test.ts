import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { recording } from './recordings';
import { test } from 'node:test';
import { cuesFor, scoreFor } from '../src/cues';
import { pack } from '../src/pack';
import { Match } from '../src/replay';
import type { Event } from '../src/types';

const cover = Match.load(pack, recording('relay-07'));
const decline = Match.load(pack, recording('relay-07-decline'));
const events = (...kinds: string[]): Event[] => kinds.map((kind) => ({ kind, text: '' }));

void test('live first order suppresses the activation cue while replay preserves both steps', () => {
  const game = cover.fork(4);
  const start = game.view().legal.find((a) => a.kind === 'activate' && a.cell === 45)!;
  const order = game.previewUnit(start).legal.find((a) => a.kind === 'move' && a.cell === 38)!;
  const accepted = game.playUnit(start, order);
  const recorded = cover.exportPrivate().steps.slice(4, 6);
  assert.deepEqual(accepted, recorded);
  assert.deepEqual(
    cuesFor(
      accepted.flatMap((s) => s.events),
      'B',
    ),
    ['move'],
  );
  assert.deepEqual(
    recorded.map((s) => cuesFor(s.events, 'B')),
    [['select'], ['move']],
  );
});

void test('the archived shot waits for the defender and resolves once in each branch', () => {
  const a = cover.exportPrivate().steps;
  const b = decline.exportPrivate().steps;
  assert.deepEqual(a[14], b[14]);
  for (const seat of ['A', 'B', 'spectator']) {
    assert.deepEqual(cuesFor(fixtureAt(a, 14).events, seat), ['attack']);
    assert.deepEqual(cuesFor(fixtureAt(a, 15).events, seat), ['react', 'impact']);
    assert.deepEqual(cuesFor(fixtureAt(b, 15).events, seat), ['destroy']);
  }
});

void test('round and result announcements replace the pass and individual score events', () => {
  const steps = cover.exportPrivate().steps;
  assert.deepEqual(cuesFor(fixtureAt(steps, 2).events, 'A'), ['pass']);
  assert.deepEqual(cuesFor(fixtureAt(steps, 3).events, 'A'), ['round']);
  const result = steps.at(-1)!.events;
  assert.deepEqual(cuesFor(result, 'A'), ['victory']);
  assert.deepEqual(cuesFor(result, 'B'), ['defeat']);
  assert.deepEqual(cuesFor(result, 'spectator'), ['victory']);
  const draw = decline.exportPrivate().steps.at(-1)!.events;
  for (const seat of ['A', 'B', 'spectator']) assert.deepEqual(cuesFor(draw, seat), ['draw']);
  assert.deepEqual(cuesFor([{ kind: 'result', text: 'B wins · 3–8' }], 'A'), ['defeat']);
  assert.deepEqual(cuesFor([{ kind: 'result', text: 'Unknown' }], 'B'), []);
  assert.deepEqual(cuesFor([{ kind: 'score', text: 'B wins · 3–8' }], 'B'), []);
});

void test('one action and one consequence at most, even for multi-target effects', () => {
  const route = (...kinds: string[]) => cuesFor(events(...kinds), 'A');
  assert.deepEqual(route('activate', 'attack', 'damage', 'status', 'damage'), ['attack', 'impact']);
  assert.deepEqual(route('attack', 'damage', 'defeat', 'damage', 'defeat'), ['attack', 'destroy']);
  assert.deepEqual(route('decline', 'damage'), ['impact']);
  assert.deepEqual(route('react', 'damage', 'defeat'), ['react', 'destroy']);
  assert.deepEqual(route('activate', 'ability', 'generate'), ['deploy']);
  assert.deepEqual(route('tactic', 'generate'), ['deploy']);
  assert.deepEqual(route('deploy'), ['deploy']);
  assert.deepEqual(route('tactic', 'heal'), ['ability']);
  assert.deepEqual(route('activate', 'ability', 'heal'), ['ability']);
  assert.deepEqual(route('activate', 'guard'), ['guard']);
  assert.deepEqual(route('finish'), ['turn']);
  assert.deepEqual(route('unsupported', 'status'), []);
  assert.deepEqual(route(), []);
});

void test('all recorded decisions route deterministically without changing input or sharing output', () => {
  for (const match of [cover, decline]) {
    for (const step of match.exportPrivate().steps) {
      const batch = Object.freeze(step.events.map((e) => Object.freeze(e)));
      const cues = cuesFor(batch, 'A');
      assert.ok(cues.length >= 1 && cues.length <= 2);
      assert.deepEqual(cuesFor(batch, 'A'), cues);
      cues.length = 0;
      assert.ok(cuesFor(batch, 'A').length);
    }
  }
});

void test('score changes at round six and rewinds with the replay', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 5].map(scoreFor), [
    'array',
    'array',
    'array',
    'array',
    'array',
    'burn',
    'burn',
    'burn',
    'array',
  ]);
});
