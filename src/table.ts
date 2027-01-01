import { Board } from './board'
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
  b.addEventListener('focus',()=>{tiles.forEach((c,i)=>c.tabIndex=i===n?0:-1);over(n)})
  b.addEventListener('blur',()=>over(null))
  b.addEventListener('keydown',e=>{
   const dir=({ArrowRight:1,ArrowLeft:-1,ArrowUp:pack.map.width,ArrowDown:-pack.map.width} as Record<string,number>)[e.key]
   if(dir){e.preventDefault();if(Math.abs(dir)!==1||Math.floor(n/pack.map.width)===Math.floor((n+dir)/pack.map.width))tiles[n+dir]?.focus()}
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
  const {x,y,size}=points[n],p=view.pieces.find(p=>p.cell===n),t=targets.find(a=>a.cell===n&&a.kind!=='activate')
  tip.textContent=[pos(n),view.blocked.includes(n)?'Blocked':pack.map.tiles[n],p&&pack.cards[p.card].name,p&&p.hp+' HP',p&&statuses(p),p?.ready&&'Ready',t?.label,t?.damage&&t.damage+' DMG',t?.path&&t.path.map(pos).join(' › ')].filter(Boolean).join(' · ')
  tip.style.left=Math.max(110,Math.min(innerWidth-110,host.offsetLeft+x))+'px'
  tip.style.top=Math.max(3,y-size*.65-44)+'px'
  tip.hidden=false
 }
 try{
  const gl=document.createElement('canvas').getContext('webgl2')
  if(gl){gl.getExtension('WEBGL_lose_context')?.loseContext();board=new Board(host,pack,pick,over,locate)}
 }catch(err){console.warn('Overhead renderer active',err)}
 if(!board){
  host.classList.add('flat')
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
    const p=v.pieces.find(p=>p.cell===n),a=actions.find(a=>a.cell===n),terrain=pack.map.tiles[n]
    const ready=units.some(u=>u.cell===n)
    b.dataset.ready=String(ready)
    b.dataset.legal=a?.kind??''
    b.dataset.owner=p?.owner??''
    b.classList.toggle('active',n===cell)
    b.setAttribute('aria-label',[pos(n),v.blocked.includes(n)?'Blocked':terrain,p&&p.owner,p&&pack.cards[p.card].name,p&&p.hp+' HP',p&&statuses(p),ready&&(cell===n?'Ready selected':'Ready'),a?.label].filter(Boolean).join(' '))
    b.innerHTML=(p?`<span class="hp ${p.owner} ${p.ready?'ready':''}">${ready?'<b>Ready</b>':p.ready?'◆ ':''}${p.hp}${p.guard?' ◈':''}${p.marked?' ⊕':''}${p.slowed||p.disrupted?' !':''}</span>`:'')+
     (!board?`<span>${p?esc(p.card):v.blocked.includes(n)?'×':({floor:'',cover:'▱',objective:'◇',relay:'✦',wall:'▤'}[terrain])}</span>`:'')
   })
   board?.update(view,selected,targets,null,implicit)
  }
 }
}
