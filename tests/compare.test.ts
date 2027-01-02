import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../src/bot';
import { beginMission, recordMission, report } from '../src/campaign';
import { skirmishPack } from '../src/victory';
import { compare, examplePair, isSource } from '../src/compare';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';

void test('D4 comparison shows immediate survival and five later points from the relay', () => {
  const [a, b] = examplePair();
  const snapshots = [a.exportPrivate(), b.exportPrivate()];
  const { common, before, original, branch, difference } = compare(a, b);
  assert.deepEqual(difference, {
    round: 3,
    rows: [{ label: 'D4', original: 'A +1 VP', branch: 'Open' }],
  });
  assert.equal(common, 15);
  assert.equal(before.round, 3);
  assert.equal(original.after.revision, 16);
  assert.equal(branch.after.revision, 16);
  assert.match(original.action!, /Cover Protocol/);
  assert.match(branch.action!, /declines/);
  assert.deepEqual(before.seats.A, { cp: 8, vp: 1, hp: 3 });
  assert.deepEqual(original.after.seats.A, { cp: 7, vp: 1, hp: 2 });
  assert.deepEqual(branch.after.seats.A, { cp: 8, vp: 1, hp: 0 });
  assert.deepEqual(
    [before.control['D4'], original.after.control['D4'], branch.after.control['D4']],
    ['A', 'A', null],
  );
  assert.deepEqual(original.relayScores, { A: 5, B: 0 });
  assert.deepEqual(branch.relayScores, { A: 0, B: 0 });
  const { latest: x } = original,
    { latest: y } = branch;
  assert.deepEqual(
    [x.round, fixtureAt(x.seats, 'A').vp, fixtureAt(x.seats, 'B').vp, x.outcome?.winner],
    [7, 8, 3, 'A'],
  );
  assert.deepEqual(
    [y.round, fixtureAt(y.seats, 'A').vp, fixtureAt(y.seats, 'B').vp, y.outcome?.winner],
    [8, 4, 4, null],
  );
  assert.deepEqual(x.control, { A4: 'A', D4: 'A', G4: 'B' });
  assert.deepEqual(y.control, { A4: 'A', D4: null, G4: 'B' });
  assert.deepEqual([a.exportPrivate(), b.exportPrivate()], snapshots);
  const retry = a.fork(common);
  retry.play(fixtureAt(b.exportPrivate().steps, common).command);
  assert.equal(retry.snapshot().hash, b.snapshot(common + 1).hash);
  assert.deepEqual([a.exportPrivate(), b.exportPrivate()], snapshots);
});

void test('prefix reflects actual play, even if the branch began several orders earlier', () => {
  const [a, b] = examplePair();
  const early = a.fork(8);
  for (const step of b.exportPrivate().steps.slice(8, 16)) early.play(step.command);
  const result = compare(a, early);
  assert.equal(result.difference, undefined);
  assert.equal(isSource(a, early), true);
  assert.equal(isSource(b, early), false);
  assert.equal(early.branch?.revision, 8);
  assert.equal(result.common, 15);
  assert.equal(result.branch.latest.outcome, undefined);
  assert.equal(result.branch.latest.revision, 16);
  assert.deepEqual(result.branch.after, result.branch.latest);
  assert.deepEqual(compare(early, a).original, result.branch);
  assert.doesNotMatch(JSON.stringify(result), /"(?:hand|pile|discard|setup|steps|command|legal)"/);
});

void test('identical lines, shorter recordings and first-choice divergence have valid boundaries', () => {
  const [a] = examplePair();
  const equal = compare(a, a);
  assert.equal(equal.common, a.length);
  assert.equal(equal.original.action, undefined);
  assert.deepEqual(equal.original.after, equal.original.latest);
  const shorter = compare(a, a.fork(15));
  assert.equal(shorter.common, 15);
  assert.equal(shorter.branch.action, undefined);
  assert.deepEqual(shorter.branch.latest, shorter.before);
  const child = a.fork(0);
  child.play({ seat: 'A', revision: 0, action: fixtureAt(child.view().legal, 0).id });
  const initial = compare(a, child);
  assert.equal(initial.common, 0);
  assert.equal(initial.last, undefined);
  assert.deepEqual(initial.before.pieces, []);
  assert.equal(fixtureAt(initial.original.after.seats, 'A').hp, 3);
  assert.equal(fixtureAt(initial.branch.after.seats, 'A').hp, 4);
});

