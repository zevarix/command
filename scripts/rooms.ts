import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {startHost} from '../src/connected/host'
if(import.meta.url.endsWith('/rooms.mjs')) process.chdir(fileURLToPath(new URL('.',import.meta.url)))
for(const name of ['room-site','pages-site']){
  if(!existsSync('artifacts/'+name+'/index.html'))throw Error('Missing client. Extract the entire room download or use npm run rooms.')
}
const host=await startHost({port:4179,onReport:r=>console.log('Local report',r)})
console.log('Command · Unranked rooms · Open in two separate browser profiles\n'+host.origin+'/')
console.log('This host keeps matches only in memory. Press Ctrl+C to close it.')
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>void host.close())
