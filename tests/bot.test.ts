import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benchmark, fixtures } from '../scripts/benchmark';
import { choose, decide } from '../src/bot';
import { create, apply, observe } from '../src/engine';
import { pack, setup } from '../src/pack';
import type { State, Piece } from '../src/types';

function game() {
  return create(pack, setup(13, ['response', 'security'], 'A'));
}

function unit(owner: string, card: string, cell: number): Piece {
  return { id: owner + cell, owner, card, cell, ready: true, hp: fixtureAt(pack.cards, card).hp };
}

function view(state: State) {
  return observe(pack, state, state.decision);
}

function play(state: State) {
  const a = choose(pack, view(state));
  return apply(pack, state, { seat: state.decision, revision: state.revision, action: a.id }).state;
}

function threatened() {
  const s = game();
  fixtureAt(s.players, 'A').hand = ['N02'];
  s.active = 'B';
  s.pieces = [unit('A', 'R02', 24), unit('B', 'S03', 38)];
  s.activation = { piece: 'B38', ap: 1, attacked: true };
  s.pending = { attacker: 'B38', target: 'A24', damage: 3 };
  return s;
}

void test('a seat can decide from a detached projection with no opposing hand or draw order', async () => {
  const s = game();
  const before = view(s);
  fixtureAt(s.players, 'B').hand = ['S03', 'S07', 'S05', 'N02'];
  for (const p of Object.values(s.players)) p.pile.reverse();
  const after = view(s);
  assert.deepEqual(before, after);
  assert.throws(() => choose(pack, observe(pack, s, 'B')));
  await assert.rejects(decide(observe(pack, s, 'spectator'), () => null));
  for (const level of ['easy', 'standard'] as const) {
    const action = choose(pack, before, level);
    assert.equal(action.kind, 'deploy');
    assert.deepEqual(action, choose(pack, after, level));
    const result = await decide(after, (request) => {
      assert.notEqual(request, after);
      assert.ok(Object.isFrozen(request.legal[0]));
      assert.ok(Object.isFrozen(request.players['B']));
      assert.ok(!('hand' in fixtureAt(request.players, 'B')));
      assert.ok(!('pile' in fixtureAt(request.players, 'A')));
      assert.ok(!('pile' in fixtureAt(request.players, 'B')));
      return {
        revision: request.revision,
        seat: request.self,
        action: choose(pack, request, level).id,
      };
    });
    assert.equal(result.fallback, undefined);
    assert.equal(result.decision.action, action.id);
    assert.equal(apply(pack, s, result.decision).state.revision, 1);
  }
});

void test('standard clears a relay, advances onto it, then wins by accepting a pass', () => {
  const s = game();
  s.pieces = [unit('A', 'R03', 17), unit('B', 'S01', 24)];
  fixtureAt(s.players, 'B').hand = [];
  s.activation = { piece: 'A17', ap: 2 };
  assert.equal(choose(pack, view(s)).kind, 'attack');
  const cleared = play(s);
  assert.equal(cleared.pieces.length, 1);
  const held = play(cleared);
  assert.equal(fixtureAt(held.pieces, 0).cell, 24);
  const pass = view(held).legal.find((a) => a.kind === 'pass')!;
  const next = apply(pack, held, { seat: 'B', revision: held.revision, action: pass.id }).state;
  fixtureAt(next.players, 'A').vp = pack.rules.goal - 1;
  assert.equal(choose(pack, view(next)).kind, 'pass');
  assert.equal(play(next).outcome?.winner, 'A');
});

void test('standard uses a brace to fire while retaining the relay', () => {
  const s = game();
  fixtureAt(s.players, 'B').hand = [];
  s.pieces = [unit('A', 'R06', 24), unit('B', 'S01', 0)];
  // Four cells from the relay along a clear row on an extended board.
  const extended = {
    ...pack,
    map: {
      ...pack.map,
      width: 9,
      height: 5,
      tiles: Array<(typeof pack.map.tiles)[number]>(45).fill('floor'),
    },
  };
  extended.map.tiles[24] = 'relay';
  fixtureAt(s.pieces, 1).cell = 20;
  s.activation = { piece: fixtureAt(s.pieces, 0).id, ap: 2 };
  const v = observe(extended, s, 'A');
  const action = choose(extended, v);
  assert.equal(action.kind, 'ability');
  const braced = apply(extended, s, { seat: 'A', revision: v.revision, action: action.id }).state;
  assert.equal(choose(extended, observe(extended, braced, 'A')).kind, 'attack');
});

void test('cover is used for meaningful protection and declined when it saves no health', () => {
  const s = threatened();
  assert.equal(choose(pack, view(s)).card, 'N02');
  assert.equal(fixtureAt(play(s).pieces, 0).hp, 2);
  s.pending!.damage = 2;
  s.pieces.push(unit('A', 'R05', 23));
  assert.equal(choose(pack, view(s)).piece, 'A23', 'free shield preserves the card');
  fixtureAt(s.pieces, 0).hp = 1;
  assert.equal(choose(pack, view(s)).kind, 'decline');
});

