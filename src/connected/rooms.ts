import { ceiling, Budget, type Allowance } from './budget'
import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import { foundations, pack, setup } from '../pack'
import { loadManifest } from '../manifest'
import { second } from '../second-pack'
import { Match } from '../replay'
import type { Action, Pack } from '../types'
import type { Command, ReportReason, RoomState } from './wire'

export const catalog = [foundations,second].map(({id,title,version,mapName})=>({id,title,version,map:mapName}))
const content = [pack,loadManifest(second)]
const windowMs = 300_000
export { ceiling } from './budget'
export class RoomError extends Error {
  constructor(readonly status:number,message:string) { super(message) }
}
function reject(code:number,message:string):never { throw new RoomError(code,message) }
function checkShape(value:unknown):asserts value is Command {
  if (!value || typeof value!=='object' || Array.isArray(value)) reject(400,'Expected a room command.')
  const c=value as Record<string,unknown>
  const shape=(...keys:string[])=>Object.keys(c).length===keys.length+1 &&
    keys.every(k=>k==='revision' ? Number.isSafeInteger(c[k]) && Number(c[k])>=0 :
      typeof c[k]==='string' && c[k].length>0 && c[k].length<=80)
  switch (c.type) {
    case 'create': case 'queue': if (shape('pack')) return; break
    case 'join': if (shape('pack','invite')) return; break
    case 'cancel': case 'leave': if (shape('room')) return; break
    case 'report': if (shape('room','reason') && ['conduct','stalling','bug'].includes(String(c.reason))) return; break
    case 'play': if (shape('room','revision','action',...('piece' in c?['piece']:[]))) return; break
  }
  reject(400,'Invalid room command.')
}

type Session = { room?:Room; reason?:string; seen:number; posts:number; reads:number; reset:number }
type Report = {room:string; from:string; reason:ReportReason; revision:number; at:number}
type Room = {
  id:string; pack:Pack; mode:'invite'|'community'; members:Session[]; expires:number
  invite?:string; game?:Match; end?:string; reported:Set<string>; receipts:Map<number,string>
}

function orders(game:Match,start:Action) {
  return game.previewUnit(start).legal.filter(a=>a.kind!=='finish')
}
const minutes = (n:number)=>n*60_000
export interface HostOptions {
  now?:()=>number
  /** For repeatable tests only. Never accepted over the wire. */
  deal?:()=>number
  slots?:number
  allowance?:number
  available?:Allowance
  onReport?:(report:Readonly<Report>)=>void
}

