import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choose } from '../src/bot';
import { apply, create, legal, observe } from '../src/engine';
import { directionalPack } from '../src/facing';
import { scoreProjection, shotForecast, threatLayers, threatMap } from '../src/intel';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { second } from '../src/second-pack';
import type { Action, Pack, Piece, State } from '../src/types';
import { skirmishPack, victoryOptions } from '../src/victory';

const wind = loadManifest(second);
const full = (base: Pack, elimination = false) =>
  skirmishPack(
    base,
    {
      ...victoryOptions(base),
      ...(elimination ? { mode: 'elimination' as const, rounds: 20 } : {}),
    },
    'full',
    true,
  );
const piece = (owner: string, card: string, cell: number, extra: Partial<Piece> = {}): Piece => ({
  owner,
  card,
  id: owner + cell,
  cell,
  hp: fixtureAt(pack.cards, card).hp,
  ready: true,
  ...extra,
});
function game(content: Pack, ...pieces: Piece[]) {
  const state = create(content, setup(1, Object.keys(content.decks), 'A'));
  state.pieces = pieces;
  return state;
}
function send(content: Pack, state: State, order: Action) {
  return apply(content, state, { seat: state.decision, revision: state.revision, action: order.id })
    .state;
}
function order(content: Pack, s: State, kind: Action['kind'], cell?: number) {
  const action = legal(content, s).find(
    (a) => a.kind === kind && (cell === undefined || a.cell === cell),
  );
  assert.ok(action, 'missing ' + kind + ' at ' + cell);
  return action;
}

void test('Exposure distinguishes a shot, a route, Brace and a disrupted unit', () => {
  const s = game(pack, piece('B', 'R06', 3));
  const exposure = () => threatMap(pack, observe(pack, s, 'A'), 'B');
  assert.equal(exposure().get(24)?.[0]?.via, 'direct');
  assert.equal(exposure().get(31)?.[0]?.via, 'brace');
  assert.equal(exposure().get(38)?.[0]?.via, 'move');
  assert.equal(exposure().get(38)?.[0]?.from, 17);
  fixtureAt(s.pieces, 0).slowed = true;
  assert.ok(!exposure().has(38));
  fixtureAt(s.pieces, 0).disrupted = true;
  assert.ok(!exposure().has(31));
  assert.equal(exposure().get(24)?.[0]?.via, 'direct');
  fixtureAt(s.pieces, 0).module = 'homing';
  const layers = threatLayers(pack, observe(pack, s, 'A'), 'B');
  assert.ok(layers.now.has(31));
  assert.ok(!layers.next.has(31));
  assert.ok(!layers.now.has(3));
  assert.ok(!layers.now.has(15));
});

void test('Movement obstacles, corner sight lines and temporary terrain match board geometry', () => {
  const s = game(pack, piece('B', 'S01', 17, { disrupted: true }), piece('A', 'R05', 24));
  const layers = () => threatLayers(pack, observe(pack, s, 'A'), 'B');
  assert.ok(layers().now.has(31), 'a piece at 24 does not block sight');
  s.blocked = [24];
  assert.ok(!layers().now.has(31));
  assert.equal(layers().marks.get(31), 'next');
  s.blocked = [];
  s.pieces = [piece('B', 'S01', 16, { disrupted: true })];
  assert.ok(!layers().now.has(22), 'blocked corner at 15');
  s.pieces = [piece('B', 'S01', 3), piece('A', 'R05', 10)];
  assert.ok(!layers().now.has(31), 'cannot move through another piece');
  s.pieces.pop();
  assert.equal(layers().now.get(31)?.[0]?.from, 17);
});

void test('A spent Full Command side and a newly deployed piece project only after refresh', () => {
  const rules = full(pack);
  const s = game(rules, piece('A', 'R02', 3), piece('B', 'S01', 45, { ready: false }));
  const view = () => observe(rules, s, s.decision);
  assert.equal(threatLayers(rules, view(), 'B').marks.get(38), 'next');
  s.passes = 1;
  s.active = s.decision = 'B';
  assert.equal(threatLayers(rules, view(), 'A').marks.get(10), 'next');
  assert.equal(threatMap(rules, view(), 'A').get(10)?.length, 1);
  assert.equal(threatMap(pack, view(), 'A', 'current').get(10)?.length, 1);
  s.round = rules.rules.rounds;
  assert.equal(threatLayers(rules, view(), 'A').marks.size, 0);
});

