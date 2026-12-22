/** When a test's file was updated to count by issues 289 and 291's rules. */
import type { Fyo } from 'fyo';
import { VAT_RETURN_RULES } from '../vatReturnChanges';

/**
 * As if the file was updated at `at`. By default long after every period of
 * the test, and after its postings, so all of them are compared.
 */
export async function updatedAt(fyo: Fyo, at = '2099-01-15T05:00:00.000Z') {
  await fyo.db.update('PatchRun', {
    name: VAT_RETURN_RULES,
    created: new Date(at),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
}
