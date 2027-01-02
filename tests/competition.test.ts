import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../src/bot';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { Leg, qualifiedPack } from '../src/competition/leg';
import { Competition, lock } from '../src/competition';

function season() {
  let time = 0;
  const league = new Competition(
    [
      { id: 'north', pool: 'human' },
      { id: 'south', pool: 'human' },
      { id: 'east', pool: 'human' },
      { id: 'cadet', pool: 'ai' },
      { id: 'tactical', pool: 'ai' },
    ],
    () => time,
  );
  const a = league.seat('north'),
    b = league.seat('south'),
    c = league.seat('east');
  const t = league.seat('cadet'),
    u = league.seat('tactical');
  return {
    league,
    a,
    b,
    c,
    t,
    u,
    advance: (delta: number) => {
      time += delta;
      league.tick();
    },
  };
}

type Seat = ReturnType<Competition['seat']>;
function read(seat: Seat) {
  const turn = seat.read();
  assert.equal(turn.status, 'playing');
  return turn;
}
function owner(a: Seat, b: Seat) {
  const { view } = read(a);
  return view.decision === view.self ? a : b;
}
function play(seat: Seat, pass = false) {
  const { match, leg, view } = read(seat);
  const action = pass ? view.legal.find((a) => a.kind === 'pass')! : choose(pack, view);
  const decision = { match, leg, revision: view.revision, action: action.id };
  seat.order(decision);
  return decision;
}

void test('ranked tickets accept only verified, distinct accounts on a pinned rules and pack build', () => {
  const { league, a, b, t } = season();
  assert.throws(() => league.seat('guest'));
  assert.throws(
    () =>
      new Competition([
        { id: 'double', pool: 'human' },
        { id: 'double', pool: 'ai' },
      ]),
  );
  const branch = new Match(pack, setup(90)).fork(0).exportPrivate();
  for (const extra of [
    { rules: 'command.duel.facing@1' },
    { content: 'updated' },
    { pack: 'custom' },
    { map: 'test' },
    { sources: 'other' },
    { format: 'exhibition' },
    { pool: 'ai' },
    { branch },
    { result: 'win' },
    { seed: 2 },
  ])
    assert.throws(() => a.join({ ...lock, ...extra } as typeof lock), /ticket/);
  const cloned = { ...lock };
  a.join(cloned);
  t.join(lock);
  assert.equal(a.read().status, 'waiting');
  assert.equal(t.read().status, 'waiting');
  assert.throws(() => a.join(lock));
  assert.equal(t.cancel(), true);
  b.join(lock);
  assert.equal(read(a).pool, 'human');
  assert.throws(() => a.join(lock));
  assert.equal(a.cancel(), false);
  assert.deepEqual(league.results('human'), []);
  const original = pack.rules.goal;
  try {
    pack.rules.goal = 1;
    assert.throws(() => season(), /qualification/);
  } finally {
    pack.rules.goal = original;
  }
});

void test('only engine orders advance a human duel and its verified draw counts once', () => {
  const { league, a, b } = season();
  a.join(lock);
  b.join(lock);
  const first = owner(a, b);
  const { view, match } = read(first);
  const other = first === a ? b : a;
  const order = { match, revision: view.revision, leg: 1, action: fixtureAt(view.legal, 0).id };
  assert.throws(() => other.order(order));
  assert.throws(() => first.order({ ...order, action: 'invented' }));
  const forged = { ...order, winner: 'A' };
  assert.throws(() => first.order(forged));
  assert.equal(read(first).view.revision, 0);
  const opened = play(first, true);
  assert.throws(() => first.order(opened));
  while (a.read().status === 'playing') play(owner(a, b), true);
  assert.throws(() => first.order(opened));
  const result = fixtureAt(league.results('human'), 0);
  assert.equal(result.scoreA, 0.5);
  assert.equal(result.counted, true);
  assert.equal(fixtureAt(result.results, 0).reason, 'completed');
  const game = Match.load(pack, fixtureAt(league.review(match).legs, 0).tape);
  assert.equal(game.result?.winner, null);
  assert.ok(
    league
      .standings('human')
      .every((r) => r.rating === 1500 && r.played === Number(r.id !== 'east')),
  );
  assert.ok(league.standings('ai').every((r) => r.played === 0));
  a.join(lock);
  b.join(lock);
  assert.equal(a.read().status, 'waiting'); // no repeated opponents this season
});

void test('AI swaps seats on the same shuffle. Both games replay and settle as one series', () => {
  const { league, t, u } = season();
  t.join(lock);
  u.join(lock);
  const { match } = read(t);
  const old = play(owner(t, u));
  while (read(t).leg === 1) play(owner(t, u));
  assert.equal(league.results('ai').length, 0);
  assert.throws(() => owner(t, u).order(old), /active leg/);
  while (t.read().status === 'playing') play(owner(t, u));
  const record = league.review(match);
  const left = fixtureAt(record.legs, 0),
    right = fixtureAt(record.legs, 1);
  assert.equal(left.players.A, right.players.B);
  assert.deepEqual(left.tape, right.tape);
  assert.equal(fixtureAt(league.results('ai'), 0).scoreA, 0.5);
  assert.ok(league.standings('ai').every((r) => r.played === 1));
  assert.ok(league.standings('human').every((r) => r.played === 0));
  assert.throws(() => t.join(lock), /eligible/);
  assert.deepEqual(league.review(match), record);
  fixtureAt(record.legs, 0).tape.steps.length = 0;
  assert.ok(fixtureAt(league.review(match).legs, 0).tape.steps.length > 0);
  assert.doesNotMatch(JSON.stringify(league.results('ai')), /seed|command|steps|hand|pile/);
});

