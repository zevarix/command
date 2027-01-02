// All positions are row-major cell indices. Row zero faces the local first seat.
export type Seat = string;
export type Cell = number;
export type Facing = 'N' | 'E' | 'S' | 'W';
export type Terrain = 'floor' | 'wall' | 'cover' | 'objective' | 'relay';
export interface BoardMap {
  id: string;
  version: string;
  width: number;
  height: number;
  tiles: Terrain[];
  deployment: Record<Seat, Cell[]>;
}
export type Effect =
  | 'protect'
  | 'mark'
  | 'rush'
  | 'repair'
  | 'link'
  | 'brace'
  | 'none'
  | 'hover'
  | 'slow'
  | 'disrupt'
  | 'generate'
  | 'heal'
  | 'cover'
  | 'spread'
  | 'homing'
  | 'cargo'
  | 'lockdown';
export interface Card {
  id: string;
  faction: string;
  name: string;
  type: 'unit' | 'structure' | 'tactic' | 'token';
  cost: number;
  hp: number;
  atk: number;
  arm: number;
  mov: number;
  rng: number;
  effect: Effect;
  creates?: string;
  text: string;
  flavor: string;
  art: string;
}
export interface Pack {
  presentation?: {
    title: string;
    mapName: string;
    factions: Record<string, string>;
    audio?: 'relay';
  };
  id: string;
  version: string;
  cards: Record<string, Card>;
  decks: Record<string, string[]>;
  map: BoardMap;
  rules: {
    id: string;
    version: string;
    cap: number;
    tokenCap: number;
    goal: number;
    rounds: number;
    income: number;
    bank: number;
    handCap: number;
    facing?: boolean;
    elimination?: boolean;
    turns?: 'reinforce' | 'full';
    balance?: true;
  };
}
export interface Setup {
  seed: number;
  seats: { id: Seat; team: string; deck: string }[];
  first: Seat;
}
export interface Piece {
  id: string;
  owner: Seat;
  card: string;
  cell: Cell;
  hp: number;
  ready: boolean;
  facing?: Facing;
  guard?: boolean;
  marked?: Seat;
  module?: 'spread' | 'homing';
  slowed?: boolean;
  disrupted?: boolean;
  lastDisrupt?: number;
  charges?: number;
}
export interface Player {
  id: Seat;
  team: string;
  deck: string;
  cp: number;
  vp: number;
  hand: string[];
  pile: string[];
  discard: string[];
  reacted: boolean;
}
export interface Activation {
  piece: string;
  ap: number;
  moved?: number;
  attacked?: boolean;
  ability?: boolean;
  guarded?: boolean;
  braced?: boolean;
  slowed?: boolean;
}
export interface Pending {
  attacker: string;
  target: string;
  damage: number;
  secondary?: string;
  autoGuard?: true;
}
export interface Outcome {
  winner: Seat | null;
  reason: string;
}
export interface Event {
  text: string;
  kind: string;
  cell?: Cell;
}
export interface Position {
  revision: number;
  round: number;
  first: Seat;
  active: Seat;
  decision: Seat;
  passes: number;
  /** Reinforce & Order only, until the player chooses or skips one activation. */
  followUp?: true;
  /** The first army was wiped out after it ended its Full Command turn. */
  lateWipe?: true;
  /** In the Elimination balance trial, the second side spent its once-per-match Guard. */
  autoGuardUsed?: true;
  pieces: Piece[];
  blocked: Cell[];
  activation?: Activation;
  pending?: Pending;
  outcome?: Outcome;
}
export interface State extends Position {
  players: Record<Seat, Player>;
}
export type Kind =
  | 'deploy'
  | 'tactic'
  | 'activate'
  | 'move'
  | 'attack'
  | 'ability'
  | 'guard'
  | 'finish'
  | 'pass'
  | 'react'
  | 'decline'
  | 'face';
export interface Action {
  id: string;
  kind: Kind;
  label: string;
  card?: string;
  piece?: string;
  target?: string;
  facing?: Facing;
  cell?: Cell;
  secondary?: string;
  path?: Cell[];
  damage?: number;
  /** Preview damage already includes this reduction. */
  autoGuard?: true;
}
export interface Decision {
  revision: number;
  seat: Seat;
  action: string;
}
export interface Observation extends Position {
  self: Seat;
  players: Record<Seat, Omit<Player, 'hand' | 'pile'> & { handCount: number; pileCount: number }>;
  hand: string[];
  legal: Action[];
}
// Engine exports create(pack,setup):State, legal(pack,state):Action[], observe(pack,state,seat):Observation,
// apply(pack,state,decision):{state:State;events:Event[]} (throw on invalid)
// Action.card = card definition ID; duplicate cards share a legal option. piece = acting piece ID;
// target = targeted piece ID; cell = destination/target cell (also for activate). Attack.damage pre-reaction.
// Pack exports from ./pack: pack:Pack, setup(seed:number, decks?:string[],first?:Seat):Setup; seats 'A','B'
// Bot exports choose(pack:Pack, view:Observation, difficulty?:Difficulty):Action
