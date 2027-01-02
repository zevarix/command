import { test, expect, type Page } from '@playwright/test';
import { ceiling } from '../src/connected/rooms';
import { startHost } from '../src/connected/host';
import { roomState } from '../src/connected/wire';
import { required } from '../src/required';
import { Match } from '../src/replay';
import { pack } from '../src/pack';
import tape from '../tests/fixtures/relay-07.json' with { type: 'json' };

const doIt = (p: Page, action: string) => p.locator('[data-do="' + action + '"]').click();
const revision = (p: Page, n: number) =>
  expect(p.locator('.duel')).toHaveAttribute('data-revision', String(n));
async function snapshot(page: Page) {
  const value = await page.evaluate(async (): Promise<unknown> => (await fetch('/room')).json());
  if (!roomState(value)) throw Error('Expected a room snapshot');
  return value;
}
const post = (page: Page, body: object) =>
  page.evaluate(async (body) => {
    const response = await fetch('/room', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data: unknown = await response.json();
    return { status: response.status, data };
  }, body);

test('two private browsers resume a defense, retry safely and finish with only their own observations', async ({
  browser,
}) => {
  const host = await startHost({ deal: () => tape.setup.seed });
  const A = await browser.newPage(),
    B = await browser.newPage({ viewport: { width: 375, height: 790 } });
  const pages = { A, B };
  const errors: string[] = [];
  const wire: Promise<void>[] = [];
  const game = new Match(pack, tape.setup);
  try {
    for (const [seat, p] of Object.entries(pages)) {
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('request', (r) => {
        if (new URL(r.url()).origin !== host.origin) errors.push('Outside host');
      });
      p.on('response', (r) => {
        if (new URL(r.url()).pathname !== '/room' || r.status() !== 200) return;
        wire.push(
          r.json().then(
            (s: unknown) => {
              if (!roomState(s)) throw Error('Invalid room response');
              if (!s.view) return;
              if (
                s.view.self !== seat ||
                /"(setup|seed|steps|pile|hash|tape|parent|snapshot|initial|commands)":/.test(
                  JSON.stringify(s),
                )
              )
                errors.push('Unexpected private data');
              if (Object.values(s.view.players).some((player) => 'hand' in player))
                errors.push('Embedded hand');
            },
            () => {
              /* The app cancels long reads on navigation and new orders. */
            },
          ),
        );
      });
      await p.goto(host.origin);
      // The redirect to /room/start must not scope JS or fonts to /room.
      await expect(p.locator('script[type=module]')).toHaveAttribute('src', /^\/assets\//);
      await expect(p.locator('link[rel=stylesheet]')).toHaveAttribute('href', /^\/assets\//);
      await expect(p.locator('main')).toHaveAttribute('data-phase', 'lobby');
      expect(
        await p.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length]),
      ).toEqual(['', 0, 0]);
    }
    await doIt(A, 'create');
    const invite = await A.locator('#invite').innerText();
    await B.locator('[name=invite]').fill(invite);
    await doIt(B, 'join');
    let reconnect = false;
    while (!game.result) {
      const n = game.length;
      await Promise.all([revision(A, n), revision(B, n)]);
      for (const [seat, p] of Object.entries(pages)) {
        const state = await snapshot(p);
        expect(state.view).toEqual(game.view(seat));
        expect(state.invite).toBeUndefined();
        if (seat !== game.decision) expect(state.previews).toEqual({});
      }
      const active = pages[game.decision as keyof typeof pages];
      const view = game.view();
      if (view.pending && !reconnect) {
        const before = await snapshot(active);
        await active.context().setOffline(true);
        const disconnected = await active.evaluate(async () =>
          fetch('/room').then(
            () => false,
            () => true,
          ),
        );
        expect(disconnected).toBe(true);
        await active.context().setOffline(false);
        await active.reload();
        await revision(active, n);
        expect(await snapshot(active)).toEqual(before);
        reconnect = true;
      }
      const step = required(tape.steps[n], 'next recorded decision');
      const start = required(
        view.legal.find((a) => a.id === step.command.action),
        'legal recorded action',
      );
      if (start.kind === 'activate') {
        await active.locator('[data-piece="' + start.piece + '"]').click();
        await revision(active, n);
        game.play(step.command);
      } else if (start.kind === 'deploy' || start.kind === 'tactic') {
        await active
          .locator('[data-card="' + start.card + '"]')
          .first()
          .click();
      }
      const command = required(tape.steps[game.length], 'recorded action').command;
      await active.locator('[data-action="' + command.action + '"]').click({ timeout: 6000 });
      game.play(command);
      await revision(active, game.length);
      if (n === 0 || view.pending) {
        const room = (await snapshot(active)).room;
        const retry = { type: 'play', room, revision: n, action: command.action };
        const same = await post(active, retry);
        expect(same.status).toBe(200);
        if (!roomState(same.data)) throw Error('Missing room state on retry');
        expect(same.data.view?.revision).toBe(game.length);
        expect((await post(active, { ...retry, action: 'conflict' })).status).toBe(409);
      }
    }
    expect(reconnect).toBe(true);
    for (const p of [A, B]) {
      await expect(p.locator('main')).toHaveAttribute('data-phase', 'finished');
      expect((await snapshot(p)).view!.outcome).toEqual(game.result);
      expect(
        await p.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length]),
      ).toEqual(['', 0, 0]);
    }
    await Promise.all(wire);
    expect(errors).toEqual([]);
    console.log('Private duel', host.metrics(), game.result);
  } finally {
    await Promise.all([A.close(), B.close()]);
    await host.close();
  }
});

