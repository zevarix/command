import {test,expect} from '@playwright/test'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import example from '../tests/fixtures/relay-07.json' with {type:'json'}

test('fresh games and rematches shuffle, but a refresh or explicit seed repeats the deal',async({page})=>{
 await page.context().setOffline(true)
 await page.addInitScript(()=>{
  const original=HTMLCanvasElement.prototype.getContext
  Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{value:function(id:string,...args:unknown[]){
   return id==='webgl2'?null:Reflect.apply(original,this,[id,...args])
  }})
 })
 const opening=async()=>{
  await expect(page.locator('#game')).toHaveAttribute('data-revision','0')
  await expect(page.locator('.handcard')).toHaveCount(4)
  return page.evaluate(()=>{
   const save=JSON.parse(localStorage.getItem('command.stargazer.autosave')!)
   return {seed:save.position.tape.setup.seed,initial:save.position.tape.initial,
    hand:Array.from(document.querySelectorAll('.handcard'),b=>b.getAttribute('aria-label'))}
  })
 }
 const menu=()=>page.locator('#navbuttons [data-do=menu]').click()
 const start=async(seed?:number)=>{
  await menu()
  const box=page.locator('#seed')
  await expect(box).toHaveValue('')
  await expect(box).toHaveAttribute('placeholder','Random')
  if(seed!==undefined)await box.fill(String(seed))
  await page.locator('#setup button[type=submit]').click()
  return opening()
 }
 const url=pathToFileURL(resolve('dist/Command.html')).href
 await page.goto(url)
 const first=await opening()
 expect(Number.isInteger(first.seed)).toBe(true)
 await page.reload()
 expect(await opening()).toEqual(first)
 const fresh=await start()
 expect(fresh.seed).not.toBe(first.seed)
 await page.goto(url+'?seed='+first.seed)
 expect(await opening()).toEqual(fresh)
 const fixed=await start(275)
 expect(fixed.seed).toBe(275)
 expect(await start(275)).toEqual(fixed)
 expect((await start(0)).seed).toBe(0)
 await menu()
 await page.locator('#open').setInputFiles('tests/fixtures/relay-07.json')
 await page.locator('#scrub').press('End')
 await page.locator('[data-do=return]').click()
 await page.locator('#veil [data-do=rematch]').click()
 const rematch=await opening()
 expect(rematch.seed).not.toBe(example.setup.seed)
 await page.reload()
 expect(await opening()).toEqual(rematch)
})
