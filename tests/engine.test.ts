import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, create, legal, observe } from '../src/engine';
import { distance, inBounds, neighbors, objectives, paths, visible } from '../src/geometry';
import { pack, setup } from '../src/pack';
import type { Action, BoardMap, Decision, Kind, Pack, Piece, State } from '../src/types';

type Entry = [string, string, number, Partial<Piece>?];

/** Small tactical positions deliberately skip setup, tactics draw only when specified. */
function fixture(...pieces: Entry[]): State {
  const state = create(pack, setup(41));
  for (const player of Object.values(state.players)) {
    player.hand = [];
    player.pile = [];
  }
  state.pieces = pieces.map(([owner, card, cell, extra]) => ({
    id: 'u' + cell,
    owner,
    card,
    cell,
    hp: fixtureAt(pack.cards, card).hp,
    ready: true,
    ...extra,
  }));
  return state;
}

function options(s: State, kind: Kind, game = pack) {
  return legal(game, s).filter((a) => a.kind === kind);
}

function command(s: State, kind: Kind, match: Partial<Action> = {}, game = pack): Decision {
  const option = options(s, kind, game).find((a) =>
    Object.entries(match).every(([key, value]) => a[key as keyof Action] === value),
  );
  assert.ok(
    option,
    'Missing ' + kind + ' ' + JSON.stringify(match) + ' in ' + JSON.stringify(legal(game, s)),
  );
  return { revision: s.revision, seat: s.decision, action: option.id };
}

function act(s: State, kind: Kind, match: Partial<Action> = {}, game = pack): State {
  return apply(game, s, command(s, kind, match, game)).state;
}

const round = (s: State, game = pack) => act(act(s, 'pass', {}, game), 'pass', {}, game);
const cells = (s: State, kind: Kind) => options(s, kind).map((a) => a.cell);

void test('seeded physical draws guarantee a mobile unit and another piece, with mirror and swap fairness', () => {
  const opening = create(pack, setup(41));
  assert.deepEqual(fixtureAt(opening.players, 'A').hand, ['R01', 'R06', 'N02', 'R03']);
  assert.deepEqual(fixtureAt(opening.players, 'B').hand, ['S04', 'S01', 'S08', 'S05']);
  assert.deepEqual(create(pack, setup(41)), opening);
  assert.deepEqual(fixtureAt(round(opening).players, 'B').hand.slice(-2), ['S07', 'S07']);
  const swapped = create(pack, setup(41, ['security', 'response'], 'B'));
  assert.deepEqual(fixtureAt(swapped.players, 'A').pile, fixtureAt(opening.players, 'B').pile);
  assert.deepEqual(fixtureAt(swapped.players, 'B').hand, fixtureAt(opening.players, 'A').hand);
  const mirror = create(pack, setup(41, ['response', 'response']));
  assert.notDeepEqual(fixtureAt(mirror.players, 'A').pile, fixtureAt(mirror.players, 'B').pile);
  for (let seed = 0; seed < 128; seed++) {
    const s = create(pack, setup(seed));
    for (const p of Object.values(s.players)) {
      assert.equal(p.hand.length, 4);
      assert.equal(p.cp, 5);
      assert.ok(p.hand.some((id) => fixtureAt(pack.cards, id).mov > 0));
      assert.ok(p.hand.filter((id) => fixtureAt(pack.cards, id).type !== 'tactic').length >= 2);
      assert.deepEqual([...p.hand, ...p.pile].sort(), [...fixtureAt(pack.decks, p.deck)].sort());
    }
  }
});

void test('reject invalid setup, maps and unplayable openings before dealing', () => {
  for (const seed of [1.5, -1, 0x100000000]) assert.throws(() => create(pack, setup(seed)));
  assert.throws(() => create(pack, setup(1, ['response'])));
  assert.throws(() => create(pack, setup(1, undefined, 'C')));
  assert.throws(() => create(pack, setup(1, ['unknown', 'response'])));
  for (const invalid of [
    ['S05', 'S06', 'S05', 'S06'],
    ['R01', 'T01', 'N01', 'N02'],
  ]) {
    const game = structuredClone(pack);
    game.decks['response'] = invalid;
    assert.throws(() => create(game, setup(1)));
  }
  const game = structuredClone(pack);
  game.map.tiles.fill('wall', 7, 14);
  assert.throws(() => create(game, setup(1)), /Unreachable/);
  game.map.deployment['A'] = [7];
  assert.throws(() => create(game, setup(1)), /deployment/);
  game.map.height++;
  assert.throws(() => create(game, setup(1)), /dimensions/);
});

