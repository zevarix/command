import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'
import { $,icon,tool,cardFace,showManual,inspect,dialog,close,pos,mark,esc,pad,art } from './ui'
import { pack, setup, names } from './pack'
import { Match } from './replay'
import { choose } from './bot'
import { table } from './table'
import type { Action, Observation, Seat } from './types'

type Mode='human'|'easy'|'standard'
type Modes=Record<string,Mode>
const panel=$('panel') as HTMLDialogElement
const map=table(pick)
let game=new Match(pack,setup(275)), modes:Modes={A:'human',B:'standard'}
let perspective='A', hidden=false, cardIndex:number|null=0, tile:number|null=null
let replay:number|null=null, running=false, speed=1, original:Match|undefined
let timer:number|undefined,sound=false, audio:AudioContext|undefined
let v:Observation, options:Action[]=[], ready:Action[]=[], preview:Observation|undefined, start:Action|undefined
const live=()=>replay===null&&!game.result
const canPlay=()=>live()&&!hidden&&modes[game.decision]==='human'
const hotseat=()=>Object.values(modes).every(m=>m==='human')
const piece=(id?:string)=>v.pieces.find(p=>p.id===id)
const here=(n:number|null)=>v.pieces.find(p=>p.cell===n)
const title=(seat:string)=>names[v.players[seat].deck]
const roundName=()=>game.branch?'Unranked branch':hotseat()?'Local hotseat':Object.values(modes).every(m=>m!=='human')?'AI exhibition':'Skirmish'
const actionBtn=(a:Action,label=a.label,style='',title=label)=>`<button title="${esc(title)}" data-action="${a.id}" data-kind="${a.kind}" class="${style}">${esc(label)}</button>`
const button=(key:string,label:string,style='')=>`<button class="${style}" data-do="${key}">${label}</button>`
const bindings={left:['left','Rotate left'],right:['right','Rotate right'],in:['zoom','Zoom in'],out:['minus','Zoom out'],top:['top','Overhead view'],reset:['reset','Reset view']}
$('camera').innerHTML=map.has3d?Object.entries(bindings).map(([k,[s,l]])=>tool('cam-'+k,s,l)).join(''):'<small>2D overhead</small>'
function soundEffect(hit:boolean){
 if(!sound)return
 try {
  audio??=new AudioContext()
  const o=audio.createOscillator(),g=audio.createGain(),now=audio.currentTime
  o.type=hit?'sawtooth':'sine';o.frequency.setValueAtTime(hit?148:720,now)
  o.frequency.exponentialRampToValueAtTime(hit?33:400,now+.11)
  g.gain.setValueAtTime(.045,now);g.gain.exponentialRampToValueAtTime(.0001,now+.14)
  o.connect(g).connect(audio.destination);o.start();o.stop(now+.15)
 }catch{sound=false}
}
function sky(){
 const c=$('stars') as HTMLCanvasElement
 c.width=innerWidth;c.height=innerHeight
 const ctx=c.getContext('2d')!
 for(let i=0;i<c.width*c.height/1300;i++){
  const x=Math.random()*c.width,y=Math.random()*c.height,r=Math.random()
  ctx.fillStyle='rgba(182,218,255,'+r*.55+')';ctx.fillRect(x,y,r*1.5,r*1.5)
  if(r>.985){ctx.fillRect(x-1.5,y+.7,4.5,.4);ctx.fillRect(x+.7,y-1.5,.4,4.5)}
 }
}
sky();window.addEventListener('resize',sky)

