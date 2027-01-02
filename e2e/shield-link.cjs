// Independently reach a three-choice response, using the game's public interface.
const assert = require('node:assert/strict');
const { probe } = require('./layout.cjs');

probe('shield-link', async ({ page, $, click, check }) => {
  await click('step');
  await click('step');
  await click('fork');
  await click('as-both');
  await click('reveal');
  await click('cam-top');
  const reveal = async () => {
    if ((await $('#game').getAttribute('data-phase')) === 'hidden') await click('reveal');
  };
  const revision = async () => Number(await $('#game').getAttribute('data-revision'));
  const cellAt = (pos) => $('.tile[aria-label^="' + pos + ' "]');
  const tile = async (pos) => {
    const cell = await cellAt(pos).boundingBox();
    await page.mouse.click(cell.x + cell.width / 2, cell.y + cell.height / 2);
    await reveal();
  };
  const act = async (kind) => {
    await $('#orders [data-kind="' + kind + '"]:visible').click();
    await reveal();
  };
  const preview = async (pos) => {
    assert.equal(await $('#game').getAttribute('data-phase'), 'turn');
    const before = await revision();
    const selected = () => cellAt(pos).evaluate((t) => t.classList.contains('active'));
    if (!(await selected())) await tile(pos);
    assert.equal(await $('dialog[open]').count(), 0);
    assert.ok(await selected(), pos + ' should be selected');
    assert.equal(await revision(), before);
    assert.match(await $('#ticker').innerText(), /2 AP/);
    assert.equal(await $('[data-kind=pass]:visible').count(), 1);
    assert.equal(await $('[data-kind=activate], [data-kind=finish]').count(), 0);
    return before;
  };
  const move = async (from, to) => {
    const before = await preview(from);
    assert.equal(await cellAt(to).getAttribute('data-legal'), 'move');
    await tile(to);
    assert.equal(await revision(), before + 2);
    assert.equal(await $('#game').getAttribute('data-phase'), 'activation');
    assert.match(await $('#ticker').innerText(), /1 AP/);
    await act('guard');
  };
  const pass = async (n) => {
    for (let i = 0; i < n; i++) await act('pass');
  };

  await $('.handcard[aria-label^="Bulwark"]').first().click();
  await tile('E1');
  await pass(2);
  await move('D7', 'D6');
  await move('D1', 'D4');
  await pass(1);
  await move('E1', 'E2');
  await pass(2);
  await move('E2', 'E3');
  await pass(3);
  await move('E3', 'E4');
  const before = await preview('D6');
  assert.equal(await cellAt('D4').getAttribute('data-legal'), 'attack');
  await tile('D4');
  assert.equal(await revision(), before);
  assert.equal(await $('dialog[open]').count(), 0);
  assert.ok(await cellAt('D4').evaluate((t) => t.classList.contains('active')));
  assert.equal(await $('#orders [data-kind=attack]:visible').count(), 1);
  assert.match(await $('#orders').innerText(), /3 damage/i);
  await act('attack');
  assert.equal(await $('dialog[open]').count(), 0);
  assert.equal(await revision(), before + 2);
  assert.equal(await $('#orders button').count(), 3);
  const choices = await $('#orders').innerText();
  assert.match(choices, /Cover Protocol.*1 CP.*1 DMG/i);
  assert.match(choices, /Shield link.*2 DMG/i);
  assert.match(choices, /Decline.*3 DMG/i);
  await check('reaction', [
    [1366, 768],
    [390, 844],
    [360, 740],
    [320, 568],
    [844, 390],
    [667, 375],
    [568, 320],
  ]);
  await page.getByRole('button', { name: /Shield link/i }).tap();
  await reveal();
  assert.equal(await $('#game').getAttribute('data-seat'), 'B');
  assert.match(await $('#ticker').innerText(), /1 AP/);
  assert.match(await $('.tile[aria-label^="D4 "]').getAttribute('aria-label'), /1 HP.*Slowed/);
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
