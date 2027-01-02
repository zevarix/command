import { readModule } from './check-module.mjs';
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

// The public site is closed by default. An operator can build an isolated
// invitation site. Never embed a server credential, even in a private build.
const dir = 'artifacts/pages-site/rooms';
const url = process.env.COMMAND_PILOT_URL || '';
const key = process.env.COMMAND_PILOT_KEY || '';
const origin = process.env.COMMAND_PILOT_ORIGIN || 'https://zevarix.github.io';
const local = 'http://127.0.0.1:57151';
if (
  (url || key) &&
  (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) ||
    !/^sb_publishable_[\w-]{12,120}$/.test(key))
)
  throw Error('Expected project URL and publishable key');
if (!['https://zevarix.github.io', local].includes(origin)) throw Error('Unknown pilot origin');
const policy =
  "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src " +
  (url || "'none'");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
for (const name of readdirSync('artifacts/room-site/assets'))
  if (name.endsWith('.js')) readModule('artifacts/room-site/assets/' + name);
cpSync('artifacts/room-site/assets', dir + '/assets', { recursive: true });
const html = readFileSync('artifacts/room-site/index.html', 'utf8').replaceAll(
  '"/assets/',
  '"./assets/',
);
writeFileSync(
  dir + '/index.html',
  html.replace(
    '<head>',
    `<head>
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <meta name="referrer" content="no-referrer">
  <meta name="command-pilot" content="${url}" data-key="${key}">`,
  ),
);

await build({
  entryPoints: ['src/pilot/authority.ts'],
  bundle: true,
  platform: 'neutral',
  format: 'esm',
  target: 'es2022',
  external: ['node:crypto'],
  outfile: 'artifacts/command-edge/index.ts',
  minifySyntax: true,
  minifyWhitespace: true,
  // Keep the operator secret in Supabase's environment. No env substitution.
  footer: {
    js: `
const env=(key)=>Deno.env.get(key);
const service=(key,legacy)=>JSON.parse(env(key)||'{}').default||env(legacy);
Deno.serve(authority({url:env('SUPABASE_URL'),origin:'${origin}',
 publicKey:service('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY'),
 secret:service('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY')}));
`,
  },
  // The entry point's local name is used by the runtime footer.
  minifyIdentifiers: false,
});
