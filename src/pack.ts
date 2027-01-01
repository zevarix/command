import type { Pack, Card, Setup, Seat, Terrain } from './types'
import cards from './stargazer/cards.json' with {type:'json'}
import decks from './stargazer/decks.json' with {type:'json'}
import factions from './stargazer/factions.json' with {type:'json'}
import designs from './stargazer/designs.json' with {type:'json'}

export const names:Record<string,string> = factions
export type Entry = Omit<Card,'effect'> & {role:string; effect?:string}
export const manual = Object.values({...cards,...designs}) as Entry[]
const key:Record<string,Terrain>={'.':'floor','#':'wall',C:'cover',O:'objective',R:'relay'}
const rows=['.......','..C.C..','.#...#.','O..R..O','.#...#.','..C.C..','.......']
const width=rows[0].length
const line=(row:number)=>Array.from({length:width},(_,i)=>row*width+i)
export const pack:Pack = {
 id:'stargazer.foundations',version:'0.1.0', cards:cards as Record<string,Card>, decks,
 map:{id:'relay-07',version:'1',width,height:rows.length,tiles:rows.join('').split('').map(t=>key[t]),deployment:{A:line(0),B:line(rows.length-1)}},
 rules:{id:'command.duel',version:'1',cap:6,tokenCap:2,goal:8,rounds:8,income:5,bank:2,handCap:7}
}
export function setup(seed:number,decks=['response','security'],first:Seat=seed%2?'A':'B'):Setup {
 return {seed,first,seats:decks.map((deck,i)=>({id:String.fromCharCode(65+i),team:String.fromCharCode(65+i),deck}))}
}
export const standardPack = pack
