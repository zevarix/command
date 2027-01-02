import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Rooms, RoomError, type HostOptions } from './rooms';

// Resolve only static release files. Never serve the working tree or private replays.
const mime: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  css: 'text/css',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  mp3: 'audio/mpeg',
  txt: 'text/plain',
};
const policy =
  "default-src 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: data:";
const maxPollMs = 15_000;

export async function startHost(options: HostOptions & { port?: number; database?: string } = {}) {
  const store =
    options.database === undefined
      ? undefined
      : (await import('./storage')).persistentRooms(options.database, options);
  const rooms = store ?? new Rooms(options);
  const polls = new Map<ServerResponse, { token: string; stamp: string; until: number }>();
  const meter = { requests: 0, responses: 0, bodyBytes: 0, wireBytes: 0, peakPolls: 0 };
  let cookie = '',
    origin = '';
  function json(res: ServerResponse, status: number, value?: object) {
    const body = value ? JSON.stringify(value) : '';
    const size = Buffer.byteLength(body);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (status !== 204) res.setHeader('Content-Length', size);
    res.statusCode = status;
    const socket = res.socket;
    const before = socket?.bytesWritten ?? 0;
    res.end(body);
    meter.responses++;
    meter.bodyBytes += size;
    meter.wireBytes += (socket?.bytesWritten ?? before) - before;
  }
  function error(res: ServerResponse, e: unknown) {
    if (res.destroyed || res.writableEnded) return;
    if (e instanceof RoomError) json(res, e.status, { error: e.message });
    else json(res, 500, { error: 'Room temporarily unavailable.' });
  }
  function flush() {
    if (!polls.size) return;
    try {
      rooms.sweep();
    } catch {
      for (const res of polls.keys())
        error(res, new RoomError(503, 'Private room storage unavailable.'));
      polls.clear();
      return;
    }
    for (const [res, p] of polls) {
      try {
        const changed = rooms.stamp(p.token) !== p.stamp;
        if (!changed && Date.now() < p.until) continue;
        polls.delete(res);
        if (changed) json(res, 200, rooms.read(p.token));
        else json(res, 204);
      } catch (e) {
        polls.delete(res);
        error(res, e);
      }
    }
  }
  function identity(req: IncomingMessage) {
    const found = (req.headers.cookie ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.startsWith(cookie + '='));
    const bearer = found.length === 1 ? (found[0]?.slice(cookie.length + 1) ?? '') : '';
    // The local browser uses a random 32-byte cookie. Never accept the
    // internal identities issued to a trusted account adapter as cookies.
    return /^[A-Za-z0-9_-]{43}$/.test(bearer) ? bearer : '';
  }
  async function assets(path: string, res: ServerResponse) {
    const offline = path.startsWith('/offline/');
    const root = offline ? 'artifacts/pages-site' : 'artifacts/room-site';
    const name = (offline ? path.slice(9) : path.slice(1)) || 'index.html';
    if (
      !/^(?:index\.html|notices\.txt|(?:assets|icons|art|audio)\/[\w.-]+\.(?:css|js|jpg|woff2|svg|mp3))$/.test(
        name,
      )
    )
      throw new RoomError(404, 'Unknown file.');
    let data: Buffer;
    try {
      data = await readFile(join(root, name));
    } catch {
      throw new RoomError(404, 'Build the clients before playing.');
    }
    const type = mime[name.slice(name.lastIndexOf('.') + 1)];
    if (!type) throw new RoomError(404, 'Unknown file.');
    res.setHeader('Content-Type', type);
    if (!offline && name === 'index.html') {
      // The local lobby is served at /room/start. Keep static requests
      // outside the /room cookie path. Pages keeps its relative links.
      res.end(data.toString('utf8').replaceAll('"./assets/', '"/assets/'));
    } else if (offline && name === 'index.html') {
      res.end(
        data
          .toString('utf8')
          .replace('</head>', '<meta name="command-host" content="local"></head>'),
      );
    } else res.end(data);
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', policy);
    if (
      req.headers.host !== origin.slice(7) ||
      req.headersDistinct['host']?.length !== 1 ||
      (req.headers.origin !== undefined && req.headers.origin !== origin) ||
      (req.headers['sec-fetch-site'] &&
        !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
    )
      throw new RoomError(403, 'Use this host directly.');
    const path = req.url ?? '';
    const size = Number(req.headers['content-length'] ?? 0);
    if (
      req.headers['transfer-encoding'] ||
      req.headers['content-encoding'] ||
      (req.method === 'GET' && size)
    )
      throw new RoomError(400, 'Invalid message.');
    if (req.method === 'GET' && path === '/') {
      // Scope cookies to /room, including the bootstrap redirect, never to offline assets.
      res.writeHead(302, { Location: '/room/start' }).end();
      return;
    }
    if (req.method === 'GET' && path === '/room/start') {
      let token: string;
      try {
        token = rooms.open(identity(req));
      } catch (e) {
        if (!(e instanceof RoomError) || e.status !== 503) throw e;
        res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html>
          <html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
          <title>Command · Host full</title>
          <style>body{background:#081522;color:#e7f6ff;font:18px system-ui;margin:15vh auto;padding:20px;max-width:34rem}
          a{display:inline-block;margin:12px 12px 0 0;color:#70e5ff}</style>
          <h1>Host full</h1><p>All local sessions are in use. Existing matches can continue.</p>
          <a href="/offline/">Play offline</a><a href="/">Try again</a></html>`);
        return;
      }
      res.setHeader('Set-Cookie', cookie + '=' + token + '; Path=/room; HttpOnly; SameSite=Strict');
      return assets('/', res);
    }
    if (req.method === 'GET' && !path.startsWith('/room')) return assets(path, res);
    meter.requests++;
    const token = identity(req);
    if (req.method === 'GET' && /^\/room(?:\?since=[\w.-]{1,100})?$/.test(path)) {
      const since = path.split('=')[1];
      const state = rooms.watch(token);
      if (since && since === state.stamp && state.phase !== 'lobby') {
        if ([...polls.values()].filter((p) => p.token === token).length >= 3)
          throw new RoomError(429, 'Too many open tabs.');
        polls.set(res, { token, stamp: since, until: Date.now() + maxPollMs });
        meter.peakPolls = Math.max(meter.peakPolls, polls.size);
        res.once('close', () => polls.delete(res));
      } else json(res, 200, state);
      flush();
      return;
    }
    if (req.method !== 'POST' || path !== '/room') throw new RoomError(404, 'Unknown route.');
    if (req.headers.origin !== origin) throw new RoomError(403, 'Use the local browser client.');
    if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? ''))
      throw new RoomError(415, 'Expected JSON.');
    if (size > 1024) throw new RoomError(413, 'Command too large.');
    let cmd: unknown;
    try {
      const parts: Buffer[] = [];
      for await (const chunk of req) {
        if (!Buffer.isBuffer(chunk)) throw Error('Invalid request bytes');
        parts.push(chunk);
      }
      cmd = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
    } catch {
      throw new RoomError(400, 'Invalid JSON.');
    }
    json(res, 200, rooms.send(token, cmd));
    flush();
  }
  const server = createServer(
    {
      maxHeaderSize: 8192,
      requestTimeout: 5000,
      headersTimeout: 5000,
      connectionsCheckingInterval: 1000,
    },
    (req, res) => {
      handle(req, res).catch((e) => error(res, e));
    },
  );
  server.maxConnections = 64;
  server.setTimeout(22_000);
  try {
    server.listen(options.port ?? 0, '127.0.0.1');
    await once(server, 'listening');
  } catch (e) {
    store?.close();
    throw e;
  }
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw Error('Missing local address');
  origin = 'http://127.0.0.1:' + addr.port;
  cookie = 'command_' + addr.port;
  const timer = setInterval(flush, 500);
  return {
    origin,
    rooms,
    metrics: () => ({ ...meter, ...rooms.usage() }),
    async close() {
      clearInterval(timer);
      polls.clear();
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      try {
        await closed;
      } finally {
        store?.close();
      }
    },
  };
}
