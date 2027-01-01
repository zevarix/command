import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'

test('tracked notices match the lockfile and preserve runtime licenses and helper notices',()=>{
 execFileSync(process.execPath,['scripts/notices.mjs','--check'])
 const read=(path:string)=>readFileSync(path,'utf8')
 const {packages}=JSON.parse(read('package-lock.json'))
 const notices=read('public/notices.txt')
 for(const name of [...Object.keys(packages[''].dependencies),'vite','rolldown']){
  const path='node_modules/'+name
  assert.ok(notices.includes(name+' '+packages[path].version+'\n')||
   notices.includes(name+' '+packages[path].version+' ('),name+' version')
  const text=name==='vite'
   ?read(path+'/LICENSE.md').split('# Licenses of bundled dependencies')[0]
   :read(path+'/LICENSE')
  assert.ok(notices.includes(text.trimEnd()),name+' license')
 }
})
