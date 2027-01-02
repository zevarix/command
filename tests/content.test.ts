import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pack, manual } from '../src/pack';
void test('two complete decks, bounded effects and distinct preview-only entries', () => {
  assert.equal(manual.length, 90);
  assert.equal(new Set(manual.map((c) => c.id)).size, 90);
  const allowed =
    'protect mark rush repair link brace none hover slow disrupt generate heal cover spread homing cargo lockdown'.split(
      ' ',
    );
  assert.equal(Object.keys(pack.cards).length, 20);
  for (const c of manual) {
    assert.match(c.id, /^[A-Z]\d\d$/);
    assert.ok(c.flavor && c.name && c.text);
    assert.equal(c.art, './art/' + c.id + '.jpg');
    assert.equal(
      readFileSync('public/' + c.art)
        .subarray(0, 2)
        .toString('hex'),
      'ffd8',
    );
    if (!c.effect) {
      assert.ok(!pack.cards[c.id]);
      continue;
    }
    assert.equal(c.id, fixtureAt(pack.cards, c.id).id);
    assert.ok(allowed.includes(c.effect));
    for (const n of [c.cost, c.atk, c.mov, c.hp, c.arm, c.rng])
      assert.ok(Number.isInteger(n) && n >= 0);
    assert.equal(c.cost === 0, c.type === 'token');
    if (c.creates) assert.equal(fixtureAt(pack.cards, c.creates).type, 'token');
  }
  for (const [faction, deck] of Object.entries(pack.decks)) {
    assert.equal(deck.length, 20);
    for (const id of deck) {
      assert.ok(['neutral', faction].includes(fixtureAt(pack.cards, id).faction));
      assert.notEqual(fixtureAt(pack.cards, id).type, 'token');
      assert.equal(deck.filter((x) => x === id).length, 2);
    }
  }
});
