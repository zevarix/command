import { Match, type Snapshot } from './replay'
import { standardPack } from './pack'
import { directionalPack } from './facing'
import type { Pack } from './types'

export type Mode='human'|'easy'|'standard'
export type Modes=Record<string,Mode>
export type Session={game:Match;modes:Modes;original?:Match}
export type Save={format:'command.autosave/1';position:Snapshot;modes:Modes;original?:Snapshot}
type Focus={tile:number|null;selected:number|null;cardIndex:number|null;replay:number|null}
type Slot=Pick<Storage,'getItem'|'setItem'|'removeItem'>
// Keep one slot across web builds. The engine verifies content and rules compatibility.
export const saveKey='command.stargazer.autosave'
const focusKey=saveKey+'.focus'
export const maxSize=4_100_000
const validMode=(m:unknown)=>m==='human'||m==='easy'||m==='standard'

const directional=directionalPack(standardPack)
const key=(p:Pack)=>p.rules.id+'@'+p.rules.version
// A recording may select installed rules, never supply rules of its own.
// Match.restore separately validates pack, map, content and every recorded order.
export function matchPack(rulesKey:string):Pack{
 if(rulesKey===key(standardPack))return standardPack
 if(rulesKey===key(directional))return directional
 throw Error('Incompatible recording. Open with the matching rules version.')
}

// Before deployment, both variants can have the same board hash. Retain the
// original focus key for classic games and isolate the variant's tab state.
const focusTip=({hash,tape}:Snapshot)=>tape.rules===key(standardPack)?hash:tape.rules+':'+hash

export function restore(pack:Pack,data:Save):Session{
 if(data?.format!=='command.autosave/1'||!validMode(data.modes?.A)||!validMode(data.modes?.B)||
    Object.keys(data.modes).length!==2)throw Error('Unknown save format')
 const game=Match.restore(pack,data.position)
 const original=data.original===undefined?undefined:Match.restore(pack,data.original)
 if(original){
  const parent=game.branch
  if(!original.result||!parent||parent.recording!==original.id||
     parent.stateHash!==original.snapshot(parent.revision).hash)throw Error('Wrong branch source')
 }
 return {game,modes:data.modes,original}
}

export function capture({game,modes,original}:Session):Save{
 return {format:'command.autosave/1',position:game.snapshot(),modes,original:original?.snapshot()}
}

export class Autosave {
 #last:string|null=null
 #tip=''
 #storage:()=>Slot
 problem:'unavailable'|'incompatible'|'changed'|'write'|null=null
 constructor(storage:()=>Slot=()=>window.localStorage){this.#storage=storage}
 get saved(){return this.#last!==null}
 read(pack:Pack=standardPack){
  try{this.#last=this.#storage().getItem(saveKey)}
  catch{this.problem='unavailable';return}
  if(this.#last===null)return
  try{
   if(this.#last.length>maxSize)throw Error('Save too large')
   const data:Save=JSON.parse(this.#last)
   const rules=pack===standardPack?matchPack(data.position.tape.rules):pack
   const session=restore(rules,data)
   this.#tip=focusTip(data.position)
   return session
  }catch{this.problem='incompatible'}
 }
 // A tab that has fallen behind must never replace the newer match on its next move.
 check(){
  if(this.problem==='unavailable'||this.problem==='changed')return false
  try{
   if(this.#storage().getItem(saveKey)!==this.#last){this.problem='changed';return false}
   return true
  }catch{this.problem='unavailable';return false}
 }
 write({game,modes,original}:Session){
  if(this.problem&&this.problem!=='write')return
  try{
   const save=capture({game,modes,original})
   const raw=JSON.stringify(save)
   if(raw.length>maxSize)throw Error('Save too large')
   if(!this.check())return
   this.#storage().setItem(saveKey,raw)
   this.#last=raw
   this.#tip=focusTip(save.position)
   this.problem=null
  }catch{this.problem='write'}
 }
 clear(){
  if(!this.check())return false
  try{
   this.#storage().removeItem(saveKey)
   this.#last=null;this.#tip='';this.problem=null
   return true
  }catch{this.problem='unavailable';return false}
 }
 requirements(){
  if(this.problem!=='incompatible'||!this.#last||this.#last.length>maxSize)return ''
  try{
   const tape=JSON.parse(this.#last)?.position?.tape
   const ids=[tape?.rules,tape?.pack,tape?.content]
   if(ids.every(x=>typeof x==='string'&&x.length<=100))return ids.join(' · ')
  }catch{}
  return ''
 }
 // If a build cannot read an earlier solo recording, preserve a copy for its original build.
 recovery(){
  if(this.problem!=='incompatible'||!this.#last||this.#last.length>maxSize)return
  try{
   const data:Save=JSON.parse(this.#last)
   if(data.format==='command.autosave/1'&&validMode(data.modes?.A)&&validMode(data.modes?.B)&&
     !(data.modes.A==='human'&&data.modes.B==='human')&&data.position?.tape?.format==='command.local/1')
    return data.position.tape
  }catch{ /* A damaged slot can still be explicitly cleared. */ }
 }
 // Focus belongs to the tab. Scrubbing and comparing units never write a new match.
 remember(focus:Focus){
  if(this.problem||!this.#tip)return
  try{window.sessionStorage.setItem(focusKey,JSON.stringify({tip:this.#tip,...focus}))}catch{}
 }
 focus(){
  if(!this.#tip)return
  try{
   const data=JSON.parse(window.sessionStorage.getItem(focusKey)??'null')
   if(data?.tip===this.#tip)return data as Focus
  }catch{}
 }
}