const rectangle: BoardMap = {
  id: 'field',
  version: '1',
  width: 5,
  height: 6,
  tiles: Array.from({ length: 30 }, () => 'floor' as const),
  deployment: { north: [0, 1, 2, 3, 4], south: [25, 26, 27, 28, 29] },
};
rectangle.tiles[1] = rectangle.tiles[2] = 'cover';
rectangle.tiles[11] = 'wall';
rectangle.tiles[14] = 'objective';
rectangle.tiles[17] = 'relay';

void test('5×6 bounds, objectives, orthogonal paths, obstacles and one hover step', () => {
  assert.deepEqual(neighbors(rectangle, 4), [3, 9]);
  assert.deepEqual(neighbors(rectangle, 5), [0, 6, 10]);
  assert.deepEqual(neighbors(rectangle, 29), [24, 28]);
  assert.equal(distance(rectangle, 4, 5), 5);
  assert.equal(distance(rectangle, 0, 29), 9);
  assert.deepEqual(objectives(rectangle), [14, 17]);
  for (const n of [-1, 30, 4.5, NaN]) {
    assert.equal(inBounds(rectangle, n), false);
    assert.deepEqual(neighbors(rectangle, n), []);
    assert.equal(visible(rectangle, [], n, 5), false);
  }
  const hover = paths(rectangle, [0, 6], 0, 2, true);
  assert.deepEqual(hover.get(3), [1, 2, 3]);
  assert.ok(!hover.has(0) && !hover.has(4) && !hover.has(6));
  assert.equal(paths(rectangle, [], 0, 2).has(3), false);
  assert.equal(paths(rectangle, [1], 0, 2, true).has(3), false);
  assert.equal(paths(rectangle, [], 0, 20, true).has(11), false);
  assert.equal(paths(rectangle, [], 0, 20).get(29)?.length, 9);
});

void test('supercover sight is symmetric and includes both tiles touched at a corner', () => {
  assert.equal(visible(rectangle, [], 0, 6), true);
  for (const side of [1, 5]) assert.equal(visible(rectangle, [side], 0, 6), false);
  // The line with slope 1/3 touches the corner shared by cells 1, 2, 6 and 7.
  for (const side of [1, 2, 6, 7]) assert.equal(visible(rectangle, [side], 0, 8), false);
  assert.equal(visible(rectangle, [3, 5], 0, 8), true);
  assert.equal(visible(rectangle, [], 1, 21), false);
  assert.equal(visible(rectangle, [], 0, 25), true);
  assert.equal(visible(rectangle, [3], 0, 4), false);
  for (let i = 0; i < 30; i++)
    for (let j = 0; j < 30; j++) {
      assert.equal(visible(rectangle, [4, 15], i, j), visible(rectangle, [4, 15], j, i));
    }
});

void test('same duel rules work with renamed cards, seats, decks and a 5×6 map', () => {
  const game: Pack = {
    ...pack,
    map: rectangle,
    cards: {
      rider: { ...fixtureAt(pack.cards, 'S02'), name: 'Rider', faction: 'hill', id: 'rider' },
    },
    decks: { hill: Array.from({ length: 5 }, () => 'rider') },
    rules: { ...pack.rules, cap: 1, rounds: 2 },
  };
  const seats = ['north', 'south'].map((id) => ({ id, team: id, deck: 'hill' }));
  let s = create(game, { seed: 13, seats, first: 'north' });
  s = act(s, 'deploy', { cell: 1 }, game);
  s = act(s, 'pass', {}, game);
  assert.equal(options(s, 'deploy', game).length, 0);
  s = act(s, 'pass', {}, game);
  assert.equal(s.first, 'south');
  s = act(s, 'pass', {}, game);
  s = act(s, 'activate', { cell: 1 }, game);
  assert.deepEqual(options(s, 'move', game).find((a) => a.cell === 17)?.path, [2, 7, 12, 17]);
  s = act(s, 'move', { cell: 17 }, game);
  s = act(s, 'finish', {}, game);
  assert.equal(round(s, game).outcome?.winner, 'north');
});

