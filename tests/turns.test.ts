import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../src/bot';
import { apply, create, legal, observe } from '../src/engine';
import { directionalPack } from '../src/facing';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { second } from '../src/second-pack';
import type { Action, Kind, Pack, State } from '../src/types';
import { skirmishPack, victoryOptions } from '../src/victory';

const reinforce = skirmishPack(pack, victoryOptions(pack), 'reinforce');
const full = skirmishPack(pack, victoryOptions(pack), 'full');
const battle = skirmishPack(full, { mode: 'elimination', goal: 8, rounds: 8 });

function find(actions: Action[], kind: Kind, cell?: number) {
  const choice = actions.find((a) => a.kind === kind && (cell === undefined || a.cell === cell));
  assert.ok(choice, 'Expected ' + kind + ' at ' + (cell ?? 'any cell'));
  return choice;
}

function play(game: Match, kind: Kind, cell?: number) {
  const view = game.view();
  return game.play({
    revision: view.revision,
    seat: view.self,
    action: find(view.legal, kind, cell).id,
  });
}

function act(content: Pack, state: State, kind: Kind, cell?: number) {
  const action = find(legal(content, state), kind, cell);
  return apply(content, state, {
    revision: state.revision,
    seat: state.decision,
    action: action.id,
  }).state;
}

void test('Reinforce & Order gives one optional activation after a deployment, never a second card or a scoring pass', () => {
  const game = new Match(reinforce, setup(41));
  play(game, 'deploy', 3);
  // The only unit was just deployed. It cannot take the follow-up itself.
  assert.equal(game.decision, 'B');
  assert.equal(fixtureAt(game.view().pieces, 0).ready, false);
  assert.ok(!('followUp' in game.view()));
  play(game, 'pass');
  play(game, 'pass');
  assert.equal(game.view().first, 'B');
  play(game, 'pass');
  assert.equal(game.view().passes, 1);
  play(game, 'deploy', 2);
  const before = game.view();
  assert.equal(before.self, 'A');
  assert.equal(before.passes, 0);
  assert.ok(
    before.hand.some((id) => fixtureAt(pack.cards, id).cost <= fixtureAt(before.players, 'A').cp),
  );
  assert.deepEqual(
    before.legal.map((a) => a.kind),
    ['activate', 'pass'],
  );
  assert.equal(fixtureAt(before.legal, 0).cell, 3);
  assert.equal(fixtureAt(before.legal, 1).label, 'Skip order');
  for (const seat of ['B', 'spectator']) {
    const view = game.view(seat);
    assert.equal(view.followUp, true);
    assert.deepEqual(view.legal, []);
  }
  const skip = game.fork(game.length);
  assert.deepEqual(Match.restore(reinforce, game.snapshot()).view(), before);
  play(skip, 'pass');
  assert.equal(skip.decision, 'B');
  assert.equal(skip.view().passes, 0);
  assert.ok(!('followUp' in skip.view()));
  play(skip, 'pass');
  assert.equal(skip.view().round, 2);
  assert.equal(skip.view().passes, 1);
  play(skip, 'pass');
  assert.equal(skip.view().round, 3);
  assert.equal(skip.view().first, 'A');
  const start = fixtureAt(before.legal, 0);
  const preview = game.previewUnit(start);
  assert.ok(!('followUp' in preview));
  assert.equal(preview.activation?.ap, 2);
  assert.deepEqual(game.view(), before);
  game.playUnit(start, find(preview.legal, 'guard'));
  play(game, 'finish');
  assert.equal(game.decision, 'B');
  assert.equal(game.view().passes, 0);
  assert.ok(game.view().pieces.every((p) => !p.ready));
  assert.deepEqual(Match.load(reinforce, game.exportPrivate()).view(), game.view());
});

void test('Reinforce & Order excludes tactics, exhausted allies and ready enemies', () => {
  const s = create(reinforce, setup(41));
  fixtureAt(s.players, 'A').hand = ['R07', 'R02'];
  s.pieces = [
    { id: 'ally', owner: 'A', card: 'R01', cell: 23, hp: 3, ready: true },
    { id: 'rival', owner: 'B', card: 'S01', cell: 26, hp: 2, ready: true },
  ];
  const equipped = act(reinforce, s, 'tactic');
  assert.equal(equipped.decision, 'B');
  assert.equal(equipped.followUp, undefined);
  fixtureAt(s.pieces, 0).ready = false;
  assert.equal(act(reinforce, s, 'deploy').decision, 'B');
});

