/* eslint-disable no-console */
/**
 * Issue 295: when the server opens a company, a posted return in another
 * currency that lost what it took of its invoice's rounding in an older build
 * gets it back: from the approval it was posted with, while its hash and its
 * signature hold, else from its own ledger rows (models/baseModels/Invoice/
 * foreignRest.ts, `restoreForeignRest`). Without it, its rows would read a
 * cent away from what they posted.
 *
 * An approval given with a passkey can't be checked while the passkeys are
 * damaged (issue 360), and none can without the approver's key: the return is
 * left as it is until they are repaired, or the key is there.
 *
 * It only fills empty values, so no backup is taken: no value that existed is
 * changed, and no ledger row is touched. It never stops the open; what fails
 * is logged, and the next open tries again.
 */
import type { Fyo } from 'fyo';
import { restoreForeignRest } from 'models/baseModels/Invoice/foreignRest';
import { approverToken } from '../agent-tools/approvals';
import { signedBy } from '../agent-tools/linesPutBack';

/** Returns the documents filled. */
export const fillForeignRest = (fyo: Fyo): Promise<string[]> =>
  restoreForeignRest(fyo, async (approval) => {
    if (!approverToken()) return null;
    const signature = await signedBy(fyo, approval);
    return signature === 'passkeysDamaged' ? null : signature === 'valid';
  });

export async function foreignRestOnOpen(
  fyo: Fyo,
  dbPath: string
): Promise<string[]> {
  try {
    const found = await fillForeignRest(fyo);
    if (found.length)
      console.log(
        `[pacioli] returns in another currency: ${found.length} read again ` +
          `as they posted (${found.join(', ')})`
      );
    return found;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] returns in another currency: not read on opening ${dbPath} ` +
        `(${detail}); the next open tries again`
    );
    return [];
  }
}