void test('seat views omit private data, are immutable, and carry no opponent decision options', () => {
  const s = create(pack, setup(41));
  const active = observe(pack, s, 'A');
  assert.deepEqual(active.hand, fixtureAt(s.players, 'A').hand);
  assert.ok(active.legal.length);
  assert.deepEqual(observe(pack, s, 'B').legal, []);
  for (const id of ['spectator', '__proto__']) {
    const publicView = observe(pack, s, id);
    assert.deepEqual(publicView.hand, []);
    assert.deepEqual(publicView.legal, []);
    assert.doesNotMatch(JSON.stringify(publicView), /"(pile|seed)":/);
  }
  for (const player of Object.values(active.players)) {
    assert.ok(!('hand' in player) && !('pile' in player));
    assert.equal(player.handCount, 4);
    assert.equal(player.pileCount, 16);
  }
  fixtureAt(s.players, 'B').hand.fill('N01');
  fixtureAt(s.players, 'B').pile.reverse();
  fixtureAt(s.players, 'A').pile.reverse();
  assert.deepEqual(observe(pack, s, 'A'), active);
  assert.throws(() => active.hand.pop());
  const discard = fixtureAt(active.players, 'B').discard;
  assert.throws(() => discard.push('N02'));
  assert.throws(() => legal(pack, s).splice(0, 1));
  assert.ok(Object.isFrozen(active.legal[0]));
});

void test('reject malformed, stale, wrong-seat, injected and duplicate commands without mutation', () => {
  const s = create(pack, setup(41));
  const before = structuredClone(s);
  const valid = command(s, 'deploy');
  for (const bad of [
    null,
    [],
    {},
    { ...valid, seat: 'B' },
    { ...valid, revision: -1 },
    { ...valid, revision: '0' },
    { ...valid, action: 'not-legal' },
    { ...valid, damage: 99 },
    { ...valid, action: { id: valid.action } },
  ]) {
    assert.throws(() => apply(pack, s, bad as Decision));
    assert.deepEqual(s, before);
  }
  const next = apply(pack, s, valid).state;
  assert.deepEqual(s, before);
  assert.throws(() => apply(pack, next, valid), /Stale/);
  assert.throws(() => apply(pack, next, { ...valid, seat: 'B', revision: 1 }), /Illegal/);
});

void test('deployment uses one copy and its cost, skips occupied tiles and exhausts on arrival', () => {
  let s = fixture(['A', 'R01', 2, { ready: false }]);
  fixtureAt(s.players, 'A').hand = ['R01', 'R01'];
  assert.deepEqual(cells(s, 'deploy'), [0, 1, 3, 4, 5, 6]);
  s = act(s, 'deploy', { cell: 0 });
  assert.equal(fixtureAt(s.players, 'A').cp, 2);
  assert.deepEqual(fixtureAt(s.players, 'A').hand, ['R01']);
  assert.equal(fixtureAt(s.pieces, 1).hp, 4);
  assert.equal(fixtureAt(s.pieces, 1).ready, false);
  assert.notEqual(fixtureAt(s.pieces, 1).id, fixtureAt(s.pieces, 0).id);
  assert.deepEqual(
    legal(pack, act(s, 'pass')).map((a) => a.kind),
    ['pass'],
  );
  s = round(s);
  assert.equal(s.first, 'B');
  assert.ok(s.pieces.every((p) => p.ready));
  assert.equal(fixtureAt(s.players, 'A').cp, 7);
  assert.equal(fixtureAt(s.players, 'A').hand.length, 1);
});

void test('activations permit one move and guard, finish early, reset passes and prevent repeat use', () => {
  let s = fixture(['A', 'R01', 21], ['B', 'S01', 23], ['A', 'R02', 24]);
  s = act(s, 'activate', { cell: 21 });
  assert.equal(s.activation?.ap, 2);
  assert.equal(options(s, 'pass').length, 0);
  assert.ok(!cells(s, 'move').some((c) => [21, 23, 24].includes(c!)));
  assert.equal(fixtureAt(options(s, 'attack'), 0).damage, 2);
  assert.ok(Object.isFrozen(fixtureAt(options(s, 'move'), 0).path));
  s = act(s, 'move', { cell: 22 });
  assert.equal(s.activation?.moved, 1);
  assert.equal(options(s, 'move').length, 0);
  s = act(s, 'guard');
  assert.equal(s.activation, undefined);
  assert.ok(fixtureAt(s.pieces, 0).guard);
  assert.equal(s.active, 'B');
  s = act(s, 'pass');
  assert.equal(s.passes, 1);
  assert.deepEqual(cells(s, 'activate'), [24]);
  s = act(act(s, 'activate'), 'finish');
  assert.equal(s.passes, 0);
  s = act(s, 'pass');
  assert.equal(s.round, 1);
  assert.equal(fixtureAt(act(s, 'pass').pieces, 0).guard, undefined);
});

