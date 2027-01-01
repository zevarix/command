import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { capture, saveKey, type Save } from '../src/autosave'
import { choose } from '../src/bot'
import { pack, setup } from '../src/pack'
import { Match } from '../src/replay'
import { skirmishPack, victoryOptions } from '../src/victory'

const save = (page: Page) => page.evaluate(k => JSON.parse(localStorage.getItem(k)!) as Save, saveKey)
const badge = (page: Page) => page.locator('#hud .round small').first()
const pass = (page: Page) => page.click('#orders [data-kind=pass]')
const fits = async (page: Page) =>
  expect(await page.locator('#panel').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)

async function reveal(page: Page, seat: string) {
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'hidden')
  await expect(page.locator('[data-hand]')).toHaveCount(0)
  await expect(page.locator('#veil h1')).toContainText('player ' + seat)
  await page.click('#veil [data-do=reveal]')
}

async function menu(page: Page) {
  await page.click('#navbuttons [data-do=menu]')
  await page.click('#trial-shortcut')
  await page.selectOption('#setup [name=seatB]', 'human')
  await page.selectOption('#setup [name=initiative]', 'A')
  await page.fill('#seed', '3')
}

test.beforeEach(async ({page}) => {
  await page.context().setOffline(true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {value:function(id:string,...args:unknown[]) {
      return id === 'webgl2' ? null : Reflect.apply(get,this,[id,...args])
    }})
  })
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href)
})

test('Trial stays opt-in and compatible as armor, turn order and pack change', async ({page}) => {
  await page.setViewportSize({width:320, height:568})
  await page.click('#navbuttons [data-do=menu]')
  const box = page.locator('#setup [name=balance]')
  const help = page.locator('#trial-help')
  await expect(box).not.toBeChecked()
  await page.selectOption('[name=armor]', 'facing')
  await page.click('#trial-shortcut')
  await expect(box).toBeChecked()
  await expect(page.locator('[name=armor]')).toHaveValue('standard')
  await expect(page.locator('[name=turns]')).toHaveValue('full')
  await page.selectOption('[name=initiative]', 'B')
  await expect(help).toContainText(/Seat A.*6 CP/)
  await page.selectOption('[name=victory]', 'elimination')
  await expect(help).toContainText(/Seat A.*Guard.*entire match/)
  await page.selectOption('[name=pack]', 'command.cloudbreak')
  await expect(box).toBeChecked()
  await expect(page.locator('[name=victory]')).toHaveValue('elimination')
  await expect(help).toContainText('No CP bonus')
  await fits(page)
  await page.selectOption('[name=armor]', 'facing')
  await expect(box).toBeDisabled()
  await expect(box).not.toBeChecked()
  await page.selectOption('[name=armor]', 'standard')
  await box.check()
  await page.selectOption('[name=turns]', 'classic')
  await expect(box).toBeHidden()
  await expect(box).not.toBeChecked()
  await page.selectOption('[name=turns]', 'full')
  await expect(box).not.toBeChecked()
  await page.selectOption('[name=initiative]', 'A')
  await page.click('#setup [type=submit]')
  await expect(page.locator('#game')).toHaveAttribute('data-balance','false')
  expect((await save(page)).position.tape.rules).not.toContain('.balance')
})

test('Windward grants the second player 7 CP and limits both deployment rows after refresh', async ({page}) => {
  await menu(page)
  await page.selectOption('[name=pack]', 'command.cloudbreak')
  await page.selectOption('[name=initiative]', 'B')
  await expect(page.locator('#trial-help')).toContainText(/Seat A.*7 CP.*B, C, E and F/)
  await page.click('#setup [type=submit]')
  await reveal(page, 'B')
  await expect(page.locator('#power strong')).toHaveText('5')
  const cells = () => page.locator('[data-legal=deploy]').evaluateAll(tiles =>
    tiles.map(el => Number(el.getAttribute('data-cell'))).sort((a,b) => a-b))
  await page.locator('[data-hand]').first().click()
  expect(await cells()).toEqual([29,30,32,33])
  await pass(page)
  const original = await save(page)
  expect(original.position.tape.rules).toContain('.turns.full.balance1')
  await page.reload()
  await reveal(page,'A')
  expect(await save(page)).toEqual(original)
  await expect(badge(page)).toHaveText('Trial')
  await expect(page.locator('#power strong')).toHaveText('7')
  await page.locator('[data-hand]').first().click()
  expect(await cells()).toEqual([1,2,4,5])
  await page.locator('[data-cell="2"]').press('Enter')
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '2')
  await expect(page.locator('#game')).toHaveAttribute('data-seat', 'A')
})

