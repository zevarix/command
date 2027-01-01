import {expect,test} from '@playwright/test'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'

const root=resolve('artifacts/pages-site')
const site='https://zevarix.github.io/command/'
const project='https://aaaaaaaaaaaaaaaaaaaa.supabase.co'

for(const enabled of [false,true])test('Pilot '+(enabled?'requires explicit sign-in and handles revocation':'stays closed, offline and usable at phone width'),async({page})=>{
  const errors:string[]=[],requests:string[]=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.setViewportSize({width:320,height:730})
  await page.route('**/*',async route=>{
    const req=route.request()
    const url=req.url()
    if(url===site+'rooms/'){
      let html=readFileSync(root+'/rooms/index.html','utf8')
      if(enabled)html=html.replace("connect-src 'none'",'connect-src '+project)
        .replace('content="" data-key=""','content="'+project+'" data-key="test"')
      return route.fulfill({contentType:'text/html',body:html})
    }
    if(url.startsWith(site))return route.fulfill({path:root+'/'+url.slice(site.length)})
    requests.push(url)
    if(!enabled||!url.startsWith(project+'/'))return route.abort()
    const headers={'Access-Control-Allow-Origin':'https://zevarix.github.io',
      'Access-Control-Allow-Headers':'authorization, content-type, apikey','Access-Control-Allow-Methods':'POST'}
    if(req.method()==='OPTIONS')return route.fulfill({headers,status:204})
    if(url.endsWith('grant_type=password'))return route.fulfill({headers,json:{access_token:'pilot-test'}})
    expect(req.headers().authorization).toBe('Bearer pilot-test')
    if(url.endsWith('scope=local'))return route.fulfill({headers,status:204})
    expect(req.postDataJSON()).toEqual({type:'read'})
    return route.fulfill({headers,status:403,json:{error:'Denied'}})
  })
  await page.goto(site+'rooms/')
  await expect(page.locator('.pilot h1')).toContainText(enabled?'Return to your seat':'Online rooms are closed')
  expect(requests).toEqual([])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
  await expect(page.getByText('Play offline')).toHaveAttribute('href','../')
  if(enabled){
    await page.fill('#email','tester@example.invalid')
    await page.fill('#password','test-password')
    await page.getByRole('button',{name:'Sign in'}).click()
    await expect(page.locator('#notice')).toContainText('Pilot access expired')
    await expect(page.locator('.duel')).toHaveCount(0)
    expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie])).toEqual([0,0,''])
    await page.getByRole('button',{name:'Sign out'}).click()
    await expect(page.locator('#signin')).toBeVisible()
    expect(requests.some(u=>u.endsWith('scope=local'))).toBeTruthy()
  }else await expect(page.locator('form')).toHaveCount(0)
  expect(errors).toEqual([])
})