void test('reaction belongs to defender while activation and AP stay with attacker', () => {
  const root = fixture(['A', 'S03', 23], ['B', 'R02', 24]);
  fixtureAt(root.players, 'B').hand = ['N02', 'N02'];
  const pending = act(act(root, 'activate'), 'attack');
  assert.equal(pending.active, 'A');
  assert.equal(pending.decision, 'B');
  assert.equal(pending.activation?.ap, 1);
  assert.equal(fixtureAt(pending.pieces, 1).hp, 3);
  assert.equal(pending.pending?.damage, 3);
  assert.deepEqual(observe(pack, pending, 'A').legal, []);
  assert.deepEqual(
    observe(pack, pending, 'B').legal.map((a) => a.kind),
    ['react', 'decline'],
  );
  const reaction = command(pending, 'react');
  assert.throws(() => apply(pack, pending, { ...reaction, seat: 'A' }));
  const yes = apply(pack, pending, reaction);
  const no = act(pending, 'decline');
  assert.equal(yes.events.filter((e) => e.kind === 'damage').length, 1);
  assert.equal(fixtureAt(yes.state.pieces, 1).hp, 2);
  assert.equal(fixtureAt(yes.state.pieces, 1).slowed, true);
  assert.equal(fixtureAt(yes.state.players, 'B').cp, 4);
  assert.deepEqual(fixtureAt(yes.state.players, 'B').discard, ['N02']);
  assert.deepEqual(fixtureAt(yes.state.players, 'B').hand, ['N02']);
  assert.ok(fixtureAt(yes.state.players, 'B').reacted);
  const slowed = act(act(yes.state, 'finish'), 'activate');
  assert.equal(slowed.activation?.slowed, true);
  assert.ok(!cells(slowed, 'move').includes(27)); // MOV 3 falls to 2.
  const refreshed = act(round(act(slowed, 'finish')), 'activate');
  assert.ok(cells(refreshed, 'move').includes(27));
  assert.equal(no.pieces.length, 1);
  assert.deepEqual(fixtureAt(no.players, 'B').discard, ['R02']);
  assert.equal(fixtureAt(no.players, 'B').cp, 5);
  assert.equal(fixtureAt(no.players, 'B').reacted, false);
  for (const s of [yes.state, no]) {
    assert.equal(s.pending, undefined);
    assert.equal(s.decision, 'A');
    assert.equal(options(s, 'attack').length, 0);
    assert.throws(() => apply(pack, s, reaction));
  }
  assert.equal(fixtureAt(pending.pieces, 1).hp, 3);
  assert.deepEqual(apply(pack, structuredClone(pending), reaction), yes);
});

void test('an attack using the last AP completes only after the response and shield consumes the shared opportunity', () => {
  let s = fixture(['A', 'S03', 22], ['B', 'R01', 24], ['B', 'R05', 25], ['A', 'S01', 31]);
  fixtureAt(s.players, 'B').hand = ['N02'];
  s = act(s, 'activate', { cell: 22 });
  s = act(s, 'move', { cell: 23 });
  s = act(s, 'attack');
  assert.equal(s.activation?.ap, 0);
  assert.equal(s.active, 'A');
  assert.deepEqual(
    options(s, 'react').map((a) => a.damage),
    [1, 2],
  );
  s = act(s, 'react', { piece: 'u25' });
  assert.equal(s.activation, undefined);
  assert.equal(s.active, 'B');
  assert.equal(fixtureAt(s.pieces, 1).hp, 2);
  assert.equal(fixtureAt(s.pieces, 1).guard, undefined);
  assert.equal(fixtureAt(s.players, 'B').cp, 5);
  s = act(s, 'pass');
  s = act(act(s, 'activate'), 'attack', { cell: 24 });
  assert.equal(s.pending, undefined);
  assert.ok(!s.pieces.some((p) => p.cell === 24));
  assert.equal(fixtureAt(round(act(s, 'finish')).players, 'B').reacted, false);
});

void test('armor, terrain and Guard combine down to one damage, even with Cover Protocol', () => {
  let s = fixture(
    ['A', 'S03', 7],
    ['B', 'R05', 9, { guard: true }],
    ['B', 'R05', 10],
    ['A', 'S01', 8],
  );
  fixtureAt(s.players, 'B').hand = ['N02'];
  s = act(s, 'activate', { cell: 7 });
  assert.equal(fixtureAt(options(s, 'attack'), 0).damage, 1); // The intervening unit does not block LOS.
  s = act(s, 'attack');
  assert.deepEqual(
    options(s, 'react').map((a) => a.card),
    ['N02'],
  );
  s = act(s, 'react');
  assert.equal(fixtureAt(s.pieces, 1).hp, 4);
  assert.equal(fixtureAt(s.pieces, 1).guard, undefined);
  s = act(act(s, 'finish'), 'activate', { cell: 9 });
  assert.equal(s.activation?.slowed, true);
  assert.equal(fixtureAt(s.pieces, 1).slowed, undefined);
  assert.ok(cells(s, 'move').length);
  for (const cell of cells(s, 'move')) assert.equal(distance(pack.map, 9, cell!), 1);
  assert.equal(act(s, 'finish').activation, undefined);
});

