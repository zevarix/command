import { readFileSync, writeFileSync } from 'node:fs';
const read = (path) => readFileSync(path, 'utf8');
const deps = JSON.parse(read('package.json')).dependencies;
const section = (name, label = '', license = 'LICENSE') => {
  const root = 'node_modules/' + name + '/';
  const { version } = JSON.parse(read(root + 'package.json'));
  let text = read(root + license);
  if (name === 'vite') {
    // The game contains the module preload shim. The rest of this file
    // describes packages bundled into the development tool itself.
    const end = text.indexOf('\n# Licenses of bundled dependencies');
    if (end < 0 || !text.startsWith('# Vite core license'))
      throw Error('Review the Vite notice format');
    text = text.slice(0, end);
  }
  if (!text.trim()) throw Error('Missing notice for ' + name);
  return name + ' ' + version + label + '\n\n' + text.trimEnd();
};

const notices =
  [
    ...Object.keys(deps).map((name) => section(name)),
    section('vite', ' (module preload helper)', 'LICENSE.md'),
    section('rolldown', ' (build helpers)'),
  ].join('\n\n') + '\n';
const target = 'public/notices.txt';
if (process.argv.includes('--check')) {
  if (read(target) !== notices)
    throw Error('Stale notices. Run node scripts/notices.mjs and review the changes.');
} else writeFileSync(target, notices);
