import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recording } from './recordings';
import { standardPack as pack } from '../src/pack';
import { Match } from '../src/replay';
import {
  TeamMatch,
  localPilot,
  orderKey,
  sideOf,
  teamBot,
  type Pilot,
  type Side,
  type TeamMode,
} from '../src/teams';

function start(seed = 3, first: Side = 'blue', mode: TeamMode = 'versus') {
  return new TeamMatch(pack, { seed, first, mode });
}
function command(m: TeamMatch, order: string) {
  const { decision: seat, revision } = m.view();
  return { revision, seat, order };
}
function play(m: TeamMatch, ...orders: string[]) {
  for (const order of orders) m.play(command(m, order));
}
function options(m: TeamMatch) {
  return m.view(m.view().decision).legal.map(orderKey);
}

void test('team views expose only own support, partner counts and public units', () => {
  const m = start(),
    a = m.view('A'),
    b = m.view('B'),
    observer = m.view();
  assert.deepEqual(a.hand, ['N01']);
  assert.deepEqual(b.hand, ['N02']);
  assert.deepEqual(a.alliedStock, { C: 2 });
  assert.deepEqual(b.alliedStock, { D: 2 });
  assert.deepEqual(a.units, b.units);
  assert.deepEqual(observer.alliedStock, {});
  assert.deepEqual(observer.hand, []);
  assert.deepEqual(observer.legal, []);
  assert.deepEqual(b.legal, []);
  for (const view of [a, b, observer])
    assert.doesNotMatch(JSON.stringify(view), /"(seed|setup|hands|steps)"/);
  a.units.A.hp = 0;
  a.hand.pop();
  assert.equal(m.view('A').units.A.hp, 4);
  assert.equal(m.view('A').hand.length, 1);
  const fresh = command(m, 'move-11');
  assert.throws(() => m.play({ ...fresh, seat: 'C' }));
  assert.throws(() => m.play({ ...fresh, order: 'move-21' }));
  m.play(fresh);
  assert.throws(() => m.play(fresh));
  assert.ok(!options(m).some((a) => a.startsWith('move')));
  assert.throws(() => m.play(command(m, 'attack-3')));
  assert.equal(m.view().revision, 1);
});

void test('the target may defer to their ally, then only one pilot can prevent damage', () => {
  const m = start();
  play(m, 'move-11', 'attack-21');
  assert.equal(m.view().active, 'A');
  assert.equal(m.view().decision, 'D');
  assert.deepEqual(m.view().pending, { target: 'D', damage: 2 });
  assert.deepEqual(options(m), ['cover', 'decline']);
  assert.throws(() => m.play({ ...command(m, 'cover'), seat: 'B' }));
  play(m, 'decline');
  assert.equal(m.view().decision, 'B');
  assert.deepEqual(m.view('A').legal, []);
  assert.deepEqual(m.view('D').legal, []);
  assert.deepEqual(TeamMatch.load(pack, m.save()).view('B'), m.view('B'));
  const reply = command(m, 'cover');
  m.play(reply);
  assert.equal(m.view().active, 'B');
  assert.equal(m.view().pending, undefined);
  assert.equal(m.view().units.D.hp, 2);
  assert.deepEqual(m.view('D').hand, ['N02']);
  assert.deepEqual(m.view('B').hand, ['N01']);
  assert.deepEqual(m.view('D').alliedStock, { B: 1 });
  assert.throws(() => m.play(reply));
  play(m, 'repair-21');
  assert.equal(m.view().units.D.hp, 3);
  assert.deepEqual(m.view('B').hand, []);
  const fallback = start(14);
  play(fallback, 'move-11', 'attack-21');
  assert.equal(fallback.view().decision, 'B');
  play(fallback, 'decline');
  assert.equal(fallback.view().units.D.hp, 1);
});

void test('disconnect suspends a pending shot until every live seat rejoins', () => {
  const m = start();
  play(m, 'move-11', 'attack-21');
  const tape = m.save(),
    prior = m.view('D'),
    reply = command(m, 'cover');
  m.connection('B', false);
  m.connection('D', false);
  assert.deepEqual(m.view('D').hand, []);
  assert.throws(() => m.play(reply));
  m.connection('D', true);
  assert.deepEqual(m.view('D').legal, []);
  assert.throws(() => m.play(reply));
  m.connection('B', true);
  assert.deepEqual(m.view('D'), prior);
  assert.deepEqual(m.save(), tape);
  m.play(reply);
  assert.equal(m.view().units.D.hp, 2);
  assert.equal(m.view().decision, 'B');
  assert.equal(m.view().pending, undefined);
});