void test('Lockdown blocks a shot on an exhausted scorer and stays in hand without a threat', () => {
  const s = game();
  s.active = s.decision = 'B';
  fixtureAt(s.players, 'B').hand = ['S08'];
  s.pieces = [unit('A', 'R06', 10), { ...unit('B', 'S01', 24), ready: false, hp: 2 }];
  const wall = choose(pack, view(s));
  assert.equal(wall.card, 'S08');
  assert.equal(wall.cell, 17);
  assert.deepEqual(play(s).blocked, [17]);
  fixtureAt(s.pieces, 1).ready = true;
  s.pieces.shift();
  assert.equal(choose(pack, view(s)).kind, 'pass');
});

void test('replies are restricted to one legal ID on this revision and seat', async () => {
  const s = game();
  const v = view(s);
  const valid = { seat: v.self, action: fixtureAt(v.legal, 0).id, revision: v.revision };
  const pass = v.legal.find((a) => a.kind === 'pass')!.id;
  for (const reply of [
    null,
    [],
    'pass',
    { ...valid, action: 'unknown' },
    { ...valid, seat: 'B' },
    { ...valid, revision: '0' },
    { ...valid, winner: 'A' },
  ]) {
    const result = await decide(v, () => reply);
    assert.equal(result.fallback, 'invalid');
    assert.deepEqual(result.decision, { ...valid, action: pass });
  }
  const stale = await decide(v, () => ({ ...valid, revision: 42 }));
  assert.equal(stale.fallback, 'stale');
  const accepted = await decide(v, () => ({
    ...valid,
    usage: {
      inputTokens: 42,
      outputTokens: -1,
      costUsd: 0.0001,
      text: 'omitted',
    },
  }));
  assert.deepEqual(accepted.usage, { inputTokens: 42, costUsd: 0.0001 });
  assert.deepEqual(accepted.decision, valid);
  assert.throws(() => apply(pack, play(s), accepted.decision), /Stale/);
  await assert.rejects(
    decide(v, () => valid, Infinity),
    /deadline/,
  );
});

void test('timeout aborts once, late responses are inert, and exceptions use a legal phase fallback', async () => {
  const s = threatened();
  let attempts = 0;
  let aborted = false;
  let resolve!: (value: unknown) => void;
  const result = await decide(
    view(s),
    (_request, signal) => {
      attempts++;
      signal.addEventListener('abort', () => {
        aborted = true;
      });
      return new Promise((done) => {
        resolve = done;
      });
    },
    10,
  );
  assert.equal(result.fallback, 'timeout');
  assert.equal(attempts, 1);
  assert.ok(aborted);
  assert.equal(result.decision.action, view(s).legal.find((a) => a.kind === 'decline')!.id);
  const next = apply(pack, s, result.decision).state;
  resolve({ seat: 'A', revision: s.revision, action: choose(pack, view(s)).id });
  assert.equal(next.pieces.length, 1);
  assert.ok(!next.pending);
  const thrown = await decide(view(next), () => Promise.reject(Error('untrusted detail')));
  assert.equal(thrown.fallback, 'error');
  assert.doesNotMatch(JSON.stringify(thrown), /untrusted detail/);
  assert.equal(thrown.decision.action, view(next).legal.find((a) => a.kind === 'finish')!.id);
  assert.ok(!apply(pack, next, thrown.decision).state.activation);
});

void test('paired fixtures preserve each deck draw across initiative, seat and policy swaps', () => {
  const suite = fixtures(17, 'standard', 'easy');
  assert.equal(suite.length, 8);
  const assignments = new Set<string>();
  const originals = create(pack, setup(17));
  for (const f of suite) {
    const s = create(pack, setup(f.seed, f.decks, f.first));
    const seat = f.bots.A === 'standard' ? 'A' : 'B';
    assignments.add([seat, fixtureAt(s.players, seat).deck, f.first].join('/'));
    for (const player of Object.values(s.players)) {
      const other = Object.values(originals.players).find((p) => p.deck === player.deck)!;
      assert.deepEqual(player.hand, other.hand);
      assert.deepEqual(player.pile, other.pile);
    }
  }
  assert.equal(assignments.size, 8);
  assert.equal(fixtures(17, 'standard', 'standard').length, 4);
});

void test('both built-in policies finish reproducible paired games without intervention', async () => {
  await assert.rejects(benchmark(0));
  await assert.rejects(benchmark(257));
  const run = await benchmark(1, 'standard', 'easy');
  const repeat = await benchmark(1, 'standard', 'easy');
  assert.deepEqual(run.games, repeat.games);
  assert.equal(run.scoredGames, 8);
  assert.deepEqual(run.excludedSeeds, []);
  assert.ok(
    fixtureAt(run.actions, 'attack') > 0 &&
      fixtureAt(run.actions, 'move') > 0 &&
      fixtureAt(run.actions, 'deploy') > 0,
  );
  assert.equal(run.results.response.wins, run.results.security.losses);
  assert.equal(run.results.response.approx95, null, 'eight matched games still use a single seed');
  for (const m of Object.values(run.decisions)) {
    assert.ok(m.count > 0 && m.p95Ms >= m.medianMs);
    assert.equal(m.fallbacks, 0);
    assert.equal(m.usage, null);
  }
});

void test('standard mirrors its choices when a deck changes ends of the table', async () => {
  const { games } = await benchmark(1);
  for (const match of games) {
    const reverse = games.find((g) => g.first !== match.first && g.decks[0] !== match.decks[0])!;
    assert.equal(match.vp.A, reverse.vp.B);
    assert.equal(match.decisions, reverse.decisions);
  }
});
