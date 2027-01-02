import type { Observation, Event, Action } from '../types';

export type ReportReason = 'conduct' | 'stalling' | 'bug';
export type Command =
  | { type: 'create' | 'queue'; pack: string }
  | { type: 'join'; pack: string; invite: string }
  | { type: 'cancel' | 'leave'; room: string }
  | { type: 'report'; room: string; reason: ReportReason }
  | { type: 'play'; room: string; revision: number; action: string; piece?: string };

export interface RoomState {
  stamp: string;
  packs: { id: string; title: string; version: string; map: string }[];
  phase: 'lobby' | 'waiting' | 'playing' | 'finished';
  room?: string;
  mode?: 'invite' | 'community';
  pack?: string;
  invite?: string;
  expires?: number;
  opponentOnline?: boolean;
  reported?: boolean;
  view?: Observation;
  previews?: Record<string, Action[]>;
  events?: Event[];
  reason?: string;
}

// Responses come from the matching Command host. Reject malformed JSON
// envelopes before handing their contents to the UI or local controller.
export function fields(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function observation(value: unknown): value is Observation {
  return (
    fields(value) &&
    typeof value['self'] === 'string' &&
    typeof value['decision'] === 'string' &&
    Number.isSafeInteger(value['revision']) &&
    fields(value['players']) &&
    Array.isArray(value['legal']) &&
    Array.isArray(value['hand']) &&
    Array.isArray(value['pieces'])
  );
}

export function roomState(value: unknown): value is RoomState {
  if (!fields(value) || typeof value['stamp'] !== 'string' || !Array.isArray(value['packs']))
    return false;
  switch (value['phase']) {
    case 'lobby':
      return true;
    case 'waiting':
      return typeof value['room'] === 'string';
    case 'playing':
    case 'finished':
      return typeof value['room'] === 'string' && observation(value['view']);
    default:
      return false;
  }
}