test('Hotseat pair preserves the finished game and exact deal, hides hands and shares only feedback', async ({page}) => {
  await page.setViewportSize({width:320,height:568})
  await menu(page)
  await page.fill('[name=rounds]', '1')
  await page.click('#setup [type=submit]')
  await expect(page.locator('#game')).toHaveAttribute('data-balance', 'true')
  await expect(page.locator('#power strong')).toHaveText('5')
  const hand = () => page.locator('[data-hand] .cardtitle b').allTextContents()
  const dealt = await hand()
  expect(dealt).toHaveLength(4)
  await pass(page)
  await reveal(page,'B')
  await expect(page.locator('#power strong')).toHaveText('6')
  await pass(page)
  await expect(page.locator('#game')).toHaveAttribute('data-phase','finished')
  const original = await save(page)
  const tape = original.position.tape
  await page.click('#veil [data-do=pair]')
  await fits(page)
  await page.selectOption('#pair-feedback [name=combos]', 'sometimes')
  await page.selectOption('#pair-feedback [name=counterplay]', 'yes')
  const pending = page.waitForEvent('download')
  await page.click('#save-feedback')
  const download = await pending
  expect(download.suggestedFilename()).toMatch(/^Command-trial-.*\.json$/)
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toEqual({
    rules:tape.rules.split('@')[0], map:'relay-07', first:'A', controllers:original.modes,
    decks:['response','security'], winner:'draw', rounds:1, combos:'sometimes', counterplay:'yes'
  })
  await page.click('#swap-sides')
  await reveal(page,'A')
  expect(await hand()).toEqual(dealt)
  expect((await save(page)).position.tape).toEqual({...tape, steps:[]})
  const shelf = await page.evaluate(k => Object.keys(localStorage).filter(n => n.startsWith(k+'.shelf.'))
    .map(n => JSON.parse(localStorage.getItem(n)!).data.save),saveKey)
  expect(shelf).toContainEqual(original)
})

test('Elimination shows automatic protection before the shot and remembers its use through refresh', async ({page}) => {
  const rules = skirmishPack(pack, {...victoryOptions(pack), mode:'elimination', rounds:20}, 'full', true)
  const match = new Match(rules, setup(5))
  while (match.length < 19) {
    const view = match.view()
    match.play({seat:view.self, revision:view.revision, action:choose(rules,view).id})
  }
  const shot = match.view().legal.find(a => a.kind === 'attack' && a.autoGuard)!
  expect(shot.damage).toBe(2)
  const before = capture({game:match, modes:{A:'human', B:'human'}})
  await page.evaluate(([key,value]) => localStorage.setItem(key,value), [saveKey,JSON.stringify(before)])
  await page.reload()
  await reveal(page,'A')
  await expect(badge(page)).toHaveText('Guard B')
  await page.locator('[data-cell="'+shot.cell+'"]').press('Enter')
  await expect(page.locator('#ticker')).toContainText('Auto Guard −1')
  const attack = page.locator('#orders [data-kind=attack]').first()
  await expect(attack).toContainText('2 damage')
  await attack.click()
  await reveal(page,'B')
  await expect(page.locator('#ticker')).toContainText('Auto Guard −1')
  await expect(badge(page)).toHaveText('Spent B')
  await page.reload()
  await reveal(page,'B')
  await expect(badge(page)).toHaveText('Spent B')
  await expect(page.locator('#orders [data-kind=decline]')).toContainText('2 DMG')
})

test('Solo swap puts Tactical in the opening seat with the same deal and gives the player the second turn', async ({page}) => {
  await menu(page)
  await page.selectOption('#setup [name=seatB]', 'standard')
  await page.fill('[name=rounds]', '1')
  await page.click('#setup [type=submit]')
  await pass(page)
  const board = page.locator('#game')
  await expect(board).toHaveAttribute('data-phase','finished',{timeout:20000})
  const previous = await save(page)
  expect(previous.modes).toEqual({A:'human',B:'standard'})
  await page.click('#veil [data-do=pair]')
  await page.click('#swap-sides')
  await expect(board).toHaveAttribute('data-seat','B',{timeout:20000})
  await expect(board).toHaveAttribute('data-phase','turn')
  await expect(page.locator('#power strong')).toHaveText('6')
  await expect(page.locator('[data-hand]')).toHaveCount(4)
  const paired = await save(page)
  expect(paired.modes).toEqual({A:'standard',B:'human'})
  expect(paired.position.tape.setup).toEqual(previous.position.tape.setup)
  expect(paired.position.tape.rules).toEqual(previous.position.tape.rules)
  expect(paired.position.tape.initial).toEqual(previous.position.tape.initial)
  const steps = paired.position.tape.steps
  expect(steps.length).toBeGreaterThan(0)
  expect(steps.every(step => step.command.seat === 'A')).toBe(true)
})
