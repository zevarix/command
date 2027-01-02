import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Check the actual bytes we ship. A malformed bundle can look fine to a
// successful compiler and leave a local player with a blank page.
export function readModule(path) {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path));
  if (source.includes('\0')) throw Error('Unexpected NUL byte in ' + path);
  try {
    execFileSync(process.execPath, ['--input-type=module', '--check'], {
      input: source,
      stdio: ['pipe', 'ignore', 'ignore'],
    });
  } catch {
    throw Error('Cannot parse ' + path + '. Check the emitted module with node --check.');
  }
  return source;
}
