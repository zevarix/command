import { fixtureAt, jsonRoundTrip } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  capture,
  cloudbreak,
  matchPack,
  openRecording,
  resolveSave,
  restore,
} from '../src/autosave';
import { choose } from '../src/bot';
import { beginMission, describeMission, missionName, recordMission, report } from '../src/campaign';
import { Rooms } from '../src/connected/rooms';
import { apply, create, legal, observe } from '../src/engine';
import { directionalPack } from '../src/facing';
import { loadManifest, parseManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match, type Transcript } from '../src/replay';
import { second } from '../src/second-pack';
import { makeSlot, openSlot, parseEntry } from '../src/shelf';
import type { Piece, State } from '../src/types';
import {
  hasDeployed,
  skirmishMission,
  skirmishPack,
  victoryOptions,
  type VictoryOptions,
} from '../src/victory';
import relay from './fixtures/relay-07.json' with { type: 'json' };

const rules: VictoryOptions = { mode: 'elimination', goal: 8, rounds: 20 };
const battle = skirmishPack(pack, rules);
const modes = { A: 'human', B: 'standard' } as const;

function finish(game: Match) {
  const content = game.contentPack();
  while (!game.result) {
    const view = game.view();
    const action = choose(content, view);
    game.play({ revision: view.revision, seat: view.self, action: action.id });
  }
  return game;
}

function checkReplay(game: Match) {
  const tape = game.exportPrivate();
  assert.deepEqual(openRecording(jsonRoundTrip(tape)).exportPrivate(), tape);
  const branch = game.fork(Math.floor(game.length / 2));
  const session = { game: branch, modes, original: game };
  const save = jsonRoundTrip(capture(session));
  const resumed = restore(resolveSave(save), save);
  assert.equal(resumed.game.id, branch.id);
  assert.equal(resumed.original?.id, game.id);
  assert.deepEqual(resumed.game.view(), branch.view());
  const entry = openSlot(parseEntry(JSON.stringify(makeSlot('Local branch', session))));
  assert.ok('game' in entry);
  assert.equal(entry.game.id, branch.id);
  assert.equal(entry.original?.id, game.id);
  assert.deepEqual(game.exportPrivate(), tape);
}

void test('default and directional games retain their established replay identity', () => {
  for (const base of [pack, cloudbreak, directionalPack(pack), directionalPack(cloudbreak)]) {
    const options = victoryOptions(base);
    assert.equal(options.mode, 'vp');
    assert.equal(skirmishPack(base, options), base);
    const elimination = skirmishPack(base, rules);
    assert.deepEqual(skirmishPack(elimination, options), base);
    assert.equal(skirmishMission(elimination), undefined);
  }
  assert.deepEqual(openRecording(relay as Transcript).exportPrivate(), relay);
});

void test('a low VP target ends a real duel before the limit and branches with directional armor', () => {
  const variant = skirmishPack(directionalPack(pack), { mode: 'vp', goal: 1, rounds: 20 });
  const game = finish(new Match(variant, setup(2)));
  assert.equal(game.result?.reason, 'Point goal');
  assert.ok(game.result?.winner);
  assert.ok(game.view().round < 20);
  assert.equal(fixtureAt(game.view().players, game.result.winner).vp, 1);
  assert.ok(game.events().some((event) => event.kind === 'face'));
  checkReplay(game);
  const short = skirmishPack(pack, { mode: 'vp', goal: 30, rounds: 1 });
  const draw = finish(new Match(short, setup(1)));
  assert.deepEqual(draw.result, { winner: null, reason: 'Round limit' });
  assert.equal(draw.view().round, 1);
});

void test('bots fight to elimination, then replay the winning orders without VP', () => {
  for (const [variant, seed] of [
    [battle, 7],
    [skirmishPack(cloudbreak, rules), 2],
  ] as const) {
    const game = finish(new Match(variant, setup(seed, Object.keys(variant.decks))));
    const view = game.view();
    assert.equal(game.result?.reason, 'Elimination');
    assert.ok(game.result?.winner);
    assert.ok(view.round < rules.rounds);
    assert.equal(fixtureAt(view.players, 'A').vp + fixtureAt(view.players, 'B').vp, 0);
    assert.ok(view.pieces.length && view.pieces.every((p) => p.owner === game.result!.winner));
    assert.ok(!game.events().some((event) => event.kind === 'score'));
    assert.deepEqual(view.legal, []);
    checkReplay(game);
  }
});

void test('Last Light retains the roster, deal and board in a separate unranked skirmish', () => {
  const original = finish(beginMission(undefined, 7));
  assert.equal(original.exportPrivate().rules, 'command.duel.orbit.dock.000000000000.root@1');
  assert.equal(openRecording(jsonRoundTrip(original.exportPrivate())).id, original.id);
  const second = beginMission(original, 8);
  for (const [mission, title] of [
    [original, 'Last Light'],
    [second, 'The Switchyard'],
  ] as const) {
    const base = mission.contentPack();
    assert.equal(skirmishMission(base), undefined);
    const source = mission.exportPrivate();
    const variant = skirmishPack(base, victoryOptions(base));
    assert.equal(skirmishMission(variant), title);
    assert.equal(missionName(variant), undefined);
    const practice = new Match(variant, source.setup);
    assert.deepEqual(practice.view(), mission.at(0));
    assert.deepEqual(variant.cards, base.cards);
    assert.deepEqual(variant.map, base.map);
    assert.notEqual(practice.exportPrivate().rules, source.rules);
    assert.equal(describeMission(practice), undefined);
    finish(practice);
    checkReplay(practice);
    assert.throws(() => report(practice));
    assert.throws(() => beginMission(practice, 9));
    const store = {
      length: 0,
      key: () => null,
      getItem: () => null,
      setItem: () => assert.fail('archive was modified'),
    };
    recordMission(practice, store);
    const other = skirmishPack(directionalPack(variant), { ...rules, rounds: 10 });
    const rematch = new Match(other, source.setup);
    assert.equal(skirmishMission(openRecording(rematch.exportPrivate()).contentPack()), title);
    assert.deepEqual(mission.exportPrivate(), source);
  }
});

