// Run from the Command root after npm run build. Use the product controls only.
// This script generates complete test recordings under artifacts/.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');

const file = path.resolve('dist/Command.html');
const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report = {
  sha256: digest(),
  started: new Date().toISOString(),
  checks: [],
  errors: [],
  network: [],
  handoffs: 0,
};
const dir = path.resolve('artifacts/independent', report.sha256.slice(0, 12) + '-' + Date.now());
fs.mkdirSync(dir, { recursive: true });
const passed = (name) => {
  report.checks.push(name);
  console.log('Verified', name);
};

async function exercise(browser) {
  const p = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    reducedMotion: 'reduce',
    offline: true,
  });
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => report.errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) report.network.push(r.resourceType());
  });
  const $ = (selector) => p.locator(selector);
  const button = (name) => $('[data-do="' + name + '"]:visible');
  const click = (name) => button(name).first().click();
  const act = (kind) => $('#orders [data-kind="' + kind + '"]:visible').click();
  const state = () => $('#game').evaluate((g) => ({ ...g.dataset }));
  const tile = (pos) => $('.tile[aria-label^="' + pos + ' "]');
  const label = (pos) => tile(pos).getAttribute('aria-label');
  async function shot(name) {
    await p.screenshot({ path: path.join(dir, name + '.jpg'), quality: 87 });
  }
  async function center(pos) {
    const rect = await tile(pos).boundingBox();
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  }
  async function pick(pos, kind) {
    if (kind)
      assert.equal(await tile(pos).getAttribute('data-legal'), kind, pos + ' should allow ' + kind);
    await p.mouse.click(...(await center(pos)));
  }
  async function at(revision, phase, seat) {
    const s = await state();
    assert.equal(+s.revision, revision);
    assert.equal(s.phase, phase);
    if (seat) assert.equal(s.seat, seat);
    return s;
  }
  async function reveal(name) {
    const s = await state();
    if (s.phase !== 'hidden') return;
    assert.equal(await $('.handcard').count(), 0);
    assert.equal(await $('[data-kind]:visible').count(), 0);
    assert.equal(await $('#table').isVisible(), false);
    assert.match(await $('#veil h1').textContent(), new RegExp('player ' + s.seat, 'i'));
    if (name) await shot(name);
    await click('reveal');
    report.handoffs++;
    assert.equal((await state()).seat, s.seat);
    const hand = await $('.handcard').evaluateAll((cs) => cs.map((c) => c.ariaLabel).join(' / '));
    assert.doesNotMatch(
      hand,
      s.seat === 'A' ? /Heavy Brute|Security Grunt/ : /Recon Specialist|Response Operative/,
    );
  }
  async function step(action, name, decisions = 1) {
    const before = await state();
    await action();
    const s = await state();
    assert.equal(+s.revision, +before.revision + decisions, JSON.stringify(s));
    if (s.seat !== before.seat && s.phase !== 'finished') assert.equal(s.phase, 'hidden');
    await reveal(name);
  }
  async function deploy(card, pos, name) {
    const entry = $('.handcard[aria-label^="' + card + ' "]').first();
    if ((await entry.getAttribute('aria-pressed')) !== 'true') await entry.click();
    await step(() => pick(pos, 'deploy'), name);
    assert.ok((await label(pos)).includes(card));
  }
  async function preview(pos) {
    const before = await state();
    assert.equal(before.phase, 'turn');
    const selected = () => tile(pos).evaluate((t) => t.classList.contains('active'));
    if (!(await selected())) await pick(pos);
    await at(+before.revision, 'turn', before.seat);
    assert.equal(await $('dialog[open]').count(), 0);
    assert.ok(await selected(), pos + ' should be selected without spending AP');
    assert.match(await $('#ticker').innerText(), /2 AP/);
    assert.equal(await $('[data-kind=pass]:visible').count(), 1);
    assert.equal(await $('[data-kind=activate], [data-kind=finish]').count(), 0);
  }
  async function target(pos, damage) {
    const before = await state();
    await pick(pos, 'attack');
    await at(+before.revision, before.phase, before.seat);
    assert.equal(await $('dialog[open]').count(), 0);
    assert.ok(
      await tile(pos).evaluate((t) => t.classList.contains('active')),
      pos + ' should be selected',
    );
    assert.equal(await $('#orders [data-kind=attack]:visible').count(), 1);
    assert.match(await $('#orders').innerText(), new RegExp(damage + ' damage', 'i'));
  }
  async function move(from, to, finish = 'guard') {
    await preview(from);
    await step(() => pick(to, 'move'), undefined, 2);
    await step(() => act(finish));
  }
  async function pass(n) {
    for (let i = 0; i < n; i++) await step(() => act('pass'));
  }
  async function download(name) {
    const download = p.waitForEvent('download');
    await click('export');
    const d = await download;
    const output = path.join(dir, name + '.private.json');
    await d.saveAs(output);
    return {
      file: d.suggestedFilename(),
      data: JSON.parse(fs.readFileSync(output, 'utf8')),
      output,
    };
  }
  async function compareExport(name, prior) {
    const actual = await download(name);
    assert.deepEqual(actual.data, prior.data);
    assert.ok(
      fs.readFileSync(actual.output).equals(fs.readFileSync(prior.output)),
      name + ' byte comparison',
    );
  }
  async function timelineEnd(size) {
    await $('#scrub').press('End');
    await at(size, 'replay');
    assert.equal(await button('fork').count(), 0);
  }
  try {
    await p.goto(pathToFileURL(file).href);
    await $('.board-canvas').waitFor();
    assert.equal(await $('.tile').count(), 49);
    await click('menu');
    await $('[name=seatA]').selectOption('human');
    await $('[name=seatB]').selectOption('human');
    await $('[name=initiative]').selectOption('A');
    await $('#seed').fill('275');
    await shot('01-setup');
    await $('#setup button[type=submit]').click();
    await at(0, 'turn', 'A');
    await $('.handcard[aria-label^="Recon Specialist "]').first().click();
    await shot('02-deploy');
    await pick('D4');
    await at(0, 'turn', 'A');
    await deploy('Recon Specialist', 'D1', '03-handoff');
    await at(1, 'turn', 'B');
    await shot('04-security');
    await click('menu');
    assert.equal(await button('export').count(), 0);
    assert.equal(await button('replay').count(), 0);
    await click('close');
    await deploy('Heavy Brute', 'D7');
    await pass(2);
    await at(4, 'turn', 'B');
    passed('opening, rejected off-zone deployment and private hotseat handoffs');
    await move('D7', 'D6', 'finish');
    await preview('D1');
    await shot('05-movement');
    await step(() => pick('D4', 'move'), undefined, 2);
    await step(() => act('finish'));
    await pass(2);
    await at(12, 'turn', 'A');
    await preview('D4');
    await target('D6', 1);
    assert.match(await $('#orders [data-kind=ability]').innerText(), /mark/i);
    await preview('D4');
    await at(12, 'turn', 'A');
    await pass(1);
    await at(13, 'turn', 'B');
    await preview('D6');
    await target('D4', 3);
    await at(13, 'turn', 'B');
    await shot('06-target');
    await step(() => act('attack'), '07-handoff-reaction', 2);
    await at(15, 'reaction', 'A');
    assert.match(await label('D4'), /3 HP/);
    await shot('08-reaction');
    await step(() => act('react'));
    await at(16, 'activation', 'B');
    assert.match(await $('#ticker').innerText(), /1 AP/);
    assert.match(await label('D4'), /2 HP.*Slowed/);
    await shot('09-cover');
    passed('B attack, A reaction, B resumes at one remaining AP');
    // Play the same moves on both timelines. D4 makes the difference.
    async function flanks() {
      await step(() => act('guard'));
      await deploy('Response Operative', 'A1');
      await deploy('Security Grunt', 'G7');
      await pass(2);
      await at(21, 'turn', 'B');
      await move('G7', 'G5');
      await pass(2);
      await at(26, 'turn', 'A');
      await move('A1', 'A3');
      await move('G5', 'G4');
      await pass(3);
      await at(35, 'turn', 'A');
      await move('A3', 'A4');
    }
    await flanks();
    await shot('10-occupied');
    await click('log');
    await shot('11-log');
    await click('close');
    await pass(4);
    await at(42, 'finished');
    assert.match(await $('#veil').innerText(), /8\s*–\s*3/);
    await shot('12-result');
    const original = await download('cover');
    const tape = original.data;
    assert.equal(tape.steps.length, 42);
    assert.equal(tape.setup.seed, 275);
    assert.deepEqual(
      tape.setup.seats.map((s) => s.deck),
      ['response', 'security'],
    );
    const checkAttack = (t, decline) => {
      assert.deepEqual(
        t.steps[13].events.map((e) => e.kind),
        ['activate'],
      );
      assert.equal(t.steps[13].command.seat, 'B');
      const [attack, reaction, next] = t.steps.slice(14, 17);
      assert.deepEqual(
        [attack, reaction, next].map((s) => s.command.seat),
        ['B', 'A', 'B'],
      );
      assert.deepEqual(
        attack.events.map((e) => e.kind),
        ['attack'],
      );
      assert.deepEqual(
        reaction.events.map((e) => e.kind),
        decline ? ['decline', 'damage', 'defeat'] : ['react', 'damage', 'status'],
      );
      assert.match(reaction.events[1].text, decline ? /3 HP/ : /1 HP/);
      assert.equal(t.steps.flatMap((s) => s.events).filter((e) => e.kind === 'damage').length, 1);
    };
    checkAttack(tape, false);
    passed('Cover original, 8–3 to Response, 42 decisions');
    await click('replay');
    await at(0, 'replay');
    await click('speed');
    await click('toggle');
    await $('#game:not([data-revision="0"])').waitFor();
    await click('toggle');
    assert.equal(await button('toggle').getAttribute('aria-label'), 'Play');
    await $('#scrub').press('Home');
    await click('nextRound');
    await at(4, 'replay');
    await click('nextRound');
    await at(12, 'replay');
    for (let i = 0; i < 3; i++) await click('step');
    await at(15, 'replay', 'A');
    assert.match(await label('D4'), /3 HP/);
    await shot('13-replay');
    assert.equal(await $('#power strong').textContent(), '8');
    await click('step');
    assert.match(await label('D4'), /2 HP.*Slowed/);
    await click('back');
    await click('fork');
    await shot('14-fork');
    await click('as-both');
    await reveal();
    await at(15, 'reaction', 'A');
    await step(() => act('decline'));
    await at(16, 'activation', 'B');
    assert.match(await $('#ticker').innerText(), /1 AP/);
    assert.equal(await tile('D4').getAttribute('data-owner'), '');
    await shot('15-declined');
    await flanks();
    await pass(6);
    await at(44, 'finished');
    assert.match(await $('#veil').innerText(), /4\s*–\s*4/);
    await shot('16-branch-result');
    const branch = await download('decline');
    const alt = branch.data;
    checkAttack(alt, true);
    assert.deepEqual(alt.steps.slice(0, 15), tape.steps.slice(0, 15));
    assert.deepEqual(alt.parent, {
      recording: original.file.split('-')[1].split('.')[0],
      revision: 15,
      stateHash: tape.steps[14].hash,
    });
    assert.notEqual(alt.steps[15].hash, tape.steps[15].hash);
    assert.deepEqual(
      alt.steps
        .slice(16, 42)
        .map((s) => s.events.filter((e) => !['score', 'result', 'round'].includes(e.kind))),
      tape.steps
        .slice(16)
        .map((s) => s.events.filter((e) => !['score', 'result', 'round'].includes(e.kind))),
    );
    passed('Take Command at 15, decline, 4–4 draw, 44 decisions');
    await $('#veil [data-do=menu]').click();
    await click('original');
    await at(0, 'replay');
    await timelineEnd(tape.steps.length);
    await click('return');
    await compareExport('returned', original);
    await click('rematch');
    await at(0, 'turn', 'A');
    assert.equal(await $('.tile[data-owner="A"], .tile[data-owner="B"]').count(), 0);
    assert.equal(await $('.handcard').count(), 4);
    passed('original recording preserved across fork and return, rematch reset');
    await click('menu');
    await $('#open').setInputFiles({
      name: 'unsupported.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...tape, content: 'unknown' })),
    });
    await $('#error:not(:empty)').waitFor();
    assert.match(await $('#error').innerText(), /Incompatible/);
    await shot('17-incompatible');
    await at(0, 'turn', 'A');
    // Rematches shuffle. Restore this route's intended setup explicitly.
    await $('#seed').fill('275');
    await $('#setup button[type=submit]').click();
    await at(0, 'turn', 'A');
    await deploy('Recon Specialist', 'D1');
    await pass(1);
    await deploy('Response Operative', 'E1');
    await pass(3);
    await at(6, 'turn', 'A');
    await preview('E1');
    assert.match(await $('#orders [data-kind=ability]').innerText(), /Protect D1/i);
    await preview('D1');
    await at(6, 'turn', 'A');
    passed(
      'direct selection switches from Operative to adjacent ready ally without spending Protect',
    );
    await click('menu');
    for (const [name, d] of [
      ['cover', original],
      ['decline', branch],
    ]) {
      await $('#open').setInputFiles(d.output);
      if (name === 'cover') await click('confirm');
      await $('#game[data-phase=replay]').waitFor();
      await timelineEnd(d.data.steps.length);
      await click('return');
      await compareExport('reopened-' + name, d);
      report[name] = {
        file: d.file,
        decisions: d.data.steps.length,
        final: d.data.steps.at(-1).hash,
        result: d.data.steps.at(-1).events.at(-1).text,
      };
      if (name === 'cover') await $('#veil [data-do=menu]').click();
    }
    passed(
      'incompatible version refused, both private recordings replayed offline and exported unchanged',
    );
  } catch (e) {
    console.error(
      await state().catch(() => null),
      await $('#ticker')
        .innerText()
        .catch(() => null),
    );
    await shot('stopped').catch(() => {});
    throw e;
  } finally {
    await p.close();
  }
}

