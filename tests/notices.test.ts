import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import lock from '../package-lock.json' with { type: 'json' };

void test('tracked notices match the lockfile and preserve runtime licenses and helper notices', () => {
  execFileSync(process.execPath, ['scripts/notices.mjs', '--check']);
  const read = (path: string) => readFileSync(path, 'utf8');
  const packages: Record<string, { version?: string }> = lock.packages;
  const notices = read('public/notices.txt');
  for (const name of [...Object.keys(lock.packages[''].dependencies), 'vite', 'rolldown']) {
    const path = 'node_modules/' + name;
    const version = packages[path]?.version;
    assert.ok(version, name + ' missing version');
    assert.ok(
      notices.includes(name + ' ' + version + '\n') ||
        notices.includes(name + ' ' + version + ' ('),
      name + ' version',
    );
    const text =
      name === 'vite'
        ? read(path + '/LICENSE.md').split('# Licenses of bundled dependencies')[0]
        : read(path + '/LICENSE');
    assert.ok(text);
    assert.ok(notices.includes(text.trimEnd()), name + ' license');
  }
});
