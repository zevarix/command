import { fixtureAt } from './fixtures';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  capture,
  embedded,
  openRecording,
  portableRecording,
  resolveSave,
  restore,
} from '../src/autosave';
import { second } from '../src/second-pack';
import { loadManifest, parseManifest, assertCustom } from '../src/manifest';
import { directionalPack } from '../src/facing';
import { setup } from '../src/pack';
import { Match } from '../src/replay';
import { choose } from '../src/bot';
import { makeSlot, parseEntry, openSlot } from '../src/shelf';

for (const directional of [false, true])
  void test(
    'portable custom pack and parent stay pinned after draft changes · facing ' + directional,
    () => {
      const draft = parseManifest(
        JSON.stringify({ ...second, id: 'custom.flight', title: 'Evening Flight', audio: 'relay' }),
      );
      assertCustom(draft);
      const base = loadManifest(draft);
      const content = directional ? directionalPack(base) : base;
      const game = new Match(content, setup(2, ['kite', 'tide'], 'A'));
      while (!game.result && game.length < 500) {
        const v = game.view();
        game.play({ revision: game.length, seat: v.decision, action: choose(content, v).id });
      }
      assert.ok(game.result);
      const child = game.fork(9);
      const session = {
        game: child,
        original: game,
        modes: { A: 'human', B: 'standard' } as const,
      };
      const data = capture(session);
      assert.deepEqual(data.custom, draft);
      fixtureAt(draft.cards, 'K01').rng = 1;
      const detached = child.contentPack();
      fixtureAt(detached.cards, 'K01').rng = 2;
      assert.equal(fixtureAt(child.contentPack().cards, 'K01').rng, 3);
      const restored = restore(resolveSave(data), data);
      assert.deepEqual(restored.original?.snapshot(), game.snapshot());
      assert.deepEqual(restored.game.snapshot(), child.snapshot());
      const copy = openSlot(parseEntry(JSON.stringify(makeSlot('Flight', session))));
      assert.ok('game' in copy);
      assert.deepEqual(copy.original?.snapshot(), game.snapshot());
      const bundle = portableRecording(child.exportPrivate(), embedded(child.contentPack()));
      assert.equal(bundle.format, 'command.recording/1');
      assert.deepEqual(openRecording(bundle).snapshot(), child.snapshot());
      assert.throws(() => openRecording({ ...bundle, custom: draft }), /Incompatible/);
      assert.throws(
        () => openRecording({ ...bundle, custom: { ...draft, id: second.id } }),
        /Workshop/,
      );
      const tampered = structuredClone(bundle);
      fixtureAt(tampered.custom.cards, 'K01').art = 'https://example.org/1.jpg';
      assert.throws(() => openRecording(tampered), /cards.K01.art/);
      assert.throws(() => openRecording(child.exportPrivate()), /Incompatible/);
    },
  );
