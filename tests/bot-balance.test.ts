import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../src/bot';
import { apply, create, observe } from '../src/engine';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { second } from '../src/second-pack';
import type { Piece, State } from '../src/types';
import { skirmishPack, victoryOptions } from '../src/victory';

const options = { ...victoryOptions(pack), mode: 'elimination' as const, rounds: 20 };
const trial = skirmishPack(pack, options, 'full', true);
const control = skirmishPack(pack, options, 'full');

function board() {
  const state = create(trial, setup(3, undefined, 'A'));
  state.round = 2;
  fixtureAt(state.players, 'A').hand = [];
  fixtureAt(state.players, 'B').hand = [];
  return state;
}

function unit(owner: string, card: string, cell: number): Piece {
  return { owner, card, cell, id: owner + cell, hp: fixtureAt(pack.cards, card).hp, ready: true };
}

const order = (state: State) => choose(trial, observe(trial, state, state.decision));

void test('Tactical checks next-round threats after an exhausted attacker ends its side’s turn', () => {
  const s = board();
  s.passes = 1;
  s.active = s.decision = 'B';
  s.pieces = [
    { ...unit('A', 'R03', 1), ready: false },
    { ...unit('B', 'S02', 20), ready: false, guard: true },
  ];
  s.activation = { piece: 'B20', ap: 1, guarded: true };
  // The legacy move reaches E1. On the next activation, the Breacher can
  // reach D1 from B1 and shoot E1. Holding on E2 keeps it out of reach.
  const v = observe(control, s, 'B');
  assert.equal(choose(control, v).cell, 4);
  assert.equal(choose(control, v, 'standard', true).cell, 11);
  assert.equal(order(s).cell, 11);
  fixtureAt(s.pieces, 0).disrupted = true;
  assert.equal(order(s).cell, 4, 'a disrupted unit cannot move and attack');
  delete fixtureAt(s.pieces, 0).disrupted;
  s.round = trial.rules.rounds;
  fixtureAt(s.pieces, 1).hp = 1;
  assert.equal(order(s).cell, 4, 'there is no future turn at the round cap');
});

void test('Tactical projects the shared Guard before choosing a shooter, without consuming it', () => {
  const s = board();
  s.pieces = [unit('A', 'R01', 0), unit('A', 'R02', 1), { ...unit('B', 'S01', 2), hp: 2 }];
  const publicView = observe(trial, s, 'A');
  const before = structuredClone(publicView);
  assert.equal(choose(trial, publicView, 'standard', false).piece, 'A0');
  assert.equal(
    choose(trial, publicView).piece,
    'A1',
    'the two-damage attack cannot defeat the defender',
  );
  assert.deepEqual(publicView, before);
  fixtureAt(s.players, 'B').hand = ['N02'];
  const reaction = observe(trial, s, 'A');
  fixtureAt(s.players, 'B').hand = ['S03'];
  fixtureAt(s.players, 'B').pile.reverse();
  assert.deepEqual(observe(trial, s, 'A'), reaction);
  assert.deepEqual(order(s), choose(trial, reaction));
  s.autoGuardUsed = true;
  assert.equal(order(s).piece, 'A0', 'the two-damage attack is now lethal');
});

void test('the defense bot values the actual remaining damage after the automatic reduction', () => {
  const s = board();
  s.pieces = [
    { ...unit('A', 'R03', 3), ready: false },
    { ...unit('B', 'S01', 4), hp: 2 },
  ];
  s.activation = { piece: 'A3', ap: 1, moved: 1 };
  fixtureAt(s.players, 'B').hand = ['N02'];
  const shot = order(s);
  assert.equal(shot.autoGuard, true);
  assert.equal(shot.damage, 2);
  const pending = apply(trial, s, { seat: 'A', revision: 0, action: shot.id }).state;
  const response = order(pending);
  assert.equal(response.kind, 'react');
  assert.equal(response.damage, 1);
  const result = apply(trial, pending, { seat: 'B', revision: 1, action: response.id }).state;
  assert.equal(result.pieces.find((p) => p.id === 'B4')!.hp, 1);
  assert.equal(result.autoGuardUsed, true);
  assert.equal(result.active, 'A');
});

void test('the last side avoids defenses expiring before the enemy can attack', () => {
  const s = board();
  s.passes = 1;
  s.active = s.decision = 'B';
  s.pieces = [unit('A', 'R06', 10), { ...unit('B', 'S01', 24), ready: false, hp: 2 }];
  fixtureAt(s.players, 'B').hand = ['S08'];
  assert.equal(choose(control, observe(control, s, 'B')).card, 'S08');
  assert.equal(order(s).kind, 'pass', 'Lockdown will expire at the round boundary');
  s.pieces[0] = unit('A', 'R06', 3);
  s.activation = { piece: 'B24', ap: 1, moved: 1 };
  assert.equal(order(s).kind, 'finish', 'no use spending the last AP on Guard');
});

void test('both trial packs finish with only legal orders and no private input to either bot', () => {
  for (const base of [pack, loadManifest(second)]) {
    for (const mode of ['vp', 'elimination'] as const) {
      const content = skirmishPack(base, { ...victoryOptions(base), mode }, 'full', true);
      for (const first of ['A', 'B']) {
        let state = create(content, setup(37, Object.keys(content.decks), first));
        while (!state.outcome && state.revision < 1024) {
          const { decision: seat, revision } = state;
          const view = observe(content, state, seat);
          const action = choose(content, structuredClone(view));
          assert.deepEqual(action, choose(content, view, 'standard', true));
          assert.ok(view.legal.some((a) => a.id === action.id));
          state = apply(content, state, { seat, revision, action: action.id }).state;
        }
        assert.ok(state.outcome);
      }
    }
  }
});
