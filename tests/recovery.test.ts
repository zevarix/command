import { fixtureAt } from './fixtures';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { Rooms, RoomError, catalog, type RoomSnapshot } from '../src/connected/rooms';
import { persistentRooms } from '../src/connected/storage';
import { roomState } from '../src/connected/wire';
import { Match } from '../src/replay';
import { pack } from '../src/pack';
import fixture from './fixtures/relay-07.json' with { type: 'json' };

const queue = { type: 'queue', pack: pack.id };
const create = { type: 'create', pack: pack.id };
const deal = () => fixture.setup.seed;
const code = (status: number) => (e: unknown) => e instanceof RoomError && e.status === status;
const json = (input: unknown): unknown => JSON.parse(JSON.stringify(input));
function database(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'command-recovery-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'rooms.sqlite');
}

// A real process can be killed after an acknowledged move. No shutdown hook
// or one-time on-disk flush can make this test pass.
async function worker(t: TestContext, file: string, port = 0) {
  const script = `
    import {startHost} from './src/connected/host.ts'
    const h=await startHost({database:process.env.FILE,port:Number(process.env.PORT),deal:()=>275,allowance:1})
    process.send({origin:h.origin,tokens:[h.rooms.open(),h.rooms.open()]})
  `;
  const child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    env: { ...process.env, FILE: file, PORT: String(port) },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  t.after(() => stop(child));
  const messages: unknown[] = await Promise.race([
    once(child, 'message'),
    once(child, 'exit').then(() => {
      throw Error('Room worker failed to start');
    }),
  ]);
  const started = fixtureAt(messages, 0);
  assert.ok(started && typeof started === 'object' && 'origin' in started && 'tokens' in started);
  const { origin, tokens } = started;
  assert.ok(typeof origin === 'string' && Array.isArray(tokens) && tokens.length === 2);
  const a: unknown = tokens[0],
    b: unknown = tokens[1];
  assert.ok(typeof a === 'string' && typeof b === 'string');
  const request = (token: string, command?: unknown) =>
    fetch(origin + '/room', {
      method: command ? 'POST' : 'GET',
      headers: {
        origin,
        cookie: 'command_' + new URL(origin).port + '=' + token,
        'content-type': 'application/json',
      },
      body: command ? JSON.stringify(command) : null,
    });
  async function play(token: string, command?: unknown) {
    const response = await request(token, command);
    assert.equal(response.status, 200);
    const state: unknown = await response.json();
    assert.ok(roomState(state));
    return state;
  }
  return { origin, tokens: [a, b] as const, request, play, child };
}
async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
}

void test(
  'SIGKILL during defense preserves both views, first-order receipts, reports and the outcome',
  { timeout: 30000 },
  async (t) => {
    const file = database(t);
    let host = await worker(t, file);
    const [a, b] = host.tokens;
    const { room } = await host.play(a, queue);
    await host.play(b, queue);
    const game = new Match(pack, fixture.setup);
    let crashes = 0;
    while (!game.result) {
      const token = game.decision === 'A' ? a : b;
      const n = game.length;
      const first = game
        .view()
        .legal.find((a) => a.id === fixtureAt(fixture.steps, n).command.action)!;
      const cmd = { type: 'play', room, revision: n, action: first.id };
      if (first.kind === 'activate') {
        Object.assign(cmd, {
          piece: first.piece,
          action: fixtureAt(fixture.steps, n + 1).command.action,
        });
        game.play(fixtureAt(fixture.steps, n).command);
      }
      game.play(fixtureAt(fixture.steps, game.length).command);
      const response = await host.play(token, cmd);
      assert.equal(response.view?.revision, game.length);
      if (!game.view().pending && !game.result) continue;

      crashes++;
      const report = { type: 'report', room, reason: 'bug' };
      await host.play(a, report);
      const before = [await host.play(a), await host.play(b)];
      const port = Number(new URL(host.origin).port);
      await stop(host.child);
      for (const token of [a, b]) assert.equal(readFileSync(file).includes(token), false);
      host = await worker(t, file, port);
      for (const [i, id] of [a, b].entries()) {
        const restored = await host.play(id);
        assert.deepEqual(restored, before[i]);
        assert.deepEqual(restored.view, json(game.view(i === 0 ? 'A' : 'B')));
        assert.ok(
          !/"(?:seed|pile|steps|setup|commands|sessions|snapshot|check)":/.test(
            JSON.stringify(restored),
          ),
        );
      }
      assert.equal((await host.play(fixtureAt(host.tokens, 0))).phase, 'lobby');
      assert.equal((await host.request(fixtureAt(host.tokens, 0), cmd)).status, 409);
      assert.equal((await host.play(a, report)).reported, true);
      assert.deepEqual(await host.play(token, cmd), before[token === a ? 0 : 1]);
      assert.equal((await host.request(token, { ...cmd, action: 'different' })).status, 409);
    }
    assert.ok(crashes >= 2);
    assert.deepEqual((await host.play(b)).view?.outcome, game.result);
    const authority = persistentRooms(file);
    try {
      assert.equal(authority.reports().length, 1);
      assert.equal(authority.usage().remaining, 0);
      assert.equal(fixtureAt(authority.exportState().state.rooms, 0).game?.check, game.id);
    } finally {
      authority.close();
    }
  },
);

