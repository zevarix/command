import type {Pack} from './types'
import {objectives} from './geometry'
import {pack} from './pack'
import {Match,type Transcript} from './replay'
import {mobile} from './rules/choices'
import {$,close,dialog,esc} from './ui'
import cover from '../tests/fixtures/relay-07.json' with {type:'json'}
import decline from '../tests/fixtures/relay-07-decline.json' with {type:'json'}

export function examplePair():[Match,Match]{
  return [Match.load(pack,cover as Transcript),Match.load(pack,decline as Transcript)]
}

function locations(pack:Pack){
  const sites=objectives(pack.map)
  const relay=sites.find(cell=>pack.map.tiles[cell]==='relay')??sites[0]
  const pos=(n:number)=>String.fromCharCode(65+n%pack.map.width)+(Math.floor(n/pack.map.width)+1)
  return {sites,relay,pos}
}

// Keep just the visible board, public totals and decision boundary. Never pass
// either recording's hand, deck order or hidden draws to the dialog.
function frame(game:Match,revision:number,pack:Pack){
  const {sites,pos}=locations(pack)
  const v=game.at(revision,'spectator')
  const seats=Object.fromEntries(Object.values(v.players).map(p=>[p.id,{
    cp:p.cp,vp:p.vp,hp:v.pieces.reduce((sum,u)=>sum+(u.owner===p.id?u.hp:0),0)
  }]))
  const control=Object.fromEntries(sites.map(cell=>{
    const piece=v.pieces.find(p=>p.cell===cell)
    return [pos(cell),piece&&mobile(pack.cards[piece.card])?piece.owner:null]
  }))
  return {revision,round:v.round,seats,control,pieces:v.pieces,outcome:v.outcome}
}
type Frame=ReturnType<typeof frame>

function line(game:Match,tape:Transcript,common:number,pack:Pack){
  const {relay}=locations(pack)
  const relayScores={A:0,B:0}
  for(let i=common;i<game.length;i++){
    if(!tape.steps[i].events.some(e=>e.kind==='score'&&e.cell===relay))continue
    const holder=game.at(i+1,'spectator').pieces.find(p=>p.cell===relay)?.owner
    if(holder==='A'||holder==='B')relayScores[holder]++
  }
  return {
    action:tape.steps[common]?.events[0]?.text,
    after:frame(game,Math.min(common+1,game.length),pack),
    latest:frame(game,game.length,pack),
    relayScores
  }
}

// A child can repeat the original's choices long after its declared fork.
// Rebuild both tapes before comparing orders. A parent tag alone proves neither
// an identical position nor when play actually diverged.
export function compare(original:Match,branch:Match){
  const a=original.exportPrivate(),b=branch.exportPrivate()
  const rules=original.contentPack()
  const left=Match.load(rules,a),right=Match.load(rules,b)
  if(a.initial!==b.initial||a.setup.seed!==b.setup.seed||a.setup.first!==b.setup.first||
      a.setup.seats.some((s,i)=>s.deck!==b.setup.seats[i].deck)){
    throw Error('Choose two recordings with the same opening.')
  }
  let common=0
  while(common<Math.min(left.length,right.length)){
    const x=a.steps[common],y=b.steps[common]
    if(x.command.seat!==y.command.seat||x.command.action!==y.command.action||x.hash!==y.hash)break
    common++
  }
  return {
    common,before:frame(left,common,rules),last:a.steps[common-1]?.events.at(-1)?.text,
    original:line(left,a,common,rules),branch:line(right,b,common,rules)
  }
}
type Comparison=ReturnType<typeof compare>

function remaining(f:Frame,seat:string){
  return f.pieces.filter(p=>p.owner===seat).length
}

function resultCard(label:string,line:Comparison['original'],pack:Pack){
  const {after,latest,action}=line
  const {outcome,seats,round}=latest
  const score=pack.rules.elimination?remaining(latest,'A')+'–'+remaining(latest,'B')+' in play':seats.A.vp+'–'+seats.B.vp
  const verdict=!outcome?'In progress':outcome.winner?outcome.winner+' wins':'Draw'
  return `<section><small>${label}</small><h3>${esc(action??'No next order')}</h3>
    <div><strong>${score}</strong><span>${esc(verdict)} · R${round}</span></div>
    <small>Decision ${after.revision} → ${latest.revision}</small></section>`
}
function impact(data:Comparison,pack:Pack){
  const {relay,pos}=locations(pack)
  const {original:a,branch:b}=data
  if(!a.action&&!b.action)return 'Both recordings contain exactly the same orders.'
  if(!a.action||!b.action)return 'One recording stops here. No different order has been played yet.'
  if(pack.rules.elimination)return 'Elimination compares remaining pieces, then total HP at the round cap.'
  const points=(s:typeof a.relayScores)=>s.A+' for A and '+s.B+' for B'
  const x=a.relayScores,y=b.relayScores
  if(!x.A&&!x.B&&!y.A&&!y.B)return 'Neither line scored at '+pos(relay)+' after the split.'
  if(!x.B&&!y.B||!x.A&&!y.A){
    const seat=x.A||y.A?'A':'B'
    return 'After the split, '+seat+' earned '+x[seat]+' VP at '+pos(relay)+' in the original and '+y[seat]+' VP in the branch.'
  }
  return 'VP from '+pos(relay)+' after the split · Original '+points(x)+' · Branch '+points(y)+'.'
}

