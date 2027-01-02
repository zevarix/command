import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recording } from './recordings';
import { Match } from '../src/replay';
import { pack } from '../src/pack';

void test('archived UI exercise remains playable at the decisive shot', () => {
  const cover = Match.load(pack, recording('relay-07')),
    decline = Match.load(pack, recording('relay-07-decline'));
  assert.equal(decline.branch?.recording, cover.id);
  const cursor = decline.branch.revision;
  assert.equal(cursor, 15);
  assert.equal(cover.snapshot(cursor).hash, decline.branch.stateHash);
  const attempt = cover.fork(cursor);
  const { self, legal, pending, active } = attempt.view();
  assert.equal(self, 'A');
  assert.equal(active, 'B');
  assert.equal(pending?.damage, 3);
  assert.deepEqual(
    legal.map((a) => a.kind),
    ['react', 'decline'],
  );
  attempt.play({
    revision: cursor,
    seat: self,
    action: legal.find((a) => a.kind === 'decline')!.id,
  });
  for (const { command } of decline.exportPrivate().steps.slice(cursor + 1)) attempt.play(command);
  assert.equal(attempt.id, decline.id);
  assert.equal(attempt.result?.winner, null);
  assert.equal(cover.result?.winner, 'A');
  assert.deepEqual(
    Object.values(cover.view().players).map((p) => p.vp),
    [8, 3],
  );
  assert.deepEqual(
    Object.values(decline.view().players).map((p) => p.vp),
    [4, 4],
  );
});