void test(
  'two processes race for one queue seat and one decision, with no stale writes',
  { timeout: 20000 },
  async (t) => {
    const file = database(t);
    const [x, y] = await Promise.all([worker(t, file), worker(t, file)]);
    const [a, b] = x.tokens;
    const [c, d] = y.tokens;
    const { room } = await x.play(a, queue);
    const joins = await Promise.all([x.request(b, queue), y.request(c, queue)]);
    assert.deepEqual(joins.map((r) => r.status).sort(), [200, 503]);
    const opponent = joins[0].ok ? b : c;
    const state = await y.play(a);
    const moves = state
      .view!.legal.slice(0, 2)
      .map((a) => ({ type: 'play', room, revision: 0, action: a.id }));
    const plays = await Promise.all([x.request(a, moves[0]), y.request(a, moves[1])]);
    assert.deepEqual(plays.map((r) => r.status).sort(), [200, 409]);
    const cmd = moves[plays[0].ok ? 0 : 1];
    for (const h of [x, y]) {
      assert.equal((await h.play(a, cmd)).view?.revision, 1);
      assert.equal((await h.play(opponent)).view?.revision, 1);
      assert.equal((await h.request(d, create)).status, 503);
    }
    await y.play(opponent, { type: 'leave', room });
    await x.play(a, { type: 'leave', room });
    assert.equal((await x.request(d, create)).status, 503);
  },
);

void test('JSONB key ordering, trusted subjects, partial departures, budgets and absolute deadlines survive recovery', () => {
  let time = 100;
  const options = { now: () => time, deal, allowance: 4, slots: 2 };
  let host = new Rooms(options);
  const subject = 'pre-authenticated-subject';
  const a = host.identify(subject),
    b = host.identify('second'),
    c = host.open();
  const { room, invite } = host.send(a, create);
  const next = { ...queue, pack: fixtureAt(catalog, 1).id };
  const other = host.send(c, next);
  const snapshot = host.exportState();
  const saved = JSON.stringify(snapshot, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).reverse())
      : v,
  );
  for (const id of [subject, a, b, c]) assert.equal(saved.includes(id), false);
  host = Rooms.restore(JSON.parse(saved), options);
  assert.equal(host.identify(subject), a);
  assert.equal(host.open(c), c);
  assert.throws(() => host.read(fixtureAt(snapshot.state.sessions, 0).key), code(401));
  assert.equal(host.read(c).room, other.room);
  const joined = host.send(b, { type: 'join', invite, pack: pack.id });
  assert.equal(joined.room, room);
  host.send(a, { type: 'leave', room });
  const matched = host.send(a, next);
  assert.equal(matched.room, other.room);
  host = Rooms.restore(host.exportState(), { ...options, slots: 1, allowance: 2 });
  assert.match(host.read(b).reason!, /left/);
  assert.equal(host.read(a).view?.self, 'B');
  assert.equal(host.read(c).view?.self, 'A');
  assert.equal(host.usage().occupied, 3);
  assert.equal(host.usage().remaining, 0);
  const before = host.exportState();
  time = matched.expires! + 1000;
  host = Rooms.restore(before, options);
  assert.equal(host.read(a).phase, 'finished');
  assert.match(host.read(a).reason!, /Time ran out/);
  assert.equal(host.read(a).expires, matched.expires! + 300000);
  time += 300000;
  host = Rooms.restore(before, options);
  assert.equal(host.read(a).phase, 'lobby');
  assert.equal(host.usage().active, 0);
  assert.equal(host.exportState().state.slots, 1);
  assert.throws(() => host.send(b, queue), code(503));
});

