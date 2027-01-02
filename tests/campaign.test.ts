import { fixtureAt, jsonRoundTrip } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { choose } from '../src/bot';
import {
  beginMission,
  campaignPack,
  crew,
  describeMission,
  missionName,
  readArchive,
  recordMission,
  report,
} from '../src/campaign';
import { Match } from '../src/replay';
import { capture, matchPack, restore } from '../src/autosave';
import { makeSlot, openSlot, parseEntry } from '../src/shelf';
import { standardPack, setup } from '../src/pack';

class Memory {
  data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
}

const resolve = (game: Match) => campaignPack(game.exportPrivate().rules)!;
const complete = (game: Match) => {
  const pack = resolve(game);
  while (!game.result) {
    const view = game.view();
    const order = choose(pack, view);
    game.play({ revision: view.revision, seat: view.decision, action: order.id });
  }
  return game;
};
const roundTrip = (game: Match) => Match.load(resolve(game), jsonRoundTrip(game.exportPrivate()));

void test('different copies have stable IDs and earn permanent upgrades without modifying the normal deck', () => {
  const unmodified = structuredClone(standardPack);
  const game = beginMission(undefined, 7);
  const opening = resolve(game);
  assert.equal(missionName(opening), 'Last Light');
  assert.equal(missionName(standardPack), undefined);
  assert.equal(describeMission(game)?.stage, 1);
  assert.equal(new Set(crew.map((c) => c.id)).size, 12);
  assert.deepEqual(
    fixtureAt(opening.decks, 'response').slice(0, 12),
    crew.map((c) => c.id),
  );
  assert.equal(fixtureAt(opening.cards, 'K03').art, fixtureAt(opening.cards, 'K04').art);
  assert.ok(crew.every((c) => !Object.hasOwn(opening.cards, c.template)));
  assert.notEqual(fixtureAt(opening.cards, 'K03').name, fixtureAt(opening.cards, 'K04').name);
  assert.throws(() => beginMission(game), /Finish/);
  const done = complete(game);
  const next = beginMission(done, 8);
  const carry = report(done);
  assert.ok(carry.survivors.length > 0 && carry.fallen.length > 0);
  const second = resolve(next);
  assert.equal(next.decision, 'B');
  assert.equal(describeMission(next)?.previous, game.id);
  assert.deepEqual(describeMission(next)?.ranks, carry.ranks);
  for (const { id } of crew) {
    if (carry.fallen.includes(id)) {
      assert.equal(fixtureAt(second.decks, 'response').includes(id), false);
      assert.equal(Object.hasOwn(second.cards, id), false);
    } else {
      assert.ok(fixtureAt(second.decks, 'response').includes(id));
      assert.equal(
        fixtureAt(second.cards, id).hp,
        fixtureAt(opening.cards, id).hp + Number(carry.survivors.includes(id)),
      );
      assert.equal(fixtureAt(second.cards, id).atk, fixtureAt(opening.cards, id).atk);
    }
  }
  assert.deepEqual(standardPack, unmodified);
  assert.throws(() => Match.load(standardPack, done.exportPrivate()), /Incompatible/);
  assert.equal(roundTrip(done).id, done.id);
});

void test('one new order in the Switchyard unlocks a different rescue without replacing the source', () => {
  const store = new Memory();
  const first = complete(beginMission(undefined, 0));
  recordMission(first, store);
  const saved = fixtureAt(readArchive(store).entries, 0).game;
  const original = complete(beginMission(saved, 1));
  recordMission(original, store);
  const pristine = original.exportPrivate();
  const old = Array.from(store.data);
  const index = pristine.steps.findIndex((s) =>
    s.events.some((e) => e.kind === 'move' && e.cell === 24 && e.text.includes('Swift')),
  );
  assert.ok(index >= 0);
  const branch = original.fork(index);
  assert.deepEqual(branch.exportPrivate().steps, pristine.steps.slice(0, index));
  const order = branch.view().legal.find((a) => a.kind === 'move' && a.cell === 19)!;
  branch.play({ seat: 'A', revision: index, action: order.id });
  complete(branch);
  assert.deepEqual(report(original).vp, [5, 4]);
  assert.deepEqual(report(branch).vp, [4, 5]);
  assert.equal(report(original).next, 'lift');
  assert.equal(report(branch).next, 'tunnel');
  assert.ok(report(branch).fallen.includes('K04'));
  assert.ok(!report(original).fallen.includes('K04'));
  recordMission(branch, store);
  recordMission(roundTrip(original), store);
  assert.equal(store.length, 3);
  for (const [key, raw] of old) assert.equal(store.getItem(key), raw);
  const archive = readArchive(store);
  assert.equal(archive.unavailable, 0);
  const recovered = archive.entries.find((e) => e.id === original.id)!;
  const alternate = archive.entries.find((e) => e.id === branch.id)!;
  assert.deepEqual(recovered.game.exportPrivate(), pristine);
  assert.equal(alternate.game.branch?.recording, recovered.id);
  const direct = beginMission(recovered.game, 2),
    detour = beginMission(alternate.game, 2);
  assert.equal(missionName(resolve(direct)), 'Clear Skies');
  assert.equal(missionName(resolve(detour)), 'Service Tunnel');
  assert.equal(
    fixtureAt(resolve(direct).cards, 'K03').atk,
    fixtureAt(standardPack.cards, 'R02').atk + 1,
  );
  assert.equal(
    fixtureAt(resolve(direct).cards, 'K03').hp,
    fixtureAt(standardPack.cards, 'R02').hp + 1,
  );
  assert.ok(resolve(direct).cards['K04']);
  assert.ok(!resolve(detour).cards['K04']);
  assert.notDeepEqual(resolve(direct).map.tiles, resolve(detour).map.tiles);
  for (const game of [direct, detour]) {
    complete(game);
    recordMission(game, store);
    assert.equal(report(game).next, undefined);
    assert.throws(() => beginMission(game), /ended/);
    assert.equal(roundTrip(game).id, game.id);
  }
  assert.equal(readArchive(store).entries.length, 5);
  assert.deepEqual(original.exportPrivate(), pristine);
});