void test('The attack forecast prices a manual Guard only once with cover, mark, armor and facing', () => {
  const rules = directionalPack(pack);
  const s = game(
    rules,
    piece('A', 'S03', 8, { ready: false }),
    piece('B', 'R05', 9, { marked: 'A', facing: 'E', guard: true }),
  );
  s.activation = { piece: 'A8', ap: 1 };
  const project = () => shotForecast(rules, observe(rules, s, 'A'), order(rules, s, 'attack', 9))!;
  const f = project();
  assert.equal(f.angle, 'rear');
  assert.equal(f.modifier, 2);
  assert.equal(f.armor, 1);
  assert.ok(f.guard && f.cover && f.marked);
  assert.equal(f.damage, 3);
  assert.equal(f.after, 2);
  fixtureAt(s.pieces, 1).facing = 'W';
  assert.equal(project().damage, 1);
  fixtureAt(s.pieces, 0).module = 'homing';
  assert.ok(project().ignored && !project().cover);
  delete fixtureAt(s.pieces, 0).module;
  fixtureAt(s.pieces, 0).card = 'R03';
  s.activation.moved = 1;
  assert.ok(project().ignored && !project().cover);
});

void test('Possible cover is independent of the hidden hand, including with Shield Link and Guard', () => {
  const s = game(
    pack,
    piece('A', 'R03', 3, { ready: false }),
    piece('B', 'S01', 10),
    piece('B', 'R05', 11),
  );
  s.activation = { piece: 'A3', ap: 2 };
  fixtureAt(s.players, 'B').hand = ['N02'];
  const shot = order(pack, s, 'attack', 10);
  const project = () => shotForecast(pack, observe(pack, s, 'A'), shot)!;
  const f = project();
  assert.equal(f.after, 0);
  assert.equal(f.best, 2);
  assert.deepEqual(
    f.options.map((o) => [o.name, o.damage, o.possible]),
    [
      ['Shield link', 2, false],
      ['Cover Protocol', 1, true],
    ],
  );
  fixtureAt(s.players, 'B').hand = ['S01'];
  assert.deepEqual(project(), f);
  const pending = send(pack, s, shot);
  const defended = shotForecast(pack, observe(pack, pending, 'B'))!;
  assert.deepEqual(
    defended.options.map((o) => o.name),
    ['Shield link'],
  );
  fixtureAt(s.players, 'B').discard = ['N02', 'N02'];
  assert.deepEqual(
    project().options.map((o) => o.name),
    ['Shield link'],
  );
  fixtureAt(s.players, 'B').discard = [];
  fixtureAt(s.players, 'B').reacted = true;
  assert.equal(project().options.length, 0);
  fixtureAt(s.players, 'B').reacted = false;
  fixtureAt(s.players, 'B').cp = 0;
  assert.equal(project().options.length, 1);
  fixtureAt(s.pieces, 1).guard = true;
  assert.equal(project().options.length, 0);
});

void test('Automatic Guard and splash use legal damage even before activation is committed', () => {
  const rules = full(pack, true);
  const s = game(
    rules,
    piece('A', 'R03', 3, { module: 'spread' }),
    piece('B', 'S01', 10),
    piece('B', 'R05', 11, { hp: 1, guard: true }),
  );
  fixtureAt(s.players, 'B').hand = ['N02'];
  const before = observe(rules, s, 'A');
  const active = send(rules, s, order(rules, s, 'activate'));
  const shot = order(rules, active, 'attack', 10);
  const projected = shotForecast(rules, before, shot)!;
  assert.equal(projected.secondary?.cell, 11);
  assert.equal(projected.damage, 2);
  assert.equal(projected.after, 1);
  assert.ok(projected.auto && !projected.guard);
  assert.ok(projected.options.every((o) => o.possible));
  const pending = send(rules, active, shot);
  const responding = shotForecast(rules, observe(rules, pending, 'B'))!;
  assert.ok(responding.auto && !responding.guard);
  assert.equal(fixtureAt(responding.options, 0).damage, 1);
  const result = send(rules, pending, order(rules, pending, 'decline'));
  assert.equal(result.pieces.length, 2);
  assert.equal(result.pieces.find((p) => p.cell === 10)!.hp, projected.after);
});

