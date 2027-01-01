import {readFileSync,writeFileSync} from 'node:fs'
const deps=JSON.parse(readFileSync('package.json','utf8')).dependencies
const notices=Object.entries(deps).map(([pkg,version])=>
 pkg+' '+version+'\n\n'+readFileSync('node_modules/'+pkg+'/LICENSE','utf8')
).join('\n\n')
writeFileSync('public/notices.txt',notices)