void test('Full Command keeps cards and ready pieces available until each seat explicitly ends once', () => {
  const s = create(full, setup(41, undefined, 'B'));
  fixtureAt(s.players, 'B').hand = ['S01', 'S01'];
  let next = act(full, s, 'deploy', 42);
  assert.equal(next.decision, 'B');
  next = act(full, next, 'deploy', 43);
  assert.deepEqual(
    legal(full, next).map((a) => a.label),
    ['End turn'],
  );
  next = act(full, next, 'pass');
  assert.equal(next.decision, 'A');
  next = act(full, next, 'deploy', 0);
  assert.equal(next.passes, 1);
  assert.equal(next.round, 1);
  next = act(full, next, 'pass');
  assert.equal(next.round, 2);
  assert.equal(next.first, 'B');
  assert.equal(next.decision, 'B');
  assert.equal(next.passes, 0);
  assert.ok(next.pieces.every((p) => p.ready));
  fixtureAt(next.players, 'B').hand = ['S08', 'S01'];
  next = act(full, next, 'tactic');
  next = act(full, next, 'activate', 42);
  next = act(full, next, 'finish');
  next = act(full, next, 'deploy');
  assert.deepEqual(
    legal(full, next)
      .filter((a) => a.kind === 'activate')
      .map((a) => a.cell),
    [43],
  );
  next = act(full, act(full, next, 'activate', 43), 'finish');
  assert.equal(next.decision, 'B');
  assert.deepEqual(
    legal(full, next).map((a) => a.kind),
    ['pass'],
  );
  next = act(full, next, 'pass');
  next = act(full, act(full, next, 'activate', 0), 'finish');
  assert.equal(next.decision, 'A');
  assert.equal(next.passes, 1);
  assert.equal(act(full, next, 'pass').decision, 'B');
});

function duel(content: Pack, first = 'A') {
  const state = create(content, setup(41, undefined, first));
  fixtureAt(state.players, 'A').hand = ['N02', 'R02'];
  fixtureAt(state.players, 'B').hand = ['S01'];
  state.pieces = [
    { id: 'defender', owner: 'A', card: 'R02', cell: 24, hp: 3, ready: true },
    { id: 'attacker', owner: 'B', card: 'S03', cell: 23, hp: 5, ready: true, facing: 'E' },
  ];
  return state;
}

for (const variant of [reinforce, full]) {
  void test(
    variant.rules.turns + ' resolves defense and directional facing before handing back control',
    () => {
      const rules = directionalPack(variant);
      let s = act(rules, duel(rules), 'pass');
      s = act(rules, s, 'deploy');
      assert.equal(s.followUp, variant === reinforce ? true : undefined);
      s = act(rules, s, 'activate', 23);
      s = act(rules, s, 'guard');
      s = act(rules, s, 'attack');
      assert.equal(s.decision, 'A');
      assert.equal(s.active, 'B');
      assert.equal(s.activation?.ap, 0);
      assert.deepEqual(
        legal(rules, s).map((a) => a.kind),
        ['react', 'decline'],
      );
      s = act(rules, s, 'react');
      assert.equal(s.decision, 'B');
      assert.equal(fixtureAt(s.pieces, 0).hp, 2);
      assert.deepEqual(
        legal(rules, s).map((a) => a.kind),
        ['face', 'face', 'face', 'face'],
      );
      s = act(rules, s, 'face');
      assert.equal(s.activation, undefined);
      assert.equal(s.decision, variant === reinforce ? 'A' : 'B');
      assert.equal(s.passes, variant === reinforce ? 0 : 1);
    },
  );
}

