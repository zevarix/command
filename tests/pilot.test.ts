import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { authority, type Service } from '../src/pilot/authority';
import { Rooms, type RoomSnapshot } from '../src/connected/rooms';
import { pack } from '../src/pack';
import { roomState } from '../src/connected/wire';

const config: Service = {
  url: 'https://host.invalid',
  origin: 'https://play.invalid',
  publicKey: 'sb_publishable_test',
  secret: 'sb_secret_test',
};
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const session = '44444444-4444-4444-8444-444444444444';
const secondSession = '55555555-5555-4555-8555-555555555555';
const sessions: Record<string, string> = {
  [A]: session,
  [B]: '66666666-6666-4666-8666-666666666666',
  [C]: '77777777-7777-4777-8777-777777777777',
};
const now = 1700000000000;
const create = { type: 'create', pack: pack.id };
const queue = { type: 'queue', pack: pack.id };
const read = { type: 'read' };

// The fake Auth endpoint supplies the verdict. No real token or signature.
function bearer(sub = A, claims: object = {}) {
  const data = {
    sub,
    session_id: sessions[sub],
    exp: 4102444800,
    role: 'authenticated',
    ...claims,
  };
  return 'Bearer test.' + Buffer.from(JSON.stringify(data)).toString('base64url') + '.stub';
}
const identity = (id: string) => ({ id, email_confirmed_at: '2025-01-01', is_anonymous: false });
interface Claims {
  p_user: string;
  p_session: string;
}
type Write = Claims & { p_version: number; p_state: RoomSnapshot; p_new: boolean };
function assertClaims(data: unknown): asserts data is Claims {
  assert.ok(
    data &&
      typeof data === 'object' &&
      'p_user' in data &&
      typeof data.p_user === 'string' &&
      'p_session' in data &&
      typeof data.p_session === 'string',
  );
}
function assertWrite(data: Claims): asserts data is Write {
  assert.ok(
    'p_version' in data &&
      typeof data.p_version === 'number' &&
      'p_new' in data &&
      typeof data.p_new === 'boolean' &&
      'p_state' in data,
  );
  Rooms.restore(data.p_state, { now: () => now });
}
function pilot(t: TestContext, service = config) {
  const edge = authority(service);
  const auth = new Map([A, B, C].map((id) => [bearer(id), identity(id)]));
  const store = {
    version: 0,
    state: null as RoomSnapshot | null,
    accepting: false,
    onOpen: undefined as undefined | ((args: Claims) => Response),
    onCommit: undefined as undefined | ((args: Write) => Response | Promise<Response>),
    onAuth: undefined as undefined | ((token: string) => Response),
    opens: [] as Claims[],
    writes: [] as Write[],
    calls: [] as { url: string; headers: Headers; redirect: RequestRedirect | undefined }[],
  };
  // Every outbound request, including failures, stays inside this test.
  t.mock.method(globalThis, 'fetch', async (input: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    store.calls.push({ url: input, headers, redirect: init.redirect });
    if (input === service.url + '/auth/v1/user') {
      const token = headers.get('authorization')!;
      if (store.onAuth) return store.onAuth(token);
      const user = auth.get(token);
      return user ? Response.json(user) : Response.json({ error: 'invalid' }, { status: 401 });
    }
    assert.ok(typeof init.body === 'string');
    const args: unknown = JSON.parse(init.body);
    assertClaims(args);
    if (input === service.url + '/rest/v1/rpc/command_open') {
      store.opens.push(args);
      return (
        store.onOpen?.(args) ??
        Response.json({
          ok: true,
          version: store.version,
          state: store.state,
          admit: store.accepting,
          now_ms: now,
        })
      );
    }
    if (input === service.url + '/rest/v1/rpc/command_commit') {
      assertWrite(args);
      store.writes.push(args);
      if (store.onCommit) return store.onCommit(args);
      if (args.p_version !== store.version) return Response.json({ ok: false, error: 'conflict' });
      store.state = args.p_state;
      store.version++;
      return Response.json({ ok: true });
    }
    throw Error('Unexpected outbound URL');
  });
  function request(command: unknown = read, token = bearer(), overrides: RequestInit = {}) {
    return edge(
      new Request(service.url + '/functions/v1/rooms', {
        method: 'POST',
        body: JSON.stringify(command),
        ...overrides,
        headers: {
          origin: service.origin,
          authorization: token,
          'content-type': 'application/json',
          ...overrides.headers,
        },
      }),
    );
  }
  async function success(command: unknown = read, token = bearer()) {
    const response = await request(command, token);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), service.origin);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const text = await response.text();
    for (const key of [service.secret, token, A, B, C, ...Object.values(sessions), secondSession])
      assert.ok(!text.includes(key));
    assert.doesNotMatch(text, /"(?:sessions|reports|seed|pile|commands|setup|steps|check)":/);
    const state: unknown = JSON.parse(text);
    assert.ok(roomState(state));
    return state;
  }
  return { store, request, success };
}