void test('disruption lasts through round changes until one activation and has a one-round cooldown', () => {
  let s = fixture(['A', 'S04', 23], ['B', 'S03', 24]);
  const strike = (s: State) => act(act(act(s, 'activate'), 'attack'), 'finish');
  s = strike(s);
  assert.equal(fixtureAt(s.pieces, 1).disrupted, true);
  s = round(s);
  assert.equal(fixtureAt(s.pieces, 1).disrupted, true);
  s = act(s, 'activate');
  assert.equal(s.activation?.ap, 1);
  assert.equal(fixtureAt(s.pieces, 1).disrupted, undefined);
  s = act(s, 'guard');
  assert.equal(s.activation, undefined);
  s = strike(s);
  assert.equal(fixtureAt(s.pieces, 1).disrupted, undefined);
  assert.equal(fixtureAt(s.pieces, 1).lastDisrupt, 1);
  s = strike(round(s));
  assert.equal(fixtureAt(s.pieces, 1).lastDisrupt, 3);
  assert.equal(fixtureAt(s.pieces, 1).disrupted, true);
});

void test('mark adds one to the next friendly primary shot only and expires unused at round end', () => {
  let s = fixture(['A', 'R02', 21], ['B', 'S03', 24], ['A', 'S01', 23]);
  s = act(s, 'activate', { cell: 21 });
  assert.deepEqual(cells(s, 'ability'), [24]);
  assert.equal(options({ ...s, blocked: [22] }, 'ability').length, 0);
  s = act(act(s, 'ability'), 'finish');
  assert.equal(fixtureAt(s.pieces, 1).marked, 'A');
  assert.equal(fixtureAt(round(s).pieces, 1).marked, undefined);
  s = act(act(s, 'pass'), 'activate');
  assert.equal(fixtureAt(options(s, 'attack'), 0).damage, 2);
  s = act(s, 'attack');
  assert.equal(fixtureAt(s.pieces, 1).hp, 4);
  assert.equal(fixtureAt(s.pieces, 1).marked, undefined);
});

void test('rush requires a one-step move, brace extends range only for this activation', () => {
  for (const [start, damage] of [
    [7, 3],
    [0, 2],
  ] as const) {
    let s = fixture(['A', 'R03', start], ['B', 'S01', 9]);
    s = act(act(s, 'activate'), 'move', { cell: 8 });
    assert.equal(fixtureAt(options(s, 'attack'), 0).damage, damage);
  }
  let s = act(fixture(['A', 'R06', 21], ['B', 'R05', 25]), 'activate');
  assert.equal(options(s, 'attack').length, 0);
  s = act(s, 'ability');
  assert.ok(fixtureAt(s.pieces, 0).guard && s.activation?.braced);
  assert.equal(fixtureAt(options(s, 'attack'), 0).damage, 1);
  assert.equal(options({ ...s, blocked: [22] }, 'attack').length, 0);
  s = act(s, 'attack');
  assert.equal(s.activation, undefined);
  assert.ok(fixtureAt(s.pieces, 0).guard);
});

void test('modules replace each other, Homing bypasses cover but preserves armor and obstruction', () => {
  let s = fixture(['A', 'R03', 7], ['B', 'R05', 9]);
  fixtureAt(s.players, 'A').hand = ['R07', 'R08'];
  s = act(s, 'tactic', { card: 'R07' });
  assert.equal(fixtureAt(s.pieces, 0).module, 'spread');
  assert.equal(fixtureAt(round(s).pieces, 0).module, undefined);
  s = act(act(s, 'pass'), 'tactic');
  assert.equal(fixtureAt(s.pieces, 0).module, 'homing');
  s = act(act(s, 'pass'), 'activate');
  assert.equal(fixtureAt(options(s, 'attack'), 0).damage, 2);
  assert.equal(options({ ...s, blocked: [8] }, 'attack').length, 0);
  s = act(s, 'attack');
  assert.equal(fixtureAt(s.pieces, 1).hp, 3);
  assert.equal(fixtureAt(s.pieces, 0).module, undefined);
});

