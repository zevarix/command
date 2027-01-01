import type { Observation, Event, Action } from '../types'

export type ReportReason = 'conduct' | 'stalling' | 'bug'
export type Command =
  | { type:'create'|'queue'; pack:string }
  | { type:'join'; pack:string; invite:string }
  | { type:'cancel'|'leave'; room:string }
  | { type:'report'; room:string; reason:ReportReason }
  | { type:'play'; room:string; revision:number; action:string; piece?:string }

export interface RoomState {
  stamp:string
  packs:{ id:string; title:string; version:string; map:string }[]
  phase:'lobby'|'waiting'|'playing'|'finished'
  room?:string
  mode?:'invite'|'community'
  pack?:string
  invite?:string
  expires?:number
  opponentOnline?:boolean
  reported?:boolean
  view?:Observation
  previews?:Record<string,Action[]>
  events?:Event[]
  reason?:string
}
