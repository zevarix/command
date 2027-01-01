// Publish only the split web client. The portable file and all test output stay outside this directory.
import {copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'

const site = 'artifacts/pages-site'
const revision = process.env.GITHUB_SHA || 'local'
if (!/^(?:local|[0-9a-f]{40})$/.test(revision)) throw Error('Unexpected web build revision')
rmSync(site, {recursive:true, force:true})
mkdirSync(site, {recursive:true})
for (const [folder, allowed] of Object.entries({
  assets: /\.(?:js|css|woff2)$/, art: /\.jpg$/, icons: /\.svg$/
})) {
  mkdirSync(site+'/'+folder)
  for (const entry of readdirSync('dist/'+folder, {withFileTypes:true})) {
    if (!entry.isFile() || !allowed.test(entry.name)) throw Error('Unexpected site file '+entry.name)
    const file = '/'+folder+'/'+entry.name
    copyFileSync('dist'+file,site+file)
  }
}
copyFileSync('dist/notices.txt', site+'/notices.txt')
const html = readFileSync('dist/index.html','utf8')
writeFileSync(site+'/index.html',html.replace('</head>',
  '  <meta name="command-revision" content="'+revision+'">\n</head>'))
