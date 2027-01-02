import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choose } from '../src/bot';
import { pack, setup } from '../src/pack';
import { OrderPlan, undoOrder, undoTarget } from '../src/planning';
import { Match } from '../src/replay';
import { skirmishPack, victoryOptions } from '../src/victory';

const full = skirmishPack(pack, victoryOptions(pack), 'full');
function pass(game: Match) {
  const v = game.view();
  game.play({
    seat: v.self,
    revision: v.revision,
    action: v.legal.find((a) => a.kind === 'pass')!.id,
  });
}

void test('A plan can be edited and cancelled. Only a legal, unchanged prefix can commit', () => {
  const game = new Match(full, setup(3)),
    initial = game.snapshot();
  const plan = new OrderPlan(full, game.view());
  assert.throws(() => new OrderPlan(pack, new Match(pack, setup(3)).view()));
  assert.throws(() => plan.queue(plan.view().legal.find((a) => a.kind === 'pass')!));
  assert.throws(() => plan.commit(game));
  const a = plan.view().legal.find((a) => a.kind === 'deploy')!;
  assert.throws(() => plan.queue({ ...a, cell: 48 }));
  plan.queue(a);
  assert.equal(
    fixtureAt(plan.view().players, 'B').handCount,
    fixtureAt(game.view().players, 'B').handCount,
  );
  assert.equal(plan.view().hand.length, game.view().hand.length - 1);
  assert.throws(() => plan.trim(-1));
  plan.trim(0);
  assert.deepEqual(plan.view(), game.view());
  plan.queue(a);
  const { next } = plan.commit(game);
  assert.deepEqual(next.view(), plan.view());
  assert.deepEqual(game.snapshot(), initial);
  assert.deepEqual(undoOrder(full, next, 'A', 0).snapshot(), initial);
  assert.equal(undoTarget(next, 'A', next.length), undefined);
  assert.equal(undoTarget(next, 'B', 0), undefined);
  assert.throws(() => plan.commit(next), /changed/);
  pass(next);
  assert.throws(() => undoOrder(full, next, 'B', 0));
});

void test('Two units can move and guard. Undo restores the exact branch, readiness and AP', () => {
  const parent = new Match(full, setup(3));
  for (const [name, cell] of [
    ['Response Operative', 0],
    ['Recon Specialist', 3],
  ] as const) {
    const order = parent
      .view()
      .legal.find(
        (a) =>
          a.kind === 'deploy' && a.cell === cell && fixtureAt(full.cards, a.card!).name === name,
      )!;
    parent.play({ revision: parent.length, seat: 'A', action: order.id });
  }
  pass(parent);
  pass(parent);
  const id = parent.id,
    game = parent.fork(parent.length),
    before = game.snapshot();
  const plan = new OrderPlan(full, game.view());
  for (const cell of [0, 3]) {
    const start = plan.view().legal.find((a) => a.kind === 'activate' && a.cell === cell)!;
    plan.queue(
      plan.preview(start).legal.find((a) => a.kind === 'move' && a.cell === cell + 7)!,
      start,
    );
    plan.queue(plan.view().legal.find((a) => a.kind === 'guard')!);
  }
  const { next, count } = plan.commit(game);
  assert.equal(count, 4);
  assert.deepEqual(Match.load(full, next.exportPrivate()).view(), plan.view());
  let previous = next;
  for (let length = 3; length >= 0; length--) {
    previous = undoOrder(full, previous, 'A', 0);
    plan.trim(length);
    assert.deepEqual(previous.view(), plan.view());
  }
  assert.deepEqual(previous.snapshot(), before);
  assert.equal(undoTarget(previous, 'A', 0), undefined);
  assert.equal(parent.id, id);
});

void test('A predicted shot never declines protection. A real reaction seals undo and the remaining draft', () => {
  const rules = skirmishPack(
    pack,
    { ...victoryOptions(pack), mode: 'elimination', rounds: 20 },
    'full',
    true,
  );
  const game = new Match(rules, setup(5));
  while (game.length < 19) {
    const v = game.view();
    game.play({ seat: v.self, revision: v.revision, action: choose(rules, v).id });
  }
  const plan = new OrderPlan(rules, game.view()),
    before = game.snapshot();
  plan.queue(plan.view().legal.find((a) => a.kind === 'attack' && a.autoGuard)!);
  assert.equal(fixtureAt(plan.lines, 0).pause, true);
  assert.equal(plan.view().decision, 'A');
  plan.queue(
    plan
      .view()
      .legal.find((a) => a.kind === 'guard' || a.kind === 'finish' || a.kind === 'deploy')!,
  );
  const { next, count, remaining } = plan.commit(game);
  assert.equal(count, 1);
  assert.equal(remaining, 1);
  assert.equal(next.decision, 'B');
  assert.ok(next.view().pending);
  assert.deepEqual(game.snapshot(), before);
  assert.throws(() => new OrderPlan(rules, next.view()));
  assert.equal(undoTarget(next, 'B', 0), undefined);
  next.play({
    seat: 'B',
    revision: next.length,
    action: next.view().legal.find((a) => a.kind === 'decline')!.id,
  });
  assert.equal(undoTarget(next, 'A', 0), undefined);
  assert.deepEqual(Match.load(rules, next.exportPrivate()).snapshot(), next.snapshot());
});