void test('pilot rejects foreign origins, oversized or malformed reads and stalled uploads before Auth', async (t) => {
  const { store, request } = pilot(t);
  assert.equal(
    (await request(read, undefined, { headers: { origin: 'https://other.invalid' } })).status,
    403,
  );
  assert.equal((await request(read, undefined, { method: 'OPTIONS', body: null })).status, 204);
  assert.equal((await request(read, undefined, { method: 'GET', body: null })).status, 405);
  assert.equal(
    (await request(read, undefined, { headers: { 'content-type': 'text/plain' } })).status,
    400,
  );
  assert.equal((await request(read, undefined, { body: '{' })).status, 400);
  assert.equal((await request(read, undefined, { body: new Uint8Array([255]) })).status, 400);
  assert.equal((await request(read, undefined, { body: '界'.repeat(342) })).status, 413);
  for (const extra of [{ seat: 'B' }, { since: 1 }, { since: 'x'.repeat(129) }])
    assert.equal((await request({ ...read, ...extra })).status, 400);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const blocked = request(read, undefined, {
    body: new ReadableStream(),
    duplex: 'half',
  } as RequestInit);
  t.mock.timers.tick(4501);
  assert.equal((await blocked).status, 408);
  assert.equal(store.calls.length, 0);
});

void test('pilot requires Auth verification, consistent account and valid session claims before opening a room', async (t) => {
  const { store, request } = pilot(t);
  for (const token of ['', 'Basic 123', 'Bearer a.b', 'Bearer a.b.' + 'x'.repeat(8192)])
    assert.equal((await request(read, token)).status, 401);
  assert.equal(store.calls.length, 0);
  // Even valid-looking claims are insufficient if the upstream refuses.
  assert.equal((await request(read, bearer(A, { session_id: secondSession }))).status, 401);
  for (const status of [429, 500]) {
    store.onAuth = () => Response.json({}, { status });
    assert.equal((await request()).status, 503);
  }
  for (const extra of [
    { id: B },
    { is_anonymous: true },
    { is_anonymous: undefined },
    { email_confirmed_at: null },
  ]) {
    store.onAuth = () => Response.json({ ...identity(A), ...extra });
    assert.equal((await request()).status, 401);
  }
  store.onAuth = () => Response.json(identity(A));
  for (const fields of [
    { exp: 1 },
    { exp: '4102444800' },
    { role: 'anon' },
    { session_id: undefined },
    { session_id: 'bad' },
    { session_id: [session] },
  ])
    assert.equal((await request(read, bearer(A, fields))).status, 401);
  assert.equal((await request(read, 'Bearer test.eA.stub')).status, 401);
  assert.equal(store.opens.length, 0);
  assert.equal(store.writes.length, 0);
});

void test('pilot reserves a second seat through closure, restores a different login of the same player and isolates others', async (t) => {
  const { store, request, success } = pilot(t);
  assert.equal((await request(create)).status, 503);
  assert.equal(store.writes.length, 0);
  store.accepting = true;
  const waiting = await success(create);
  assert.equal(waiting.phase, 'waiting');
  assert.equal(waiting.expires, now + 300000);
  assert.equal(fixtureAt(store.writes, 0).p_new, true);
  store.accepting = false;
  const joined = await success({ type: 'join', pack: pack.id, invite: waiting.invite }, bearer(B));
  assert.equal(joined.view?.self, 'B');
  const alt = bearer(A, { session_id: secondSession });
  store.onAuth = (token) =>
    Response.json(identity(token === alt || token === bearer() ? A : token === bearer(B) ? B : C));
  const state = await success(read, alt);
  assert.equal(state.view?.self, 'A');
  assert.deepEqual(store.opens.at(-1), { p_user: A, p_session: secondSession });
  assert.equal(store.writes.at(-1)?.p_session, secondSession);
  const count = store.writes.length;
  assert.equal((await request({ ...read, since: state.stamp }, alt)).status, 204);
  assert.equal(store.writes.length, count);
  assert.equal((await success(read, bearer(C))).phase, 'lobby');
  const actor = state.view.decision === 'A' ? state : joined;
  const token = actor === state ? alt : bearer(B);
  const cmd = {
    type: 'play',
    room: state.room,
    revision: 0,
    action: actor.view!.legal.find((a) => a.kind === 'pass')!.id,
  };
  assert.equal((await request(cmd, bearer(C))).status, 409);
  assert.equal((await request({ ...cmd, seat: 'A' }, alt)).status, 400);
  assert.equal((await success(cmd, token)).view?.revision, 1);
  assert.ok(store.writes.slice(1).every((w) => !w.p_new));
  assert.equal(store.state?.state.admitted, 1);
  for (const id of [A, B, C, ...Object.values(sessions), secondSession, alt])
    assert.ok(!JSON.stringify(store.state).includes(id));
  for (const { url, headers, redirect } of store.calls) {
    assert.equal(redirect, 'error');
    if (url.endsWith('/auth/v1/user')) {
      assert.equal(headers.get('apikey'), config.publicKey);
      assert.match(headers.get('authorization')!, /^Bearer test\./);
    } else {
      assert.equal(headers.get('apikey'), config.secret);
      assert.equal(headers.get('authorization'), null);
    }
  }
});

