import {test,expect} from '@playwright/test'
import {readdirSync} from 'node:fs'
import {resolve,sep} from 'node:path'

test('Pages loads at the project subpath and shows its revision after refresh',async({page})=>{
  const root=resolve('artifacts/pages-site')
  const site='https://zevarix.github.io/command/'
  const files=new Set(readdirSync(root,{recursive:true,encoding:'utf8'}).map(s=>s.split(sep).join('/')))
  expect(files.has('Command.html')).toBe(false)
  expect(files.has('notices.txt')).toBe(true)
  const errors:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  // Fulfill the exact published paths locally. No request reaches GitHub during tests.
  await page.route('**/*',async route=>{
    const url=route.request().url()
    const file=url===site?'index.html':url.slice(site.length)
    if(!url.startsWith(site)||!files.has(file)){
      errors.push(url)
      return route.abort()
    }
    await route.fulfill({path:resolve(root,file)})
  })
  await page.goto(site)
  await expect(page.locator('.handcard')).toHaveCount(4)
  await page.locator('#navbuttons [data-do=manual]').click()
  await expect(page.locator('.catalog img')).toHaveCount(90)
  await page.locator('.catalog img').evaluateAll(imgs=>Promise.all(imgs.map(img=>{
    const card=img as HTMLImageElement
    card.loading='eager'
    return card.decode()
  })))
  await page.reload()
  await expect(page.locator('.tile')).toHaveCount(49)
  const revision=process.env.GITHUB_SHA||'local'
  await expect(page.locator('meta[name="command-revision"]')).toHaveAttribute('content',revision)
  await page.locator('[data-do=menu]').click()
  await expect(page.locator('#panel')).toContainText('Web build '+revision.slice(0,7))
  expect(errors).toEqual([])
})
