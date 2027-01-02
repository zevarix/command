import { closeSync, constants, fstatSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Rooms, RoomError, type HostOptions } from './rooms';
import type { Allowance } from './budget';

/**
 * The local host keeps at most four rooms. A single row makes the capacity
 * check, both seat claims, order receipts and private replay atomic together.
 * BEGIN IMMEDIATE serializes writers even when they are separate processes.
 */
export function persistentRooms(path: string, options: HostOptions = {}) {
  if (!path || path === ':memory:') throw Error('Expected a private database path');
  const file = resolve(path);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const fd = openSync(
    file,
    constants.O_RDWR | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0),
    0o600,
  );
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.nlink !== 1) throw Error('Expected a regular private database');
    // Refuse a shared file without changing the mode of an unknown path.
    if (process.platform !== 'win32' && info.mode & 0o077)
      throw Error('Use a private database file with permissions 0600');
  } finally {
    closeSync(fd);
  }
  const db = new DatabaseSync(file, { allowExtension: false });
  const pending: Parameters<NonNullable<HostOptions['onReport']>>[0][] = [];
  const config: HostOptions = { ...options, onReport: (report) => pending.push(report) };
  let cache: { raw: string; rooms: Rooms } | undefined;
  try {
    db.exec(
      'PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; BEGIN IMMEDIATE',
    );
    if (
      !db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='room_authority'")
        .get()
    ) {
      if (
        db.prepare('SELECT name FROM sqlite_master').get() ||
        db.prepare('PRAGMA user_version').get()?.['user_version'] !== 0
      )
        throw Error('Unknown database. Select a new file for Command.');
      db.exec(
        'CREATE TABLE room_authority (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL) STRICT; PRAGMA user_version=1',
      );
      const initial = new Rooms(config).exportState();
      db.prepare('INSERT INTO room_authority VALUES (1,?)').run(JSON.stringify(initial));
    }
    if (db.prepare('PRAGMA user_version').get()?.['user_version'] !== 1)
      throw Error('Unsupported room database version');
    db.exec('COMMIT');

    const load = db.prepare('SELECT payload FROM room_authority WHERE id=1');
    const save = db.prepare('UPDATE room_authority SET payload=? WHERE id=1');
    function run<T>(operation: (rooms: Rooms) => T): T {
      let result!: T;
      let rejected: RoomError | undefined;
      db.exec('BEGIN IMMEDIATE');
      try {
        const raw = load.get()?.['payload'];
        if (typeof raw !== 'string' || raw.length > 262144)
          throw Error('Missing or oversized room checkpoint');
        const rooms = cache?.raw === raw ? cache.rooms : Rooms.restore(JSON.parse(raw), config);
        // Persist rejected attempt counters and expired deadlines as well.
        try {
          result = operation(rooms);
        } catch (e) {
          if (!(e instanceof RoomError)) throw e;
          rejected = e;
        }
        const next = JSON.stringify(rooms.exportState());
        if (next !== raw && save.run(next).changes !== 1)
          throw Error('Room checkpoint unavailable');
        db.exec('COMMIT');
        cache = { rooms, raw: next };
      } catch (e) {
        pending.length = 0;
        cache = undefined;
        db.exec('ROLLBACK');
        throw e;
      }
      // Console notifications are best effort. Reports remain in the ledger.
      for (const report of pending.splice(0)) options.onReport?.(report);
      if (rejected) throw rejected;
      return result;
    }

    run((rooms) => rooms.sweep());
    return {
      open: (existing?: string) => run((r) => r.open(existing)),
      identify: (subject: string) => run((r) => r.identify(subject)),
      read: (token: string) => run((r) => r.read(token)),
      watch: (token: string) => run((r) => r.watch(token)),
      stamp: (token: string) => run((r) => r.stamp(token)),
      send: (token: string, command: unknown) => run((r) => r.send(token, command)),
      restrict: (available: Allowance) => run((r) => r.restrict(available)),
      closeAdmission: () => run((r) => r.closeAdmission()),
      usage: () => run((r) => r.usage()),
      reports: () => run((r) => r.reports()),
      exportState: () => run((r) => r.exportState()),
      sweep: () => run((r) => r.sweep()),
      close: () => db.close(),
    };
  } catch (e) {
    db.close();
    throw e;
  }
}
