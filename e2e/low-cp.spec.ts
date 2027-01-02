import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Match } from '../src/replay';
import { pack, setup } from '../src/pack';
import type { Kind } from '../src/types';

// Reach the awkward round-four position through ordinary rules. No private save
// or modified state is needed. Both cards are too costly but C3 can still act.
function roundFour() {
  const match = new Match(pack, setup(275));
  function order(kind: Kind, coordinate?: string, card?: string) {
    const cell = coordinate
      ? coordinate.charCodeAt(0) - 65 + (Number(coordinate.slice(1)) - 1) * 7
      : undefined;
    const v = match.view();
    const a = v.legal.find(
      (a) =>
        a.kind === kind && (cell === undefined || a.cell === cell) && (!card || a.card === card),
    );
    if (!a)
      throw Error(
        [
          v.revision,
          v.self,
          kind,
          coordinate,
          card,
          v.hand,
          v.legal.map((a) => a.kind + '@' + a.cell),
        ].join(' '),
      );
    match.play({ seat: v.self, revision: v.revision, action: a.id });
  }
  const pass = () => order('pass');
  const round = () => {
    pass();
    pass();
  };
  const use = (from: string) => order('activate', from);
  const move = (from: string, to: string) => {
    use(from);
    order('move', to);
    order('finish');
  };
  const deploy = (card: string, to: string) => order('deploy', to, card);
  deploy('R01', 'D1');
  deploy('S03', 'D7');
  deploy('R02', 'E1');
  round();
  move('D7', 'D6');
  move('D1', 'D3');
  deploy('S01', 'A7');
  move('E1', 'E3');
  order('tactic', 'D5', 'S07');
  deploy('R03', 'C1');
  round();
  order('tactic', 'D3', 'R07');
  move('D5', 'D4');
  order('tactic', 'E3', 'R07');
  use('D6');
  order('move', 'D5');
  order('attack', 'D3');
  order('react');
  use('D3');
  order('attack', 'D5');
  order('react');
  order('finish');
  order('tactic', 'D5', 'N01');
  move('C1', 'C3');
  move('A7', 'A5');
  pass();
  deploy('S05', 'C7');
  round();
  use('D5');
  order('attack', 'D3');
  order('finish');
  deploy('R06', 'E1');
  move('A5', 'A4');
  deploy('R05', 'D1');
  order('tactic', 'D3', 'S08');
  use('E3');
  order('ability', 'D5');
  order('move', 'E5');
  deploy('S04', 'G7');
  const v = match.view();
  expect([
    v.round,
    v.self,
    v.players['A']?.cp,
    v.players['B']?.cp,
    v.players['A']?.vp,
    v.players['B']?.vp,
  ]).toEqual([4, 'A', 1, 4, 0, 1]);
  expect(v.hand).toEqual(['R04', 'R04']);
  expect(v.legal.map((a) => a.kind)).toEqual(['activate', 'pass']);
  expect(v.legal[0]?.cell).toBe(16);
  return match;
}
test('one CP and two unaffordable cards still gives C3 immediate orders', async ({
  page,
  context,
}) => {
  const game = roundFour();
  await context.setOffline(true);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
  await page.click('[data-do=menu]');
  await page.locator('#open').setInputFiles({
    name: 'turn-four.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(game.exportPrivate())),
  });
  await expect(page.locator('#game')).toHaveAttribute('data-revision', String(game.length));
  await expect(page.locator('.tile.active')).toHaveAttribute('data-cell', '16');
  await expect(page.locator('#ticker')).toContainText('2 AP');
  await expect(page.locator('#ticker')).toContainText('C3');
  await expect(
    page.locator('[data-kind=activate],[data-kind=pass].primary,[data-do=next-unit]'),
  ).toHaveCount(0);
  await expect(page.locator('[data-cell="23"]')).toHaveAttribute('data-legal', 'move');
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  mkdirSync('artifacts/controls', { recursive: true });
  await page.screenshot({ path: 'artifacts/controls/turn-four.jpg', quality: 93 });
  const d1 = page.locator('[data-cell="3"]');
  await d1.focus();
  await d1.press('Enter');
  await d1.press('Enter');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.locator('.tile.active')).toHaveAttribute('data-cell', '3');
  await expect(page.locator('#ticker')).toContainText('Ready next round');
  await expect(page.locator('[data-legal=move]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.locator('dialog[open]')).toContainText('Exhausted');
  await page.keyboard.press('Escape');
  await expect(page.locator('.tile.active')).toHaveAttribute('data-cell', '3');
  await page.click('[data-do=next-unit]');
  await expect(page.locator('.tile.active')).toHaveAttribute('data-cell', '16');
  const c4 = page.locator('[data-cell="23"]');
  await c4.focus();
  await c4.press('Enter');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', String(game.length + 2));
  await expect(page.locator('#power strong')).toHaveText('1');
  await expect(page.locator('#ticker')).toContainText('1 AP');
  await expect(page.locator('[data-cell="24"]')).toHaveAttribute('data-legal', 'attack');
  await page.locator('[data-cell="24"]').press('Enter');
  await expect(page.locator('[data-kind=attack]')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.locator('[data-do=inspect]').click();
  await expect(page.locator('dialog[open]')).toContainText('Scout Drone');
  await page.locator('[data-do=close]').click();
  await expect(page.locator('[data-kind=attack]')).toBeVisible();
  await page.reload();
  await expect(page.locator('.tile.active')).toHaveAttribute('data-cell', '24');
  await expect(page.locator('#power strong')).toHaveText('1');
  await expect(page.locator('[data-cell="23"]')).toHaveAttribute('data-owner', 'A');
  await expect(page.locator('[data-kind=attack]')).toBeVisible();
  await expect(page.locator('#game')).toHaveAttribute('data-revision', String(game.length + 2));
});