function schedule(){
 clearTimeout(timer)
 if(hidden||panel.open||document.hidden)return
 if(replay!==null&&running){
  if(replay>=game.length){running=false;return}
  timer=window.setTimeout(()=>{if(replay!==null){replay++;if(replay===game.length)running=false;draw()}},850/speed)
 }else if(live()&&!canPlay()){
  timer=window.setTimeout(()=>{
   if(panel.open||hidden||!live())return
   const bot=game.view(),mode=modes[bot.self]
   if(mode!=='human')play(choose(pack,bot,mode))
  },modes.A!=='human'&&modes.B!=='human'?520:670)
 }
}
document.addEventListener('visibilitychange',schedule)
panel.addEventListener('close',()=>{if(!panel.open)panel.replaceChildren();schedule()})
function nextView(){
 const humans=Object.keys(modes).filter(id=>modes[id]==='human')
 if(!humans.includes(perspective))perspective=humans[0]??'spectator'
 if(hotseat()&&!game.result&&game.decision!==perspective)hidden=true
 if(canPlay())perspective=game.decision
}
function play(a:Action){
 if(!live())return
 const implicit=!!(start&&preview?.legal.includes(a))
 if(implicit)game.playUnit(start!,a)
 else game.play({seat:game.decision,revision:game.length,action:a.id})
 soundEffect(a.kind==='attack')
 tile=null;cardIndex=null
 nextView();draw(implicit)
}
// Selection is local. Until an order is issued the recording, seat and resources stay untouched.
function focusUnit(cell:number){
 if(!canPlay()||!ready.some(a=>a.cell===cell))return
 tile=cell;cardIndex=null;draw()
}
function cycle(direction:number){
 if(!ready.length||!canPlay())return
 const i=ready.findIndex(a=>a.cell===tile)
 const next=i<0?0:cardIndex!==null?i:(i+direction+ready.length)%ready.length
 focusUnit(ready[next].cell!)
}
function pick(cell:number){
 if(hidden||game.result&&replay===null)return
 const matches=options.filter(a=>a.cell===cell)
 const switchable=ready.some(a=>a.cell===cell)
 if(matches.length&&canPlay()){
  // A friendly piece may be both a support target and a unit we can command.
  // Never spend AP on that ambiguous click.
  const alternate=switchable&&!!start
  if(!alternate&&matches.length===1&&matches[0].kind!=='attack'&&!(matches[0].kind==='ability'&&here(cell))){play(matches[0]);return}
  const combat=matches.some(a=>a.kind==='attack')
  dialog('Target '+pos(cell),`<section class="choices">${alternate?`<button data-do="focus-unit" data-cell-id="${cell}" class="primary">Select ${esc(pack.cards[here(cell)!.card].name)}</button>`:''}${matches.map(a=>{
    const victim=piece(a.secondary)
    return actionBtn(a,a.label+(a.damage?' · '+a.damage+' damage':'')+(victim?' + 1 to '+pack.cards[victim.card].name+' '+pos(victim.cell):''),alternate?'':'primary')
  }).join('')}${combat?'<p>Damage shown before any opposing reaction.</p>':alternate?'<p>Switch units for free or spend 1 AP on this ally.</p>':''}</section>`);return
 }
 if(switchable){focusUnit(cell);return}
 const target=here(cell)
 if(target&&(ready.length||v.activation||v.pending||!canPlay())){
  inspect(target.card,target,target.id===v.activation?.piece)
  return
 }
 if(v.activation||v.pending||!canPlay()||start)return
 if(ready.length){cardIndex=null;draw();return}
 tile=target?cell:null;cardIndex=null;draw()
}
function selectCard(i:number){
 if(!v.hand[i]||hidden||game.result&&replay===null)return
 if(!canPlay()||v.activation||v.pending||cardIndex===i){inspect(v.hand[i]);return}
 if(!ready.length)tile=null
 cardIndex=i;draw()
}
function seatHUD(id:string){
 const p=v.players[id],idx=modes[id]==='human'?(hotseat()?'Player '+id:'You'):modes[id]==='easy'?'AI · Cadet':'AI · Tactical'
 return `<div class="commander ${id} ${v.decision===id?'turn':''}">
  <div class="crest">${mark(p.deck)}</div>
  <div class="identityLine"><b>${title(id)}</b><small>${idx} · ${p.cp} CP · ${p.handCount} cards</small></div>
  <div class="score">${p.vp}<small> VP</small></div></div>`
}
function draw(implicit=false){
 const viewing=replay!==null
 v=game.at(replay??game.length,hidden?'spectator':perspective)
 const my=viewing?v.players[v.decision]:v.players[v.self]??v.players[v.decision],active=canPlay()
 const legal=active?v.legal:[]
 ready=legal.filter(a=>a.kind==='activate')
 if(ready.length&&!ready.some(a=>a.cell===tile))tile=ready[0].cell!
 const chosen=cardIndex!==null?pack.cards[v.hand[cardIndex]]:undefined
 start=chosen?undefined:ready.find(a=>a.cell===tile)
 preview=start?game.previewUnit(start):undefined
 const subject=piece(v.pending?.target??v.activation?.piece)??(chosen?undefined:here(tile))
 const card=subject?pack.cards[subject.card]:chosen
 const pass=legal.find(a=>a.kind==='pass')
 const playable=new Set(legal.filter(a=>a.kind==='deploy'||a.kind==='tactic').map(a=>a.card))
 const unit=preview?.activation??v.activation
 const orders=preview?.legal??legal
 const targets=orders.filter(a=>a.cell!==undefined&&(
   chosen&&(a.kind==='deploy'||a.kind==='tactic')&&a.card===chosen.id||
   unit&&!v.pending&&['attack','move','ability'].includes(a.kind)&&a.cell!==subject?.cell))
 options=targets
 const focus=subject?.cell??null
 const log=game.events(replay??game.length)
 const msg=log.at(-1)?.text
 const caption=viewing?'Replay':game.result?'Match complete':active?v.pending?'React now':'Your turn':hidden?'Handoff':'AI turn'
 $('game').dataset.phase=viewing?'replay':game.result?'finished':hidden?'hidden':!active?'bot':v.pending?'reaction':v.activation?'activation':'turn'
 $('game').dataset.revision=String(v.revision)
 $('game').dataset.round=String(v.round)
 $('game').dataset.seat=v.decision
 $('hud').innerHTML=seatHUD('A')+`<div class="round"><small>Round</small><b>${pad(v.round)}<span> / 08</span></b></div>`+seatHUD('B')
 $('navbuttons').innerHTML=tool('manual','book','Field manual',true)+tool('log','history','Match log')+tool('menu','menu','Game menu')
 $('left').innerHTML=`<div class="kicker"><i></i>${roundName()}</div><h1>Relay Station <span>07</span></h1>
  ${card?`<button class="inspect" aria-label="Inspect ${esc(card.name)}" data-card="${card.id}" data-piece="${subject?.id??''}">${cardFace(card,subject,!!subject&&v.activation?.piece===subject.id)}</button>`:
    `<div class="mission"><small>Mission</small><h2>Control the relays</h2><p>Hold a gold tile at round end for <b>1 VP</b>. The center also grants <b>+1 CP</b> next round.</p><p>Reach 8 VP or lead after 8 rounds.</p></div>`}
  ${tool('manual','book','How to play',true)}`
 $('right').innerHTML=`<div class="objective"><small>${icon('aim')} Victory target</small><h2>First to 8 VP</h2>
  <div class="sites">${pack.map.tiles.map((t,n)=>['objective','relay'].includes(t)?`<div class="${here(n)?.owner??''}"><i>${t==='relay'?'✦':'◇'}</i><strong>${pos(n)}</strong><small>${here(n)?'Seat '+here(n)!.owner:t==='relay'?'+1 CP':'Open'}</small></div>`:'').join('')}</div>
  <p>Each held site scores 1 VP at round end.</p></div>
  <div class="recent"><button data-do="log">${icon('log')} Battle log</button>
  ${log.length?log.slice(-3).map(e=>`<p>${esc(e.text)}</p>`).join(''):'<p>Simulation ready.</p><p>Seat '+v.first+' has initiative.</p>'}</div>`
 $('power').innerHTML=`<small>${icon('bolt')} ${viewing?'Seat '+v.decision+' · CP':'Command points'}</small><div><strong>${my.cp}</strong><div class="battery">${Array.from({length:8},(_,i)=>`<i class="${i<my.cp?'lit':''}"></i>`).join('')}</div></div>
 <small>${icon('deck')} ${my.pileCount} in deck &nbsp; · &nbsp; ${my.discard.length} spent</small>`
 const hand=$('hand'),scroll=hand.scrollLeft
 hand.innerHTML=v.hand.map((id,i)=>{
  const c=pack.cards[id]
  const status=active&&v.activation&&!v.pending?'Inspect':c.effect==='cover'?'Reaction':c.cost>my.cp?'Need CP':!legal.some(a=>a.card===id)&&active&&!v.activation?'No target':c.type
  return `<button data-hand="${i}" data-playable="${playable.has(id)}" aria-label="${esc(c.name)} · ${c.cost} CP · ${status}" aria-pressed="${cardIndex===i}" class="handcard ${c.faction} ${c.cost>my.cp?'costly':''}" style="--offset:${i-(v.hand.length-1)/2}">
   <img src="${art(c.art)}" alt=""><em class="price">${c.cost}</em><div class="cardtitle"><small>${mark(c.faction)}${status}</small><b>${esc(c.name)}</b></div></button>`
 }).join('')||`<small>${hidden?'':'No cards in view'}</small>`
 hand.scrollLeft=scroll
 let prompt=msg??'Waiting for orders',buttons='',unitLabel='',cycleButton=''
 let heading=viewing?'Playback':v.pending?'Response':v.activation?'Unit orders':v.passes?'Opponent passed':'Orders'
 if(viewing){
  const at=replay!
  buttons=tool('back','left','Previous decision')+tool('toggle',running?'pause':'play',running?'Pause':'Play')+tool('step','right','Next decision')+button('speed',speed+'×')
  prompt=msg??'Deployment begins'
  hand.innerHTML=`<div class="timeline"><small>Decision ${at} / ${game.length} · Seat ${v.decision}</small>
    <input aria-label="Decision" type="range" id="scrub" min="0" max="${game.length}" value="${at}">
    <div>${button('prevRound','Previous round')}${button('nextRound','Next round')}${!v.outcome?button('fork','Take Command','primary'):''}${button('return','Exit replay')}</div></div>`
  $('scrub').onpointerdown=()=>{running=false;clearTimeout(timer)}
  $('scrub').onchange=e=>seek(+(e.target as HTMLInputElement).value)
  $('scrub').onpointerup=()=>{if(replay!==null)seek(+($('scrub') as HTMLInputElement).value)}
 }else if(active&&v.pending){
  prompt=pack.cards[piece(v.pending.attacker)!.card].name+' → '+card!.name+' · '+v.pending.damage+' damage'
  // Two adjacent passive protectors consume the same seat reaction and carry
  // no per-source cost. Present one equivalent choice, keeping the recorded ID.
  const choices=legal.filter((a,i,all)=>a.kind!=='react'||!!a.card||all.findIndex(b=>b.kind==='react'&&!b.card&&b.label===a.label&&b.damage===a.damage)===i)
  buttons=choices.map(a=>actionBtn(a,a.label+' · '+a.damage+' DMG',a.kind==='react'?'primary':'')).join('')
 }else if(active){
  if(unit){
   unitLabel=card!.name+' · '+pos(focus!)
   const move=targets.some(a=>a.kind==='move')
   const attack=targets.some(a=>a.kind==='attack')
   const ability=targets.find(a=>a.kind==='ability')
   const guard=orders.some(a=>a.kind==='guard')
   const assist=ability?.label.startsWith('Create ')?'Build on green · 1 CP':ability?.label+' on green'
   const mark=attack&&ability?.label==='Mark'
   const choices=[move&&'Move to a blue tile',attack&&(mark?'Attack or mark':'Attack red targets'),ability&&!mark&&assist]
   prompt=choices.filter(Boolean).join(' · ')
   const actions=orders.filter(a=>a.kind==='guard'||(a.kind==='finish'&&!start)||(a.kind==='ability'&&a.cell===focus))
   if(!targets.length)prompt=!actions.length?'No orders here · Switch units or pass':actions.length===1&&!guard?(actions[0].kind==='finish'?'Finish this unit’s turn':actions[0].label):
    actions.map(a=>a.kind==='guard'?'Guard to block 1 damage':a.kind==='finish'?'finish early':a.label).join(' or ')
   buttons=actions.map(a=>actionBtn(a,a.kind==='finish'?'Finish':a.label,!targets.length&&(a.kind==='guard'||actions.length===1)?'primary':'')).join('')
  }else{
   const other=ready.length?'return to your unit':playable.size?'choose a playable card':'pass to continue'
   prompt=chosen?targets.length?(chosen.type==='tactic'?'Choose a green target':'Deploy '+chosen.name+' on a + tile'):
    chosen.cost>my.cp?'Need '+(chosen.cost-my.cp)+' more CP · '+other:chosen.effect==='cover'?'Reaction only · '+other:'No target · '+other:
    (subject?(subject.owner===v.self?'Ready next round':'Enemy '+card!.name)+' · ':'')+'Choose a card to play'
   if(card)buttons+=tool('inspect','info','Inspect card')
  }
  if(ready.length>1||chosen&&ready.length){
   const label=chosen?'Back to unit':'Next unit'
   cycleButton=`<button data-do="next-unit" title="${label} (N) · Previous (Q)" aria-label="${label}" aria-keyshortcuts="N E"><b>${label}</b>${icon('next')}</button>`
  }
  if(pass){
   const only=legal.length===1
   const end=v.passes>0
   const consequence=end?'Score held sites and end the round':'If your opponent passes too, held sites score'
   if(only)prompt=end?'No orders left · End round to score held sites':'No orders left · Pass to your opponent'
   if(!end&&!only)heading=ready.length?ready.length+' ready · '+(playable.size?v.hand.filter(id=>playable.has(id)).length+' playable cards':'No card plays'):'Play a card'
   if(only&&!end)heading='Two passes score'
   buttons+=actionBtn(pass,end?'End round':'Pass',only?'primary':'',consequence)
  }
 }else if(!viewing&&!game.result){buttons='<span class="thinking">•••</span>'}
 const ticker=$('ticker')
 ticker.classList.toggle('steering',!!(unitLabel||cycleButton))
 ticker.innerHTML=`<small class="${v.decision}">${caption}${unitLabel?'<strong>'+unit!.ap+' AP</strong>':''}</small><div>${unitLabel?'<b>'+esc(unitLabel)+'</b>':''}<span>${esc(prompt)}</span></div>${cycleButton}`
 const orderMarkup=`<small>${heading}</small><div>${buttons}</div>`
 if(!viewing||$('orders').dataset.markup!==orderMarkup)$('orders').innerHTML=orderMarkup
 $('orders').dataset.markup=orderMarkup
 $('veil').innerHTML=hidden?`<div><small>Private hand · Hotseat</small><h1>Pass to player ${game.decision}</h1><p>${title(game.decision)}</p>${button('reveal','Reveal hand','primary')}</div>`:
 game.result&&!viewing?`<div><small>${esc(game.result.reason)} · Round ${v.round}</small><h1>${game.result.winner?title(game.result.winner)+' wins':'Draw'}</h1><h2>${v.players.A.vp} – ${v.players.B.vp}</h2>
 ${button('replay','Watch replay','primary')}${button('rematch','Rematch')}${button('menu','Game menu')}${button('export','Save private replay')}</div>`:''
 $('game').classList.toggle('covered',hidden)
 for(const id of ['table','console','navbuttons'])$(id).inert=hidden||!!game.result&&!viewing
 map.render(v,focus,targets,ready,implicit);schedule()
}
function seek(n:number){
 running=false;replay=Math.max(0,Math.min(game.length,n));tile=null;cardIndex=null;draw()
}
function restart(m:Match,controllers:Modes,branch=false){
 if(!branch)original=undefined
 game=m;modes=controllers;hidden=false;perspective='A';replay=null;running=false;tile=null;cardIndex=null
 nextView()
 if(canPlay()&&!game.length)cardIndex=0
 close();draw()
}
function download(){
 if(hotseat()&&live())return
 const url=URL.createObjectURL(new Blob([JSON.stringify(game.exportPrivate())],{type:'application/json'}))
 const a=document.createElement('a');a.href=url;a.download='Command-'+game.id+'.private.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),10000)
}
function menu(){
 const settings=game.exportPrivate().setup
 const select=(key:string,items:Record<string,string>,value:string)=>`<select name="${key}" aria-label="${key}">${Object.entries(items).map(([k,label])=>`<option value="${k}" ${k===value?'selected':''}>${label}</option>`).join('')}</select>`
 const players={human:'Human',easy:'AI · Cadet',standard:'AI · Tactical'}
 dialog('Game menu',`<form id="setup"><div class="menurow"><b>Local skirmish</b>${tool('sound',sound?'sound':'mute',sound?'Sound on':'Sound off',true)}</div>
 ${settings.seats.map(s=>`<div class="menurow"><b class="${s.id}">Seat ${s.id}</b>${select('deck'+s.id,{response:names.response,security:names.security},s.deck)}${select('seat'+s.id,players,modes[s.id])}</div>`).join('')}
 <div class="menurow"><label>Seed <input id="seed" name="seed" type="number" required min="0" max="4294967295" value="${hotseat()&&live()?Math.floor(Math.random()*100000):settings.seed}"></label>${button('random','Shuffle')}
 ${select('initiative',{A:'A first',B:'B first'},settings.first)}</div>
 <button type="submit" class="primary">${live()&&game.length?'Replace current match':'Start match'}</button>
 <p>Use two human seats for pass-and-play. New matches replace unsaved progress.</p></form>
 <section class="files">${button('manual','Field manual')}${button('log','Battle log')}${game.result?button('replay','Watch replay'):''}
 ${hotseat()&&live()?'':button('export','Save private recording')}${original?button('original','Return to original'):''}
 <label>Open recording<input type="file" id="open" accept=".json"></label>
 <p>Private files include both hands and future draws. Only open your own local recordings. An unfinished match resumes with these controllers.</p>
 <p id="error" role="alert"></p></section>`)
 const f=$('setup') as HTMLFormElement
 const settingsFor=(data:FormData)=>({A:data.get('seatA') as Mode,B:data.get('seatB') as Mode})
 f.querySelectorAll('button[data-do]').forEach(b=>b.setAttribute('type','button'))
 f.onsubmit=e=>{
  e.preventDefault()
  const d=new FormData(f)
  restart(new Match(pack,setup(Number(d.get('seed')),[String(d.get('deckA')),String(d.get('deckB'))],String(d.get('initiative')))),settingsFor(d))
 }
 $('open').onchange=async e=>{
  const file=(e.target as HTMLInputElement).files?.[0]
  if(!file)return
  try{
   if(file.size>2_000_000)throw Error('Recording exceeds 2 MB')
   const m=Match.load(pack,JSON.parse(await file.text()))
   if(!f.isConnected)return
   restart(m,settingsFor(new FormData(f)))
   if(m.result)seek(0)
  }catch(err){if(f.isConnected)$('error').textContent=String(err)}
 }
}
document.addEventListener('click',e=>{
 const el=(e.target as HTMLElement).closest('button')
 if(!el)return
 const {do:key,hand,card,piece:id,action}=el.dataset
 if(hidden&&key!=='reveal')return
 if(hand!==undefined){selectCard(+hand);return}
 if(card){inspect(card,piece(id),!!id&&v.activation?.piece===id);return}
 if(action&&canPlay()){
  const a=v.legal.find(x=>x.id===action)??preview?.legal.find(x=>x.id===action)
  if(a){close();play(a)}
  return
 }
 if(!key)return
 if(key.startsWith('cam-')){map.camera(key.slice(4) as keyof typeof bindings);return}
 switch(key){
  case 'reveal':perspective=game.decision;hidden=false;draw();break
  case 'manual':showManual();break
  case 'next-unit':{
   const keyboard=el.matches(':focus-visible')
   cycle(1)
   if(keyboard)($('ticker').querySelector('button')??$('projection').querySelector<HTMLButtonElement>('.active'))?.focus()
   break
  }
  case 'focus-unit':close();focusUnit(Number(el.dataset.cellId));break
  case 'menu':menu();break
  case 'sound':{
   sound=!sound;soundEffect(false)
   const label=sound?'Sound on':'Sound off'
   el.title=label;el.setAttribute('aria-label',label)
   el.innerHTML=icon(sound?'sound':'mute')+'<span>'+label+'</span>'
   break
  }
  case 'inspect':if(cardIndex!==null)inspect(v.hand[cardIndex]);else if(here(tile))inspect(here(tile)!.card,here(tile));break
  case 'close':close();break
  case 'log':dialog('Battle log',`<section class="events"><small>${roundName()} · Decision ${v.revision}</small>
   ${game.events(replay??game.length).map(e=>`<p><small>${esc(e.kind)}</small> ${esc(e.text)}</p>`).reverse().join('')||'<p>Awaiting first deployment.</p>'}</section>`);break
  case 'random':($('seed') as HTMLInputElement).value=String(Math.floor(Math.random()*1000000));break
  case 'rematch':restart(new Match(pack,game.exportPrivate().setup),modes);break
  case 'export':download();break
  case 'original':if(original){restart(original,modes);seek(0)}break
  case 'replay':if(game.result){close();seek(0)}break
  case 'back':seek(replay!-1);break
  case 'step':seek(replay!+1);break
  case 'nextRound':case 'prevRound':{
   const frames=game.exportPrivate().steps.flatMap((s,i)=>s.events.some(e=>e.kind==='round')?[i+1]:[])
   seek(key==='nextRound'?frames.find(i=>i>replay!)??game.length:frames.reverse().find(i=>i<replay!)??0);break
  }
  case 'speed':speed=speed===4?1:speed*2;draw();break
  case 'toggle':if(replay===game.length)replay=0;running=!running;draw();break
  case 'fork':running=false;draw()
   dialog('Take Command',`<section class="choices"><p>Branch at decision ${replay}. The original stays available in the game menu. Alternate outcomes are unranked.</p>
    ${button('as-A','Play seat A vs AI','primary')}${button('as-B','Play seat B vs AI','primary')}${button('as-both','Control both seats')}</section>`);break
  case 'as-A':case 'as-B':case 'as-both':{
   original=game
   restart(game.fork(replay!),{A:key==='as-B'?'standard':'human',B:key==='as-A'?'standard':'human'},true);break
  }
  case 'return':replay=null;running=false;draw();break
 }
})
document.addEventListener('keydown',e=>{
 if(hidden||panel.open||game.result&&replay===null)return
 if(replay!==null){
  if(e.code==='Space'&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();running=!running;draw()}
  return
 }
 if(e.key==='Escape'){if(!ready.length)tile=null;cardIndex=null;draw()}
 if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.repeat&&['n','e','q'].includes(e.key.toLowerCase())&&ready.length){
  e.preventDefault()
  const onMap=(e.target as HTMLElement).classList.contains('tile')
  cycle(e.shiftKey||e.key.toLowerCase()==='q'?-1:1)
  if(onMap)$('projection').querySelector<HTMLButtonElement>('.active')?.focus()
 }
 if(/^[1-7]$/.test(e.key)&&!e.metaKey&&!e.ctrlKey&&!e.altKey)selectCard(+e.key-1)
})
draw()
