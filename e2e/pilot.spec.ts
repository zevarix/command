import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve('artifacts/pages-site');
const site = 'https://zevarix.github.io/command/';
const project = 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co';

for (const enabled of [false, true])
  test(
    'Pilot ' +
      (enabled
        ? 'requires explicit sign-in and handles revocation'
        : 'stays closed, offline and usable at phone width'),
    async ({ page }) => {
      const errors: string[] = [],
        requests: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize({ width: 320, height: 730 });
      await page.route('**/*', async (route) => {
        const req = route.request();
        const url = req.url();
        if (url === site + 'rooms/') {
          let html = readFileSync(root + '/rooms/index.html', 'utf8');
          if (enabled)
            html = html
              .replace("connect-src 'none'", 'connect-src ' + project)
              .replace('content="" data-key=""', 'content="' + project + '" data-key="test"');
          return route.fulfill({ contentType: 'text/html', body: html });
        }
        if (url.startsWith(site))
          return route.fulfill({ path: root + '/' + url.slice(site.length) });
        requests.push(url);
        if (!enabled || !url.startsWith(project + '/')) return route.abort();
        const headers = {
          'Access-Control-Allow-Origin': 'https://zevarix.github.io',
          'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
          'Access-Control-Allow-Methods': 'POST',
        };
        if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
        if (url.endsWith('grant_type=password'))
          return route.fulfill({ headers, json: { access_token: 'pilot-test' } });
        expect(req.headers()['authorization']).toBe('Bearer pilot-test');
        if (url.endsWith('scope=local')) return route.fulfill({ headers, status: 204 });
        expect(req.postDataJSON()).toEqual({ type: 'read' });
        return route.fulfill({ headers, status: 403, json: { error: 'Denied' } });
      });
      await page.goto(site + 'rooms/');
      await expect(page.locator('.pilot h1')).toContainText(
        enabled ? 'Return to your seat' : 'Online rooms are closed',
      );
      expect(requests).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy();
      await expect(page.getByText('Play offline')).toHaveAttribute('href', '../');
      if (enabled) {
        await page.fill('#email', 'tester@example.invalid');
        await page.fill('#password', 'test-password');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.locator('#notice')).toContainText('Pilot access expired');
        await expect(page.locator('.duel')).toHaveCount(0);
        expect(
          await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]),
        ).toEqual([0, 0, '']);
        await page.getByRole('button', { name: 'Sign out' }).click();
        await expect(page.locator('#signin')).toBeVisible();
        expect(requests.some((u) => u.endsWith('scope=local'))).toBeTruthy();
      } else await expect(page.locator('form')).toHaveCount(0);
      expect(errors).toEqual([]);
    },
  );

test('the pilot wakes once when the final scoreboard expires', async ({ page }) => {
  const { Rooms } = await import('../src/connected/rooms');
  let now = Date.now();
  await page.clock.install({ time: now });
  const host = new Rooms({ deal: () => 2, now: () => now });
  const a = host.open(),
    b = host.open();
  const pack = host.read(a).packs[0]?.id;
  if (!pack) throw Error('Missing pack');
  host.send(a, { type: 'queue', pack });
  host.send(b, { type: 'queue', pack });
  while (host.read(a).phase === 'playing') {
    const { room, view } = host.read(a);
    const token = view?.decision === 'A' ? a : b;
    const player = host.read(token).view!;
    host.send(token, {
      type: 'play',
      room,
      revision: player.revision,
      action: player.legal.find((x) => x.kind === 'pass')!.id,
    });
  }
  let reads = 0;
  await page.route('**/*', async (route) => {
    const req = route.request();
    const url = req.url();
    if (url === site + 'rooms/') {
      const html = readFileSync(root + '/rooms/index.html', 'utf8')
        .replace("connect-src 'none'", 'connect-src ' + project)
        .replace('content="" data-key=""', 'content="' + project + '" data-key="test"');
      return route.fulfill({ contentType: 'text/html', body: html });
    }
    if (url.startsWith(site)) return route.fulfill({ path: root + '/' + url.slice(site.length) });
    if (!url.startsWith(project + '/')) return route.abort();
    const headers = {
      'Access-Control-Allow-Origin': 'https://zevarix.github.io',
      'Access-Control-Allow-Headers': 'authorization, content-type, apikey',
      'Access-Control-Allow-Methods': 'POST',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    if (url.endsWith('grant_type=password'))
      return route.fulfill({ headers, json: { access_token: 'pilot-test' } });
    reads++;
    return route.fulfill({ headers, json: host.read(a) });
  });
  await page.goto(site + 'rooms/');
  await page.fill('#email', 'tester@example.invalid');
  await page.fill('#password', 'test-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'finished');
  now += 240000;
  await page.clock.fastForward(240000);
  expect(reads).toBe(1);
  now += 61000;
  await page.clock.fastForward(61000);
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'lobby');
  expect(reads).toBe(2);
});
