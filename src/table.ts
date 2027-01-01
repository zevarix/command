import { Board } from './board'
import { holdToRead } from './controls'
import { pack } from './pack'
import { $,pos,statuses,esc } from './ui'
import type {Action,Observation} from './types'

type Point={x:number;y:number;size:number}
export function table(pick:(n:number)=>void){
 const host=$('stage'),projection=$('projection')
 let points:Point[]=[],board:Board|undefined,hover:number|null=null,view:Observation,selected:number|null,targets:Action[]=[]
 const tiles=pack.map.tiles.map((terrain,n)=>{
  const b=document.createElement('button')
  b.type='button'; b.dataset.cell=String(n);b.tabIndex=n===3?0:-1
  b.className='tile '+terrain
  b.addEventListener('click',()=>pick(n))
  b.addEventListener('focus',()=>{
   tiles.forEach((c,i)=>c.tabIndex=i===n?0:-1)
   // A previous pan or zoom may have hidden the next keyboard destination.
   const point=points[n]
   if(point&&(point.x<0||point.x>host.clientWidth||point.y<0||point.y>host.clientHeight))board?.camera('reset')
   over(n)
  })
  b.addEventListener('blur',()=>over(null))
  b.addEventListener('keydown',e=>{
   const dir=({ArrowRight:1,ArrowLeft:-1,ArrowUp:pack.map.width,ArrowDown:-pack.map.width} as Record<string,number>)[e.key]
   if(dir){e.preventDefault();if(Math.abs(dir)!==1||Math.floor(n/pack.map.width)===Math.floor((n+dir)/pack.map.width))tiles[n+dir]?.focus({preventScroll:true})}
  })
  projection.appendChild(b)
  return b
 })
 function locate(p:Point[]){
  points=p
  p.forEach(({x,y,size},i)=>{
   const b=tiles[i];b.style.transform='translate('+x+'px,'+y+'px) translate(-50%, -50%)'
   b.style.setProperty('--s',size+'px')
  })
 }
 function over(n:number|null){
  hover=n
  if(!view)return
  board?.update(view,selected,targets,hover)
  const tip=$('tooltip')
  if(n===null||!points[n]){tip.hidden=true;return}
  const {x,y,size}=points[n]
  tip.textContent=tiles[n].dataset.tip!
  tip.hidden=false
  const pad=tip.offsetWidth/2+5,above=host.offsetTop+y-size*.65-tip.offsetHeight
  tip.style.left=Math.max(pad,Math.min(innerWidth-pad,host.offsetLeft+x))+'px'
  tip.style.top=(above>3?above:host.offsetTop+y+size*.55)+'px'
 }
 try{
  const gl=document.createElement('canvas').getContext('webgl2')
  if(gl){gl.getExtension('WEBGL_lose_context')?.loseContext();board=new Board(host,pack,pick,over,locate)}
 }catch(err){console.warn('Overhead renderer active',err)}
 if(!board){
  host.classList.add('flat')
  for(const [index,tile] of tiles.entries()){
   holdToRead(tile,()=>over(index))
   tile.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse')over(index)})
   tile.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')over(null)})
  }
  const resize=()=>{
   const s=Math.min(host.clientWidth/pack.map.width,host.clientHeight/pack.map.height)*.96
   locate(tiles.map((_,i)=>({x:host.clientWidth/2+(i%pack.map.width-3)*s,y:host.clientHeight/2+(3-Math.floor(i/pack.map.width))*s,size:s})))
  }
  new ResizeObserver(resize).observe(host);resize()
 }
 return {
  has3d:!!board,
  camera(action:Parameters<Board['camera']>[0]){board?.camera(action);over(null)},
  render(v:Observation,cell:number|null,actions:Action[],units:Action[],implicit:boolean){
   view=v;selected=cell;targets=[...units,...actions]
   hover=null;$('tooltip').hidden=true
   tiles.forEach((b,n)=>{
    const p=v.pieces.find(p=>p.cell===n),at=actions.filter(a=>a.cell===n),terrain=pack.map.tiles[n]
    const labels=new Set(at.map(a=>a.kind==='attack'?'Attack · '+a.damage+' DMG':a.label))
    const route=at.find(a=>a.path)?.path?.map(pos).join(' › ')
    const symbols=new Set(at.map(a=>a.kind==='attack'?'◎':a.kind==='move'?'›':a.kind==='deploy'?(board?'':'+'):'★'))
    const badge=[...symbols].join('')
    const ready=units.some(u=>u.cell===n)
    b.dataset.ready=String(ready)
    b.dataset.legal=at[0]?.kind??''
    b.dataset.owner=p?.owner??''
    b.classList.toggle('active',n===cell)
    const details=[pos(n),v.blocked.includes(n)?'Blocked':terrain,p&&'Seat '+p.owner,p&&pack.cards[p.card].name,p&&p.hp+' HP',p&&statuses(p),ready&&(cell===n?'Ready selected':'Ready'),...labels,route].filter(Boolean)
    b.setAttribute('aria-label',details.join(' '))
    b.dataset.tip=details.join(' · ')
    b.innerHTML=(p?`<span class="hp ${p.owner} ${p.ready?'ready':''}">${ready?'<b>Ready</b>':p.ready?'◆ ':''}${p.hp}${p.guard?' ◈':''}${p.marked?' ⊕':''}${p.slowed||p.disrupted?' !':''}</span>`:'')+
     (!board?`<span>${p?esc(p.card):v.blocked.includes(n)?'×':({floor:'',cover:'▱',objective:'◇',relay:'✦',wall:'▤'}[terrain])}</span>`:'')+
     (badge?`<span aria-hidden="true" class="order-symbol">${badge}</span>`:'')
   })
   board?.update(view,selected,targets,null,implicit)
   const focused=tiles.findIndex(t=>t===document.activeElement)
   if(focused>=0)over(focused)
  }
 }
}
