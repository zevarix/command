import { expect, test, type Page } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const file = pathToFileURL(resolve('dist/Command.html')).href
const saveKey = 'command.stargazer.autosave'
const evidence = resolve('../evidence')

test.use({ hasTouch: true })

async function boot(page: Page, width = 1366, height = 830) {
  await page.context().setOffline(true)
  await page.setViewportSize({ width, height })
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { value: function (id: string, ...args: unknown[]) {
      return id === 'webgl2' ? null : Reflect.apply(get, this, [id, ...args])
    } })
  })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(file)
  await expect(page.locator('#navbuttons [data-do=menu]')).toBeVisible()
  return errors
}

const autosave = (page: Page) => page.evaluate(key => localStorage.getItem(key), saveKey)
const keptStorage = (page: Page) => page.evaluate(() => {
  const read = (store: Storage) => {
    const out: Record<string, string> = {}
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key && !key.startsWith('command.playtest')) out[key] = store.getItem(key) ?? ''
    }
    return out
  }
  return { local: read(localStorage), session: read(sessionStorage) }
})

async function openPlaytest(page: Page) {
  await page.click('#navbuttons [data-do=menu]')
  await page.locator('[data-do=playtest]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.playtest')).toBeVisible()
}

async function shot(page: Page, name: string) {
  await mkdir(evidence, { recursive: true })
  await page.screenshot({ path: resolve(evidence, name), fullPage: false })
}

test('opening Playtest does not start a match or replace the save', async ({ page }) => {
  const errors = await boot(page, 390, 844)
  const before = await autosave(page)
  expect(before).toBeTruthy()
  const revision = await page.locator('#game').getAttribute('data-revision')
  await openPlaytest(page)
  await expect(page.locator('#pt-start')).toBeVisible()
  await expect(page.locator('.playtest-modes')).toHaveCount(0)
  await expect(page.locator('#pt-exit-2')).toHaveCount(0)
  await expect(page.locator('#panel')).toBeVisible()
  expect(await page.locator('#panel').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await shot(page, '01-guide-narrow.png')
  await page.tap('#pt-exit')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', revision!)
  await expect(page.locator('.playtest')).toHaveCount(0)
  await openPlaytest(page)
  await expect(page.locator('.playtest-modes')).toHaveCount(0)
  await page.locator('#pt-skip').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Quick deployment' })).toHaveCount(3)
  await expect(page.getByText('Alternating hands over after a card or one unit.')).toBeVisible()
  await expect(page.getByText('Reinforce & Order allows up to one ready unit after deployment.')).toBeVisible()
  await expect(page.getByText('Full Command keeps control until End turn, with reactions still possible.')).toBeVisible()
  expect(await page.locator('#panel').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await shot(page, '02-selector-narrow.png')
  await page.click('#pt-replay')
  await expect(page.locator('.playtest-modes')).toHaveCount(0)
  await page.locator('#pt-skip').focus()
  await page.keyboard.press('Enter')
  await page.click('#pt-exit-2')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', revision!)
  await expect(page.locator('#game')).not.toHaveAttribute('data-playtest', /.+/)
  expect(await autosave(page)).toBe(before)
  await expect(page.locator('#navbuttons [data-do=menu]')).toBeFocused()
  await page.reload()
  await expect(page.locator('#navbuttons [data-do=menu]')).toBeVisible()
  await openPlaytest(page)
  await expect(page.locator('.playtest-modes')).toBeVisible()
  expect(errors).toEqual([])
})

test('the quick deployment explains each handoff and keeps the waiting save', async ({ page }) => {
  const errors = await boot(page)
  const before = await autosave(page)
  await openPlaytest(page)
  await page.click('#pt-start')
  await expect(page.locator('#game')).toHaveAttribute('data-playtest', 'exercise')
  await expect(page.locator('#game')).toHaveAttribute('data-round', '3')
  await expect(page.locator('#game')).toHaveAttribute('data-turns', 'classic')
  await expect(page.locator('.recent')).toContainText('Deploy Bulwark on D1')
  await shot(page, '03-exercise-desktop.png')
  expect(await autosave(page)).toBe(before)
  await page.reload()
  await expect(page.locator('#game')).toHaveAttribute('data-playtest', 'exercise')
  await expect(page.locator('#game')).toHaveAttribute('data-round', '3')
  expect(await autosave(page)).toBe(before)
  await page.locator('[data-hand]').filter({ hasText: 'Bulwark' }).click()
  await page.locator('[data-cell="3"]').click()
  await expect(page.locator('#pt-score')).toContainText('handed control')
  await expect(page.locator('#pt-score select[name=respond] option[value=na]')).toHaveCount(1)
  await shot(page, '04-scorecard.png')
  await page.locator('input[name=fun][value="4"]').check()
  await page.fill('input[name=note]', '<img src=x onerror=alert(1)>')
  await page.click('#pt-score button[type=submit]')
  await expect(page.locator('#pt-score [role=status]')).toContainText('Saved')
  await page.click('#pt-back')
  await page.click('#pt-journal')
  await expect(page.locator('.playtest-note')).toContainText('<img')
  await expect(page.locator('.playtest-note img')).toHaveCount(0)
  await shot(page, '05-journal.png')
  await page.selectOption('[data-filter=outcome]', 'exercise')
  const [filtered] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#pt-export-filter'),
  ])
  const filteredPayload = JSON.parse(await readFile(await filtered.path(), 'utf8')) as { notes: string; results: { outcome: string }[] }
  expect(filteredPayload.results.length).toBeGreaterThan(0)
  expect(filteredPayload.results.every(item => item.outcome === 'exercise')).toBe(true)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#pt-export-all'),
  ])
  const exported = await readFile(await download.path(), 'utf8')
  const payload = JSON.parse(exported) as { notes: string; results: { fun: number | null; outcome: string }[] }
  expect(exported).not.toContain('"seed"')
  expect(exported).not.toContain('819')
  expect(payload.notes).toBe('included')
  expect(payload.results.some(item => item.outcome === 'exercise' && item.fun === 4)).toBe(true)
  expect(await autosave(page)).toBe(before)
  await page.click('#pt-clear')
  await expect(page.getByText('Delete every Playtest result')).toBeVisible()
  await page.click('#pt-clear-no')
  await expect(page.locator('.playtest-note')).toContainText('<img')
  await page.click('#pt-journal-back')
  await page.locator('[data-mode=reinforce][data-kind=exercise]').click()
  await page.locator('[data-hand]').filter({ hasText: 'Bulwark' }).click()
  await page.locator('[data-cell="3"]').click()
  await expect(page.locator('#orders [data-kind=pass]')).toHaveText('Skip order')
  await page.click('#orders [data-kind=pass]')
  await expect(page.locator('#pt-score')).toContainText('Skip order')
  await page.click('#pt-back')
  await page.locator('[data-mode=full][data-kind=exercise]').click()
  await page.locator('[data-hand]').filter({ hasText: 'Bulwark' }).click()
  await page.locator('[data-cell="3"]').click()
  await expect(page.locator('#orders [data-kind=pass]')).toHaveText('End turn')
  await page.click('#orders [data-kind=pass]')
  await expect(page.locator('#pt-score')).toContainText('End turn')
  await page.click('#pt-leave')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '0')
  await expect(page.locator('#game')).not.toHaveAttribute('data-playtest', /.+/)
  expect(await autosave(page)).toBe(before)
  expect(errors).toEqual([])
})

