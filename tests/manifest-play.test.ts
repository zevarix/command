import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadManifest, parseManifest } from '../src/manifest';
import { second } from '../src/second-pack';
import { choose } from '../src/bot';
import { hash, Match } from '../src/replay';
import type { Pack, Setup } from '../src/types';

function finish(pack: Pack, m: Match) {
  while (!m.result && m.length < 500) {
    const v = m.view(),
      action = choose(pack, v);
    m.play({ seat: v.self, revision: v.revision, action: action.id });
  }
  assert.ok(m.result);
  assert.deepEqual(Match.load(pack, m.exportPrivate()).exportPrivate(), m.exportPrivate());
}

const setup: Setup = {
  seed: 2,
  first: 'A',
  seats: [
    { id: 'A', deck: 'kite', team: 'A' },
    { id: 'B', deck: 'tide', team: 'B' },
  ],
};

void test('Cloudbreak plays a full duel and a different ending from a real defense on the 7 × 5 board', () => {
  const pack = loadManifest(parseManifest(JSON.stringify(second)));
  assert.deepEqual([pack.map.width, pack.map.height], [7, 5]);
  assert.equal(pack.presentation?.audio, undefined);
  assert.ok(Object.values(pack.cards).every((c) => c.art === ''));
  const match = new Match(pack, setup);
  finish(pack, match);
  const original = match.exportPrivate();
  const before = match.at(47);
  assert.equal(before.pending?.damage, 2);
  assert.deepEqual(
    before.legal.map((a) => [a.kind, a.damage, a.cell]),
    [
      ['react', 1, 17],
      ['decline', 2, 17],
    ],
  );
  assert.equal(fixtureAt(original.steps, 47).command.action, fixtureAt(before.legal, 0).id);
  const alt = match.fork(47);
  alt.play({ seat: before.decision, revision: 47, action: fixtureAt(before.legal, 1).id });
  finish(pack, alt);
  assert.equal(alt.branch?.recording, match.id);
  assert.deepEqual(alt.exportPrivate().steps.slice(0, 47), original.steps.slice(0, 47));
  assert.deepEqual(match.exportPrivate(), original);
  const verdict = (m: Match) => [
    m.result?.winner,
    fixtureAt(m.view().players, 'A').vp,
    fixtureAt(m.view().players, 'B').vp,
    m.view().round,
    m.length,
    m.snapshot().hash,
  ];
  assert.deepEqual(verdict(match), ['A', 7, 4, 5, 95, '85ec66b42e3890f8']);
  assert.deepEqual(verdict(alt), ['B', 5, 7, 6, 112, 'da2ac259dec42183']);
  const other = loadManifest({ ...second, id: 'custom.lookalike' });
  assert.throws(() => Match.load(other, original), /Incompatible/);
  assert.throws(
    () =>
      new Match(pack, {
        ...setup,
        seats: [fixtureAt(setup.seats, 0), { ...fixtureAt(setup.seats, 1), deck: 'response' }],
      }),
    /Unknown duel/,
  );
});

void test('a taller board and renamed content run without a built-in faction, map or card ID', () => {
  const m = structuredClone(second);
  m.id = 'custom.tall';
  m.title = 'Northbound';
  m.factions = { ice: 'Ice', fire: 'Fire', neutral: 'Water' };
  const rename = (k: string) => 'X' + k;
  m.decks = {
    ice: fixtureAt(m.decks, 'kite').map(rename),
    fire: fixtureAt(m.decks, 'tide').map(rename),
  };
  m.cards = Object.fromEntries(
    Object.values(m.cards).map((c) => {
      c.faction = c.faction === 'kite' ? 'ice' : c.faction === 'tide' ? 'fire' : 'neutral';
      c.id = rename(c.id);
      c.name = 'Crew ' + c.id;
      return [c.id, c];
    }),
  );
  m.map = {
    id: 'fjord',
    version: '1',
    width: 4,
    height: 9,
    tiles: Array.from({ length: 36 }, () => 'floor' as const),
    deployment: { A: [0, 1, 2, 3], B: [32, 33, 34, 35] },
  };
  m.map.tiles[17] = 'relay';
  m.rules.goal = 3;
  const pack = loadManifest(parseManifest(JSON.stringify(m)));
  const match = new Match(pack, {
    ...setup,
    seats: [
      { id: 'A', team: 'A', deck: 'ice' },
      { id: 'B', team: 'B', deck: 'fire' },
    ],
  });
  finish(pack, match);
  assert.equal(match.exportPrivate().content, hash(pack));
  assert.ok(
    match
      .events()
      .some(
        (e) =>
          e.kind === 'deploy' &&
          e.cell !== undefined &&
          e.cell >= 32 &&
          / at [ABCD]9$/.test(e.text),
      ),
  );
  assert.ok(match.events().some((e) => e.kind === 'score' && e.cell === 17));
});
