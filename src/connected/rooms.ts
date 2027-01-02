import { ceiling, Budget, type Allowance } from './budget';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { foundations, pack, setup } from '../pack';
import { loadManifest } from '../manifest';
import { second } from '../second-pack';
import { Match } from '../replay';
import type { Action, Pack } from '../types';
import type { Command, ReportReason, RoomState } from './wire';

export const catalog = [foundations, second].map(({ id, title, version, mapName }) => ({
  id,
  title,
  version,
  map: mapName,
}));
const content = [pack, loadManifest(second)];
const windowMs = 300_000;
const closed = 'The match has closed.';
const expired = 'No opponent joined in time. Try again or play offline.';
const timeout = (seat: string) => 'Time ran out for seat ' + seat + '. No rating change.';
const departed = (seat: string) => 'Seat ' + seat + ' left the match. No rating change.';
export { ceiling } from './budget';
export class RoomError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function reject(code: number, message: string): never {
  throw new RoomError(code, message);
}
function checkShape(value: unknown): asserts value is Command {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    reject(400, 'Expected a room command.');
  const c = value as Record<string, unknown>;
  const shape = (...keys: string[]) =>
    Object.keys(c).length === keys.length + 1 &&
    keys.every((k) =>
      k === 'revision'
        ? Number.isSafeInteger(c[k]) && Number(c[k]) >= 0
        : typeof c[k] === 'string' && c[k].length > 0 && c[k].length <= 80,
    );
  switch (c['type']) {
    case 'create':
    case 'queue':
      if (shape('pack')) return;
      break;
    case 'join':
      if (shape('pack', 'invite')) return;
      break;
    case 'cancel':
    case 'leave':
      if (shape('room')) return;
      break;
    case 'report':
      if (shape('room', 'reason') && ['conduct', 'stalling', 'bug'].includes(String(c['reason'])))
        return;
      break;
    case 'play':
      if (shape('room', 'revision', 'action', ...('piece' in c ? ['piece'] : []))) return;
      break;
  }
  reject(400, 'Invalid room command.');
}

interface Session {
  room?: Room;
  reason?: string;
  seen: number;
  posts: number;
  reads: number;
  reset: number;
}
interface Report {
  room: string;
  from: string;
  reason: ReportReason;
  revision: number;
  at: number;
}
interface Room {
  id: string;
  pack: Pack;
  mode: 'invite' | 'community';
  members: Session[];
  expires: number;
  invite?: string;
  game?: Match;
  end?: string;
  reported: Set<string>;
  receipts: Map<number, string>;
}

function orders(game: Match, start: Action) {
  return game.previewUnit(start).legal.filter((a) => a.kind !== 'finish');
}
type SavedSession = Omit<Session, 'room'> & { key: string };
interface SavedRoom {
  id: string;
  pack: string;
  mode: Room['mode'];
  expires: number;
  members: (string | null)[];
  invite?: string;
  end?: string;
  game?: { seed: number; commands: number[]; check: string };
}
interface Recovery {
  admitted: number;
  peak: number;
  slots: number;
  remaining: number;
  sessions: SavedSession[];
  reports: Report[];
  rooms: SavedRoom[];
}
export interface RoomSnapshot {
  format: 'command.rooms/1';
  state: Recovery;
  check: string;
}