test('a playtest match can be left without overwriting a newer save', async ({ page }) => {
  const errors = await boot(page)
  await openPlaytest(page)
  await page.click('#pt-skip')
  await page.locator('[data-mode=classic][data-kind=match]').click()
  await expect(page.locator('#game')).toHaveAttribute('data-playtest', 'match')
  await expect(page.locator('#game')).toHaveAttribute('data-turns', 'classic')
  await expect(page.locator('#game')).toHaveAttribute('data-round', '1')
  const before = await autosave(page)
  await page.evaluate(key => localStorage.setItem(key, '{"format":"command.autosave/1","other":"tab"}'), saveKey)
  await page.click('#navbuttons [data-do=menu]')
  await page.click('#pt-exit-2')
  expect(await autosave(page)).toBe('{"format":"command.autosave/1","other":"tab"}')
  expect(before).not.toBe(await autosave(page))
  await page.locator('[data-hand]').first().click()
  const cell = page.locator('[data-legal=deploy]').first()
  if (await cell.count()) await cell.click()
  expect(await autosave(page)).toBe('{"format":"command.autosave/1","other":"tab"}')
  expect(errors).toEqual([])
})

async function deployBulwark(page: Page) {
  await page.locator('[data-hand]').filter({ hasText: 'Bulwark' }).click()
  await page.locator('[data-cell="3"]').click()
}

