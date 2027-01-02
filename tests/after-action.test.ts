import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterAction } from '../src/after-action';
import { choose } from '../src/bot';
import { directionalPack } from '../src/facing';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match, type Transcript } from '../src/replay';
import { second } from '../src/second-pack';
import { skirmishPack, victoryOptions } from '../src/victory';
import recording from './fixtures/relay-07.json' with { type: 'json' };

// Deliberately make access to private replay fields fail, even if the
// result would otherwise happen to omit them from the report.
function spectator(game: Match): Match {
  return new Proxy(game, {
    get(target, field) {
      if (field === 'result' || field === 'length' || field === 'branch') return target[field];
      if (field === 'contentPack') return () => target.contentPack();
      if (field === 'events')
        return (end: number, start: number) =>
          target.events(end, start).map(({ kind, cell }) => ({ kind, cell, text: 'REDACTED' }));
      if (field === 'at')
        return (n: number, seat: string) => {
          assert.equal(seat, 'spectator');
          return new Proxy(target.at(n, seat), {
            get(v, key): unknown {
              assert.ok(key !== 'legal' && key !== 'hand');
              return Reflect.get(v, key);
            },
          });
        };
      throw Error('Private access ' + String(field));
    },
  });
}

function check(game: Match, seat: 'A' | 'B') {
  const original = game.exportPrivate();
  const report = afterAction(game, seat);
  assert.deepEqual(afterAction(spectator(game), seat), report);
  for (const tip of report.alternatives) {
    const branch = game.fork(tip.revision);
    const play = (kind: string, cell: number, secondary?: number) => {
      const v = branch.view();
      assert.equal(v.self, seat);
      const choice = v.legal.find(
        (a) =>
          a.kind === kind &&
          a.cell === cell &&
          v.pieces.find((p) => p.id === a.secondary)?.cell === secondary,
      );
      assert.ok(choice, kind + ' at ' + cell);
      branch.play({ seat, revision: v.revision, action: choice.id });
      return choice;
    };
    play('activate', tip.from);
    if (tip.move !== undefined) play('move', tip.move);
    if (tip.brace) play('ability', tip.from);
    if (tip.kind === 'attack')
      assert.equal(play('attack', tip.cell, tip.splash).damage, tip.damage);
    if (tip.kind === 'support') play('ability', tip.cell);
    assert.ok(branch.length > tip.revision);
  }
  for (const note of report.spending) {
    const v = game.at(note.revision);
    assert.equal(v.self, seat);
    assert.equal(v.round, note.round);
    assert.equal(fixtureAt(game.events(note.revision + 1, note.revision), 0).kind, 'pass');
    assert.equal(note.cp, note.kept + note.excess);
  }
  assert.deepEqual(game.exportPrivate(), original);
  return report;
}

void test('Preview recordings show genuine attacks, banked CP, and a separate final budget', () => {
  const game = Match.load(pack, recording as Transcript);
  const a = check(game, 'A');
  assert.ok(a.alternatives.some((x) => x.kind === 'attack' && x.move !== undefined));
  assert.ok(a.spending.some((x) => x.cp === 8 && x.kept === 2 && x.excess === 6 && !x.final));
  assert.ok(a.spending.some((x) => x.cp === 8 && x.kept === 0 && x.final));
  assert.ok(check(game, 'B').alternatives.some((x) => x.kind === 'attack'));
});

void test('The public report finds a missed scoring route and follows the branch that takes it', () => {
  const rules = skirmishPack(pack, { ...victoryOptions(pack), rounds: 3 }, 'full');
  const game = new Match(rules, setup(3));
  const passToEnd = (m: Match) => {
    while (!m.result) {
      const v = m.view(),
        action = v.legal.find((o) => o.kind === 'pass' || o.kind === 'finish')!;
      m.play({ revision: v.revision, seat: v.self, action: action.id });
    }
  };
  const unit = game
    .view()
    .legal.find((a) => a.kind === 'deploy' && a.card === 'R02' && a.cell === 3)!;
  game.play({ revision: 0, seat: 'A', action: unit.id });
  assert.deepEqual(afterAction(game, 'A'), { spending: [], alternatives: [] });
  passToEnd(game);
  const tip = check(game, 'A').alternatives.find((t) => t.kind === 'site')!;
  assert.equal(tip.revision, 3);
  assert.equal(tip.cell, 24);
  const alt = game.fork(tip.revision);
  const start = alt.view().legal.find((a) => a.kind === 'activate')!;
  alt.playUnit(
    start,
    alt.previewUnit(start).legal.find((a) => a.kind === 'move' && a.cell === 24)!,
  );
  passToEnd(alt);
  assert.equal(alt.result?.winner, 'A');
  assert.equal(game.result?.winner, null);
  assert.ok(!check(alt, 'A').alternatives.some((t) => t.kind === 'site' && t.revision === 3));
});

void test('Both seats can take the actual lines in completed directional and trial games on both boards', () => {
  for (const base of [pack, loadManifest(second)]) {
    const options = victoryOptions(base);
    for (const rules of [
      directionalPack(base),
      skirmishPack(base, options, 'full', true),
      skirmishPack(base, { ...options, mode: 'elimination', rounds: 6 }, 'full', true),
    ]) {
      const game = new Match(rules, setup(5, Object.keys(rules.decks), 'B'));
      while (!game.result) {
        const v = game.view();
        game.play({ seat: v.self, revision: v.revision, action: choose(rules, v).id });
      }
      check(game, 'A');
      check(game, 'B');
    }
  }
});
