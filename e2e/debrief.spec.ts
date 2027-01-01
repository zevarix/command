import { test, expect, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Match, type Transcript } from '../src/replay'
import { pack } from '../src/pack'
import original from '../tests/fixtures/relay-07.json' with {type:'json'}
import { debrief } from '../src/debrief'
import { saveKey } from '../src/autosave'

const game=Match.load(pack,original as Transcript)
const rounds=debrief(game).rounds
const slot=(page:Page)=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)!),saveKey)

test.beforeEach(async({page})=>{
  await page.context().setOffline(true)
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{value:function(id:string,...args:unknown[]){
      return id==='webgl2'?null:Reflect.apply(get,this,[id,...args])
    }})
  })
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href)
  await page.click('#navbuttons [data-do=menu]')
  await page.locator('#open').setInputFiles('tests/fixtures/relay-07.json')
  await page.locator('#scrub').waitFor()
})

test('review only on request, watch each boundary and take command from a shared screen',async({page})=>{
  await expect(page.locator('#debrief')).toHaveCount(0)
  await page.click('[data-do=return]')
  await expect(page.locator('#veil')).toContainText('8 – 3')
  await page.locator('#veil [data-do=debrief]').press('Enter')
  const root=page.locator('#debrief')
  await expect(root).toContainText('Seat A wins')
  await expect(root.locator('[data-round-select]')).toHaveCount(rounds.length)
  await expect(root.locator('[data-round-select][aria-pressed=true]')).toBeFocused()
  await expect(root.locator('[data-try]').first()).toHaveAttribute('data-try','15')
  await expect(page.locator('[data-hand]')).toHaveCount(0)
  for(const [width,height] of [[320,568],[568,320],[768,1024],[1280,720]]){
    await page.setViewportSize({width,height})
    expect(await page.locator('#panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
    expect(await root.locator('button').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1))).toBe(true)
  }
  await root.locator('[data-side=B]').press('Space')
  await expect(root.locator('[data-try]').first()).toHaveAttribute('data-try','13')
  const r=rounds[1]
  await root.getByRole('button',{name:/Round 2, A/}).press('Enter')
  await expect(root.locator('.db-grid span')).toHaveCount(49)
  await root.getByRole('button',{name:'Watch round 2'}).press('Enter')
  await expect(page.locator('#scrub')).toHaveValue(String(r.start))
  await expect(page.locator('#scrub')).toBeFocused()
  await page.click('.timeline [data-do=debrief]')
  await expect(root.locator('[data-round-select="2"]')).toHaveAttribute('aria-pressed','true')
  await root.getByRole('button',{name:'View round end'}).click()
  await expect(page.locator('#scrub')).toHaveValue(String(r.end-1))
  await page.click('.timeline [data-do=debrief]')
  await root.locator('[data-watch="15"]').click()
  await expect(page.locator('#scrub')).toHaveValue('15')
  await page.click('.timeline [data-do=debrief]')
  await root.locator('[data-try="15"]').click()
  await page.click('[data-do=as-both]')
  await expect(page.locator('#game')).toHaveAttribute('data-phase','hidden')
  await expect(page.locator('[data-hand]')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#game')).toHaveAttribute('data-phase','hidden')
  await page.click('[data-do=reveal]')
  await expect(page.locator('#game')).toHaveAttribute('data-phase','reaction')
  await page.click('#orders [data-kind=decline]')
  const saved=await slot(page)
  expect(saved.original.tape).toEqual(original)
  expect(saved.position.revision).toEqual(16)
  await expect(page.locator('#game')).toHaveAttribute('data-phase','hidden')
})

test('a stale tab cannot replace a recording from Try or Customize rematch',async({page})=>{
  await page.click('[data-do=debrief]')
  const other=await slot(page)
  other.modes.B='easy'
  await page.evaluate(([k,v])=>localStorage.setItem(k,v),[saveKey,JSON.stringify(other)])
  await page.click('[data-try="15"]')
  await page.click('[data-do=as-A]')
  await expect(page.locator('#branch-roles [role=alert]')).toContainText('another tab')
  await page.click('[data-do=resume-review]')
  await page.click('[data-review=customize]')
  await page.click('#rematch [type=submit]')
  await expect(page.locator('#rematch [role=alert]')).toContainText('another tab')
  expect(await slot(page)).toEqual(other)
  await expect(page.locator('#scrub')).toHaveValue('0')
})

test('same deal with new rules preserves a restorable copy of the finished game',async({page})=>{
  await page.click('[data-do=debrief]')
  await page.click('[data-review=customize]')
  await page.fill('#rematch [name=goal]','12')
  await page.fill('#rematch [name=rounds]','20')
  await page.click('#rematch [type=submit]')
  await page.reload()
  const saved=await slot(page)
  expect(saved.position.tape.setup).toEqual(original.setup)
  expect(saved.position.tape.rules).toContain('skirmish.vp.12.20')
  const shelf=await page.evaluate(k=>Object.keys(localStorage).filter(n=>n.startsWith(k+'.shelf.')).map(n=>JSON.parse(localStorage.getItem(n)!)),saveKey)
  expect(shelf.some(e=>e.data.save.position.revision===game.length)).toBe(true)
})