test('guard then finish hands over in Reinforce and keeps the other unit in Full Command', async ({ page }) => {
  const errors = await boot(page)
  await openPlaytest(page)
  await page.click('#pt-skip')
  await page.locator('[data-mode=reinforce][data-kind=exercise]').click()
  await deployBulwark(page)
  await expect(page.locator('#orders [data-kind=pass]')).toHaveText('Skip order')
  await expect(page.locator('#pt-score')).toHaveCount(0)
  await page.locator('[data-cell="2"]').click()
  await page.locator('#orders [data-kind=guard]').click()
  await page.locator('#orders [data-kind=finish]').click()
  await expect(page.locator('#pt-score')).toContainText('control passed')
  await page.click('#pt-back')
  await page.locator('[data-mode=full][data-kind=exercise]').click()
  await deployBulwark(page)
  await page.locator('[data-cell="4"]').click()
  await page.locator('#orders [data-kind=guard]').click()
  await page.locator('#orders [data-kind=finish]').click()
  await expect(page.locator('#pt-score')).toHaveCount(0)
  await expect(page.locator('#game')).toHaveAttribute('data-seat', 'A')
  await expect(page.locator('[data-cell="2"]')).toHaveAttribute('data-ready', 'true')
  await page.locator('#orders [data-kind=pass]').click()
  await expect(page.locator('#pt-score')).toContainText('End turn')
  await page.click('#pt-leave')
  expect(errors).toEqual([])
})

test('leaving a started match for another mode records an interrupt first', async ({ page }) => {
  const errors = await boot(page)
  const before = await autosave(page)
  await openPlaytest(page)
  await page.click('#pt-skip')
  await page.locator('[data-mode=classic][data-kind=match]').click()
  await page.locator('[data-hand]').first().click()
  await page.locator('[data-legal=deploy]').first().click()
  await expect(page.locator('#game')).not.toHaveAttribute('data-revision', '0')
  await page.click('#navbuttons [data-do=menu]')
  await page.locator('[data-mode=reinforce][data-kind=exercise]').click()
  await expect(page.locator('#pt-score')).toContainText('left before a result')
  await expect(page.locator('#game')).toHaveAttribute('data-playtest', 'match')
  await page.click('#pt-skip-score')
  await expect(page.locator('.playtest-modes')).toBeVisible()
  await page.click('#pt-journal')
  await expect(page.locator('.journal')).toContainText('Interrupted')
  await expect(page.locator('.journal')).toContainText('Unscored')
  await page.click('#pt-journal-back')
  await page.click('#pt-exit-2')
  await expect(page.locator('#game')).not.toHaveAttribute('data-playtest', /.+/)
  expect(await autosave(page)).toBe(before)
  expect(errors).toEqual([])
})

test('Playtest can be entered and left during a replay and a pending reaction', async ({ page }) => {
  const errors = await boot(page)
  await page.locator('#navbuttons [data-do=menu]').click()
  await page.locator('#open').setInputFiles('tests/fixtures/relay-07.json')
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'replay')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '0')
  const replayStorage = await keptStorage(page)
  await openPlaytest(page)
  await page.click('#pt-skip')
  await page.locator('[data-mode=classic][data-kind=exercise]').click()
  await expect(page.locator('#game')).toHaveAttribute('data-playtest', 'exercise')
  await page.click('#navbuttons [data-do=menu]')
  await page.click('#pt-exit-2')
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'replay')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '0')
  expect(await keptStorage(page)).toEqual(replayStorage)
  for (let i = 0; i < 2; i++) await page.locator('[data-do=nextRound]').click()
  for (let i = 0; i < 3; i++) await page.locator('[data-do=step]').click()
  await page.locator('[data-do=fork]').click()
  await page.locator('#panel [data-do=as-A]').click()
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'reaction')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '15')
  await expect(page.locator('#orders [data-kind=react]')).toContainText('Cover Protocol')
  const pending = await keptStorage(page)
  await openPlaytest(page)
  await page.locator('[data-mode=classic][data-kind=exercise]').click()
  await expect(page.locator('#game')).toHaveAttribute('data-playtest', 'exercise')
  await expect(page.locator('#orders [data-kind=react]')).toHaveCount(0)
  await page.click('#navbuttons [data-do=menu]')
  await page.click('#pt-exit-2')
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'reaction')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '15')
  await expect(page.locator('#orders [data-kind=react]')).toContainText('Cover Protocol')
  await expect(page.locator('#orders [data-kind=decline]')).toBeVisible()
  expect(await keptStorage(page)).toEqual(pending)
  await shot(page, '06-reaction-restored.png')
  expect(errors).toEqual([])
})

test('skip still reveals the three choices when Playtest storage rejects writes', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (String(key).startsWith('command.playtest')) throw new DOMException('full', 'QuotaExceededError')
      return set.call(this, key, value)
    }
  })
  const errors = await boot(page, 390, 844)
  const before = await autosave(page)
  await openPlaytest(page)
  await page.click('#pt-skip')
  await expect(page.getByRole('button', { name: 'Quick deployment' })).toHaveCount(3)
  await expect(page.locator('.playtest-warning')).toBeVisible()
  expect(await autosave(page)).toBe(before)
  expect(errors).toEqual([])
})
