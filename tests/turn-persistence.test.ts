import { jsonRoundTrip } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Autosave,
  capture,
  cloudbreak,
  matchPack,
  openRecording,
  portableRecording,
  saveKey,
} from '../src/autosave';
import { campaignPack, describeMission, recordMission, report } from '../src/campaign';
import { directionalPack } from '../src/facing';
import { loadManifest, parseManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { second } from '../src/second-pack';
import { makeSlot, openSlot, parseEntry } from '../src/shelf';
import type { Kind } from '../src/types';
import {
  skirmishMission,
  skirmishPack,
  turnNames,
  victoryBase,
  victoryOptions,
  type TurnMode,
} from '../src/victory';

const variants = ['reinforce', 'full'] as const;
const modes = { A: 'human', B: 'standard' } as const;
const elimination = { mode: 'elimination', goal: 30, rounds: 20 } as const;
function play(game: Match, kind: Kind) {
  const v = game.view();
  const choice = v.legal.find((a) => a.kind === kind);
  assert.ok(choice, 'Expected a legal ' + kind);
  game.play({ seat: v.self, revision: v.revision, action: choice.id });
}
function store() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
}

void test('classic rule keys stay unchanged and rematching never accumulates turn suffixes', () => {
  assert.deepEqual(turnNames, {
    classic: 'Alternating',
    reinforce: 'Reinforce & Order',
    full: 'Full Command',
  });
  for (const base of [pack, cloudbreak, directionalPack(pack), directionalPack(cloudbreak)]) {
    const defaults = victoryOptions(base);
    assert.equal(skirmishPack(base, defaults, 'classic'), base);
    const custom = skirmishPack(base, elimination);
    const armor = base.rules.facing ? '.facing' : '';
    assert.equal(custom.rules.id, 'command.duel.skirmish.elimination.30.20' + armor);
    assert.ok(!Object.hasOwn(custom.rules, 'turns'));
    for (const turns of variants) {
      const first = skirmishPack(base, defaults, turns);
      assert.equal(first.rules.turns, turns);
      assert.equal(skirmishPack(first, defaults), first);
      const next = skirmishPack(first, elimination);
      assert.equal(next.rules.id, 'command.duel.skirmish.elimination.30.20.turns.' + turns + armor);
      assert.deepEqual(skirmishPack(next, defaults), first);
      assert.deepEqual(skirmishPack(next, defaults, 'classic'), base);
      assert.deepEqual(skirmishPack(next, elimination, 'classic'), custom);
      assert.deepEqual(skirmishPack(next, defaults, 'full'), skirmishPack(base, defaults, 'full'));
    }
  }
});

void test('both packs, turn options, armor settings and win conditions resume a branch at the exact order', () => {
  for (const base of [pack, cloudbreak, directionalPack(pack), directionalPack(cloudbreak)]) {
    for (const turns of variants)
      for (const mode of ['vp', 'elimination'] as const) {
        const content = skirmishPack(base, { mode, goal: 8, rounds: 3 }, turns);
        const original = new Match(content, setup(275, Object.keys(content.decks)));
        play(original, 'deploy');
        if (turns === 'full') play(original, 'pass');
        play(original, 'deploy');
        if (turns === 'reinforce') play(original, 'pass');
        play(original, 'pass');
        assert.equal(original.view().round, 2);
        play(original, 'deploy');
        const at = original.length;
        while (!original.result) play(original, 'pass');
        const tape = original.exportPrivate();
        assert.deepEqual(
          openRecording(jsonRoundTrip(portableRecording(tape))).exportPrivate(),
          tape,
        );
        const game = original.fork(at);
        const view = game.view();
        assert.equal(view.followUp, turns === 'reinforce' ? true : undefined);
        assert.equal(view.decision, turns === 'reinforce' ? 'B' : 'A');
        const storage = store();
        new Autosave(() => storage).write({ game, original, modes });
        const loaded = new Autosave(() => storage).read()!;
        assert.deepEqual(loaded.game.view(), view);
        assert.equal(loaded.original?.id, original.id);
        assert.deepEqual(loaded.game.contentPack().rules, content.rules);
        const slot = openSlot(parseEntry(JSON.stringify(makeSlot('Test branch', loaded))));
        assert.ok('game' in slot);
        assert.equal(slot.cursor, null);
        assert.equal(slot.game.length, at);
        assert.equal(slot.original?.id, original.id);
        play(slot.game, 'activate');
        play(slot.game, 'finish');
        if (slot.game.view().legal.some((a) => a.kind === 'face')) play(slot.game, 'face');
        while (!slot.game.result) play(slot.game, 'pass');
        assert.notEqual(slot.game.id, original.id);
        const branch = openRecording(jsonRoundTrip(portableRecording(slot.game.exportPrivate())));
        assert.equal(branch.branch?.recording, original.id);
        assert.deepEqual(branch.snapshot(), slot.game.snapshot());
        const replay = openSlot(parseEntry(JSON.stringify(makeSlot('Replay', slot, at))));
        assert.ok('game' in replay);
        assert.equal(replay.cursor, at);
        assert.deepEqual(replay.game.at(at), view);
        assert.deepEqual(original.exportPrivate(), tape);
      }
  }
});