void test('Empty, contested, held and threatened scoring tiles project through the cap', () => {
  const s = game(pack, piece('A', 'R02', 17), piece('B', 'S02', 31));
  const score = () => scoreProjection(pack, observe(pack, s, 'A'));
  assert.deepEqual(score().sites.find((site) => site.relay)?.reach, ['A', 'B']);
  assert.equal(score().left.gain, 0);
  fixtureAt(s.pieces, 0).cell = 24;
  fixtureAt(s.players, 'A').vp = pack.rules.goal - 1;
  assert.equal(score().left.total, pack.rules.goal);
  assert.ok(score().ending && score().left.relay && score().sites.find((site) => site.relay)?.shot);
  s.pieces.push(piece('B', 'S05', 21));
  assert.equal(score().right.gain, 0, 'structures earn no points');
  fixtureAt(s.pieces, 1).cell = 27;
  fixtureAt(s.players, 'B').vp = pack.rules.goal - 1;
  const tied = score();
  assert.equal(tied.leading, null);
  fixtureAt(s.players, 'A').vp = fixtureAt(s.players, 'B').vp = 0;
  s.round = pack.rules.rounds;
  assert.ok(score().ending && score().cap);
  const first = send(pack, s, order(pack, s, 'pass'));
  const end = send(pack, first, order(pack, first, 'pass'));
  assert.equal(end.outcome?.winner, score().leading);
  assert.equal(scoreProjection(pack, observe(pack, end, 'A')).left.total, 1);
});

void test('Elimination projects pieces, then HP, without assuming private reserves', () => {
  const rules = full(pack, true);
  const s = game(rules, piece('A', 'T01', 24), piece('B', 'S06', 21));
  const score = () => scoreProjection(rules, observe(rules, s, 'A'));
  assert.equal(score().sites.length, 1);
  assert.ok(score().left.relay);
  assert.equal(score().left.gain, 0);
  assert.equal(score().leading, 'B');
  fixtureAt(s.pieces, 1).hp = 2;
  assert.equal(score().leading, null);
  fixtureAt(s.players, 'B').discard = ['S01'];
  s.pieces.pop();
  assert.equal(score().empty, 'B');
  assert.equal(score().ending, false);
  s.round = rules.rules.rounds;
  assert.equal(score().ending, true);
  assert.equal(score().leading, 'A');
});

for (const content of [pack, wind])
  void test(content.map.id + ' forecasts match real shots, reactions and scored rounds', () => {
    let hits = 0,
      opportunities = 0,
      rounds = 0;
    for (const rules of [content, full(content), full(content, true), directionalPack(content)]) {
      const s = setup(5, Object.keys(content.decks), 'A');
      let state = create(rules, s);
      while (!state.outcome) {
        const v = observe(rules, state, state.decision);
        const selected = choose(rules, v);
        const next = send(rules, state, selected);
        if (v.activation && !v.pending) {
          const covered = threatMap(rules, v, v.decision);
          for (const shot of v.legal.filter((a) => a.kind === 'attack')) {
            assert.ok(
              covered.get(shot.cell!)?.some((t) => t.piece.id === shot.piece && t.via === 'direct'),
            );
            const f = shotForecast(rules, v, shot)!;
            assert.equal(
              Math.max(
                1,
                f.atk + Number(f.marked) + f.modifier - f.armor - Number(f.guard) - Number(f.cover),
              ) - Number(f.auto),
              shot.damage,
            );
            opportunities++;
          }
        }
        if (v.pending || selected.kind === 'attack') {
          const f = shotForecast(rules, v, selected)!;
          if (!next.pending) {
            const defender = next.pieces.find((p) => p.id === f.target.id);
            const damage = v.pending ? selected.damage! : f.damage;
            assert.equal(defender?.hp ?? 0, Math.max(0, f.target.hp - damage));
            hits++;
          }
        }
        if (!rules.rules.elimination && v.passes === 1 && selected.kind === 'pass' && !v.followUp) {
          const score = scoreProjection(rules, v);
          assert.equal(fixtureAt(next.players, 'A').vp, score.left.total);
          assert.equal(fixtureAt(next.players, 'B').vp, score.right.total);
          if (score.ending) assert.equal(next.outcome?.winner, score.leading);
          rounds++;
        }
        state = next;
      }
    }
    assert.ok(hits > 5 && opportunities > 5 && rounds > 2);
  });