function table(data:Comparison,stage:'after'|'latest',pack:Pack){
  const {sites,pos,relay}=locations(pack)
  const {before,original,branch}=data
  const frames=[before,original[stage],branch[stage]]
  const row=(title:string,read:(f:Frame)=>string)=>`<tr><th scope="row">${esc(title)}</th>${frames.map(f=>'<td>'+esc(read(f))+'</td>').join('')}</tr>`
  const rows:string[]=[]
  // Only shared pieces have a stable identity in both lines. Newly deployed
  // pieces on opposite branches can share an ID while being different cards.
  for(const unit of before.pieces){
    const hp=(f:Frame)=>f.pieces.find(u=>u.id===unit.id)?.hp??0
    if(hp(original.after)!==unit.hp||hp(branch.after)!==unit.hp){
      rows.push(row(pack.cards[unit.card].name+' HP · '+pos(unit.cell),f=>String(hp(f))))
    }
  }
  for(const key of ['hp','cp','vp'] as const){
    if(key==='vp'&&pack.rules.elimination){
      rows.push(row('In play · A / B',f=>remaining(f,'A')+' / '+remaining(f,'B')))
      continue
    }
    rows.push(row((key==='hp'?'Total HP':key.toUpperCase())+' · A / B',f=>f.seats.A[key]+' / '+f.seats.B[key]))
  }
  for(const cell of [relay,...sites.filter(n=>n!==relay)]){
    rows.push(row(pos(cell)+' control',f=>f.control[pos(cell)]??'Open'))
  }
  return `<table aria-label="${stage==='after'?'After next order':'Latest positions'} compared to the shared position">
    <thead><tr><th scope="col">Decision</th>${['Shared','Original','Branch'].map((heading,i)=>'<th scope="col">'+heading+'<br>'+frames[i].revision+'</th>').join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table>`
}

export function showComparison(original:Match,branch:Match,retry?:(common:number)=>void,returnToOriginal?:(common:number)=>void){
  const data=compare(original,branch),content=original.contentPack()
  const {before,common}=data
  dialog('Compare branches',`<div class="comparison">
    <small>Last shared decision ${common} · Round ${before.round}</small>
    <p>${esc(data.last??'Same opening position')}</p>
    <div class="compare-results">${resultCard('Original',data.original,content)}${resultCard('Branch',data.branch,content)}</div>
    <p>${esc(impact(data,content))}</p>
    <div class="compare-switch" role="group" aria-label="Positions to compare">
      <button data-compare="after" aria-pressed="true">After next order</button>
      <button data-compare="latest" aria-pressed="false">Latest positions</button>
    </div>
    <div data-compare-grid aria-live="polite">${table(data,'after',content)}</div>
    <footer>${retry&&!before.outcome?`<button data-compare="retry" class="primary">Branch again at ${common}</button>`:''}
    ${returnToOriginal?'<button data-compare="original">View original</button>':''}</footer>
  </div>`)
  const panel=$('panel')
  const button=(name:string)=>panel.querySelector<HTMLButtonElement>('[data-compare="'+name+'"]')
  for(const stage of ['after','latest'] as const){
    button(stage)!.onclick=()=>{
      button('after')!.setAttribute('aria-pressed',String(stage==='after'))
      button('latest')!.setAttribute('aria-pressed',String(stage==='latest'))
      panel.querySelector('[data-compare-grid]')!.innerHTML=table(data,stage,content)
    }
  }
  function wire(name:string,action?:(common:number)=>void){
    const btn=button(name)
    if(btn&&action)btn.onclick=()=>{close();action(common)}
  }
  wire('retry',retry)
  wire('original',returnToOriginal)
  panel.querySelector<HTMLButtonElement>('header button')?.focus({preventScroll:true})
}