void test('Spread requires a visible adjacent secondary if possible and cannot chain or consume its Guard', () => {
  let s = fixture(
    ['A', 'R06', 23, { module: 'spread' }],
    ['B', 'S01', 24, { hp: 1 }],
    ['B', 'S03', 25, { guard: true }],
    ['B', 'S01', 17],
    ['B', 'S01', 31],
  );
  s = act(s, 'activate');
  const shots = (s: State) => options(s, 'attack').filter((a) => a.cell === 24);
  assert.deepEqual(
    shots(s).map((a) => a.secondary),
    ['u25', 'u17', 'u31'],
  );
  assert.deepEqual(
    shots({ ...s, blocked: [16] }).map((a) => a.secondary),
    ['u25', 'u31'],
  );
  assert.equal(fixtureAt(shots({ ...s, pieces: s.pieces.slice(0, 2) }), 0).secondary, undefined);
  s = act(s, 'attack', { cell: 24, secondary: 'u25' });
  assert.deepEqual(
    s.pieces.map((p) => p.hp),
    [3, 5, 3, 3],
  );
  assert.ok(fixtureAt(s.pieces, 1).guard);
  assert.equal(fixtureAt(s.pieces, 0).module, undefined);
  assert.deepEqual(fixtureAt(s.players, 'B').discard, ['S01']);
});

void test('ally Guard and repair use adjacency, avoid overheal and never replenish spent charges', () => {
  let s = fixture(
    ['A', 'R01', 23],
    ['A', 'R04', 24],
    ['A', 'S05', 25, { hp: 4, charges: 0 }],
    ['A', 'S01', 31, { hp: 1 }],
  );
  fixtureAt(s.players, 'A').hand = ['N01'];
  s = act(s, 'activate', { cell: 23 });
  assert.deepEqual(cells(s, 'ability'), [24]);
  s = act(s, 'ability');
  assert.ok(fixtureAt(s.pieces, 1).guard);
  s = act(act(s, 'finish'), 'pass');
  s = act(s, 'activate', { cell: 24 });
  assert.deepEqual(cells(s, 'ability'), [25, 31]);
  s = act(s, 'ability', { cell: 25 });
  assert.equal(fixtureAt(s.pieces, 2).hp, 5);
  assert.equal(fixtureAt(s.pieces, 2).charges, 0);
  assert.equal(options(s, 'ability').length, 0);
  s = act(act(s, 'finish'), 'pass');
  assert.deepEqual(cells(s, 'tactic'), [31]);
  s = act(s, 'tactic');
  assert.equal(fixtureAt(s.pieces, 3).hp, 3);
  assert.equal(fixtureAt(s.players, 'A').cp, 4);
  assert.deepEqual(fixtureAt(s.players, 'A').discard, ['N01']);
});

void test('both generators debit one AP and CP and retain two lifetime charges across rounds', () => {
  for (const [source, token] of [
    ['S05', 'T01'],
    ['S06', 'T02'],
  ] as const) {
    let s = fixture();
    fixtureAt(s.players, 'A').hand.push(source);
    s = act(s, 'deploy', { cell: 3 });
    assert.equal(fixtureAt(s.pieces, 0).charges, 2);
    s = act(round(s), 'pass');
    s = act(s, 'activate');
    assert.equal(options(s, 'move').length, 0);
    assert.equal(options(s, 'attack').length, 0);
    assert.equal(options({ ...s, blocked: [2, 4, 10] }, 'ability').length, 0);
    const poor = structuredClone(s);
    fixtureAt(poor.players, 'A').cp = 0;
    assert.equal(options(poor, 'ability').length, 0);
    const cp = fixtureAt(s.players, 'A').cp;
    s = act(s, 'ability', { cell: 10 });
    assert.equal(s.activation?.ap, 1);
    assert.equal(fixtureAt(s.players, 'A').cp, cp - 1);
    assert.equal(fixtureAt(s.pieces, 0).charges, 1);
    assert.equal(fixtureAt(s.pieces, 1).card, token);
    assert.equal(fixtureAt(s.pieces, 1).ready, false);
    assert.equal(options(s, 'ability').length, 0);
    s = round(act(s, 'finish'));
    s = act(act(s, 'activate', { cell: 3 }), 'ability', { cell: 4 });
    assert.equal(fixtureAt(s.pieces, 0).charges, 0);
    s = act(round(act(s, 'finish')), 'pass');
    s.pieces.pop(); // Even below cap, the source stays depleted.
    s = act(s, 'activate', { cell: 3 });
    assert.equal(options(s, 'ability').length, 0);
  }
});