void test('reconnecting restores a seat without extending the clock. The idle ruling is final at the deadline', () => {
  const { league, a, b, advance } = season();
  a.join(lock);
  b.join(lock);
  const { match } = read(a);
  const before = read(a).view;
  advance(10_000);
  league.connection('north', match, 1, false);
  advance(19_999);
  assert.equal(read(a).disconnected, true);
  league.connection('north', match, 1, true);
  assert.equal(read(a).remaining, 60_001);
  assert.deepEqual(read(a).view, before);
  const late = owner(a, b);
  advance(60_001);
  assert.equal(a.read().status, 'idle');
  assert.throws(() => late.order({ match, leg: 1, revision: 0, action: 'pass' }));
  advance(90_000);
  assert.equal(league.results('human').length, 1);
  assert.deepEqual(league.review(match).verdict.results[0], {
    winner: late === a ? 'south' : 'north',
    reason: 'idle',
  });
});

void test('disconnect decisions replay. Appeals hold ratings and removing a result recalculates later scores', () => {
  const { league, a, b, c, advance } = season();
  a.join(lock);
  b.join(lock);
  const { match } = read(a);
  league.connection('north', match, 1, false);
  advance(20_000);
  assert.throws(() => league.connection('north', match, 1, true));
  const saved = league.review(match);
  assert.deepEqual(saved.verdict.results, [{ winner: 'south', reason: 'disconnect' }]);
  assert.equal(fixtureAt(league.standings('human'), 0).rating, 1512);
  b.join(lock);
  c.join(lock);
  const next = read(c).match;
  league.connection('south', next, 1, false);
  advance(20_000);
  assert.equal(league.standings('human').find((r) => r.id === 'south')?.played, 2);
  assert.throws(() => c.dispute(match, 'clock'));
  assert.throws(() => league.rule(match, 'void'));
  a.dispute(match, 'clock');
  assert.throws(() => a.dispute(match, 'conduct'));
  assert.equal(league.review(match).case?.reporter, 'north');
  assert.equal(league.review(match).verdict.counted, false);
  league.rule(match, 'void');
  assert.throws(() => league.rule(match, 'confirm'));
  assert.equal(league.standings('human').find((r) => r.id === 'north')?.rating, 1500);
  assert.equal(league.standings('human').find((r) => r.id === 'south')?.rating, 1488);
  b.dispute(next, 'integrity');
  assert.ok(league.standings('human').every((r) => r.played === 0));
  league.rule(next, 'confirm');
  assert.equal(fixtureAt(league.standings('human'), 0).rating, 1512);
});

void test('repeated drops forfeit a series, simultaneous expiry leaves both ratings unchanged', () => {
  const { league, a, b, t, u, advance } = season();
  a.join(lock);
  b.join(lock);
  const { match } = read(a);
  for (let i = 0; i < 3; i++) {
    league.connection('north', match, 1, false);
    league.connection('north', match, 1, true);
  }
  league.connection('north', match, 1, false);
  assert.equal(fixtureAt(league.review(match).verdict.results, 0).winner, 'south');
  t.join(lock);
  u.join(lock);
  const pair = read(t).match;
  league.connection('cadet', pair, 1, false);
  league.connection('tactical', pair, 1, false);
  advance(20_000);
  assert.equal(fixtureAt(league.review(pair).verdict.results, 0).reason, 'no contest');
  assert.ok(league.standings('ai').every((r) => r.played === 0));
});

void test('a missing or altered accepted order fails adjudication, even with a legal terminal tape', () => {
  const leg = new Leg(qualifiedPack(), 7, { A: 'one', B: 'two' }, 0, 90_000);
  while (!leg.game.result) {
    const { decision, revision, legal } = leg.game.view();
    leg.record({
      at: revision,
      kind: 'order',
      command: {
        seat: decision,
        revision,
        action: legal.find((action) => action.kind === 'pass')!.id,
      },
    });
  }
  assert.equal(leg.audit(100).result.reason, 'completed');
  leg.entries.pop();
  assert.throws(() => leg.audit(100), /Adjudication/);
});

void test('placement ends after three distinct counted series, with bounded rosters and monotonic time', () => {
  const ids = ['north', 'east', 'south', 'west'];
  const roster = ids.map((id) => ({ id, pool: 'human' as const }));
  assert.throws(
    () => new Competition(Array.from({ length: 9 }, () => fixtureAt(roster, 0))),
    /full/,
  );
  let time = 0;
  const league = new Competition(roster, () => time);
  const first = league.seat('north');
  for (const other of ids.slice(1)) {
    first.join(lock);
    league.seat(other).join(lock);
    league.connection(other, read(first).match, 1, false);
    time += 20_000;
    league.tick();
  }
  assert.equal(fixtureAt(league.standings('human'), 0).id, 'north');
  assert.equal(fixtureAt(league.standings('human'), 0).provisional, false);
  assert.equal(
    league.standings('human').reduce((sum, r) => r.rating + sum, 0),
    6000,
  );
  assert.throws(() => first.join(lock), /eligible/);
  time--;
  assert.throws(() => league.tick(), /server time/);
});
