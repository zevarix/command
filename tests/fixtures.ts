import assert from 'node:assert/strict';
import { required } from '../src/required';

/** Assert an expected fixture entry before using it, including the missing key on failure. */
export function fixtureAt<T, K extends keyof T>(values: T, key: K): T[K] {
  return required(values[key], `fixture entry ${String(key)}`);
}

/** Verify the serialized test value against its typed source before loading it. */
export function jsonRoundTrip<T>(expected: T, raw = JSON.stringify(expected)): T {
  const parsed: unknown = JSON.parse(raw);
  assert.deepStrictEqual(parsed, expected);
  return parsed;
}