void test('different starts or divergent steps cannot claim a shared replay', () => {
  const [a, b] = examplePair();
  assert.throws(() => compare(a, new Match(pack, setup(276))), /same opening/);
  assert.throws(() => compare(a, new Match(pack, setup(275, undefined, 'B'))), /same opening/);
  const invalid = b.exportPrivate();
  fixtureAt(fixtureAt(invalid.steps, 14).events, 0).text = 'Other event';
  b.exportPrivate = () => invalid;
  assert.throws(() => compare(a, b), /diverged/);
});

void test('a real archive ID cannot attach a parent if recorded orders diverged before the claimed revision', () => {
  const [a, b] = examplePair();
  const other = b.snapshot(16);
  other.tape.parent = { recording: a.id, revision: 16, stateHash: other.hash };
  assert.equal(isSource(a, Match.restore(pack, other)), false);
});

void test('the Switchyard comparison attributes the new route and casualty to the right line', () => {
  function complete(game: Match) {
    const content = game.contentPack();
    while (!game.result) {
      const v = game.view();
      game.play({ seat: v.self, action: choose(content, v).id, revision: v.revision });
    }
    return game;
  }
  const source = complete(beginMission(complete(beginMission(undefined, 0)), 1));
  const child = source.fork(84);
  const order = child.view().legal.find((a) => a.kind === 'move' && a.cell === 19)!;
  child.play({ seat: 'A', revision: 84, action: order.id });
  complete(child);
  assert.equal(isSource(source, child), true);
  const { difference, original, branch } = compare(source, child);
  assert.deepEqual(difference, {
    round: 5,
    rows: [{ label: 'D4', original: 'A +1 VP', branch: 'B +1 VP' }],
  });
  assert.equal(original.mission?.next, 'Clear Skies');
  assert.equal(branch.mission?.next, 'Service Tunnel');
  assert.ok(!original.mission?.lost.includes('Swift'));
  assert.ok(branch.mission?.lost.includes('Swift'));
});

void test('a modified mission branch counts pieces and HP and cannot create an official report', () => {
  const mission = beginMission(undefined, 0);
  const variant = skirmishPack(mission.contentPack(), { mode: 'elimination', goal: 8, rounds: 1 });
  const game = new Match(variant, mission.exportPrivate().setup);
  const play = (line: Match, kind: 'deploy' | 'pass') => {
    const v = line.view();
    line.play({
      seat: v.self,
      revision: v.revision,
      action: v.legal.find((o) => o.kind === kind)!.id,
    });
  };
  play(game, 'deploy');
  while (!game.result) play(game, 'pass');
  const child = game.fork(0);
  while (!child.result) play(child, 'pass');
  const { difference, original, branch } = compare(game, child);
  assert.deepEqual(difference, {
    round: 1,
    rows: [
      {
        label: 'A',
        original: '1 in play · ' + fixtureAt(original.latest.seats, 'A').hp + ' HP',
        branch: '0 in play · 0 HP',
      },
    ],
  });
  assert.ok(fixtureAt(original.latest.seats, 'A').hp > 0);
  assert.equal(original.mission, undefined);
  assert.equal(branch.mission, undefined);
  for (const line of [game, child]) {
    assert.throws(() => report(line));
    assert.throws(() => beginMission(line));
    recordMission(line, {
      length: 0,
      key: () => null,
      getItem: () => null,
      setItem: () => assert.fail('Unexpected campaign write'),
    });
  }
});
