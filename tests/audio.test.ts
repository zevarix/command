import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settings } from '../src/audio';
import { Match } from '../src/replay';
import { pack } from '../src/pack';
import clips from '../src/stargazer/audio.json' with { type: 'json' };
import { recording } from './recordings';

void test('a missing or malformed preference cannot enable sound', () => {
  for (const raw of [null, '{', '[]', '{"on":true}', '{"on":1,"music":40,"effects":80}'])
    assert.deepEqual(settings(raw), { on: false, music: 44, effects: 70 });
  assert.deepEqual(settings('{"on":true,"music":-1,"effects":105}'), {
    on: true,
    music: 0,
    effects: 100,
  });
  assert.deepEqual(settings('{"on":false,"music":77,"effects":0}'), {
    on: false,
    music: 77,
    effects: 0,
  });
});
void test('the effects bank has guard space between all 15 cues', () => {
  const slices = Object.values(clips)
    .map((slice) => {
      const [start, duration] = slice;
      assert.ok(start !== undefined && duration !== undefined);
      return [start, duration] as const;
    })
    .sort(([a], [b]) => a - b);
  assert.equal(slices.length, 15);
  let end = 0;
  for (const [start, duration] of slices) {
    assert.ok(start - end >= 0.1 && duration > 0.1);
    end = start + duration;
  }
  assert.ok(end <= 18.61);
});
void test('replay playback obtains just the current command without changing its recording', () => {
  const tape = recording('relay-07');
  const game = Match.load(pack, tape);
  for (let i = 0; i < game.length; i++)
    assert.deepEqual(game.events(i + 1, i), fixtureAt(tape.steps, i).events);
  assert.deepEqual(game.exportPrivate(), tape);
});
