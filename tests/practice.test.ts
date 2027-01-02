import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Practice } from '../src/practice';
import { Match } from '../src/replay';
import { pack } from '../src/pack';
import cover from './fixtures/relay-07.json' with { type: 'json' };
import decline from './fixtures/relay-07-decline.json' with { type: 'json' };

void test('Hold D4 starts at the real reaction and reproduces both recorded choices', () => {
  const p = new Practice('hold');
  const source = structuredClone(cover);
  const start = p.match.snapshot();
  assert.equal(start.revision, 15);
  assert.equal(start.tape.parent?.recording, p.original.id);
  assert.equal(start.hash, decline.parent.stateHash);
  assert.equal(p.match.decision, 'A');
  assert.equal(p.match.view().pending?.damage, 3);
  assert.deepEqual(
    p.orders.map((o) => o.kind),
    ['react', 'decline'],
  );
  assert.deepEqual(p.orders, p.match.view().legal);
  for (const order of p.orders) {
    const protect = order.kind === 'react';
    const step = fixtureAt((protect ? cover : decline).steps, 15);
    const events = p.play(order.id);
    assert.deepEqual(events, step.events);
    assert.equal(p.match.snapshot().hash, step.hash);
    assert.equal(p.success, protect);
    assert.equal(p.done, true);
    assert.match(
      p.feedback,
      protect ? /1 CP.*1 damage.*holds D4.*2 HP.*slowed/ : /0 CP.*3 damage.*0 HP.*D4 is open/,
    );
    assert.deepEqual(p.orders, []);
    assert.throws(() => p.play(order.id));
    assert.deepEqual(p.original.exportPrivate(), source);
    const resume = new Practice(p.id, p.history);
    assert.equal(resume.match.id, p.match.id);
    assert.equal(resume.feedback, p.feedback);
    p.retry();
    assert.deepEqual(p.match.snapshot(), start);
    assert.equal(p.feedback, '');
    assert.equal(p.done, false);
    assert.equal(p.success, false);
    assert.deepEqual(p.history, []);
    assert.deepEqual(p.original.exportPrivate(), source);
  }
});

void test('practice resumes only validated lesson choices and cannot affect an unrelated game', () => {
  const p = new Practice('hold');
  const live = new Match(pack, p.original.exportPrivate().setup);
  const liveBefore = live.snapshot();
  const start = p.match.snapshot();
  assert.throws(() => new Practice('other'));
  for (const bad of [['15.2'], ['15.0', '15.1'], ['0.10'], [null], null, '15.0']) {
    assert.throws(() => new Practice('hold', bad as string[]));
  }
  assert.throws(() => p.play('15.2'));
  assert.deepEqual(p.match.snapshot(), start);
  p.play(fixtureAt(p.orders, 0).id);
  const history = p.history;
  history.length = 0;
  assert.equal(p.history.length, 1);
  p.retry();
  assert.deepEqual(live.snapshot(), liveBefore);
});

void test('deployment offers all seven home tiles and only Recon', () => {
  const p = new Practice('deploy');
  const cells = pack.map.deployment['A'];
  assert.deepEqual(
    p.orders.map((a) => a.cell),
    cells,
  );
  assert.ok(p.orders.every((a) => a.kind === 'deploy' && a.card === 'R02'));
  assert.throws(() => p.play(p.match.view().legal.find((a) => a.card === 'R01')!.id));
  assert.equal(p.match.length, 0);
  for (const order of p.orders) {
    const events = p.play(order.id);
    assert.deepEqual(
      events.map((e) => e.kind),
      ['deploy'],
    );
    const view = p.match.view('A');
    assert.equal(view.pieces.length, 1);
    assert.equal(fixtureAt(view.pieces, 0).cell, order.cell);
    assert.equal(fixtureAt(view.pieces, 0).ready, false);
    assert.equal(fixtureAt(view.players, 'A').cp, 3);
    assert.equal(view.decision, 'B');
    assert.match(p.feedback, /wait until next round/);
    assert.ok(p.success);
    p.retry();
  }
});

void test('at zero CP only a second pass is legal and initiative changes hands', () => {
  const p = new Practice('initiative');
  const before = p.match.view();
  assert.equal(fixtureAt(before.players, 'A').cp, 0);
  assert.ok(
    before.hand.length > 0 &&
      before.hand.every((id) => fixtureAt(pack.cards, id).cost > fixtureAt(before.players, 'A').cp),
  );
  assert.equal(before.first, 'A');
  assert.equal(before.passes, 1);
  assert.equal(before.pieces.filter((u) => u.ready).length, 0);
  assert.deepEqual(before.legal, p.orders);
  assert.deepEqual(
    p.orders.map((a) => a.kind),
    ['pass'],
  );
  assert.deepEqual(
    p.play(fixtureAt(p.orders, 0).id).map((e) => e.kind),
    ['pass', 'round'],
  );
  const after = p.match.view();
  assert.deepEqual(
    [after.round, after.first, after.decision, after.passes, fixtureAt(after.players, 'A').cp],
    [2, 'B', 'B', 0, 5],
  );
  assert.ok(after.pieces.every((u) => u.ready));
  assert.ok(p.success);
});

void test('every legal Recon move scores after consecutive passes, only D4 earns the bonus', () => {
  const p = new Practice('score');
  assert.deepEqual(
    p.orders,
    p.match.view().legal.filter((a) => a.kind === 'move'),
  );
  assert.equal(p.orders.length, 15);
  const relay = pack.map.tiles.indexOf('relay');
  assert.equal(p.orders.filter((a) => a.cell === relay).length, 1);
  for (const order of p.orders) {
    const d4 = order.cell === relay;
    const events = p.play(order.id);
    const after = p.match.view();
    assert.deepEqual(
      events.map((e) => e.kind),
      ['move', 'finish', 'pass', 'pass', ...(d4 ? ['score'] : []), 'round'],
    );
    assert.equal(after.round, 3);
    assert.equal(fixtureAt(after.players, 'A').vp, d4 ? 1 : 0);
    assert.equal(fixtureAt(after.players, 'A').cp, d4 ? 8 : 7);
    assert.equal(p.success, d4);
    assert.match(p.feedback, d4 ? /1 VP and 1 extra CP.*8 CP/ : /0 VP.*7 CP.*Try D4/);
    p.retry();
  }
});

void test('retry and validated resume reproduce each drill without mutating the archive', () => {
  for (const id of ['deploy', 'initiative', 'score']) {
    const p = new Practice(id);
    const start = p.match.id;
    for (const order of p.orders) {
      p.play(order.id);
      const restored = new Practice(id, p.history);
      assert.deepEqual(restored.match.exportPrivate(), p.match.exportPrivate());
      assert.equal(restored.success, p.success);
      assert.equal(restored.done, true);
      assert.equal(restored.feedback, p.feedback);
      assert.deepEqual(restored.orders, []);
      assert.throws(() => restored.play(order.id));
      assert.deepEqual(p.original.exportPrivate(), cover);
      p.retry();
      assert.equal(p.match.id, start);
      assert.deepEqual(p.history, []);
    }
  }
});
