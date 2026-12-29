/**
 * A bill, a debit note or a goods return that an older Pacioli would read
 * wrongly marks the company file: only this version or a later one opens it
 * then (models/inventory/postNeeds.ts). Said beside the draft and its approval,
 * before the yes. Read live, for display only: not in what is signed, never a
 * refusal.
 */
import type { Fyo } from 'fyo';
import { versionToPost } from 'models/inventory/postNeeds';
import { Version } from 'utils/version';
import type { OpensOnlyInView } from './viewTypes';

interface Named {
  schemaName: string;
  name: string;
  action?: string;
}

async function neededBy(fyo: Fyo, doc: Named): Promise<string | null> {
  if (doc.action && doc.action !== 'submit') return null;
  try {
    return await versionToPost(fyo, doc);
  } catch {
    // A draft that can't be posted as it is: its posting says why.
    return null;
  }
}

const viewOf = (needs: string): { opensOnlyIn: OpensOnlyInView } => ({
  opensOnlyIn: {
    needs,
    note: `Once it is posted, this company file opens only in Pacioli ${needs} or later.`,
  },
});

/** Beside one draft or its approval to post. */
export async function withOpensOnlyIn(
  fyo: Fyo,
  doc: Named
): Promise<{ opensOnlyIn?: OpensOnlyInView }> {
  const needs = await neededBy(fyo, doc);
  return needs ? viewOf(needs) : {};
}

/**
 * Beside a batch of approvals, until it is decided: the latest of them. Each is
 * asked as the file is now, not as the items before it will leave it.
 */
export async function batchOpensOnlyIn(
  fyo: Fyo,
  items: Named[],
  status?: string
): Promise<{ opensOnlyIn?: OpensOnlyInView }> {
  if (status !== 'pending') return {};
  let last: string | null = null;
  for (const item of items) {
    const needs = await neededBy(fyo, item);
    if (needs && (!last || Version.gt(needs, last))) last = needs;
  }
  return last ? viewOf(last) : {};
}