void test('Cargo needs a matching mobile ally, enforces both caps and shares token capacity with generators', () => {
  let s = fixture(['A', 'S05', 23, { charges: 2 }], ['A', 'R02', 21]);
  fixtureAt(s.players, 'A').hand = ['S07'];
  assert.equal(options(s, 'tactic').length, 0);
  s = fixture(['A', 'S05', 23, { charges: 2 }], ['A', 'S01', 24], ['A', 'T01', 17]);
  fixtureAt(s.players, 'A').hand = ['S07', 'S07'];
  const capped = { ...pack, rules: { ...pack.rules, cap: 3 } };
  assert.equal(options(s, 'tactic', capped).length, 0);
  assert.equal(options(act(s, 'activate', { cell: 23 }, capped), 'ability', capped).length, 0);
  assert.ok(!cells(s, 'tactic').includes(23));
  s = act(s, 'tactic', { cell: 25 });
  assert.equal(fixtureAt(s.players, 'A').cp, 3);
  assert.equal(fixtureAt(s.pieces, 3).card, 'T02');
  assert.equal(fixtureAt(s.pieces, 3).ready, false);
  s = act(s, 'pass');
  assert.equal(options(s, 'tactic').length, 0);
  assert.equal(options(act(s, 'activate', { cell: 23 }), 'ability').length, 0);
});

void test('token defeat reopens capacity without discarding a deck card, source defeat leaves tokens alive', () => {
  let s = fixture(
    ['A', 'R01', 23],
    ['B', 'T01', 24],
    ['B', 'T02', 31],
    ['B', 'S05', 22, { charges: 1, hp: 1 }],
  );
  const tokenKill = act(act(act(s, 'activate'), 'attack', { cell: 24 }), 'finish');
  assert.deepEqual(fixtureAt(tokenKill.players, 'B').discard, []);
  assert.equal(fixtureAt(tokenKill.pieces, 2).charges, 1);
  assert.ok(cells(act(tokenKill, 'activate', { cell: 22 }), 'ability').length);
  s = act(act(s, 'activate'), 'attack', { cell: 22 });
  assert.deepEqual(fixtureAt(s.players, 'B').discard, ['S05']);
  assert.deepEqual(
    s.pieces.map((p) => p.card),
    ['R01', 'T01', 'T02'],
  );
});

void test('Lockdown excludes deployment, walls, occupied tiles and objectives, blocks sight and movement, then expires', () => {
  let s = fixture(['A', 'S01', 8], ['A', 'S01', 23], ['B', 'S01', 10], ['A', 'S01', 22]);
  fixtureAt(s.players, 'A').hand = ['S08', 'S08'];
  const sites = cells(s, 'tactic');
  assert.ok(sites.includes(9));
  for (const forbidden of [1, 15, 21, 22, 23, 24]) assert.ok(!sites.includes(forbidden));
  s = act(s, 'tactic', { cell: 9 });
  assert.deepEqual(s.blocked, [9]);
  assert.equal(cells(act(s, 'pass'), 'tactic').includes(9), false);
  const active = act(s, 'activate');
  assert.equal(cells(active, 'move').includes(9), false);
  assert.equal(cells(active, 'attack').includes(8), false);
  s = round(s);
  assert.deepEqual(s.blocked, []);
  assert.ok(cells(act(s, 'activate'), 'attack').includes(8));
});

void test('only mobile occupation scores, including tokens, and only the relay boosts next-round income', () => {
  let s = fixture(['A', 'T02', 24], ['A', 'S06', 21], ['B', 'R01', 27]);
  fixtureAt(s.players, 'A').cp = 5;
  fixtureAt(s.players, 'B').cp = 1;
  s = round(s);
  assert.equal(fixtureAt(s.players, 'A').vp, 1);
  assert.equal(fixtureAt(s.players, 'B').vp, 1);
  assert.equal(fixtureAt(s.players, 'A').cp, 8);
  assert.equal(fixtureAt(s.players, 'B').cp, 6);
  assert.equal(s.first, 'B');
  assert.equal(s.active, 'B');
  assert.equal(round(s).first, 'A');
});

void test('simultaneous threshold scoring allows ties and higher-score wins, and terminal commands fail', () => {
  let s = fixture(
    ['A', 'R02', 24, { guard: true, module: 'spread', marked: 'B' }],
    ['B', 'S03', 27],
    ['A', 'T02', 21],
  );
  s.blocked.push(23);
  fixtureAt(s.players, 'A').vp = fixtureAt(s.players, 'B').vp = 7;
  const tied = round({ ...s, pieces: s.pieces.slice(0, 2) });
  assert.equal(tied.outcome?.winner, null);
  assert.equal(fixtureAt(tied.players, 'A').vp, 8);
  assert.equal(fixtureAt(tied.players, 'B').vp, 8);
  s = round(s);
  assert.equal(s.outcome?.winner, 'A');
  assert.equal(fixtureAt(s.players, 'A').vp, 9);
  assert.deepEqual(s.blocked, []);
  assert.ok(
    !fixtureAt(s.pieces, 0).guard &&
      !fixtureAt(s.pieces, 0).marked &&
      !fixtureAt(s.pieces, 0).module,
  );
  assert.deepEqual(legal(pack, s), []);
  assert.throws(
    () => apply(pack, s, { action: '0.0', seat: s.decision, revision: s.revision }),
    /over/,
  );
});