void test('campaign autosave and shelf restore a live fork with the original mission attached', () => {
  const dock = complete(beginMission(undefined, 9)),
    splice = complete(beginMission(dock, 10));
  const child = splice.fork(17);
  const session = { game: child, modes: { A: 'human', B: 'standard' } as const, original: splice };
  const saved = jsonRoundTrip(capture(session));
  const pack = matchPack(saved.position.tape.rules, saved.position.tape.pack);
  const resumed = restore(pack, saved);
  const copy = openSlot(parseEntry(JSON.stringify(makeSlot('Broken Orbit', session))));
  assert.ok('game' in copy);
  for (const s of [resumed, copy]) {
    assert.deepEqual(s.game.exportPrivate(), child.exportPrivate());
    assert.deepEqual(s.original?.exportPrivate(), splice.exportPrivate());
    assert.equal(s.game.view().revision, 17);
    assert.equal(describeMission(s.game)?.previous, dock.id);
  }
  saved.position.tape.rules = dock.exportPrivate().rules;
  assert.throws(() => restore(resolve(dock), saved), /Incompatible/);
});

void test('mission identities and records reject incompatible versions, mutation and quota failures', () => {
  const store = new Memory();
  const game = beginMission(undefined, 3);
  const key = game.exportPrivate().rules;
  for (const bad of [
    key + '\n',
    key.replace('@1', '@2'),
    key.replace('000', 'x00'),
    key.replace('root', 'aaaaaaaaaaaaaaaa'),
    key.replace('dock', 'splice'),
    key.replace('dock', 'splice').replace('root', 'aaaaaaaaaaaaaaaa').replace('000', '200'),
    key.replace('dock', 'constructor'),
    'command.duel@1',
  ])
    assert.equal(campaignPack(bad), undefined);
  recordMission(game, store);
  const mirrored = complete(new Match(resolve(game), setup(1, ['security', 'security'], 'A')));
  assert.equal(describeMission(mirrored), undefined);
  assert.throws(() => report(mirrored), /Finish/);
  recordMission(mirrored, store);
  recordMission(new Match(standardPack, setup(7)), store);
  assert.equal(store.length, 0);
  complete(game);
  recordMission(game, store);
  const [id, raw] = fixtureAt([...store.data], 0);
  store.setItem('other.app', 'safe');
  store.setItem(id + '0', raw);
  assert.equal(readArchive(store).unavailable, 1);
  const damaged: unknown = JSON.parse(raw);
  assert.ok(damaged && typeof damaged === 'object' && 'tape' in damaged);
  assert.deepEqual(damaged.tape, game.exportPrivate());
  fixtureAt(damaged.tape.steps, 0).hash = 'tampered';
  store.setItem(id, JSON.stringify(damaged));
  assert.throws(() => recordMission(game, store), /diverged/);
  assert.deepEqual(readArchive(store), { entries: [], unavailable: 2 });
  assert.equal(store.getItem(id), JSON.stringify(damaged));
  assert.equal(store.getItem('other.app'), 'safe');
  store.setItem = () => {
    throw Error('Quota exceeded');
  };
  assert.throws(() => recordMission(complete(beginMission(game, 4)), store), /Quota/);
  assert.equal(store.getItem(id), JSON.stringify(damaged));
});

void test('a depleted roster can field relief escorts without reinstating lost IDs', () => {
  const key = 'command.duel.orbit.tunnel.xxxxxxxxxxxx.aaaaaaaaaaaaaaaa@1';
  const pack = campaignPack(key)!;
  const game = new Match(pack, setup(2, undefined, 'B'));
  assert.equal(fixtureAt(pack.decks, 'response').filter((id) => id.startsWith('V')).length, 2);
  assert.ok(crew.every((c) => !fixtureAt(pack.decks, 'response').includes(c.id)));
  complete(game);
  assert.equal(report(game).ranks, 'xxxxxxxxxxxx');
});