void test('invalid or incompatible private checkpoints fail closed even with a recomputed outer checksum', () => {
  const h = new Rooms({ deal });
  const a = h.open(),
    b = h.open();
  const { room } = h.send(a, queue);
  h.send(b, queue);
  h.send(a, {
    type: 'play',
    room,
    revision: 0,
    action: fixtureAt(fixture.steps, 0).command.action,
  });
  const saved = h.exportState();
  fixtureAt(saved.state.rooms, 0).game!.commands.length = 0;
  assert.equal(fixtureAt(h.exportState().state.rooms, 0).game?.commands.length, 1);
  assert.throws(() => Rooms.restore(saved), /checkpoint/);
  function damaged(change: (s: RoomSnapshot['state']) => void) {
    const snapshot = h.exportState();
    change(snapshot.state);
    snapshot.check = createHash('sha256')
      .update(
        JSON.stringify(snapshot.state, (_, v: unknown) =>
          v && typeof v === 'object' && !Array.isArray(v)
            ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
            : v,
        ),
      )
      .digest('hex');
    assert.throws(() => Rooms.restore(snapshot), /checkpoint/);
  }
  damaged((s) => (fixtureAt(s.rooms, 0).members[0] = fixtureAt(fixtureAt(s.rooms, 0).members, 1)));
  damaged((s) => (fixtureAt(s.rooms, 0).game!.commands[0] = 999));
  damaged((s) => (fixtureAt(s.rooms, 0).game!.commands[0] = 0));
  damaged((s) => fixtureAt(s.rooms, 0).game!.seed++);
  damaged((s) => (fixtureAt(s.rooms, 0).game!.check = 'wrong'));
  damaged((s) => (fixtureAt(s.rooms, 0).end = 'Unexpected outcome'));
  damaged((s) => (fixtureAt(s.rooms, 0).end = 'Seat A left the match. No rating change.'));
  damaged((s) => (fixtureAt(s.sessions, 0).reason = 'Unexpected outcome'));
  damaged((s) => s.remaining++);
  damaged((s) => (fixtureAt(s.rooms, 0).pack = 'unknown'));
});

void test('SQLite retains rejected attempts, rolls back failed writes and refuses a damaged file', (t) => {
  const file = database(t);
  const options = { now: () => 1000, deal };
  const first = persistentRooms(file, options);
  const a = first.open();
  for (let i = 0; i < 120; i++) assert.throws(() => first.send(a, {}), code(400));
  first.close();
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  const second = persistentRooms(file, options);
  const db = new DatabaseSync(file);
  try {
    assert.throws(() => second.send(a, queue), code(429));
    const b = second.open();
    db.exec(
      "CREATE TRIGGER broken BEFORE UPDATE ON room_authority BEGIN SELECT RAISE(ABORT,'write failed'); END",
    );
    assert.throws(() => second.send(b, create), /write failed/);
    db.exec('DROP TRIGGER broken');
    assert.equal(second.read(b).phase, 'lobby');
    assert.equal(second.usage().admitted, 0);
    assert.equal(second.send(b, create).phase, 'waiting');
    db.exec("UPDATE room_authority SET payload='{}'");
    assert.throws(() => second.read(a), /checkpoint/);
    assert.throws(() => persistentRooms(file), /checkpoint/);
    assert.equal(db.prepare('SELECT payload FROM room_authority').get()?.['payload'], '{}');
    db.exec('PRAGMA user_version=999');
    assert.throws(() => persistentRooms(file), /version/);
  } finally {
    second.close();
    db.close();
  }
});
