import { readSave, withoutWebGL2 } from './browser';
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { type LabReport } from '../src/lab';
import { second } from '../src/second-pack';

const menu = (p: Page) => p.click('#navbuttons [data-do=menu]');
const select = (p: Page, key: string, value: string) =>
  p.selectOption('#setup [name=' + key + ']', value);
const fits = async (p: Page) =>
  expect(await p.locator('#panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
});

test('Local opponents explain their choices, preserve active human seats and can switch back after refresh', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await menu(page);
  for (const [mode, hint] of [
    ['aggressive', 'Closes distance'],
    ['defensive', 'Seeks cover'],
    ['objective', 'clearing sites'],
    ['opportunist', 'wounded targets'],
    ['adaptive', 'Resets each match'],
  ] as const) {
    await select(page, 'seatB', mode);
    await expect(page.locator('#opponent-B')).toContainText(hint);
    await fits(page);
  }
  const before = await readSave(page);
  await page.click('#opponent-B button');
  expect((await readSave(page)).position).toEqual(before.position);
  expect((await readSave(page)).modes).toEqual({ A: 'human', B: 'adaptive' });
  await page.reload();
  await menu(page);
  await expect(page.locator('#opponent-B')).toContainText(/Cadet.*Opening round/);
  await select(page, 'seatA', 'defensive');
  await expect(page.locator('#opponent-A button')).toHaveCount(0);
  await select(page, 'seatB', 'standard');
  await page.click('#opponent-B button');
  expect((await readSave(page)).modes).toEqual({ A: 'human', B: 'standard' });
  expect((await readSave(page)).position).toEqual(before.position);
});

test('Adaptive and style selections survive a full trial and swapping sides', async ({ page }) => {
  await menu(page);
  await page.click('#trial-shortcut');
  await select(page, 'seatA', 'aggressive');
  await select(page, 'seatB', 'adaptive');
  await page.fill('#seed', '3');
  await page.fill('#setup [name=rounds]', '1');
  await page.click('#setup [type=submit]');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'finished', { timeout: 30000 });
  const before = await readSave(page);
  expect(before.modes).toEqual({ A: 'aggressive', B: 'adaptive' });
  await page.click('#veil [data-do=pair]');
  await expect(page.locator('#panel')).toContainText(/Seat A · Adaptive.*Seat B · Aggressive/);
  await page.click('#swap-sides');
  const after = await readSave(page);
  expect(after.modes).toEqual({ A: 'adaptive', B: 'aggressive' });
  expect(after.position.tape.setup).toEqual(before.position.tape.setup);
  await page.reload();
  expect((await readSave(page)).modes).toEqual(after.modes);
});

function checkLabReport(report: unknown): asserts report is LabReport {
  if (
    !report ||
    typeof report !== 'object' ||
    !('format' in report) ||
    report.format !== 'command.lab/1' ||
    !('games' in report) ||
    !Array.isArray(report.games) ||
    !('options' in report) ||
    !report.options
  )
    throw Error('Invalid laboratory export');
}
async function batch(p: Page): Promise<LabReport> {
  await p.click('#lab-run');
  await expect(p.locator('#lab-status')).toContainText('Complete', { timeout: 30000 });
  await expect(p.locator('#lab-results')).toContainText('First player share');
  const pending = p.waitForEvent('download');
  await p.click('#lab-export');
  const dl = await pending;
  const report: unknown = JSON.parse(await readFile(await dl.path(), 'utf8'));
  checkLabReport(report);
  return report;
}

test('Lab cancels, pairs both openings and decks, repeats and exports offline without touching a match', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  const before = await readSave(page);
  await menu(page);
  await page.click('#launch-lab');
  await page.fill('#lab [name=count]', '33');
  expect(
    await page
      .locator('#lab [name=count]')
      .evaluate((e) => (e as HTMLInputElement).checkValidity()),
  ).toBe(false);
  await page.fill('#lab [name=count]', '32');
  await expect(page.locator('#lab-run')).toHaveText('Run 128 games');
  // Leaving a valid numeric input must preserve the pointer target through
  // mouseup, including in browsers that retarget a replaced text node.
  const label = await page.locator('#lab-run').evaluateHandle((el) => el.firstChild);
  await page.locator('#lab [name=count]').blur();
  expect(await label.evaluate((node) => node?.isConnected)).toBe(true);
  await label.dispose();
  await page.fill('#lab [name=count]', '31');
  await page.fill('#lab [name=count]', '32');
  await page.click('#lab-run');
  await expect(page.locator('#lab-stop')).toBeEnabled();
  await page.click('#lab-stop');
  await expect(page.locator('#lab-status')).toContainText('cancelled');
  await expect(page.locator('#lab-export')).toBeHidden();
  await page.selectOption('#lab [name=aiA]', 'objective');
  await page.selectOption('#lab [name=aiB]', 'opportunist');
  await page.fill('#lab [name=count]', '1');
  await page.fill('#lab [name=seed]', '0');
  await page.check('#lab [name=trial]');
  const report = await batch(page);
  expect(report.games).toHaveLength(4);
  expect(report.options.bots).toEqual(['objective', 'opportunist']);
  expect(report.options.trial).toBe(true);
  expect(report.games.map((g) => g.first)).toEqual(['A', 'B', 'A', 'B']);
  expect(report.games.every((g) => g.seed === 0)).toBe(true);
  expect(await batch(page)).toEqual(report);
  await page.click('#lab-back');
  await page.keyboard.press('Escape');
  expect(await readSave(page)).toEqual(before);
  expect(requests).toEqual([]);
});

test('Lab uses a validated Workshop draft with independent settings at phone width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(
    (draft) => localStorage.setItem('command.workshop.v1', JSON.stringify(draft)),
    { ...second, id: 'custom.racers' },
  );
  const before = await readSave(page);
  await menu(page);
  await page.click('#launch-lab');
  await page.selectOption('#lab [name=pack]', 'draft');
  await page.selectOption('#lab [name=victory]', 'elimination');
  await page.selectOption('#lab [name=turns]', 'reinforce');
  await page.selectOption('#lab [name=armor]', 'facing');
  await expect(page.locator('#lab [name=trial]')).toBeDisabled();
  await expect(page.locator('#lab [name=rounds]')).toHaveValue('20');
  await page.fill('#lab [name=count]', '1');
  await page.fill('#lab [name=rounds]', '5');
  await fits(page);
  const report = await batch(page);
  expect(report.custom?.id).toEqual('custom.racers');
  expect(report.options.mode).toBe('elimination');
  expect(report.options.turns).toBe('reinforce');
  expect(report.options.armor).toBe('facing');
  await fits(page);
  await page.keyboard.press('Escape');
  expect(await readSave(page)).toEqual(before);
});