void test('pilot fails closed on a denied, exhausted or malformed gate and never echoes upstream errors', async (t) => {
  const { store, request } = pilot(t, { ...config, secret: 'legacy-placeholder' });
  for (const [error, status] of [
    ['denied', 403],
    ['capacity', 503],
    ['rate', 429],
    ['unknown', 503],
  ] as const) {
    store.onOpen = () => Response.json({ ok: false, error, detail: 'sensitive' });
    const res = await request();
    assert.equal(res.status, status);
    assert.doesNotMatch(await res.text(), /sensitive/);
  }
  assert.equal(store.calls.at(-1)?.headers.get('authorization'), 'Bearer legacy-placeholder');
  for (const state of [null, { format: 'command.rooms/1', check: 'bad' }]) {
    store.onOpen = () => Response.json({ ok: true, state, admit: true, version: 1, now_ms: now });
    assert.equal((await request(create)).status, 503);
  }
  for (const fields of [
    { admit: 'false' },
    { admit: null },
    { now_ms: undefined },
    { now_ms: -1 },
    { version: -1, state: new Rooms().exportState() },
    { version: 1.5, state: new Rooms().exportState() },
  ]) {
    store.onOpen = () =>
      Response.json({ ok: true, state: null, version: 0, admit: true, now_ms: now, ...fields });
    assert.equal((await request(create)).status, 503);
  }
  store.onOpen = () => new Response('private upstream failure', { status: 500 });
  assert.equal((await request()).status, 503);
  assert.equal(store.writes.length, 0);
  store.onOpen = undefined;
  store.accepting = true;
  for (const [error, status] of [
    ['denied', 403],
    ['closed', 503],
    ['capacity', 503],
  ] as const) {
    store.onCommit = () => Response.json({ ok: false, error });
    const res = await request(create);
    assert.equal(res.status, status);
    assert.doesNotMatch(await res.text(), /invite|session_id|seed/);
  }
  assert.equal(store.state, null);
});

void test('pilot caps the projected view by encoded byte count before committing', async (t) => {
  const { store, request } = pilot(t);
  const readOnce = t.mock.method(Rooms.prototype, 'read', function (this: Rooms, token: string) {
    readOnce.mock.restore();
    return { ...this.read(token), reason: '界'.repeat(12000) };
  });
  assert.equal((await request()).status, 503);
  assert.equal(store.writes.length, 0);
});

void test('pilot retries a conflicted commit against the current position and honors lost acknowledgements', async (t) => {
  const { store, request, success } = pilot(t);
  // Seed a legal authority checkpoint so the race always has two choices.
  const rooms = new Rooms({ deal: () => 275, now: () => now, slots: 2, allowance: 4 });
  rooms.send(rooms.identify(A), queue);
  rooms.send(rooms.identify(B), queue);
  store.state = rooms.exportState();
  store.version = 2;
  const state = await success();
  const cmd = {
    type: 'play',
    revision: 0,
    room: state.room,
    action: state.view!.legal.find((a) => a.kind === 'pass')!.id,
  };
  const alternate = { ...cmd, action: state.view!.legal.find((a) => a.kind !== 'pass')!.id };
  let release!: () => void, entered!: () => void;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  store.onCommit = async () => {
    entered();
    await barrier;
    return Response.json({ ok: false, error: 'conflict' });
  };
  const stale = request(alternate);
  await started;
  store.onCommit = (body) => {
    // Durable write wins, then the caller loses the network response.
    store.state = body.p_state;
    store.version++;
    return Promise.reject(Error('Connection lost'));
  };
  assert.equal((await request(cmd)).status, 503);
  store.onCommit = undefined;
  release();
  assert.equal((await stale).status, 409);
  assert.equal((await success(cmd)).view?.revision, 1);
  assert.equal(fixtureAt(store.state?.state.rooms, 0).game?.commands.length, 1);
  const before = store.opens.length;
  store.onCommit = () => Response.json({ ok: false, error: 'conflict' });
  assert.equal((await request()).status, 409);
  assert.equal(store.opens.length - before, 3);
});
