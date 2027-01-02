import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../src/bot';
import { beginMission } from '../src/campaign';
import { debrief } from '../src/debrief';
import { directionalPack } from '../src/facing';
import { loadManifest, parseManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match, type Transcript } from '../src/replay';
import { second } from '../src/second-pack';
import type { Pack } from '../src/types';
import { skirmishPack } from '../src/victory';
import cover from './fixtures/relay-07.json' with { type: 'json' };
import decline from './fixtures/relay-07-decline.json' with { type: 'json' };

function finish(content: Pack, seed: number) {
  const game = new Match(content, setup(seed, Object.keys(content.decks)));
  while (!game.result) {
    const v = game.view();
    game.play({ seat: v.self, revision: v.revision, action: choose(content, v).id });
  }
  return game;
}

void test('two passes close a round, including scoreless rounds and a final pass with no relay income', () => {
  const game = Match.load(pack, cover as Transcript);
  const summary = debrief(game);
  assert.deepEqual(
    summary.rounds.map((r) => [r.round, r.first, r.start, r.end, r.after.A, r.after.B]),
    [
      [1, 'A', 0, 4, 0, 0],
      [2, 'B', 4, 12, 1, 0],
      [3, 'A', 12, 21, 2, 0],
      [4, 'B', 21, 26, 3, 0],
      [5, 'A', 26, 34, 4, 1],
      [6, 'B', 34, 40, 6, 2],
      [7, 'A', 40, 42, 8, 3],
    ],
  );
  assert.deepEqual(fixtureAt(summary.rounds, 1).forces.A, { count: 1, hp: 3, lost: 0, relay: 1 });
  assert.deepEqual(
    fixtureAt(summary.rounds, 0).sites.map((s) => s.owner),
    [null, null, null],
  );
  const last = summary.rounds.at(-1)!;
  assert.deepEqual(last.before, { A: 6, B: 2 });
  assert.deepEqual(last.gained, { A: 2, B: 1 });
  assert.deepEqual(last.sites, [
    { cell: 21, label: 'A4', relay: false, owner: 'A', vp: 1 },
    { cell: 24, label: 'D4', relay: true, owner: 'A', vp: 1 },
    { cell: 27, label: 'G4', relay: false, owner: 'B', vp: 1 },
  ]);
  assert.equal(fixtureAt(last.forces, 'A').relay, 0);
  assert.equal(summary.reason, 'A scored 2 VP at A4 and D4 to reach the 8 VP target.');
  assert.deepEqual(summary.outcome, game.result);
  assert.equal(summary.modified, false);
});

void test('a casualty still counts when the same side deployed a replacement in that round', () => {
  const summary = debrief(Match.load(pack, decline as Transcript));
  const before = fixtureAt(summary.rounds, 1),
    after = fixtureAt(summary.rounds, 2);
  assert.equal(fixtureAt(before.forces, 'A').count, fixtureAt(after.forces, 'A').count);
  assert.deepEqual(after.forces.A, { count: 1, hp: 4, lost: 1, relay: 0 });
  assert.deepEqual(after.gained, { A: 0, B: 0 });
  assert.equal(fixtureAt(after.sites, 1).owner, null);
  assert.equal(summary.reason, 'Round 8 ended with 4 VP each.');
});

void test('replay cursor hides the incomplete round, future result and a later fork', () => {
  const original = Match.load(pack, cover as Transcript);
  const fork = original.fork(15);
  assert.ok(fork.view().pending);
  assert.deepEqual(debrief(fork, 14), debrief(original, 14));
  assert.equal(debrief(fork).branch, 15);
  assert.equal(debrief(fork).rounds.length, 2);
  assert.equal(debrief(original.fork(0)).branch, 0);
  assert.deepEqual(debrief(original, 0).rounds, []);
  assert.equal(debrief(original, 41).rounds.length, 6);
  assert.equal(debrief(original, 41).outcome, undefined);
  assert.equal(debrief(original, 41).reason, 'In progress');
  for (const cursor of [-1, 43, 3.5, NaN]) assert.throws(() => debrief(original, cursor), /cursor/);
});

void test('spectator-only projection has no private fields, private methods or writes into the match', () => {
  const game = Match.load(pack, cover as Transcript);
  const original = game.snapshot();
  const originalExport = game.exportPrivate.bind(game);
  const read = game.at.bind(game);
  game.at = (revision, seat) => {
    assert.equal(seat, 'spectator');
    return read(revision, seat);
  };
  game.exportPrivate = () => {
    throw Error('Private recording accessed');
  };
  const report = debrief(game);
  assert.doesNotMatch(
    JSON.stringify(report),
    /"(?:setup|seed|hand|pile|discard|decks?|handCount|pileCount|hash|recording|legal|action|steps|cards?)":/,
  );
  fixtureAt(fixtureAt(report.rounds, 1).forces, 'A').hp = 0;
  fixtureAt(fixtureAt(report.rounds, 1).sites, 1).owner = null;
  report.outcome!.winner = null;
  game.exportPrivate = originalExport;
  assert.deepEqual(game.snapshot(), original);
  assert.deepEqual(debrief(game), debrief(Match.load(pack, cover as Transcript)));
});