void test('Guard, Protect and Brace each apply a shield. Only Brace extends range', () => {
  const m = start(11);
  play(m, 'move-2', 'protect-3');
  assert.ok(m.view().units.C.guard);
  play(m, 'move-13', 'attack-3');
  assert.equal(m.view().units.C.hp, 2);
  assert.equal(m.view().units.C.guard, false);
  const plain = start(11);
  play(plain, 'finish', 'finish', 'guard');
  assert.ok(!options(plain).includes('attack-23'));
  const braced = start(11);
  play(braced, 'finish', 'finish', 'brace');
  assert.ok(braced.view().units.C.guard);
  assert.ok(options(braced).includes('attack-23'));
  play(braced, 'attack-23');
  assert.equal(braced.view().units.B.hp, 1);
});

void test('shared objectives score once per round. Initiative rotates after all living pilots act', () => {
  const m = start();
  assert.deepEqual(m.view().queue, ['A', 'B', 'C', 'D']);
  play(m, 'move-11', 'guard', 'finish', 'move-13', 'guard', 'finish');
  assert.equal(m.view().units.A.guard, false);
  assert.deepEqual(m.view().queue, ['B', 'C', 'D', 'A']);
  play(m, 'finish', 'move-14', 'guard', 'finish', 'move-10');
  assert.deepEqual(m.view().score, { blue: 0, orange: 0 });
  play(m, 'guard');
  assert.deepEqual(m.view().score, { blue: 2, orange: 0 });
  assert.deepEqual(m.view().queue, ['C', 'D', 'A', 'B']);
  play(m, 'finish', 'finish', 'finish', 'finish');
  assert.deepEqual(m.view().score, { blue: 4, orange: 0 });
  assert.deepEqual(m.view().result, { winner: 'blue', reason: 'Signal secured' });
  assert.throws(() => play(m, 'finish'));
  const tie = start(1, 'orange');
  for (const order of ['BADC', 'ADCB', 'DCBA', 'CBAD']) {
    assert.equal(tie.view().queue.join(''), order);
    play(tie, 'finish', 'finish', 'finish', 'finish');
  }
  assert.deepEqual(tie.view().result, { winner: null, reason: 'Round limit' });
});

void test('defeated pilots leave the queue immediately, have no private view, and cannot stall a match', () => {
  const m = start(698, 'blue', 'coop');
  let defeated: Pilot | undefined;
  while (!m.view().result) {
    const v = m.view(m.view().decision);
    m.play(teamBot(pack, v));
    for (const u of Object.values(m.view().units))
      if (!u.hp && !m.view().result) {
        defeated = u.seat;
        assert.ok(!m.view().queue.includes(defeated));
        assert.deepEqual(m.view(defeated).hand, []);
        m.connection(defeated, false);
        assert.deepEqual(m.view().paused, []);
      }
  }
  assert.ok(defeated);
  assert.deepEqual(m.view().result, { winner: 'blue', reason: 'Elimination' });
  assert.deepEqual(m.view().queue, []);
});

void test('both hotseat and 2 vs local AI finish and replay under both initiative choices', () => {
  for (const mode of ['coop', 'versus'] as const)
    for (const first of ['blue', 'orange'] as const)
      for (const seed of [0, 3, 5, 11, 698, 0xffffffff]) {
        const m = start(seed, first, mode);
        while (!m.view().result) {
          const v = m.view(m.view().decision);
          assert.equal(
            localPilot(mode, v.decision),
            mode === 'coop' && sideOf[v.decision] === 'orange',
          );
          assert.ok(v.revision < 64);
          m.play(teamBot(pack, v));
        }
        const loaded = TeamMatch.load(pack, JSON.parse(JSON.stringify(m.save())));
        assert.deepEqual(loaded.view(), m.view());
      }
});

void test('invalid or altered team tapes fail closed, both legacy duel recordings remain byte-equivalent', () => {
  const m = start();
  play(m, 'guard');
  const tape = m.save();
  assert.throws(() => TeamMatch.load(pack, { ...tape, content: 'changed' }));
  assert.throws(() => TeamMatch.load(pack, { ...tape, setup: { ...tape.setup, seed: -1 } }));
  fixtureAt(tape.steps, 0).hash = 'changed';
  assert.throws(() => TeamMatch.load(pack, tape));
  assert.throws(() => Match.load(pack, m.save() as never));
  for (const [file, expected] of [
    ['relay-07', 'e7e1402f776f4b8d'],
    ['relay-07-decline', 'f26f7150bd395e64'],
  ] as const) {
    const source = recording(file);
    assert.throws(() => TeamMatch.load(pack, source));
    const duel = Match.load(pack, source);
    assert.equal(duel.snapshot().hash, expected);
    assert.deepEqual(duel.exportPrivate(), source);
  }
});
