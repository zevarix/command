import assert from 'node:assert/strict';
import type { Transcript } from '../src/replay';
import cover from './fixtures/relay-07.json' with { type: 'json' };
import decline from './fixtures/relay-07-decline.json' with { type: 'json' };

export function recording(name: 'relay-07' | 'relay-07-decline'): Transcript {
  const tape = name === 'relay-07' ? cover : decline;
  assert.equal(tape.format, 'command.local/1');
  return { ...tape, format: tape.format };
}
