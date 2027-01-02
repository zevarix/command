import { jsonRoundTrip } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capture, restore, cloudbreak } from '../src/autosave';
import { choose } from '../src/bot';
import { apply, create, observe } from '../src/engine';
import { adaptiveStep, isOpponent, opponentNames, type Difficulty } from '../src/opponents';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { skirmishPack, victoryOptions } from '../src/victory';

function position(seed: number, n: number) {
  let s = create(pack, setup(seed, undefined, 'A'));
  while (s.revision < n) {
    const v = observe(pack, s, s.decision);
    s = apply(pack, s, { seat: v.self, revision: v.revision, action: choose(pack, v).id }).state;
  }
  return observe(pack, s, s.decision);
}

void test('Fixed personalities diverge from Tactical on legal decisions in real games', () => {
  // Recreate the same games from the opening deal rather than planting pieces.
  const sorties = [
    [4, 99, 'aggressive', 'attack', 9],
    [6, 121, 'defensive', 'guard', 11],
    [3, 66, 'objective', 'move', 24],
    [1, 119, 'opportunist', 'move', 22],
  ] as const;
  for (const [seed, at, mode, kind, cell] of sorties) {
    const v = position(seed, at);
    const a = choose(pack, v, mode);
    assert.equal(a.kind, kind);
    assert.equal(a.cell, cell);
    assert.notEqual(a.id, choose(pack, v, 'standard').id);
    assert.equal(choose(pack, v, mode), a);
    assert.ok(v.legal.includes(a));
  }
});

void test('Adaptive begins on Cadet, steps up, relaxes and resets from public board information', () => {
  for (const [revision, level, reason] of [
    [0, 'easy', 'Opening round'],
    [5, 'standard', 'Tied on VP'],
    [41, 'easy', 'Ahead by 1 VP'],
  ] as const) {
    const v = position(1, revision);
    assert.deepEqual(adaptiveStep(pack, v, 'A'), { level, why: reason });
    const publicView = { ...v, hand: [], legal: [], self: 'spectator' };
    assert.deepEqual(adaptiveStep(pack, publicView, 'A'), { level, why: reason });
    const tier = adaptiveStep(pack, v, v.self);
    assert.deepEqual(choose(pack, v, 'adaptive'), choose(pack, v, tier.level));
  }
  assert.equal(adaptiveStep(pack, position(1, 41), 'B').level, 'standard');
  assert.equal(adaptiveStep(pack, position(1, 0), 'B').level, 'easy');
  assert.equal(isOpponent('toString'), false);
  assert.equal(isOpponent('__proto__'), false);
  assert.equal(isOpponent('human'), false);
});

void test('Adaptive Elimination follows force count, then HP when tied', () => {
  const game = skirmishPack(
    pack,
    { ...victoryOptions(pack), mode: 'elimination', rounds: 20 },
    'full',
    true,
  );
  let s = create(game, setup(5));
  let hp = false,
    count = false;
  while (!s.outcome) {
    const v = observe(game, s, s.decision);
    const a = adaptiveStep(game, v, 'A'),
      b = adaptiveStep(game, v, 'B');
    if (a.why.startsWith('Ahead') || a.why.startsWith('Behind')) {
      assert.notEqual(a.level, b.level);
      hp ||= a.why.endsWith('HP');
      count ||= a.why.includes('piece');
    }
    s = apply(game, s, {
      seat: s.decision,
      revision: s.revision,
      action: choose(game, v).id,
    }).state;
  }
  assert.ok(hp && count);
});

void test('Personality and adaptive saves, swaps and tapes stay legal on both maps and win conditions', () => {
  for (const base of [pack, cloudbreak])
    for (const mode of ['vp', 'elimination'] as const) {
      const rules = skirmishPack(
        base,
        { ...victoryOptions(base), mode, rounds: mode === 'vp' ? base.rules.rounds : 20 },
        'full',
        true,
      );
      for (const name of Object.keys(opponentNames) as Difficulty[]) {
        const first = mode === 'vp' ? 'A' : 'B';
        const m = new Match(rules, setup(15, Object.keys(base.decks), first));
        const modes =
          mode === 'vp' ? { A: name, B: 'adaptive' as const } : { A: 'adaptive' as const, B: name };
        while (!m.result && m.length < 2048) {
          const v = m.view();
          const bot = modes[v.self === 'A' ? 'A' : 'B'];
          const chosen = choose(rules, v, bot);
          if (m.length === 5) {
            const saved = restore(rules, jsonRoundTrip(capture({ game: m, modes })));
            assert.deepEqual(saved.modes, modes);
            assert.deepEqual(choose(rules, saved.game.view(), bot), chosen);
          }
          m.play({ seat: v.self, revision: v.revision, action: chosen.id });
        }
        assert.ok(m.result);
        assert.equal(Match.load(rules, m.exportPrivate()).id, m.id);
      }
    }
});