void test('reject forged rules, out-of-range settings, workshop overrides and room variants', () => {
  for (const changes of [
    { mode: 'campaign' },
    { rounds: 21 },
    { rounds: 0 },
    { rounds: NaN },
    { rounds: 2.5 },
    { goal: 0 },
    { goal: 31 },
    { goal: '8' },
    { goal: Infinity },
    { cap: 5 },
  ])
    assert.throws(() => skirmishPack(pack, { ...rules, ...changes } as VictoryOptions));
  const tape = new Match(battle, setup(1)).exportPrivate();
  for (const key of [
    'command.duel.skirmish.vp.8.8@1',
    'command.duel.skirmish.vp.2.21@1',
    'command.duel.skirmish.elimination.8.00@1',
    'command.duel.skirmish.elimination.08.20@1',
    'command.duel.skirmish.elimination.8.20@2',
    'command.duel.skirmish.elimination.8.20@1\n',
    'command.duel.orbit.dock.x00000000000.root.skirmish.vp.2.3@1',
  ])
    assert.throws(() => matchPack(key, tape.pack));
  assert.throws(
    () => openRecording({ ...tape, rules: 'command.duel.skirmish.vp.1.8@1' }),
    /Incompatible/,
  );
  const workshop = { ...second, id: 'custom.islands' };
  assert.throws(() => skirmishPack(loadManifest(workshop), rules));
  assert.throws(() => matchPack(tape.rules, workshop.id + '@' + workshop.version, workshop));
  assert.throws(() =>
    parseManifest(JSON.stringify({ ...workshop, rules: { ...workshop.rules, elimination: true } })),
  );
  const host = new Rooms();
  const seat = host.open();
  assert.throws(() => host.send(seat, { type: 'queue', pack: pack.id, rules: tape.rules }));
  assert.throws(() => host.send(seat, { type: 'queue', pack: tape.rules }));
  assert.equal(host.usage().admitted, 0);
});

function unit(owner: string, cell: number, card: string, hp: number): Piece {
  return { id: 'p' + cell, owner, cell, card, hp, ready: false };
}
function position(...pieces: Piece[]) {
  return { ...create(battle, setup(1)), pieces };
}
function pass(state: State) {
  const action = legal(battle, state).find((a) => a.kind === 'pass')!;
  return apply(battle, state, { seat: state.decision, revision: state.revision, action: action.id })
    .state;
}
const end = (state: State) => pass(pass(state));
const scout = () => unit('A', 24, 'R02', 2);

void test('empty opening and a single deployment cannot trigger elimination, relay income still applies', () => {
  assert.equal(end(position()).outcome, undefined);
  const state = position(scout());
  fixtureAt(state.players, 'B').discard = ['N02'];
  fixtureAt(state.players, 'A').cp = 0;
  const view = observe(battle, state, 'B');
  assert.equal(hasDeployed(battle, view, 'B'), false);
  assert.equal(hasDeployed(battle, view, 'A'), true);
  const next = end(state);
  assert.equal(next.outcome, undefined);
  assert.equal(fixtureAt(next.players, 'A').cp, battle.rules.income + 1);
  assert.equal(fixtureAt(next.players, 'A').vp, 0);
});

void test('reinforcements get a legal opportunity before a pass can concede the field', () => {
  const state = position(scout());
  const b = fixtureAt(state.players, 'B');
  b.discard = ['S03'];
  b.hand = ['S01'];
  b.cp = 0;
  assert.equal(hasDeployed(battle, observe(battle, state, 'A'), 'B'), true);
  const next = end(state);
  assert.equal(next.outcome, undefined);
  assert.equal(next.round, 2);
  const view = observe(battle, next, 'B');
  assert.equal(choose(battle, view).kind, 'deploy');
  assert.equal(pass(next).outcome, undefined);
  assert.deepEqual(end(next).outcome, { winner: 'A', reason: 'Elimination' });
  b.hand = ['N02'];
  b.pile = ['S02'];
  assert.equal(end(state).outcome, undefined);
  b.pile = [];
  assert.deepEqual(end(state).outcome, { winner: 'A', reason: 'Elimination' });
});

void test('the final round counts structures and tokens, then remaining HP, then draws', () => {
  const limit = (...pieces: Piece[]) =>
    end({ ...position(...pieces), round: rules.rounds }).outcome;
  assert.deepEqual(limit(scout(), unit('B', 20, 'S05', 1), unit('B', 21, 'T01', 1)), {
    winner: 'B',
    reason: 'More pieces',
  });
  assert.deepEqual(limit(scout(), unit('B', 20, 'S05', 1)), { winner: 'A', reason: 'More HP' });
  assert.deepEqual(limit(scout(), unit('B', 20, 'S05', 2)), {
    winner: null,
    reason: 'Round limit',
  });
  const last = { ...position(), round: rules.rounds };
  assert.equal(choose(battle, observe(battle, last, 'A')).kind, 'deploy');
});
