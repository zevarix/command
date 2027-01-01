import type {Manifest,CardFace} from './manifest'

// Fishing crews and sky couriers race to secure the beacons above a storm.
function unit(id:string,faction:string,name:string,role:string,cost:number,hp:number,atk:number,arm:number,
 mov:number,rng:number,effect:CardFace['effect'],text:string,flavor:string):CardFace{
 return {id,faction,name,role,cost,hp,atk,arm,mov,rng,effect,text,flavor,type:'unit',art:''}
}
function tactic(id:string,faction:string,name:string,cost:number,effect:CardFace['effect'],text:string,flavor:string):CardFace{
 return {id,faction,name,role:effect==='cover'?'Reaction':'Tactic',cost,effect,text,flavor,
  type:'tactic',hp:0,atk:0,arm:0,mov:0,rng:0,art:''}
}

const cards=[
 unit('K01','kite','Gust Rider','Scout',2,3,1,0,3,3,'mark',
  'Spend 1 AP to mark a visible rival within 3 tiles. Your crew gets +1 ATK on the next hit this round.',
  'Two flicks of the pennant mean a clear shot.'),
 unit('K02','kite','Needlewing','Skirmisher',3,3,2,0,3,2,'hover',
  'Enter one cover tile for free each time you move.',
  'We fly under the rain.'),
 unit('K03','kite','Harpoon Ace','Sharpshooter',3,3,2,0,2,3,'brace',
  'Brace before shooting. Spend 1 AP for Guard and +1 range on the next shot this turn.',
  'One breath between the gusts.'),
 unit('K04','kite','Mast Tender','Support',2,3,1,0,2,2,'repair',
  'Spend 1 AP to repair up to 2 HP on an adjacent ally.',
  'Canvas, cord and a good needle.'),
 tactic('K05','kite','Tailwind',2,'homing',
  'A friendly unit gets +1 range and ignores cover on its next shot this round.',
  'The sky lends us a hand.'),
 unit('W01','tide','Wake Skater','Scout',2,3,2,0,3,1,'rush',
  'Move exactly one tile to ignore cover on your next shot this turn.',
  'All spray. No brakes.'),
 unit('W02','tide','Wave Breaker','Escort',3,4,2,1,1,2,'link',
  'Use your reaction to give an adjacent ally Guard against an incoming hit.',
  'Come around to the lee side.'),
 unit('W03','tide','Net Castaway','Gunner',3,4,2,0,2,2,'slow',
  'A direct hit slows a mobile rival. Its next move loses one step, to a minimum of one.',
  'A knot for every catch.'),
 unit('W04','tide','Skiff Pilot','Support',2,3,1,0,2,2,'protect',
  'Spend 1 AP to give an adjacent friendly unit Guard. It takes 1 less damage on the next direct hit this round.',
  'Tuck in close.'),
 tactic('W05','tide','Chain Shot',2,'spread',
  'A friendly unit can hit a second visible rival next to the target for 1 damage on its next shot this round.',
  'Leave room for the backswing.'),
 unit('B01','neutral','Buoy Keeper','Patrol',2,3,2,0,2,2,'none',
  'A mobile unit that can hold a beacon at round end.',
  'First light, last watch.'),
 tactic('B02','neutral','Reef the Sails',1,'cover',
  'Use your reaction to reduce a direct hit by 2, to a minimum of 1.',
  'Ride it out.'),
 tactic('B03','neutral','Patch Kit',1,'heal',
  'Restore up to 2 HP on a damaged ally.',
  'Never sail without one.')
]
export const second:Manifest={
 format:'command.pack/1',id:'command.cloudbreak',version:'1.0.0',title:'Cloudbreak',mapName:'Windward Span',
 factions:{kite:'Kite Couriers',tide:'Tide Fleet',neutral:'Harbor Guild'},
 cards:Object.fromEntries(cards.map(c=>[c.id,c])),
 decks:{
  kite:['K01','K02','K03','K04','K05','B01','B02','B03'].flatMap(id=>[id,id]),
  tide:['W01','W02','W03','W04','W05','B01','B02','B03'].flatMap(id=>[id,id])
 },
 map:{
  id:'windward-span',version:'1',width:7,height:5,
  tiles:[
   'floor','floor','floor','floor','floor','floor','floor',
   'floor','cover','wall','floor','cover','floor','floor',
   'objective','floor','floor','relay','floor','floor','objective',
   'floor','floor','cover','floor','wall','cover','floor',
   'floor','floor','floor','floor','floor','floor','floor'
  ],
  deployment:{A:[0,1,2,3,4,5,6],B:[28,29,30,31,32,33,34]}
 },
 rules:{id:'command.duel',version:'1',cap:6,tokenCap:2,goal:6,rounds:6,income:5,bank:2,handCap:7}
}