/** Single writer. All membership and decision checks complete in one synchronous turn. */
export class Rooms {
  readonly #sessions = new Map<string,Session>()
  readonly #rooms = new Set<Room>()
  readonly #reports:Report[]=[]
  readonly #now:()=>number
  readonly #deal:()=>number
  readonly #slots:number
  readonly #report?:HostOptions['onReport']
  readonly #budget:Budget
  #peak=0
  #admitted=0
  constructor(options:HostOptions={}) {
    this.#now=options.now??Date.now
    this.#deal=options.deal??(()=>randomInt(0x100000000))
    this.#slots=options.slots??ceiling.simultaneous
    this.#report=options.onReport
    this.#budget=new Budget(options.allowance??ceiling.admissions,options.available)
    if(!Number.isSafeInteger(this.#slots)||this.#slots<0||this.#slots>ceiling.simultaneous)throw Error('Invalid room budget')
  }
  // A waiting room reserves both seats through completion. Do not refund cancellations.
  restrict(available:Allowance){this.#budget.restrict(available)}
  closeAdmission(){this.restrict({egress:0,requests:0,storage:0})}
  usage(){
    const rooms=[...this.#rooms]
    return {admitted:this.#admitted, remaining:this.#budget.remaining, active:rooms.length, peak:this.#peak,
      occupied:rooms.reduce((n,r)=>n+r.members.filter(m=>m.room===r).length,0),
      decisions:rooms.reduce((n,r)=>n+(r.game?.length??0),0),
      // Logical retained record only. Does not estimate Postgres indexes or JS heap.
      recordBytes:Buffer.byteLength(JSON.stringify(rooms.map(r=>r.game?.exportPrivate()??null))),
      reports:this.#reports.length}
  }
  reports(){return structuredClone(this.#reports)}
  open(existing?:string) {
    this.sweep()
    if(existing&&this.#sessions.has(existing)){
      this.#sessions.get(existing)!.seen=this.#now()
      return existing
    }
    if(this.#sessions.size>=ceiling.sessions)reject(503,'Session limit reached. Offline play is available.')
    const token=randomBytes(32).toString('base64url')
    this.#sessions.set(token,{seen:this.#now(),posts:0,reads:0,reset:this.#now()+minutes(1)})
    return token
  }
  #session(token:string, touch:boolean) {
    const s=this.#sessions.get(token)
    if(!s)reject(401,'Session expired. Reload to reconnect.')
    if(touch)s.seen=this.#now()
    return s
  }
  #finish(r:Room,reason:string) {
    r.end=reason
    r.expires=this.#now()+windowMs
  }
  sweep() {
    const now=this.#now()
    for(const r of this.#rooms){
      if(now<r.expires)continue
      if(r.game&&!r.end){
        this.#finish(r,'Time ran out for seat '+r.game.decision+'. No rating change.')
        continue
      }
      for(const m of r.members)if(m.room===r){
        m.room=undefined
        m.reason=r.game?'The match has closed.':'No opponent joined in time. Try again or play offline.'
      }
      this.#rooms.delete(r)
    }
    for(const [id,m] of this.#sessions)if(!m.room&&now-m.seen>minutes(30))this.#sessions.delete(id)
  }
  #seat(r:Room,m:Session){return r.members[0]===m?'A':'B'}
  #online(r:Room,m:Session){return r.members.some(o=>o!==m&&o.room===r&&this.#now()-o.seen<40_000)}
  #stamp(m:Session) {
    const r=m.room
    if(!r)return m.reason?'expired':'lobby'
    return [r.id,r.game?.length??'wait',+!!r.end,+this.#online(r,m),+r.reported.has(this.#seat(r,m))].join('.')
  }
  stamp(token:string){return this.#stamp(this.#session(token,false))}
  watch(token:string) {
    const m=this.#session(token,false)
    const now=this.#now()
    if(now>=m.reset){m.posts=m.reads=0;m.reset=now+minutes(1)}
    if(++m.reads>240)reject(429,'Too many reads. Wait a minute.')
    return this.read(token)
  }
  read(token:string):RoomState {
    this.sweep()
    const m=this.#session(token,true)
    const r=m.room
    const base={stamp:this.#stamp(m),packs:catalog}
    if(!r)return {...base,phase:'lobby',reason:m.reason}
    const info={...base,room:r.id,pack:r.pack.id,mode:r.mode,expires:r.expires}
    if(!r.game)return {...info,phase:'waiting',invite:r.invite}
    const seat=this.#seat(r,m), game=r.game
    const view=game.view(seat)
    const previews:Record<string,Action[]>={}
    for(const a of view.legal)if(!r.end&&a.kind==='activate')previews[a.piece!]=orders(game,a)
    return {...info,phase:r.end?'finished':'playing',opponentOnline:this.#online(r,m),
      reason:r.end,reported:r.reported.has(seat),view:r.end?{...view,legal:[]}:view,
      previews,events:game.events(game.length,Math.max(0,game.length-6)).slice(-8)}
  }
  #admit(m:Session,c:Extract<Command,{pack:string}>) {
    if(m.room)reject(409,'Already in a room. Return to the lobby first.')
    const selected=content.find(p=>p.id===c.pack)
    if(!selected)reject(422,'Choose a supported pack. Custom rules are offline only.')
    const invite=c.type==='join'?c.invite.replace(/[\s-]/g,'').toUpperCase():''
    const waiting=[...this.#rooms].find(r=>!r.game&&r.pack===selected&&
      (c.type==='queue'?r.mode==='community':c.type==='join'&&r.invite===invite))
    if(waiting){
      const game=new Match(selected,setup(this.#deal(),Object.keys(selected.decks)))
      waiting.members.push(m)
      waiting.game=game
      waiting.invite=undefined
      waiting.expires=this.#now()+windowMs
      m.room=waiting
    }else{
      if(c.type==='join')reject(404,'Check the invite and selected pack. The room may have closed.')
      if(this.#rooms.size>=this.#slots||!this.#budget.claim())reject(503,'Room capacity reached. Play offline or try later.')
      let code:string|undefined
      if(c.type==='create'){
        do {code=randomBytes(6).toString('hex').toUpperCase()} while([...this.#rooms].some(r=>r.invite===code))
      }
      m.room={id:randomUUID(),pack:selected,mode:c.type==='queue'?'community':'invite',members:[m],
        invite:code,expires:this.#now()+windowMs,reported:new Set(),receipts:new Map()}
      this.#rooms.add(m.room)
      this.#admitted++
      this.#peak=Math.max(this.#peak,this.#rooms.size)
    }
    m.reason=undefined
  }
  #play(r:Room,seat:string,c:Extract<Command,{type:'play'}>) {
    const game=r.game!
    const {revision,action,piece}=c
    const fingerprint=JSON.stringify([seat,piece,action])
    if(r.receipts.get(revision)===fingerprint)return
    if(r.end||revision!==game.length)reject(409,'Position changed. Review the current turn.')
    if(seat!==game.decision)reject(403,'Wait for your turn.')
    const legal=game.view(seat).legal
    if(piece){
      const start=legal.find(a=>a.kind==='activate'&&a.piece===piece)
      const order=start&&orders(game,start).find(a=>a.id===action)
      if(!start||!order)reject(422,'Select a legal order for this unit.')
      if(game.length+2>ceiling.decisions)reject(409,'Only one decision left. Choose another order.')
      game.playUnit(start,order)
    }else{
      if(!legal.some(a=>a.id===action&&a.kind!=='activate'))reject(422,'Choose an available order.')
      game.play({revision,action,seat})
    }
    r.receipts.set(revision,fingerprint)
    r.expires=this.#now()+windowMs
    if(game.result)this.#finish(r,game.result.reason)
    else if(game.length>=ceiling.decisions)this.#finish(r,'Decision limit reached. No rating change.')
  }
  send(token:string,value:unknown):RoomState {
    this.sweep()
    const m=this.#session(token,true)
    const now=this.#now()
    if(now>=m.reset){m.posts=m.reads=0;m.reset=now+minutes(1)}
    if(++m.posts>120)reject(429,'Too many commands. Wait a minute.')
    checkShape(value)
    if('pack' in value)this.#admit(m,value)
    else{
      const r=m.room
      if(!r||r.id!==value.room)reject(409,'This room is no longer active.')
      const seat=this.#seat(r,m)
      if(value.type==='cancel'){
        if(r.game)reject(409,'An opponent has joined. Check the match before leaving.')
        this.#rooms.delete(r)
        m.room=undefined
      }else if(value.type==='leave'){
        if(!r.game)reject(409,'Cancel this waiting room instead.')
        if(!r.end)this.#finish(r,'Seat '+seat+' left the match. No rating change.')
        m.room=undefined
        if(!r.members.some(o=>o.room===r))this.#rooms.delete(r)
      }else if(!r.game)reject(409,'Waiting for an opponent.')
      else if(value.type==='report'){
        if(!r.reported.has(seat)){
          r.reported.add(seat)
          const report={room:r.id,revision:r.game.length,from:seat,at:now,reason:value.reason}
          this.#reports.push(report)
          this.#report?.({...report})
        }
      }else if(value.type==='play')this.#play(r,seat,value)
    }
    return this.read(token)
  }
}
