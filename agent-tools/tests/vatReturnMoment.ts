/** When a test's file was updated to count by issues 289 and 291's rules. */
import type { Fyo } from 'fyo';
import {
  VAT_CONTRACTOR_RULES,
  VAT_RETURN_RULES,
  VAT_SPLIT_RULES,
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

const ranAt = (fyo: Fyo, name: string, at: string) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
  fyo.db.update('PatchRun', { name, created: new Date(at) } as any);