async function touch(browser) {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    offline: true,
  });
  p.on('pageerror', (e) => report.errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) report.network.push(r.resourceType());
  });
  const tap = (selector) => p.locator(selector).first().tap();
  const shot = (name) => p.screenshot({ path: path.join(dir, name + '.jpg'), quality: 87 });
  try {
    await p.goto(pathToFileURL(file).href);
    await p.locator('.board-canvas').waitFor();
    await tap('[data-do=menu]');
    await p.selectOption('[name=seatB]', 'human');
    await p.fill('#seed', '86');
    const draft = () => p.locator('#setup').evaluate((f) => Object.fromEntries(new FormData(f)));
    const configured = await draft();
    await tap('[data-do=sound]');
    await shot('18-touch-settings');
    assert.deepEqual(await draft(), configured);
    await tap('[data-do=sound]');
    await p.fill('#seed', '275');
    await tap('#setup button[type=submit]');
    await tap('[data-hand="1"]');
    const tile = p.locator('[data-cell="3"]');
    const before = await tile.boundingBox();
    await tap('[data-do=cam-top]');
    const after = await tile.boundingBox();
    assert.ok(Math.abs(after.y - before.y) > 1);
    await shot('19-touch-overhead');
    await p.touchscreen.tap(after.x + after.width / 2, after.y + after.height / 2);
    assert.equal(await tile.getAttribute('data-owner'), 'A');
    await tap('[data-do=reveal]');
    await p.setViewportSize({ width: 844, height: 390 });
    await shot('20-touch-landscape');
    assert.equal(await p.locator('#ticker span').isVisible(), true);
    await tap('[data-hand="0"]');
    const target = p.locator('[data-cell="45"]');
    const box = await target.boundingBox();
    await p.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal(await target.getAttribute('data-owner'), 'B');
    await tap('[data-do=reveal]');
    await shot('21-touch-second-deploy');
    passed(
      'sound preserves setup, overhead projection changes, portrait and landscape touch deployments',
    );
  } finally {
    await p.close();
  }
}

(async () => {
  console.log(dir);
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  report.chromium = browser.version();
  try {
    await exercise(browser);
    await touch(browser);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.network, []);
    assert.equal(digest(), report.sha256, 'Portable file changed. Re-run on the updated build.');
    report.completed = true;
  } catch (e) {
    report.failure = String(e);
    throw e;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(dir, 'receipt.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(report);
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
