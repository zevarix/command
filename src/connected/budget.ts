// Free-pilot evaluation only. These are local product limits with room for
// measurement error and unrelated usage, never an entitlement to deploy.
export const ceiling = { simultaneous: 4, admissions: 24, sessions: 64, decisions: 512 } as const;
export const reserve = { egress: 64_000_000, requests: 4096, storage: 1_000_000 } as const;
export type Allowance = Record<keyof typeof reserve, number>;
export function admissions(available: Allowance) {
  const dimensions = Object.keys(reserve) as (keyof Allowance)[];
  if (!available || dimensions.some((k) => !Number.isSafeInteger(available[k]) || available[k] < 0))
    return 0;
  return Math.min(
    ceiling.admissions,
    ...dimensions.map((k) => Math.floor(available[k] / reserve[k])),
  );
}

export class Budget {
  #remaining: number;
  constructor(limit: number, free?: Allowance) {
    if (!Number.isSafeInteger(limit) || limit < 0 || limit > ceiling.admissions)
      throw Error('Invalid room budget');
    this.#remaining = free === undefined ? limit : Math.min(limit, admissions(free));
  }
  get remaining() {
    return this.#remaining;
  }
  // A quota observation can close the door but cannot mint more tickets.
  // Outstanding reservations have already been taken out of "available".
  restrict(available: Allowance) {
    this.#remaining = Math.min(this.#remaining, admissions(available));
  }
  claim() {
    if (!this.#remaining) return false;
    this.#remaining--;
    return true;
  }
}
