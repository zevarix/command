import { fixtureAt } from './fixtures';
import { admissions, reserve } from '../src/connected/budget';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startHost } from '../src/connected/host';
import { Rooms, RoomError, catalog, ceiling } from '../src/connected/rooms';
import { Match } from '../src/replay';
import { pack } from '../src/pack';
import fixture from './fixtures/relay-07.json' with { type: 'json' };
import { roomState } from '../src/connected/wire';

const primary = pack.id;
const other = fixtureAt(catalog, 1).id;
const queue = { type: 'queue', pack: primary };
const create = { type: 'create', pack: primary };
const code = (status: number) => (e: unknown) => e instanceof RoomError && e.status === status;
function duel() {
  const h = new Rooms({ deal: () => 275 });
  const a = h.open(),
    b = h.open();
  const room = h.send(a, queue).room!;
  h.send(b, queue);
  return { h, a, b, room };
}

void test('invite is single-use, exact pack only, not the credential or queue id', () => {
  const h = new Rooms();
  const a = h.open(),
    b = h.open(),
    c = h.open();
  const waiting = h.send(a, create);
  assert.equal(waiting.phase, 'waiting');
  assert.notEqual(waiting.invite, waiting.room);
  assert.ok(!JSON.stringify(waiting).includes(a));
  const join = { type: 'join', pack: primary, invite: waiting.invite!.toLowerCase() };
  assert.throws(() => h.send(a, join), code(409));
  assert.throws(() => h.send(b, { ...join, pack: other }), code(404));
  assert.throws(() => h.send(b, { ...join, invite: waiting.room }), code(404));
  const active = h.send(b, join);
  assert.equal(active.view?.self, 'B');
  assert.equal(h.read(a).view?.self, 'A');
  assert.equal(active.invite, undefined);
  assert.throws(() => h.send(c, join), code(404));
  assert.throws(() => h.send(a, { type: 'cancel', room: waiting.room }), code(409));
  assert.throws(() => h.send(b, queue), code(409));
  assert.throws(() => h.send(c, { type: 'leave', room: waiting.room }), code(409));
  assert.throws(() => h.send(c, { type: 'queue', pack: 'custom.pack' }), code(422));
  assert.throws(() => h.send(c, { ...queue, seed: 275 }), code(400));
  assert.equal(h.usage().occupied, 2);
});
void test('reserve includes both seats through completion even when all new admissions close', () => {
  const h = new Rooms({ slots: 2, allowance: 2 });
  const a = h.open(),
    b = h.open(),
    c = h.open(),
    d = h.open(),
    e = h.open();
  const w = h.send(a, queue);
  const x = h.send(b, { ...queue, pack: other });
  assert.equal(x.phase, 'waiting');
  assert.throws(() => h.send(c, create), code(503));
  assert.equal(h.send(c, queue).room, w.room);
  assert.equal(h.send(d, { ...queue, pack: other }).room, x.room);
  assert.equal(h.usage().peak, 2);
  assert.equal(h.usage().occupied, 4);
  assert.throws(() => h.send(e, queue), code(503));
  for (const [first, second] of [
    [a, c],
    [b, d],
  ] as const) {
    let n = 0;
    while (h.read(first).phase === 'playing') {
      const { view, room } = h.read(first);
      const id = view!.decision === 'A' ? first : second;
      const self = h.read(id).view!;
      h.send(id, {
        type: 'play',
        room,
        revision: self.revision,
        action: self.legal.find((x) => x.kind === 'pass')!.id,
      });
      assert.ok(++n <= 16);
    }
    assert.ok(h.read(first).view?.outcome);
    for (const p of [first, second]) h.send(p, { type: 'leave', room: h.read(p).room });
  }
  assert.equal(h.usage().active, 0);
  assert.throws(() => h.send(e, queue), code(503));
  assert.throws(() => new Rooms({ allowance: ceiling.admissions + 1 }));
  assert.throws(() => new Rooms({ slots: NaN }));
});
void test('waiting, cancel, reporting, departure, idle expiry and stale tabs behave independently', () => {
  let time = 0;
  const delivered: unknown[] = [];
  const h = new Rooms({ now: () => time, onReport: (entry) => delivered.push(entry) });
  const a = h.open(),
    b = h.open();
  const first = h.send(a, queue);
  assert.equal(h.send(a, { type: 'cancel', room: first.room }).phase, 'lobby');
  const invite = h.send(a, create);
  assert.throws(() => h.send(a, { type: 'cancel', room: first.room }), code(409));
  time = invite.expires!;
  assert.equal(h.read(a).phase, 'lobby');
  assert.throws(() => h.send(b, { type: 'join', pack: primary, invite: invite.invite }), code(404));
  const { room } = h.send(a, queue);
  const active = h.send(b, queue);
  time += 41000;
  assert.equal(h.read(b).opponentOnline, false);
  assert.equal(h.open(a), a);
  assert.equal(h.read(b).opponentOnline, true);
  for (let i = 0; i < 2; i++)
    assert.equal(h.send(b, { type: 'report', room, reason: 'stalling' }).reported, true);
  assert.equal(h.reports().length, 1);
  assert.deepEqual(delivered, [{ room, revision: 0, from: 'B', at: time, reason: 'stalling' }]);
  assert.equal(h.read(a).reported, false);
  assert.throws(() => h.send(a, { type: 'report', room, reason: 'arbitrary' }), code(400));
  time = active.expires!;
  assert.equal(h.read(a).phase, 'finished');
  assert.equal(h.read(a).view!.legal.length, 0);
  assert.equal(h.send(b, { type: 'leave', room }).phase, 'lobby');
  const next = h.send(b, queue);
  time += 1000;
  h.send(a, { type: 'leave', room });
  assert.equal(h.read(b).room, next.room);
  h.send(a, queue);
  h.send(b, { type: 'leave', room: next.room });
  assert.match(h.read(a).reason!, /left/);
  time += 301000;
  assert.equal(h.read(a).phase, 'lobby');
  time += 1801000;
  assert.throws(() => h.read(a), code(401));
});
void test('all wire decisions, projections and retries agree with the offline match across a real defense', () => {
  const { h, a, b, room } = duel();
  const game = new Match(pack, fixture.setup);
  let interrupted = 0;
  while (!game.result) {
    const seat = game.decision;
    const own = seat === 'A' ? a : b;
    const waiting = own === a ? b : a;
    const state = h.read(own);
    for (const id of [a, b]) {
      const wire = h.read(id);
      assert.deepEqual(wire.view, game.view(id === a ? 'A' : 'B'));
      assert.ok(
        !/"(?:seed|pile|steps|setup|tape|hash|initial|snapshot|parent)":/.test(
          JSON.stringify(wire),
        ),
      );
      if (id === waiting) assert.deepEqual(wire.previews, {});
    }
    const view = state.view!;
    const start = view.legal.find(
      (x) => x.id === fixtureAt(fixture.steps, game.length).command.action,
    )!;
    const cmd = { type: 'play', room, revision: view.revision, action: start.id };
    if (view.pending) {
      interrupted++;
      assert.deepEqual(h.read(h.open(own)), state);
    }
    assert.throws(() => h.send(waiting, cmd), code(403));
    if (start.kind === 'activate') {
      assert.throws(() => h.send(own, cmd), code(422));
      const pair = {
        ...cmd,
        piece: start.piece,
        action: fixtureAt(fixture.steps, game.length + 1).command.action,
      };
      assert.throws(() => h.send(own, { ...pair, action: 'invalid' }), code(422));
      assert.equal(h.read(own).view!.revision, game.length);
      assert.ok(fixtureAt(state.previews!, start.piece!).some((a) => a.id === pair.action));
      Object.assign(cmd, pair);
      game.play(fixtureAt(fixture.steps, game.length).command);
    }
    game.play(fixtureAt(fixture.steps, game.length).command);
    const played = h.send(own, cmd);
    assert.deepEqual(h.send(own, cmd), played);
    assert.equal(played.view!.revision, game.length);
    assert.throws(() => h.send(own, { ...cmd, action: 'different' }), code(409));
  }
  assert.ok(interrupted > 0);
  assert.deepEqual(h.read(a).view?.outcome, game.result);
  assert.equal(h.read(b).phase, 'finished');
});
void test('browser host bounds messages, rejects foreign origins and never exposes the controller API', async (t) => {
  const host = await startHost({ deal: () => 275 });
  t.after(() => host.close());
  const { origin, rooms } = host;
  const cookie = (token: string) => 'command_' + new URL(origin).port + '=' + token;
  const a = rooms.open(),
    b = rooms.open();
  const request = (
    path: string,
    token: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(origin + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin, cookie: cookie(token), 'content-type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : null,
    });
  assert.equal((await request('/room', 'missing')).status, 401);
  assert.equal((await request('/room', a, queue, { origin: 'https://other.invalid' })).status, 403);
  assert.equal((await request('/room', a, queue, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await request('/room', a, 'x'.repeat(1024))).status, 413);
  for (const path of [
    '/v1/seat',
    '/v1/decision',
    '/room/replay',
    '/room?seat=B',
    '/offline/Command.html',
    '/offline/src/main.ts',
    '/artifacts/connected/notes.txt',
  ])
    assert.equal((await request(path, a)).status, 404);
  const first: unknown = await (await request('/room', a, create)).json();
  assert.ok(roomState(first));
  const poll = request('/room?since=' + first.stamp, a);
  await request('/room', b, { type: 'join', pack: primary, invite: first.invite });
  const state: unknown = await (await poll).json();
  assert.ok(roomState(state));
  assert.equal(state.phase, 'playing');
  const cmd = {
    type: 'play',
    room: state.room,
    revision: 0,
    action: fixtureAt(state.view!.legal, 0).id,
  };
  const [x, y] = await Promise.all([request('/room', a, cmd), request('/room', a, cmd)]);
  assert.equal(x.status, 200);
  assert.equal(y.status, 200);
  assert.equal(x.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await x.json(), await y.json());
  assert.equal(rooms.read(b).view!.revision, 1);
  assert.equal(
    (await request('/room', a, { ...cmd, action: fixtureAt(state.view!.legal, 1).id })).status,
    409,
  );
});

void test('each remaining resource must cover a whole room and restrictions cannot mint admissions', () => {
  const ample = { egress: 5e9, requests: 500000, storage: 500e6 };
  assert.equal(admissions(ample), 24);
  for (const resource of Object.keys(reserve) as (keyof typeof reserve)[]) {
    for (const n of [-1, 0, NaN, Infinity, reserve[resource] - 1])
      assert.equal(admissions({ ...ample, [resource]: n }), 0);
    const h = new Rooms({ available: { ...ample, [resource]: 2 * reserve[resource] } });
    const a = h.open(),
      b = h.open(),
      c = h.open();
    const invite = h.send(a, create);
    assert.equal(h.usage().remaining, 1);
    h.restrict({ ...ample, [resource]: reserve[resource] - 1 });
    h.restrict(ample);
    assert.throws(() => h.send(b, queue), code(503));
    assert.equal(
      h.send(c, { type: 'join', pack: primary, invite: invite.invite }).phase,
      'playing',
    );
    assert.equal(h.usage().remaining, 0);
  }
});