test('community matches compatible versions, protects started games and keeps offline play available', async ({
  browser,
}) => {
  const host = await startHost({ slots: 2 });
  const a = await browser.newPage(),
    b = await browser.newPage(),
    c = await browser.newPage();
  try {
    await Promise.all([a, b, c].map((p) => p.goto(host.origin)));
    for (const p of [a, b]) {
      await p.locator('select[name=pack]').selectOption('command.cloudbreak');
      await expect(p.locator('option:checked')).toContainText('v1.0.0');
    }
    await doIt(c, 'queue');
    await doIt(a, 'queue');
    for (const p of [a, c])
      await expect(p.locator('main')).toHaveAttribute('data-phase', 'waiting');
    await doIt(c, 'cancel');
    await expect(c.locator('main')).toHaveAttribute('data-phase', 'lobby');
    host.rooms.closeAdmission();
    await doIt(b, 'queue');
    await Promise.all([revision(a, 0), revision(b, 0)]);
    await doIt(c, 'create');
    await expect(c.locator('[role=alert]')).toContainText('capacity');
    await c.locator('a[href="/offline/"]').first().click();
    await expect(c.locator('[data-do=menu]')).toBeVisible();
    await doIt(a, 'report');
    await a.locator('[data-report=bug]').click();
    await expect(a.getByText('Report saved on this host')).toBeVisible();
    expect(host.rooms.reports()).toHaveLength(1);
    await doIt(b, 'leave');
    await doIt(b, 'confirm-leave');
    await expect(a.locator('main')).toHaveAttribute('data-phase', 'finished');
    await doIt(a, 'leave');
    await expect(a.locator('main')).toHaveAttribute('data-phase', 'lobby');
  } finally {
    await Promise.all([a.close(), b.close(), c.close()]);
    await host.close();
  }
});

test('full host leaves active seats connected and offers new arrivals the offline game', async ({
  browser,
}) => {
  const host = await startHost();
  const a = await browser.newPage(),
    b = await browser.newPage();
  try {
    await a.goto(host.origin);
    await doIt(a, 'create');
    const code = await a.locator('#invite').innerText();
    for (let i = 1; i < ceiling.sessions; i++) host.rooms.open();
    await a.reload();
    await expect(a.locator('#invite')).toHaveText(code);
    expect((await b.goto(host.origin))?.status()).toBe(503);
    await b.getByRole('link', { name: 'Play offline' }).click();
    await doIt(b, 'menu');
    await doIt(b, 'rooms');
    await expect(b.locator('#panel a[href="/room/start"]')).toBeVisible();
  } finally {
    await Promise.all([a.close(), b.close()]);
    await host.close();
  }
});

test('room orders offer Brace before moving and only Guard with one AP left', async ({
  browser,
}) => {
  const host = await startHost({ deal: () => 17 });
  const a = await browser.newPage(),
    b = await browser.newPage();
  try {
    await Promise.all([a.goto(host.origin), b.goto(host.origin)]);
    await doIt(a, 'queue');
    await expect(a.locator('main')).toHaveAttribute('data-phase', 'waiting');
    await doIt(b, 'queue');
    await revision(a, 0);
    const deploy = async (p: Page, card: string, cell: number) => {
      await p
        .locator('[data-card="' + card + '"]')
        .first()
        .click();
      await p.locator('[data-cell="' + cell + '"]').click();
    };
    await deploy(a, 'R06', 3);
    await revision(b, 1);
    await deploy(b, 'S01', 45);
    await revision(a, 2);
    await a.locator('[data-kind=pass]').click();
    await revision(b, 3);
    await b.locator('[data-kind=pass]').click();
    await revision(b, 4);
    await b.locator('[data-cell="31"]').click();
    await b.locator('[data-kind=finish]').click();
    await revision(a, 7);
    await expect(a.locator('[data-defense=brace]')).toHaveAttribute('data-tip', /Reach 4 tiles/);
    await a.locator('[data-kind=move]').first().click();
    await revision(a, 9);
    await expect(a.locator('[data-defense=brace]')).toHaveCount(0);
    await expect(a.locator('[data-defense=guard]')).toBeVisible();
  } finally {
    await Promise.all([a.close(), b.close()]);
    await host.close();
  }
});