void test('an armored finale retains its roster and parent even at the longest rule key', () => {
  const mission = campaignPack('command.duel.orbit.tunnel.210x00000000.0123456789abcdef@1')!;
  for (const turns of variants) {
    const content = skirmishPack(directionalPack(mission), elimination, turns);
    const game = new Match(content, setup(5));
    while (!game.result) play(game, 'pass');
    const reopened = openRecording(jsonRoundTrip(game.exportPrivate()));
    assert.equal(reopened.id, game.id);
    assert.equal(skirmishMission(reopened.contentPack()), 'Service Tunnel');
    assert.deepEqual(victoryBase(reopened.contentPack()), mission);
    assert.equal(describeMission(reopened), undefined);
    assert.throws(() => report(reopened));
    recordMission(reopened, {
      length: 0,
      key: () => null,
      getItem: () => null,
      setItem: () => assert.fail('Unexpected campaign write'),
    });
    const storage = store();
    const save = capture({ game, modes });
    save.position.tape.content = '0000000000000000';
    storage.setItem(saveKey, JSON.stringify(save));
    const tab = new Autosave(() => storage);
    assert.equal(tab.read(), undefined);
    assert.equal(tab.problem, 'incompatible');
    assert.ok(tab.requirements().includes(save.position.tape.rules));
    assert.ok(tab.recovery());
  }
});

void test('restoration rejects malformed turn identifiers, forged pack fingerprints and workshop variants', () => {
  for (const value of ['both', 'constructor', '', false, 0, null]) {
    assert.throws(() => skirmishPack(pack, elimination, value as TurnMode));
  }
  const root = 'command.duel.skirmish.vp.8.8';
  for (const suffix of [
    '.turns.classic',
    '.turns.Full',
    '.turns.full.turns.full',
    '.turns.full.facing.facing',
    '.turns.full.turns.reinforce',
    '.turns.full.extra',
    '.facing.turns.full',
    '.turns.full\n',
  ]) {
    assert.throws(() => matchPack(root + suffix + '@1'));
  }
  assert.throws(() => matchPack('command.duel.turns.full@1'));
  assert.throws(() => matchPack(root + '.turns.full@2'));
  const game = new Match(skirmishPack(pack, victoryOptions(pack), 'full'), setup(5));
  const tape = game.exportPrivate();
  assert.throws(() => openRecording({ ...tape, rules: root + '.turns.reinforce@1' }));
  const workshop = { ...second, id: 'custom.islands' };
  assert.throws(() => skirmishPack(loadManifest(workshop), elimination, 'full'));
  assert.throws(() => matchPack(tape.rules, workshop.id + '@' + workshop.version, workshop));
  assert.throws(() =>
    parseManifest(JSON.stringify({ ...workshop, rules: { ...workshop.rules, turns: 'full' } })),
  );
});
