/** Read a value guaranteed by a game invariant, and fail at the lookup if it is missing. */
export function required<T>(value: T | undefined, context: string): T {
  if (value === undefined) throw new Error(`Missing ${context}`);
  return value;
}
