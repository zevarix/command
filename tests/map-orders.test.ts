import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { create, legal } from '../src/engine';
import { mapOrder } from '../src/map-orders';
import { pack, setup } from '../src/pack';

function orders(card: string) {
  const s = create(pack, setup(41));
  s.pieces = [
    {
      id: 'unit',
      owner: 'A',
      card,
      cell: 3,
      hp: fixtureAt(pack.cards, card).hp,
      ready: false,
      charges: 2,
    },
    { id: 'friend', owner: 'A', card: 'R01', cell: 4, hp: 3, ready: true },
    { id: 'enemy', owner: 'B', card: 'S01', cell: 17, hp: 3, ready: true },
  ];
  s.activation = { piece: 'unit', ap: 2 };
  return legal(pack, s).map((a) => mapOrder(a, s.pieces));
}

void test('tile tips distinguish an attack from marking the same enemy and show movement cost', () => {
  const options = orders('R02');
  assert.ok(options.includes('Move to D2 · 1 AP'));
  assert.ok(options.some((s) => s.includes('Attack · 1 DMG before defense · 1 AP')));
  assert.ok(options.some((s) => /Mark · 1 AP.*next attack.*\+1 ATK/i.test(s)));
});

void test('support, creation and card hints show actual costs and capped healing', () => {
  assert.ok(orders('R01').some((s) => /Protect · 1 AP.*−1 damage/.test(s)));
  assert.ok(orders('R04').includes('Repair · 1 AP · +1 HP'));
  assert.ok(orders('S05').includes('Create Sentry Token · 1 CP · 1 AP · 1 charge'));
  const s = create(pack, setup(41));
  fixtureAt(s.players, 'A').hand = ['R02', 'N01', 'R08'];
  s.pieces = [{ id: 'friend', owner: 'A', card: 'R01', cell: 4, hp: 3, ready: true }];
  const labels = legal(pack, s).map((a) => mapOrder(a, s.pieces));
  assert.ok(labels.includes('Deploy Recon Specialist · 2 CP · Ready next round'));
  assert.ok(labels.includes('Field Repair · 1 CP · +1 HP'));
  assert.ok(labels.some((s) => /Homing Module · 2 CP.*range/.test(s)));
});

void test('a facing target shows the included angle modifier once, even at minimum damage', () => {
  const s = create(pack, setup(41));
  s.pieces = [
    { id: 'a', owner: 'A', card: 'R02', cell: 3, hp: 3, ready: false, facing: 'N' },
    { id: 'b', owner: 'B', card: 'S01', cell: 17, hp: 3, ready: true, facing: 'S' },
  ];
  s.activation = { piece: 'a', ap: 1 };
  const attack = {
    id: '0.1',
    kind: 'attack' as const,
    label: 'Attack',
    target: 'b',
    piece: 'a',
    cell: 17,
    damage: 1,
  };
  assert.match(mapOrder(attack, s.pieces), /1 DMG.*front −1 included/);
  fixtureAt(s.pieces, 1).facing = 'E';
  assert.match(mapOrder({ ...attack, damage: 2 }, s.pieces), /2 DMG.*side \+1 included/);
  fixtureAt(s.pieces, 1).facing = 'N';
  assert.match(mapOrder({ ...attack, damage: 3 }, s.pieces), /3 DMG.*rear \+2 included/);
});
