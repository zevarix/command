import {build} from 'esbuild'
import {copyFileSync,cpSync,mkdirSync,rmSync,readFileSync,writeFileSync} from 'node:fs'

const folder='artifacts/Command-Rooms'
rmSync(folder,{recursive:true,force:true})
mkdirSync(folder+'/artifacts',{recursive:true})
for(const client of ['room-site','pages-site']) {
  cpSync('artifacts/'+client,folder+'/artifacts/'+client,{recursive:true})
}
await build({entryPoints:['scripts/rooms.ts'],bundle:true,platform:'node',format:'esm',
  target:'node22',outfile:folder+'/rooms.mjs'})
copyFileSync('docs/rooms.md',folder+'/README.md')
const notices=readFileSync('public/notices.txt','utf8')+'\nesbuild (bundle helpers)\n\n'+
  readFileSync('node_modules/esbuild/LICENSE.md','utf8')
writeFileSync(folder+'/notices.txt',notices)
writeFileSync(folder+'/START-HERE.txt',`Command Rooms

1. Extract this whole folder and keep the files together.
2. In this folder, run node rooms.mjs with Node.js 22 or newer.
3. Open http://127.0.0.1:4179/ in two different browser profiles.
4. Choose the same content pack in both. Create a room and share its code,
   or select Find match in both browsers. These matches are unranked.

Use the same profile to reconnect. The host runs only on this computer.
Closing it ends all room games. Ctrl+C stops it. No account or key required.
See README.md for more on the rules, privacy and room limits.
`)