void test('empty boards last the full round limit, hands stop drawing at cap and empty piles do not refill', () => {
  let s = create(pack, setup(41));
  fixtureAt(s.players, 'B').pile = [];
  fixtureAt(s.players, 'B').discard = ['N01'];
  for (let i = 1; i <= 8; i++) {
    assert.equal(s.outcome, undefined);
    s = round(s);
    assert.equal(fixtureAt(s.players, 'A').hand.length, Math.min(7, 4 + 2 * i));
    assert.equal(fixtureAt(s.players, 'B').hand.length, 4);
  }
  assert.equal(s.revision, 16);
  assert.equal(s.round, 8);
  assert.equal(s.outcome?.winner, null);
  assert.equal(fixtureAt(s.players, 'A').pile.length, 13);
  assert.deepEqual(fixtureAt(s.players, 'B').discard, ['N01']);
});

function verifyPosition(s: State) {
  assert.equal(new Set(s.pieces.map((p) => p.cell)).size, s.pieces.length);
  assert.equal(new Set(s.pieces.map((p) => p.id)).size, s.pieces.length);
  for (const p of s.pieces) {
    assert.ok(
      inBounds(pack.map, p.cell) &&
        pack.map.tiles[p.cell] !== 'wall' &&
        !s.blocked.includes(p.cell),
    );
    assert.ok(p.hp > 0 && p.hp <= fixtureAt(pack.cards, p.card).hp);
    if (p.charges !== undefined) assert.ok(p.charges >= 0 && p.charges <= 2);
  }
  assert.equal(s.pending !== undefined, s.decision !== s.active);
  if (s.pending) assert.equal(s.pending.attacker, s.activation?.piece);
  if (s.activation) assert.ok(s.activation.ap >= (s.pending ? 0 : 1) && s.activation.ap <= 2);
  for (const player of Object.values(s.players)) {
    const units = s.pieces.filter((p) => p.owner === player.id);
    assert.ok(units.length <= pack.rules.cap);
    const live = units.filter((p) => fixtureAt(pack.cards, p.card).type !== 'token');
    assert.ok(units.length - live.length <= pack.rules.tokenCap);
    assert.ok(player.cp >= 0 && player.cp <= pack.rules.income + pack.rules.bank + 1);
    assert.ok(player.hand.length <= pack.rules.handCap);
    const cards = [...player.hand, ...player.pile, ...player.discard, ...live.map((p) => p.card)];
    assert.deepEqual(cards.sort(), [...fixtureAt(pack.decks, player.deck)].sort());
  }
}

void test('every advertised option works from each visited position across four complete duels', () => {
  const decks = ['response', 'security'];
  for (const left of decks)
    for (const right of decks) {
      let seed = 1 + decks.indexOf(left) * 2 + decks.indexOf(right);
      let s = create(pack, setup(seed, [left, right]));
      while (!s.outcome) {
        assert.ok(s.revision < 512, 'bounded decision count');
        const choices = legal(pack, s);
        const escape = s.pending ? 'decline' : s.activation ? 'finish' : 'pass';
        assert.ok(choices.some((a) => a.kind === escape));
        assert.equal(new Set(choices.map((a) => a.id)).size, choices.length);
        const before = JSON.stringify(s);
        // Fork every available decision, then continue along one deterministic
        // path. Prefer spending AP and engaging enemies to exercise more rounds.
        const candidates = choices.map(({ id, kind }) => {
          const next = apply(pack, s, { revision: s.revision, seat: s.decision, action: id });
          verifyPosition(next.state);
          assert.ok(next.events.length > 0);
          assert.equal(next.state.revision, s.revision + 1);
          return { kind, next: next.state };
        });
        assert.equal(JSON.stringify(s), before);
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const actions = candidates.filter((c) => c.kind !== escape);
        const selected =
          actions.find((c) => c.kind === 'attack') ??
          (actions.length ? fixtureAt(actions, seed % actions.length) : fixtureAt(candidates, 0));
        s = selected.next;
      }
      assert.deepEqual(legal(pack, s), []);
    }
});
