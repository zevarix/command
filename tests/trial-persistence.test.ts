import { jsonRoundTrip } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  capture,
  cloudbreak,
  matchPack,
  openRecording,
  portableRecording,
  resolveSave,
  restore,
} from '../src/autosave';
import { campaignPack } from '../src/campaign';
import { directionalPack } from '../src/facing';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { makeSlot, openSlot, parseEntry } from '../src/shelf';
import type { Kind } from '../src/types';
import { skirmishPack, victoryOptions } from '../src/victory';

const modes = { A: 'human', B: 'standard' } as const;
function play(game: Match, kind: Kind, cell?: number, card?: string) {
  const action = game
    .view()
    .legal.find(
      (a) =>
        a.kind === kind &&
        (cell === undefined || cell === a.cell) &&
        (card === undefined || card === a.card),
    );
  assert.ok(action, 'Expected ' + kind + ' at decision ' + game.length);
  return game.play({ action: action.id, seat: game.decision, revision: game.length });
}

void test('pre-trial recordings keep their exact content, initial state and transcript identities', () => {
  // From 08cba6f with seed 275, B opening and both seats passing.
  for (const [base, turns, rules, content, initial, id] of [
    [pack, 'classic', 'command.duel@1', '85e09edeeceee484', 'd79f41d54b7a10c7', '14e8e4c51da99553'],
    [
      pack,
      'full',
      'command.duel.skirmish.vp.8.8.turns.full@1',
      '1b15da562cb646c8',
      'd79f41d54b7a10c7',
      'c68f14bb7bb91669',
    ],
    [
      cloudbreak,
      'classic',
      'command.duel@1',
      'd92e7e40cc7104e0',
      '8992394ba0a3ea1d',
      'f09b11eaddec466e',
    ],
    [
      cloudbreak,
      'full',
      'command.duel.skirmish.vp.6.6.turns.full@1',
      'c31d765ce904f6ec',
      '8992394ba0a3ea1d',
      'c325d723c462c115',
    ],
  ] as const) {
    const game = new Match(
      skirmishPack(base, victoryOptions(base), turns),
      setup(275, Object.keys(base.decks), 'B'),
    );
    play(game, 'pass');
    play(game, 'pass');
    const tape = game.exportPrivate();
    assert.deepEqual([tape.rules, tape.content, tape.initial], [rules, content, initial]);
    const loaded = openRecording(jsonRoundTrip(portableRecording(tape)));
    assert.equal(loaded.id, id);
    assert.equal(loaded.contentPack().rules.balance, undefined);
  }
});

for (const base of [pack, cloudbreak]) {
  for (const mode of ['vp', 'elimination'] as const) {
    void test(
      base.map.id +
        ' ' +
        mode +
        ' trial restores the exact replay, shelf cursor and alternate line',
      () => {
        const options = { mode, goal: 17, rounds: 3 };
        const rules = 'command.duel.skirmish.' + mode + '.17.3.turns.full.balance1@1';
        const trial = skirmishPack(base, options, 'full', true);
        const standard = skirmishPack(base, options, 'full');
        assert.deepEqual(skirmishPack(trial, options, 'full', false), standard);
        assert.equal(skirmishPack(trial, options), trial);
        const relay = base === pack;
        const game = new Match(trial, setup(relay ? 1 : 7, Object.keys(base.decks), 'B'));
        if (mode === 'elimination') {
          // Bring the two pieces into contact with a cover card in A's hand.
          const home = relay ? 45 : 31;
          const center = relay ? 24 : 17;
          play(game, 'deploy', home, relay ? 'S02' : 'B01');
          play(game, 'pass');
          play(game, 'deploy', 3, relay ? 'R06' : 'K01');
          play(game, 'pass');
          for (const [start, end] of [
            [home, center],
            [3, center - 7],
          ]) {
            play(game, 'activate', start);
            play(game, 'move', end);
            play(game, 'finish');
            play(game, 'pass');
          }
          play(game, 'activate', center);
          play(game, 'attack', center - 7);
          assert.equal(game.view().pending?.autoGuard, true);
          assert.equal(game.view().autoGuardUsed, true);
        } else play(game, 'pass'); // second seat opening, before spending bonus CP
        const cursor = game.length;
        const decision = game.view();
        if (mode === 'elimination') {
          play(game, 'decline');
          play(game, 'finish');
        }
        while (!game.result) play(game, 'pass');
        const tape = game.exportPrivate();
        assert.equal(tape.rules, rules);
        assert.throws(() => openRecording({ ...tape, rules: rules.replace('.balance1', '') }));
        const original = openRecording(jsonRoundTrip(portableRecording(tape)));
        assert.deepEqual(original.exportPrivate(), tape);
        const replay = openSlot(
          parseEntry(JSON.stringify(makeSlot('Trial', { game: original, modes }, cursor))),
        );
        assert.ok('game' in replay);
        assert.equal(replay.cursor, cursor);
        const branch = replay.game.fork(cursor);
        const data = jsonRoundTrip(capture({ game: branch, original, modes }));
        assert.throws(() => restore(standard, data));
        const saved = restore(resolveSave(data), data);
        assert.deepEqual(saved.game.view(), decision);
        assert.deepEqual(saved.game.contentPack(), trial);
        assert.equal(saved.original?.id, game.id);
        if (mode === 'elimination') {
          const response = play(saved.game, 'react');
          assert.equal(
            response.events.some((e) => e.kind === 'guard'),
            false,
          );
          assert.equal(saved.game.view().autoGuardUsed, true);
        } else play(saved.game, 'deploy');
        const alternate = openRecording(
          jsonRoundTrip(portableRecording(saved.game.exportPrivate())),
        );
        assert.equal(alternate.branch?.recording, game.id);
        assert.deepEqual(alternate.snapshot(), saved.game.snapshot());
        assert.deepEqual(saved.original?.exportPrivate(), tape);
      },
    );
  }
}

void test('forged directional, campaign and non-Full trial keys cannot select the trial', () => {
  const mission = campaignPack('command.duel.orbit.tunnel.210x00000000.0123456789abcdef@1')!;
  const defaults = victoryOptions(pack);
  for (const base of [directionalPack(pack), directionalPack(cloudbreak), mission]) {
    assert.throws(() => skirmishPack(base, defaults, 'full', true));
  }
  const root = 'command.duel.skirmish.vp.8.8';
  const full = root + '.turns.full.balance1';
  for (const id of [
    full + '.facing',
    root + '.turns.full.facing.balance1',
    root + '.balance1',
    root + '.turns.reinforce.balance1',
    full + '.balance1',
    root + '.turns.full.balance2',
    full.replace('command.duel', mission.rules.id),
  ]) {
    assert.throws(() => matchPack(id + '@1'), id);
  }
  const game = new Match(skirmishPack(pack, defaults, 'full'), setup(275));
  assert.throws(() => openRecording({ ...game.exportPrivate(), rules: full + '@1' }));
});