function digest(input: string) {
  return createHash('sha256').update(input).digest('hex');
}
// JSONB may reorder object fields. This checksum detects drift in trusted
// storage. Only a trusted authority can read or write the private data.
function checksum(value: unknown) {
  return digest(
    JSON.stringify(value, (_, v: unknown) => {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
      const fields: [string, unknown][] = Object.entries(v);
      return Object.fromEntries(fields.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }),
  );
}
function verify(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid room checkpoint');
}
const natural = (n: number, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;
const roomKey = (id: string) =>
  typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
const keyFor = (token: string) => digest('command.session/1:' + token);
const minutes = (n: number) => n * 60_000;
export interface HostOptions {
  now?: () => number;
  /** For repeatable tests only. Never accepted over the wire. */
  deal?: () => number;
  slots?: number;
  allowance?: number;
  available?: Allowance;
  onReport?: (report: Readonly<Report>) => void;
}

/** Single writer. All membership and decision checks complete in one synchronous turn. */
export class Rooms {
  readonly #sessions = new Map<string, Session>();
  readonly #rooms = new Set<Room>();
  readonly #reports: Report[] = [];
  readonly #now: () => number;
  readonly #deal: () => number;
  #slots: number;
  readonly #report?: HostOptions['onReport'];
  #budget: Budget;
  #peak = 0;
  #admitted = 0;
  constructor(options: HostOptions = {}) {
    this.#now = options.now ?? Date.now;
    this.#deal = options.deal ?? (() => randomInt(0x100000000));
    this.#slots = options.slots ?? ceiling.simultaneous;
    this.#report = options.onReport;
    this.#budget = new Budget(options.allowance ?? ceiling.admissions, options.available);
    if (!Number.isSafeInteger(this.#slots) || this.#slots < 0 || this.#slots > ceiling.simultaneous)
      throw Error('Invalid room budget');
  }
  // Never serialize a live Match, session bearer, Subject or callback. For
  // each engine revision store only the ordinal in its deterministic legal
  // list. Replaying the ordinals also rebuilds exact first-order receipts.
  exportState(): RoomSnapshot {
    const keys = new Map([...this.#sessions].map(([key, m]) => [m, key]));
    const state: Recovery = {
      admitted: this.#admitted,
      peak: this.#peak,
      slots: this.#slots,
      remaining: this.#budget.remaining,
      sessions: [...this.#sessions].map(([key, { reason, seen, posts, reads, reset }]) => ({
        key,
        seen,
        posts,
        reads,
        reset,
        ...(reason ? { reason } : {}),
      })),
      reports: this.reports(),
      rooms: [...this.#rooms].map((r) => ({
        id: r.id,
        pack: r.pack.id,
        mode: r.mode,
        expires: r.expires,
        members: r.members.map((m) => (m.room === r ? keys.get(m)! : null)),
        ...(r.invite ? { invite: r.invite } : {}),
        ...(r.end ? { end: r.end } : {}),
        ...(r.game ? { game: this.#recording(r.game) } : {}),
      })),
    };
    return { format: 'command.rooms/1', state, check: checksum(state) };
  }
  readonly #cache = new WeakMap<Match, NonNullable<SavedRoom['game']>>();
  #recording(game: Match) {
    let entry = this.#cache.get(game);
    if (entry?.commands.length !== game.length) {
      entry = {
        seed: game.seed,
        commands: game.exportPrivate().steps.map((s) => Number(s.command.action.split('.')[1])),
        check: game.id,
      };
      this.#cache.set(game, entry);
    }
    return { ...entry, commands: [...entry.commands] };
  }
  static restore(input: unknown, options: HostOptions = {}): Rooms {
    try {
      const snapshot = input as RoomSnapshot;
      verify(
        snapshot?.format === 'command.rooms/1' &&
          typeof snapshot.check === 'string' &&
          Object.keys(snapshot).length === 3,
      );
      const s = snapshot.state;
      verify(
        s &&
          Array.isArray(s.rooms) &&
          s.rooms.length <= ceiling.simultaneous &&
          Array.isArray(s.sessions) &&
          s.sessions.length <= ceiling.sessions &&
          Array.isArray(s.reports) &&
          s.reports.length <= ceiling.admissions * 2,
      );
      verify(
        natural(s.admitted, ceiling.admissions) &&
          natural(s.remaining, ceiling.admissions - s.admitted) &&
          natural(s.slots, ceiling.simultaneous) &&
          natural(s.peak, Math.min(s.admitted, ceiling.simultaneous)) &&
          s.rooms.length <= s.peak &&
          checksum(s) === snapshot.check,
      );
      const initial = { ...options, slots: s.slots, allowance: s.remaining };
      delete initial.available;
      const host = new Rooms(initial);
      host.#admitted = s.admitted;
      host.#peak = s.peak;
      for (const { key, seen, posts, reads, reset, reason } of s.sessions) {
        verify(typeof key === 'string' && /^[a-f0-9]{64}$/.test(key) && !host.#sessions.has(key));
        verify(
          [seen, posts, reads, reset].every((x) => natural(x)) &&
            (reason === undefined || reason === closed || reason === expired),
        );
        host.#sessions.set(key, { seen, posts, reads, reset, ...(reason ? { reason } : {}) });
      }
      const submitted = new Set<string>();
      for (const { room, from, reason, revision, at } of s.reports) {
        verify(roomKey(room) && (from === 'A' || from === 'B') && !submitted.has(room + from));
        verify(
          ['conduct', 'stalling', 'bug'].includes(reason) &&
            natural(revision, ceiling.decisions) &&
            natural(at),
        );
        submitted.add(room + from);
        host.#reports.push({ room, from, reason, revision, at });
      }
      const ids = new Set<string>(),
        invites = new Set<string>();
      for (const saved of s.rooms) {
        const { id, mode, members, expires, game, invite, end } = saved;
        const pack = content.find((p) => p.id === saved.pack);
        verify(
          pack &&
            roomKey(id) &&
            !ids.has(id) &&
            natural(expires) &&
            (mode === 'community' || mode === 'invite'),
        );
        ids.add(id);
        verify(
          Array.isArray(members) && members.length === (game ? 2 : 1) && members.some(Boolean),
        );
        if (invite !== undefined) {
          verify(
            typeof invite === 'string' && /^[0-9A-F]{12}$/.test(invite) && !invites.has(invite),
          );
          invites.add(invite);
        }
        verify(
          !!invite === (!game && mode === 'invite') && (!end || (game && typeof end === 'string')),
        );
        const r: Room = {
          id,
          mode,
          pack,
          expires,
          ...(invite ? { invite } : {}),
          members: [],
          reported: new Set(),
          receipts: new Map(),
        };
        for (const key of members) {
          if (key === null) {
            verify(end);
            // A departed seat must not follow its owner into a new room.
            r.members.push({ seen: 0, posts: 0, reads: 0, reset: 0 });
          } else {
            const m = host.#sessions.get(key);
            verify(m && !m.room && !m.reason);
            m.room = r;
            r.members.push(m);
          }
        }
        if (game) {
          host.#replay(r, game);
          if (r.end || end === undefined) verify(r.end === end);
          else
            verify(
              end === timeout(r.game!.decision) ||
                members.some((key, i) => key === null && end === departed(i === 0 ? 'A' : 'B')),
            );
          if (end !== undefined) r.end = end;
          r.expires = expires;
        }
        for (const report of host.#reports)
          if (report.room === id) {
            verify(r.game && report.revision <= r.game.length);
            r.reported.add(report.from);
          }
        host.#rooms.add(r);
      }
      verify(host.exportState().check === snapshot.check);
      // Persisted ceilings can only be tightened. Existing rooms survive a
      // drop in capacity, including their still-reserved second seats.
      if (options.slots !== undefined) {
        verify(natural(options.slots, ceiling.simultaneous));
        host.#slots = Math.min(host.#slots, options.slots);
      }
      if (options.allowance !== undefined) {
        verify(natural(options.allowance, ceiling.admissions));
        host.#budget = new Budget(
          Math.min(s.remaining, Math.max(0, options.allowance - s.admitted)),
        );
      }
      if (options.available !== undefined) host.restrict(options.available);
      host.sweep();
      return host;
    } catch {
      throw Error('Invalid or incompatible private room checkpoint');
    }
  }
  #replay(r: Room, saved: NonNullable<SavedRoom['game']>) {
    verify(
      natural(saved.seed, 0xffffffff) &&
        Array.isArray(saved.commands) &&
        saved.commands.length <= ceiling.decisions &&
        saved.commands.every((n) => natural(n, 9999)),
    );
    const game = (r.game = new Match(r.pack, setup(saved.seed, Object.keys(r.pack.decks))));
    while (game.length < saved.commands.length) {
      const n = game.length;
      const legal = game.view().legal;
      const ordinal = saved.commands[n];
      verify(ordinal !== undefined);
      const first = legal[ordinal];
      verify(first);
      const piece = first.kind === 'activate' ? first.piece : undefined;
      const revision = n + (piece ? 1 : 0);
      verify(revision < saved.commands.length);
      const action = revision + '.' + saved.commands[revision];
      this.#play(
        r,
        game.decision,
        { type: 'play', room: r.id, revision: n, ...(piece ? { piece } : {}), action },
        legal,
      );
    }
    verify(game.id === saved.check);
    this.#cache.set(game, { seed: saved.seed, commands: [...saved.commands], check: saved.check });
  }
  // A waiting room reserves both seats through completion. Do not refund cancellations.
  restrict(available: Allowance) {
    this.#budget.restrict(available);
  }
  closeAdmission() {
    this.restrict({ egress: 0, requests: 0, storage: 0 });
  }
  usage() {
    const rooms = [...this.#rooms];
    return {
      admitted: this.#admitted,
      remaining: this.#budget.remaining,
      active: rooms.length,
      peak: this.#peak,
      occupied: rooms.reduce((n, r) => n + r.members.filter((m) => m.room === r).length, 0),
      decisions: rooms.reduce((n, r) => n + (r.game?.length ?? 0), 0),
      // Logical retained record only. Does not estimate Postgres indexes or JS heap.
      recordBytes: new TextEncoder().encode(
        JSON.stringify(rooms.map((r) => r.game?.exportPrivate() ?? null)),
      ).byteLength,
      reports: this.#reports.length,
    };
  }
  reports() {
    return structuredClone(this.#reports);
  }
  open(existing?: string) {
    this.sweep();
    return this.#open(
      existing && this.#sessions.has(keyFor(existing))
        ? existing
        : randomBytes(32).toString('base64url'),
    );
  }
  // Only an authenticated adapter calls this method. The Subject is never
  // accepted in a room command and never appears in a snapshot or view.
  identify(subject: string) {
    if (typeof subject !== 'string' || subject.length === 0 || subject.length > 256)
      reject(401, 'Invalid identity.');
    this.sweep();
    return this.#open(digest('command.subject/1:' + subject));
  }
  #open(token: string) {
    const key = keyFor(token);
    const existing = this.#sessions.get(key);
    if (existing) existing.seen = this.#now();
    else {
      if (this.#sessions.size >= ceiling.sessions)
        reject(503, 'Session limit reached. Offline play is available.');
      this.#sessions.set(key, {
        seen: this.#now(),
        posts: 0,
        reads: 0,
        reset: this.#now() + minutes(1),
      });
    }
    return token;
  }
  #session(token: string, touch: boolean) {
    const s = this.#sessions.get(keyFor(token));
    if (!s) reject(401, 'Session expired. Reload to reconnect.');
    if (touch) s.seen = this.#now();
    return s;
  }
  #finish(r: Room, reason: string) {
    r.end = reason;
    r.expires = this.#now() + windowMs;
  }
  sweep() {
    const now = this.#now();
    for (const r of this.#rooms) {
      if (now < r.expires) continue;
      if (r.game && !r.end) {
        r.end = timeout(r.game.decision);
        r.expires += windowMs;
        if (now < r.expires) continue;
      }
      for (const m of r.members)
        if (m.room === r) {
          delete m.room;
          m.reason = r.game ? closed : expired;
        }
      this.#rooms.delete(r);
    }
    for (const [id, m] of this.#sessions)
      if (!m.room && now - m.seen > minutes(30)) this.#sessions.delete(id);
  }
  #seat(r: Room, m: Session) {
    return r.members[0] === m ? 'A' : 'B';
  }
  #online(r: Room, m: Session) {
    return r.members.some((o) => o !== m && o.room === r && this.#now() - o.seen < 40_000);
  }
  #stamp(m: Session) {
    const r = m.room;
    if (!r) return m.reason ? 'expired' : 'lobby';
    return [
      r.id,
      r.game?.length ?? 'wait',
      +!!r.end,
      +this.#online(r, m),
      +r.reported.has(this.#seat(r, m)),
    ].join('.');
  }
  stamp(token: string) {
    return this.#stamp(this.#session(token, false));
  }
  watch(token: string) {
    const m = this.#session(token, false);
    const now = this.#now();
    if (now >= m.reset) {
      m.posts = m.reads = 0;
      m.reset = now + minutes(1);
    }
    if (++m.reads > 240) reject(429, 'Too many reads. Wait a minute.');
    return this.read(token);
  }
  read(token: string): RoomState {
    this.sweep();
    const m = this.#session(token, true);
    const r = m.room;
    const base = { stamp: this.#stamp(m), packs: catalog };
    if (!r) return { ...base, phase: 'lobby', ...(m.reason ? { reason: m.reason } : {}) };
    const info = { ...base, room: r.id, pack: r.pack.id, mode: r.mode, expires: r.expires };
    if (!r.game) return { ...info, phase: 'waiting', ...(r.invite ? { invite: r.invite } : {}) };
    const seat = this.#seat(r, m),
      game = r.game;
    const view = game.view(seat);
    const previews: Record<string, Action[]> = {};
    for (const a of view.legal)
      if (!r.end && a.kind === 'activate') previews[a.piece!] = orders(game, a);
    return {
      ...info,
      phase: r.end ? 'finished' : 'playing',
      opponentOnline: this.#online(r, m),
      ...(r.end ? { reason: r.end } : {}),
      reported: r.reported.has(seat),
      view: r.end ? { ...view, legal: [] } : view,
      previews,
      events: game.events(game.length, Math.max(0, game.length - 6)).slice(-8),
    };
  }
  #admit(m: Session, c: Extract<Command, { pack: string }>) {
    if (m.room) reject(409, 'Already in a room. Return to the lobby first.');
    const selected = content.find((p) => p.id === c.pack);
    if (!selected) reject(422, 'Choose a supported pack. Custom rules are offline only.');
    const invite = c.type === 'join' ? c.invite.replace(/[\s-]/g, '').toUpperCase() : '';
    const waiting = [...this.#rooms].find(
      (r) =>
        !r.game &&
        r.pack === selected &&
        (c.type === 'queue' ? r.mode === 'community' : c.type === 'join' && r.invite === invite),
    );
    if (waiting) {
      const game = new Match(selected, setup(this.#deal(), Object.keys(selected.decks)));
      waiting.members.push(m);
      waiting.game = game;
      delete waiting.invite;
      waiting.expires = this.#now() + windowMs;
      m.room = waiting;
    } else {
      if (c.type === 'join')
        reject(404, 'Check the invite and selected pack. The room may have closed.');
      if (this.#rooms.size >= this.#slots || !this.#budget.claim())
        reject(503, 'Room capacity reached. Play offline or try later.');
      let code: string | undefined;
      if (c.type === 'create') {
        do {
          code = randomBytes(6).toString('hex').toUpperCase();
        } while ([...this.#rooms].some((r) => r.invite === code));
      }
      m.room = {
        id: randomUUID(),
        pack: selected,
        mode: c.type === 'queue' ? 'community' : 'invite',
        members: [m],
        ...(code ? { invite: code } : {}),
        expires: this.#now() + windowMs,
        reported: new Set(),
        receipts: new Map(),
      };
      this.#rooms.add(m.room);
      this.#admitted++;
      this.#peak = Math.max(this.#peak, this.#rooms.size);
    }
    delete m.reason;
  }
  #play(r: Room, seat: string, c: Extract<Command, { type: 'play' }>, knownLegal?: Action[]) {
    const game = r.game!;
    const { revision, action, piece } = c;
    const fingerprint = JSON.stringify([seat, piece, action]);
    if (r.receipts.get(revision) === fingerprint) return;
    if (r.end || revision !== game.length)
      reject(409, 'Position changed. Review the current turn.');
    if (seat !== game.decision) reject(403, 'Wait for your turn.');
    const legal = knownLegal ?? game.view(seat).legal;
    if (piece) {
      const start = legal.find((a) => a.kind === 'activate' && a.piece === piece);
      const order = start && orders(game, start).find((a) => a.id === action);
      if (!start || !order) reject(422, 'Select a legal order for this unit.');
      if (game.length + 2 > ceiling.decisions)
        reject(409, 'Only one decision left. Choose another order.');
      game.playUnit(start, order);
    } else {
      if (!legal.some((a) => a.id === action && a.kind !== 'activate'))
        reject(422, 'Choose an available order.');
      game.play({ revision, action, seat });
    }
    r.receipts.set(revision, fingerprint);
    r.expires = this.#now() + windowMs;
    if (game.result) this.#finish(r, game.result.reason);
    else if (game.length >= ceiling.decisions)
      this.#finish(r, 'Decision limit reached. No rating change.');
  }
  send(token: string, value: unknown): RoomState {
    this.sweep();
    const m = this.#session(token, true);
    const now = this.#now();
    if (now >= m.reset) {
      m.posts = m.reads = 0;
      m.reset = now + minutes(1);
    }
    if (++m.posts > 120) reject(429, 'Too many commands. Wait a minute.');
    checkShape(value);
    if ('pack' in value) this.#admit(m, value);
    else {
      const r = m.room;
      if (r?.id !== value.room) reject(409, 'This room is no longer active.');
      const seat = this.#seat(r, m);
      if (value.type === 'cancel') {
        if (r.game) reject(409, 'An opponent has joined. Check the match before leaving.');
        this.#rooms.delete(r);
        delete m.room;
      } else if (value.type === 'leave') {
        if (!r.game) reject(409, 'Cancel this waiting room instead.');
        if (!r.end) this.#finish(r, departed(seat));
        delete m.room;
        if (!r.members.some((o) => o.room === r)) this.#rooms.delete(r);
      } else if (!r.game) reject(409, 'Waiting for an opponent.');
      else if (value.type === 'report') {
        if (!r.reported.has(seat)) {
          r.reported.add(seat);
          const report = {
            room: r.id,
            revision: r.game.length,
            from: seat,
            at: now,
            reason: value.reason,
          };
          this.#reports.push(report);
          this.#report?.({ ...report });
        }
      } else if (value.type === 'play') this.#play(r, seat, value);
    }
    return this.read(token);
  }
}
