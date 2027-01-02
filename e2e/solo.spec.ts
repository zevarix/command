import { test, expect, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Match, type Transcript } from '../src/replay';
import { required } from '../src/required';
import { pack } from '../src/pack';

// Match.load verifies all commands, events and hashes against the engine.
function recording(value: unknown): asserts value is Transcript {
  if (
    !value ||
    typeof value !== 'object' ||
    !('format' in value) ||
    value.format !== 'command.local/1' ||
    !('steps' in value) ||
    !Array.isArray(value.steps)
  )
    throw Error('Invalid recording');
}
const file = pathToFileURL(resolve('dist/Command.html')).href;
const dir = 'artifacts/solo';
mkdirSync(dir, { recursive: true });
async function point(page: Page, n: number) {
  const b = await page.locator('[data-cell="' + n + '"]').boundingBox();
  if (!b) throw Error('Missing tile ' + n);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function tap(page: Page, n: number) {
  const { x, y } = await point(page, n);
  await page.mouse.click(x, y);
}
const screenshot = async (page: Page, name: string) => {
  await page.waitForTimeout(280);
  await page.screenshot({ path: dir + '/' + name + '.jpg', quality: 91 });
};
test('offline production file · tactical human controls against built-in AI through score and replay', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Network dependency');
  });
  await context.setOffline(true);
  await page.goto(file + '?seed=275');
  await expect(page.locator('canvas.board-canvas')).toHaveCount(1);
  await screenshot(page, 'opening');
  const origin = await point(page, 0);
  await page.mouse.move(560, 360);
  await page.mouse.down();
  await page.mouse.move(690, 323, { steps: 7 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  expect(Math.abs((await point(page, 0)).x - origin.x)).toBeGreaterThan(3);
  await screenshot(page, 'orbit');
  await page.click('[data-do="cam-top"]');
  await page.waitForTimeout(500);
  expect(Math.abs((await point(page, 0)).y - (await point(page, 6)).y)).toBeLessThan(3);
  await screenshot(page, 'top');
  await page.click('[data-do="cam-reset"]');
  await page.waitForTimeout(500);
  await page.click('[data-hand="1"]');
  await tap(page, 3);
  await expect(page.locator('[data-cell="3"]')).toHaveAttribute('data-owner', 'A');
  let prior = -1,
    moves = 0,
    hits = 0,
    deploys = 1;
  const firstOrders: { revision: number; cell: number; kind: string }[] = [];
  const attacks: { revision: number; target: number }[] = [];
  for (let i = 0; i < 300; i++) {
    await page.waitForFunction(
      (n) => {
        const node = document.getElementById('game')!;
        return +node.dataset['revision']! > n && node.dataset['phase'] !== 'bot';
      },
      prior,
      { timeout: 15000 },
    );
    const s = await page.evaluate(() => {
      const game = document.getElementById('game')!.dataset;
      return {
        revision: game['revision'],
        phase: game['phase'],
        round: game['round'],
        current: Number(
          document.querySelector<HTMLElement>('.tile.active[data-owner=A]')?.dataset['cell'],
        ),
        ready: [
          ...document.querySelectorAll<HTMLElement>(
            '.tile[data-owner=A][data-ready=true], .tile[data-owner=A]:has(.ready)',
          ),
        ].map((e) => Number(e.dataset['cell'])),
        orders: [...document.querySelectorAll<HTMLElement>('#orders [data-kind]')].map(
          (e) => e.dataset['kind'],
        ),
        cards: [...document.querySelectorAll<HTMLButtonElement>('[data-hand]')].map((e) =>
          e.getAttribute('aria-label')!,
        ),
        options: [...document.querySelectorAll<HTMLElement>('[data-cell]')]
          .filter((e) => e.dataset['legal'])
          .map((e) => ({ n: Number(e.dataset['cell']), kind: e.dataset['legal'] })),
      };
    });
    prior = Number(s.revision);
    if (s.phase === 'finished') break;
    if (s.phase === 'reaction') {
      await page.locator('[data-kind=react]').first().click();
      continue;
    }
    if (s.phase === 'turn') {
      expect(s.orders).toContain('pass');
      expect(s.orders).not.toContain('activate');
      expect(s.orders).not.toContain('finish');
      if (s.ready.length) expect(s.ready).toContain(s.current);
    }
    if (s.phase === 'turn' && !s.ready.length) {
      const deploy = s.cards.findIndex((c) => c.endsWith('unit') || c.endsWith('structure'));
      if (deploy !== -1) {
        const card = page.locator('[data-hand="' + deploy + '"]');
        if ((await card.getAttribute('aria-pressed')) !== 'true') await card.click();
        const targets = await page
          .locator('[data-legal=deploy]')
          .evaluateAll((els) => els.map((e) => Number((e as HTMLElement).dataset['cell'])));
        if (targets.length) {
          const n = [0, 6, 3, 2, 4, 1, 5].find((n) => targets.includes(n))!;
          await tap(page, n);
          deploys++;
          continue;
        }
      }
      await page.click('[data-kind=pass]');
      continue;
    }
    expect(Number.isInteger(s.current)).toBe(true);
    const record = (kind: string) => {
      if (s.phase === 'turn') firstOrders.push({ revision: prior, cell: s.current, kind });
    };
    const attack = s.options.find((o) => o.kind === 'attack');
    if (attack) {
      await tap(page, attack.n);
      await expect(page.locator('#game')).toHaveAttribute('data-revision', String(prior));
      await expect(page.locator('dialog[open]')).toHaveCount(0);
      await expect(page.locator('.tile.active')).toHaveAttribute('data-cell', String(attack.n));
      await expect(page.locator('#orders')).toContainText(/\d+ damage/i);
      await page.locator('#orders [data-kind=attack]').first().click({ timeout: 3000 });
      await expect(page.locator('dialog[open]')).toHaveCount(0);
      attacks.push({ revision: prior + Number(s.phase === 'turn'), target: attack.n });
      record('attack');
      hits++;
      continue;
    }
    const distance = (n: number) =>
      Math.abs(Math.floor(n / 7) - 3) + Math.min(...[0, 3, 6].map((c) => Math.abs((n % 7) - c)));
    const move = s.options
      .filter((o) => o.kind === 'move')
      .sort((a, b) => distance(a.n) - distance(b.n))[0];
    if (move && distance(move.n) < distance(s.current)) {
      if (!moves) await screenshot(page, 'movement');
      await tap(page, move.n);
      if (await page.locator('dialog[open] [data-kind=move]').count())
        await page.click('dialog [data-kind=move]');
      record('move');
      moves++;
    } else if (s.orders.includes('guard')) {
      await page.click('[data-kind=guard]');
      record('guard');
    } else {
      expect(s.phase).toBe('activation');
      await page.click('[data-kind=finish]');
    }
    if (moves === 4 && s.round === '3') await screenshot(page, 'clash');
  }
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'finished');
  await screenshot(page, 'result');
  const download = page.waitForEvent('download');
  await page.click('#veil [data-do=export]');
  await (await download).saveAs(dir + '/match.private.json');
  const tape: unknown = JSON.parse(readFileSync(dir + '/match.private.json', 'utf8'));
  recording(tape);
  const game = Match.load(pack, tape);
  expect(game.result).toBeTruthy();
  expect(firstOrders.length).toBeGreaterThan(0);
  for (const { revision, cell, kind } of firstOrders) {
    const activation = required(tape.steps[revision], 'activation step');
    const order = required(tape.steps[revision + 1], 'order step');
    expect([activation.command.seat, order.command.seat]).toEqual(['A', 'A']);
    expect(activation.events[0]).toMatchObject({ kind: 'activate', cell });
    expect(order.events[0]?.kind).toBe(kind);
  }
  for (const { revision, target } of attacks) {
    const step = required(tape.steps[revision], 'attack step');
    expect(step.command.seat).toBe('A');
    expect(step.events[0]).toMatchObject({ kind: 'attack', cell: target });
  }
  expect(hits).toBeGreaterThan(0);
  expect(moves).toBeGreaterThan(0);
  expect(deploys).toBeGreaterThan(1);
  const v = game.view();
  const receipt = {
    seed: game.seed,
    seats: tape.setup.seats,
    outcome: game.result,
    score: [required(v.players['A'], 'player A').vp, required(v.players['B'], 'player B').vp],
    rounds: v.round,
    decisions: game.length,
    deploys,
    moves,
    hits,
    hash: game.snapshot().hash,
    errors,
  };
  console.log(receipt);
  writeFileSync(dir + '/result.json', JSON.stringify(receipt, null, 2));
  await page.click('[data-do=replay]');
  await page.click('[data-do=step]');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '1');
  await page.click('[data-do=nextRound]');
  await expect(page.locator('#game')).toHaveAttribute('data-round', '2');
  await page.click('[data-do=fork]');
  await page.click('[data-do=as-A]');
  await expect(page.locator('.kicker')).toContainText('Unranked branch');
  expect(errors).toEqual([]);
});