void test('a simultaneous target uses the total score, and a tied target draws', () => {
  const play = (seed: number, goal: number) =>
    debrief(finish(skirmishPack(pack, { mode: 'vp', goal, rounds: 8 }), seed));
  const overshoot = play(0, 3);
  assert.deepEqual(overshoot.rounds.at(-1)?.after, { A: 4, B: 3 });
  assert.match(overshoot.reason, /Both sides reached the 3 VP target. A won on total VP, 4 to 3/);
  assert.equal(play(2, 5).reason, 'Both sides reached the 5 VP target with 5 VP each.');
  const cap = debrief(finish(skirmishPack(pack, { mode: 'vp', goal: 30, rounds: 4 }), 0));
  assert.equal(cap.reason, 'A led 4–3 when round 4 ended.');
  assert.equal(cap.cap, 4);
  assert.equal(cap.goal, 30);
  assert.equal(cap.modified, true);
});

void test('Elimination awards relay CP but never VP and counts token losses', () => {
  const game = finish(skirmishPack(pack, { mode: 'elimination', goal: 8, rounds: 20 }), 0);
  const summary = debrief(game);
  assert.equal(summary.mode, 'elimination');
  assert.match(summary.reason, /Only B had pieces left/);
  assert.ok(
    summary.rounds.some((r) => fixtureAt(r.forces, 'A').relay || fixtureAt(r.forces, 'B').relay),
  );
  assert.ok(
    summary.rounds.every((r) => !r.after.A && !r.after.B && r.sites.every((s) => s.vp === 0)),
  );
  const losses = summary.rounds.reduce(
    (sum, r) => sum + fixtureAt(r.forces, 'A').lost + fixtureAt(r.forces, 'B').lost,
    0,
  );
  assert.equal(losses, game.events().filter((e) => e.kind === 'defeat').length);
  assert.ok(game.events().some((e) => e.kind === 'defeat' && e.text.includes('Token')));
});

void test('Elimination resolves the cap by survivors, then HP, then a draw', () => {
  const battle = skirmishPack(pack, { mode: 'elimination', goal: 8, rounds: 1 });
  assert.equal(debrief(finish(battle, 1)).reason, 'A had 2 pieces to B’s 1 at the round limit.');
  assert.equal(debrief(finish(battle, 0)).reason, 'Both sides had 2 pieces. A won on HP, 8 to 7.');
  assert.equal(
    debrief(finish(battle, 8)).reason,
    'Both sides finished with 2 pieces and 6 HP each.',
  );
});

void test('official mission, modified practice and directional skirmish are distinguishable', () => {
  const game = beginMission(undefined, 7);
  const mission = debrief(game);
  assert.equal(mission.mission, 'Last Light');
  assert.equal(mission.modified, false);
  const variant = skirmishPack(game.contentPack(), { mode: 'vp', goal: 4, rounds: 4 });
  const practice = debrief(finish(variant, 7));
  assert.equal(practice.mission, mission.mission);
  assert.equal(practice.modified, true);
  assert.ok(practice.rounds.length);
  assert.equal(debrief(new Match(directionalPack(pack), setup(0))).modified, true);
});

void test('site coordinates use the active map, including a Workshop board without any relay', () => {
  const cloud = debrief(finish(loadManifest(second), 1));
  assert.deepEqual(
    fixtureAt(cloud.rounds, 0).sites.map((s) => s.label),
    ['A3', 'D3', 'G3'],
  );
  assert.equal(cloud.modified, false);
  const draft = parseManifest(
    JSON.stringify({
      ...second,
      id: 'custom.basin',
      map: {
        ...second.map,
        width: 5,
        tiles: Array.from({ length: 25 }, (_, i) => (i === 13 ? 'objective' : 'floor')),
        deployment: { A: [0, 1, 2, 3, 4], B: [20, 21, 22, 23, 24] },
      },
    }),
  );
  const workshop = debrief(finish(loadManifest(draft), 2));
  assert.equal(workshop.modified, true);
  assert.ok(workshop.rounds.length);
  for (const r of workshop.rounds) {
    assert.deepEqual(
      r.sites.map((s) => s.label),
      ['D3'],
    );
    assert.equal(fixtureAt(r.forces, 'A').relay + fixtureAt(r.forces, 'B').relay, 0);
    assert.equal(fixtureAt(r.gained, 'A') + fixtureAt(r.gained, 'B'), fixtureAt(r.sites, 0).vp);
  }
});
