/** When a test's file was updated to count by issues 289 and 291's rules. */
import type { Fyo } from 'fyo';
import {
  VAT_CARRIED_RULES,
  VAT_CONTRACTOR_RULES,
  VAT_NOT_PAID_RULES,
  VAT_ON_1331_RULES,
  VAT_RETURN_RULES,
  VAT_SPLIT_RULES,
  VAT_BELOW_RULES,
  VAT_UNPAID_RULES,
  VAT_WAITS_RULES,
} from '../vatReturnChanges';

/**
 * As if the file was updated at `at`. By default long after every period of
 * the test, and after its postings, so all of them are compared.
 */
export async function updatedAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_RETURN_RULES, at);
}

/** The same for issue 299's rule, which came later. */
export async function splitAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_SPLIT_RULES, at);
}

/** The same for issue 298's. */
export async function contractorsAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_CONTRACTOR_RULES, at);
}

/** The same for issue 390's. */
export async function carriedAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_CARRIED_RULES, at);
}

/** The same for issue 391's. */
export async function on1331At(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_ON_1331_RULES, at);
}

/** The same for issue 423's. */
export async function notPaidAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_NOT_PAID_RULES, at);
}

/** The same for VAT that waits on an account below 1331. */
export async function waitsAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_WAITS_RULES, at);
}

/** The same for issue 435's. */
export async function unpaidAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_UNPAID_RULES, at);
}

/** The same for VAT on sales below 33311 (issue 427). */
export async function belowAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await ranAt(fyo, VAT_BELOW_RULES, at);
}

const ranAt = (fyo: Fyo, name: string, at: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
  fyo.db.update('PatchRun', { name, created: new Date(at) } as any);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { shiftedDate } = require('tests/clock.cjs') as {
  shiftedDate: (real: DateConstructor, now: () => number) => DateConstructor;
};
/**
 * Issue 298: does this at that moment: what is posted or saved gets its time from the
 * clock. It stands still, or a slow run would pass midnight; each call is a
 * millisecond later than the one before, so two saves have an order.
 */
let calls = 0;
export const at = async <T>(
  moment: string,
  act: () => Promise<T>
): Promise<T> => {
  const real = globalThis.Date;
  const now = real.parse(moment) + ++calls;
  globalThis.Date = shiftedDate(real, () => now);
  try {
    return await act();
  } finally {
    globalThis.Date = real;
  }
};
