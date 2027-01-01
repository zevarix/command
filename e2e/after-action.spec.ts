import {test,expect} from '@playwright/test'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {saveKey} from '../src/autosave'
import original from '../tests/fixtures/relay-07.json' with {type:'json'}

test('After Action Report links the right seat to the original move and a playable branch without overwriting the parent',async({page})=>{
  await page.context().setOffline(true)
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{value:function(id:string,...args:unknown[]){
      return id==='webgl2'?null:Reflect.apply(get,this,[id,...args])
    }})
  })
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href)
  await page.click('#navbuttons [data-do=menu]')
  await page.locator('#open').setInputFiles('tests/fixtures/relay-07.json')
  await page.click('.timeline [data-do=debrief]')
  const report=page.locator('#after-action')
  await expect(report).toContainText('After Action Report')
  await expect(report).toContainText('8 CP remained. 2 carried over and 6 expired')
  await expect(report).toContainText('Seat A passed.')
  await expect(report).toContainText('fire on G4')
  for(const [width,height] of [[320,568],[568,320],[1280,720]]){
    await page.setViewportSize({width,height})
    expect(await page.locator('#panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  }
  await page.click('[data-side=B]')
  await expect(report).toContainText('Seat B passed.')
  await expect(report).toContainText('3 damage before reactions against 2 HP')
  const attack=report.locator('[data-aar=attack]')
  await attack.locator('[data-aar-watch]').press('Enter')
  await expect(page.locator('#scrub')).toHaveValue('25')
  await page.click('.timeline [data-do=debrief]')
  await page.click('[data-side=B]')
  await attack.locator('[data-aar-try]').press('Enter')
  await expect(page.locator('#branch-roles')).toContainText('Branch at decision 25. Seat B acts next.')
  await page.click('[data-do=as-B]')
  await expect(page.locator('#game')).toHaveAttribute('data-revision','25')
  await page.locator('[data-cell="38"]').press('Enter')
  await page.locator('[data-cell="24"]').press('Enter')
  await expect(page.locator('#orders [data-kind=attack]').first()).toContainText('3 damage')
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)!),saveKey)
  expect(saved.original.tape).toEqual(original)
  expect(saved.position.tape.parent.revision).toBe(25)
})