function wipe(first: string, reserves: boolean) {
  let s = duel(battle, first);
  fixtureAt(s.players, 'A').hand = reserves ? ['R02'] : [];
  fixtureAt(s.players, 'A').pile = [];
  if (first === 'A') s = act(battle, s, 'pass');
  s = act(battle, s, 'activate');
  s = act(battle, s, 'attack');
  s = act(battle, s, 'finish');
  assert.equal(s.pieces.length, 1);
  return s;
}

void test('Full Command grants the first seat a reinforcement window after an out-of-turn wipe', () => {
  const wiped = wipe('A', true);
  assert.equal(observe(battle, wiped, 'spectator').lateWipe, true);
  const next = act(battle, wiped, 'pass');
  assert.equal(next.outcome, undefined);
  assert.equal(next.round, 2);
  assert.equal(next.decision, 'A');
  assert.ok(!('lateWipe' in next));
  assert.equal(choose(battle, observe(battle, next, 'A')).kind, 'deploy');
  const saved = act(battle, next, 'deploy');
  assert.equal(saved.pieces.length, 2);
  const concede = act(battle, act(battle, next, 'pass'), 'pass');
  assert.deepEqual(concede.outcome, { winner: 'B', reason: 'Elimination' });
  assert.equal(act(battle, wipe('A', false), 'pass').outcome?.reason, 'Elimination');
  const cap = act(battle, { ...wiped, round: battle.rules.rounds }, 'pass');
  assert.deepEqual(cap.outcome, { winner: 'B', reason: 'More pieces' });
});

void test('Full Command lets the second seat deploy before deciding elimination in the same round', () => {
  const next = act(battle, wipe('B', true), 'pass');
  assert.equal(next.decision, 'A');
  assert.equal(next.passes, 1);
  assert.equal(next.lateWipe, undefined);
  assert.equal(choose(battle, observe(battle, next, 'A')).kind, 'deploy');
  assert.equal(act(battle, act(battle, next, 'deploy'), 'pass').outcome, undefined);
  assert.equal(act(battle, next, 'pass').outcome?.reason, 'Elimination');
});

for (const turns of ['reinforce', 'full'] as const) {
  void test(
    'both AI levels finish and replay ' + turns + ' on both packs with VP or elimination',
    () => {
      for (const base of [pack, loadManifest(second)]) {
        for (const mode of ['vp', 'elimination'] as const) {
          const content = skirmishPack(
            mode === 'vp' ? base : directionalPack(base),
            { ...victoryOptions(base), mode },
            turns,
          );
          const game = new Match(content, setup(17, Object.keys(content.decks)));
          const used = new Set<string>();
          let ended = 0;
          while (!game.result) {
            const view = game.view();
            const action = choose(content, view, view.self === 'A' ? 'easy' : 'standard');
            if (action.kind === 'activate') {
              const key = view.round + '.' + action.piece;
              assert.ok(!used.has(key));
              used.add(key);
            }
            if (turns === 'full') {
              assert.equal(view.first, 'A');
              assert.equal(view.passes, ended);
              if (action.kind === 'pass') ended = (ended + 1) % 2;
            }
            game.play({ seat: view.self, revision: view.revision, action: action.id });
          }
          assert.equal(ended, 0);
          assert.ok(used.size > 0);
          assert.deepEqual(Match.load(content, game.exportPrivate()).view(), game.view());
        }
      }
    },
  );
}

void test('Tactical uses a second-seat order to save the game after the first side ends its turn', () => {
  const state = create(full, setup(41));
  state.round = full.rules.rounds;
  state.pieces = [
    { id: 'first', owner: 'A', card: 'R01', cell: 21, hp: 4, ready: true },
    { id: 'second', owner: 'B', card: 'S01', cell: 25, hp: 3, ready: true },
  ];
  fixtureAt(state.players, 'B').hand = [];
  let next = act(full, state, 'pass');
  assert.equal(act(full, next, 'pass').outcome?.winner, 'A');
  while (!next.outcome) {
    const view = observe(full, next, next.decision);
    assert.equal(view.self, 'B');
    assert.equal(view.passes, 1);
    next = apply(full, next, {
      seat: view.self,
      revision: view.revision,
      action: choose(full, view).id,
    }).state;
  }
  assert.equal(fixtureAt(next.players, 'B').vp, 1);
  assert.equal(next.outcome.winner, null);
});
