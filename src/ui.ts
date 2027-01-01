import { pack, names, manual } from './pack'
import type { Card, Piece } from './types'
import type { Entry } from './pack'
export const $=(id:string)=>document.getElementById(id)!
export const pad=(n:number)=>String(n).padStart(2,'0')
export const pos=(n:number)=>String.fromCharCode(65+n%pack.map.width)+(Math.floor(n/pack.map.width)+1)
export const esc=(v:unknown)=>String(v).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const paths:Record<string,string>={
 book:'M12 6C9 3 4 4 2 4v15c3 0 7-1 10 2 3-3 7-2 10-2V4c-2 0-7-1-10 2v15',
 menu:'M4 6h16M4 12h16M4 18h16',history:'M3 12a9 9 0 1 1 3 7M3 5v7h7M12 7v6l4 2',close:'M6 6l12 12M6 18 18 6',
 zoom:'M5 12h14M12 5v14',minus:'M5 12h14',top:'M3 3h18v18H3zM3 12h18M12 3v18',left:'M11 5 4 12l7 7M4 12h16',right:'M13 5l7 7-7 7M20 12H4',
 reset:'M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5M8 12h8M12 8v8',
 aim:'M12 2v5M2 12h5M12 17v5M17 12h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M11 12h2',
 flag:'M5 22V3q4-2 8 0t7 0v11q-4 2-7 0t-8 0',deck:'M6 6h13v15H6zM3 18V3h13',
 bolt:'M14 2 4 14h7l-1 8 10-13h-7z',next:'M5 5l8 7-8 7M13 5l8 7-8 7',info:'M12 11v5M12 7v.3M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
 sound:'M3 9h4l6-5v16l-6-5H3zM16 8q4 4 0 8M19 5q6 7 0 14',mute:'M3 9h4l6-5v16l-6-5H3zM17 10l5 5m0-5-5 5',eye:'M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 play:'M7 4v16l13-8z',pause:'M8 5v14M16 5v14',save:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',log:'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1'
}
export const icon=(name:string)=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`
export const tool=(action:string,symbol:string,label:string,show=false)=>`<button data-do="${action}" title="${label}" aria-label="${label}">${icon(symbol)}${show?'<span>'+label+'</span>':''}</button>`
export const mark=(id:string)=>`<i class="mark" style="mask-image:url(${art("./icons/"+id+"-colour.svg")})"></i>`
export const stats=(c:Card|Entry,hp?:number)=>c.type==='tactic'?'':`<div class="stats">${(['hp','atk','arm','mov','rng'] as const).map(k=>`<span><small>${k}</small><b>${k==='hp'&&hp!==undefined?hp+'/'+c.hp:c[k]}</b></span>`).join('')}</div>`
export const statuses=(p:Piece)=>[p.guard&&'Guard',p.marked&&'Marked',p.module,p.slowed&&'Slowed',p.disrupted&&'Disrupted',p.charges!==undefined&&p.charges+' charges'].filter(Boolean).join(' · ')
export function cardFace(c:Card|Entry,p?:Piece,active=false){
 return `<article class="face ${c.faction}">
  <div class="painting"><img src="${art(c.art)}" alt=""><em class="price">${c.cost||'T'}</em><h2>${esc(c.name)}</h2></div>
  <div class="metal"><small>${mark(c.faction)} ${names[c.faction]}</small><small>${c.type}</small></div>
  ${stats(c,p?.hp)}<p>${esc(c.text)}</p>
  ${p?`<strong>${active?'Active':p.ready?'Ready':'Exhausted'} · ${pos(p.cell)} ${statuses(p)}</strong>`:''}
  <q>${esc(c.flavor)}</q><footer>${c.id} <span>✦</span> ${c.effect?'Foundations':'Design preview'}</footer></article>`
}
export const findCard=(id:string)=>manual.find(e=>e.id===id)!
export const closeButton=()=>tool('close','close','Return to match')
export const dialog=(label:string,content:string)=>{const panel=$('panel') as HTMLDialogElement;panel.setAttribute('aria-label',label);panel.innerHTML=`<header><h2>${label}</h2>${closeButton()}</header>${content}`; if(!panel.open)panel.showModal();panel.scrollTop=0}
export const close=()=>($('panel') as HTMLDialogElement).close()
export function showManual(){
 dialog('Field manual',`<section class="learn"><details open><summary>How to play · Relay Station 07</summary>
 <div class="lessons"><p><b>01 &nbsp; Deploy</b>Select a unit card and a glowing home tile. Spend command points (CP). New pieces are ready next round.</p>
 <p><b>02 &nbsp; Maneuver</b>A ready unit is selected for you. Tap another or use Next unit to compare moves for free. Move to a › tile, attack an ◎ target, use a ★ ability or choose Guard. A target can show more than one symbol. Your first order commits the unit. Spend up to 2 action points (AP), moving and attacking at most once each.</p>
 <p><b>03 &nbsp; Hold the line</b>Keep a mobile unit on A4, D4 or G4 when both sides pass for 1 victory point (VP). The center also grants 1 extra CP next round. Reach 8 VP or lead after round 8. Ties draw.</p></div></details>
 <details><summary>Combat, terrain and timing</summary>
 <p>Take turns playing a card, ordering one unit or passing. Units have their own AP and can act even at 0 CP. A play resets the pass count. Two consecutive passes score the round and switch initiative. Bank up to 2 unused CP, gain 5 each round plus the relay bonus, then draw 2 up to 7 in hand. No reshuffle. Each side can field 6 pieces, including at most 2 live tokens. Structures cannot score. Tokens can.</p>
 <p>HP is health. MOV counts orthogonal steps. RNG is orthogonal attack distance. Walls and blocked tiles break sight, even on corners. Other pieces block movement only. Damage equals ATK minus ARM and protection, minimum 1. Cover and Guard each absorb 1. Guard lasts one hit or until round end. Mark adds 1 to the next hit. Slowed reduces next movement by 1, minimum 1. Disrupted leaves the unit with 1 AP next time. Spread and Homing replace one another and expire after attacking or at round end.</p>
 <p>Reserve 1 CP for Cover Protocol or use an adjacent Bulwark. Each side can react once per round. For example, a Heavy Brute shooting an unarmored operative on open ground deals 3. Cover Protocol cuts it to 1. The slow still lands.</p>
 </details>
 <details class="control-help"><summary>Keyboard, touch and gamepad</summary>
 <p><b>Board and touch</b> Tap a miniature to see its orders. Choose Details to read the card. Hover or hold a tile for terrain and target information. Drag to orbit, right drag to pan and scroll or pinch to zoom. Use the grid button for overhead.</p>
 <p><b>Keyboard</b> Use Q or E to cycle ready units, G for the grid, H for the hand and 1–7 to select a card. Use O for orders and I for Details. Move focus with Tab, use arrows on the grid, Enter to select and Esc to return to a unit or close a panel.</p>
 <p><b>Standard gamepad</b> Use the left stick or D-pad to move focus, A to select and B to go back. Bumpers cycle ready units. Left trigger focuses the hand, right trigger the board. X focuses orders and Y opens Details or a practice hint. Menu opens settings and View opens this manual. In menus use up and down to move, left and right to adjust.</p></details>
 <details><summary>Starter decks and versions</summary><p>Command duel v${pack.rules.version} · Foundations ${pack.version}. Each starter has two copies of each entry below. Both factions share Field Repair and Cover Protocol. The opening four include two pieces and at least one mobile unit. Only the two starter decks are selectable. Preview designs are untested proposals.</p>
 ${Object.entries(pack.decks).map(([k,d])=>`<p><b>${names[k]}</b>${[...new Set(d)].map(id=>pack.cards[id].name).join(' · ')}</p>`).join('')}</details></section>
 <form id="filter"><input id="search" placeholder="Search name, role or effect" aria-label="Find cards">
 ${Object.entries({faction:['All factions',...Object.keys(names)],type:['All types','unit','tactic','structure','token'],cost:['Any CP','0','1','2','3','4'],status:['All cards','Playable','Preview']}).map(([k,arr])=>`<select id="${k}" aria-label="${k}">${arr.map((x,i)=>`<option value="${i?x:''}">${names[x]||x}</option>`).join('')}</select>`).join('')}
 </form><div id="results"></div>`)
 const update=()=>{
  const value=(k:string)=>($(k) as HTMLInputElement).value
  const list=manual.filter(c=>[c.name,c.id,c.text,c.role].join(' ').toLowerCase().includes(value('search').trim().toLowerCase())&&
   ['faction','type','cost'].every(k=>!value(k)||String(c[k as keyof Entry])===value(k))&&(!value('status')||value('status')===(c.effect?'Playable':'Preview')))
  $('results').innerHTML=`<small>${list.length} cards</small><div class="catalog">${list.map(c=>`<button data-card="${c.id}" class="${c.faction}"><img src="${art(c.art)}" loading="lazy" alt=""><small>${c.id} · ${c.effect?'Live':'Preview'} · ${c.cost?c.cost+' CP':'Token'}</small><b>${esc(c.name)}</b></button>`).join('')}</div>`
 }
 $('filter').oninput=update;$('filter').onsubmit=e=>e.preventDefault();update()
}
export function inspect(id:string,p?:Piece,active=false){
 const c=findCard(id),sources=manual.filter(d=>d.creates===id)
 dialog('Card details',`<div class="read">${cardFace(c,p,active)}
 <p>${c.role}${sources.length?' · Generated by '+sources.map(s=>s.name).join(' or '):''}${c.creates?' · Creates '+findCard(c.creates).name:''}</p>
 <button data-do="manual">${icon('book')} Field manual</button></div>`)
}
export function art(path:string):string{
 return (globalThis as typeof globalThis & {cmdArt?:Record<string,string>}).cmdArt?.[path]??path
}
