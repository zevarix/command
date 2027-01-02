import { fixtureAt, jsonRoundTrip } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Match, hash } from '../src/replay';
import { pack, setup } from '../src/pack';
import { choose } from '../src/bot';
import type { Kind } from '../src/types';

function act(m: Match, kind: Kind, cell?: number, card?: string) {
  const v = m.view();
  const a = v.legal.find(
    (a) => a.kind === kind && (cell === undefined || cell === a.cell) && (!card || card === a.card),
  );
  assert.ok(a, 'Missing ' + kind + ' at revision ' + v.revision + ' ' + JSON.stringify(v.legal));
  return m.play({ seat: v.self, revision: v.revision, action: a.id });
}
function intercept() {
  const m = new Match(pack, setup(275));
  act(m, 'deploy', 3, 'R02');
  act(m, 'deploy', 45, 'S03');
  act(m, 'pass');
  act(m, 'pass');
  act(m, 'activate', 45);
  act(m, 'move', 38);
  act(m, 'finish');
  act(m, 'activate', 3);
  act(m, 'move', 24);
  act(m, 'finish');
  act(m, 'pass');
  act(m, 'pass');
  act(m, 'pass');
  act(m, 'activate', 38);
  act(m, 'attack', 24);
  return m;
}
void test('Take Command at a real Heavy Brute shot, through the ordinary legal opening', () => {
  const m = intercept(),
    cursor = m.length,
    v = m.view();
  assert.equal(v.active, 'B');
  assert.equal(v.decision, 'A');
  assert.equal(v.pending?.damage, 3);
  assert.equal(m.view('B').legal.length, 0);
  assert.ok(!m.view('B').hand.includes('R02'));
  const step = act(m, 'react', undefined, 'N02');
  const before = JSON.stringify(m.exportPrivate());
  const yes = m.fork(cursor),
    no = m.fork(cursor);
  assert.equal(yes.branch?.recording, m.id);
  assert.equal(yes.branch?.stateHash, m.snapshot(cursor).hash);
  assert.equal(yes.unranked, true);
  assert.equal(Object.hasOwn(yes, 'unranked'), false);
  assert.equal(Reflect.set(yes, 'unranked', false), false);
  assert.deepEqual(act(yes, 'react', undefined, 'N02'), step);
  act(no, 'decline');
  assert.equal(yes.view().pieces.find((p) => p.cell === 24)?.hp, 2);
  assert.equal(
    no.view().pieces.find((p) => p.cell === 24),
    undefined,
  );
  assert.notEqual(yes.snapshot().hash, no.snapshot().hash);
  for (const replay of [m, yes, no]) {
    assert.ok(!replay.view().pending);
    assert.throws(() => replay.play(step.command));
    assert.equal(replay.view().decision, 'B');
    assert.equal(Match.load(pack, jsonRoundTrip(replay.exportPrivate())).id, replay.id);
  }
  assert.equal(JSON.stringify(m.exportPrivate()), before);
});
void test('complete bot match restores byte-for-byte without controller calls and rejects drift', () => {
  const m = new Match(pack, setup(25));
  while (!m.result && m.length < 500) {
    const v = m.view();
    m.play({ seat: v.self, revision: v.revision, action: choose(pack, v).id });
  }
  assert.ok(m.result);
  assert.equal(m.at(0).revision, 0);
  const t = m.exportPrivate(),
    reloaded = Match.load(pack, jsonRoundTrip(t));
  assert.deepEqual(reloaded.result, m.result);
  assert.equal(reloaded.snapshot().hash, m.snapshot().hash);
  assert.equal(Match.restore(pack, m.snapshot()).id, m.id);
  assert.throws(() => m.fork(m.length));
  assert.throws(() => Match.load({ ...pack, version: 'next' }, t));
  assert.throws(() => Match.load(pack, { ...t, content: hash({}) }));
  assert.throws(() => Match.load(pack, { ...t, format: 'unknown' as never }));
  assert.throws(() => Match.restore(pack, { ...m.snapshot(), format: 'unknown' as never }));
  assert.throws(() => Match.restore(pack, { ...m.snapshot(), hash: 'x' }));
  assert.throws(() => Match.load(pack, m.publicLog() as never));
  assert.doesNotMatch(
    JSON.stringify(m.publicLog()),
    /"(hand|pile|seed|setup|parent|steps|snapshot|command|hash)":/,
  );
  fixtureAt(t.steps, 1).events.push({ kind: 'forged', text: 'made up' });
  assert.throws(() => Match.load(pack, t));
});
