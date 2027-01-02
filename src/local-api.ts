import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { hash, Match } from './replay';
import type { Decision, Event, Observation, Pack, Seat, Setup } from './types';

export interface SeatResponse {
  format: 'command.seat/1';
  match: string;
  content: string;
  pack: string;
  map: Pack['map'];
  rules: Pack['rules'];
  history: Event[];
  view: Observation;
}

export type Submission = Decision & Pick<SeatResponse, 'match' | 'content'>;

function valid(value: unknown): value is Submission {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  return (
    Object.keys(body).length === 5 &&
    ['match', 'content', 'seat', 'action'].every((key) => typeof body[key] === 'string') &&
    Number.isSafeInteger(body['revision']) &&
    Number(body['revision']) >= 0
  );
}

function send(res: ServerResponse, status: number, result: object) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Connection: 'close',
  });
  res.end(JSON.stringify(result));
}

/** One opt-in, in-memory duel. No listener starts on import. */
export async function startLocalMatch(source: Pack, setup: Setup) {
  const pack = structuredClone(source);
  const game = new Match(pack, setup);
  const match = randomUUID();
  const content = hash(pack);
  const tokens = new Map(setup.seats.map(({ id }) => [id, randomBytes(32).toString('base64url')]));
  const accepted: Decision[] = [];

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const fail = (status: number, error: string) => send(res, status, { error });
    if (
      req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
      req.headers.origin !== undefined
    )
      return fail(403, 'Local clients only');
    const seat = [...tokens].find(
      ([, token]) => req.headers.authorization === 'Bearer ' + token,
    )?.[0];
    if (!seat || req.headersDistinct['authorization']?.length !== 1)
      return fail(401, 'Unauthorized');

    if (req.headers['transfer-encoding'] || req.headers['content-encoding'])
      return fail(400, 'Invalid framing');
    const size = Number(req.headers['content-length'] ?? 0);
    if (size > 1024) return fail(413, 'Body too large');
    if (req.url === '/v1/seat' && req.method === 'GET') {
      if (size) return fail(400, 'Unexpected body');
      send(res, 200, {
        format: 'command.seat/1',
        match,
        content,
        pack: pack.id + '@' + pack.version,
        map: pack.map,
        rules: pack.rules,
        history: game.publicLog().events,
        view: game.view(seat),
      } satisfies SeatResponse);
      return;
    }
    if (req.url !== '/v1/decision' || req.method !== 'POST') return fail(404, 'Unknown route');
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? ''))
      return fail(415, 'Expected JSON');
    if (!size) return fail(400, 'Missing body');

    let body: unknown;
    try {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk)) return fail(400, 'Invalid body');
        chunks.push(chunk);
      }
      body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
    } catch {
      return fail(400, 'Invalid JSON');
    }
    if (!valid(body)) return fail(400, 'Malformed decision');
    if (body.seat !== seat) return fail(403, 'Wrong seat');
    if (body.match !== match || body.content !== content) return fail(409, 'Incompatible match');

    // Each revision accepts exactly one decision. Check and commit synchronously
    // after reading the body, so racing retries cannot both advance the game.
    const { revision, action } = body;
    const receipt = { revision: revision + 1 };
    const previous = accepted[revision];
    if (previous?.seat === seat && previous.action === action) return send(res, 200, receipt);
    if (revision !== game.length || game.result) return fail(409, 'Revision unavailable');
    if (seat !== game.decision) return fail(403, 'Not your decision');
    if (!game.view(seat).legal.some((option) => option.id === action))
      return fail(422, 'Illegal action');
    const decision = { revision, seat, action };
    game.play(decision);
    accepted.push(decision);
    send(res, 200, receipt);
  }

  const server = createServer(
    {
      maxHeaderSize: 8192,
      requestTimeout: 5000,
      headersTimeout: 5000,
      connectionsCheckingInterval: 1000,
    },
    (req, res) => {
      handle(req, res).catch(() => send(res, 500, { error: 'Match unavailable' }));
    },
  );
  server.maxConnections = 8;
  server.setTimeout(5000);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing local TCP address');
  return {
    origin: 'http://127.0.0.1:' + address.port,
    tokenFor(seat: Seat) {
      const token = tokens.get(seat);
      if (!token) throw Error('Unknown seat');
      return token;
    },
    async close() {
      tokens.clear();
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}
