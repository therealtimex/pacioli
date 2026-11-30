/**
 * Pacioli (follow-ups queue item 1, core-task r9): nothing posts to a
 * disabled account.
 *
 * `Account.disabled` keeps an account out of new drafts in the tools; the
 * core checks it too, at posting, so a document that reaches submit with a
 * line on a disabled account (disabled after it was drafted, outside the
 * tools, or in an older file) is refused with ACCOUNT_DISABLED, naming the
 * accounts. The accounts are those the document's own posting would write
 * (`getPosting()`), so every posting type is covered the same way. A cancel
 * is not refused: it reverses entries that are already on the account.
 * Posted rows are never touched.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';

export const ACCOUNT_DISABLED = 'ACCOUNT_DISABLED';

/**
 * The accounts `doc`'s posting would write to (empty if it has none).
 *
 * This calls `getPosting()` once more at submit, besides the posting itself
 * (and the approval requests call it too). That is safe only because every
 * model's `getPosting()` builds a `LedgerPosting` in memory and has no side
 * effect: it must stay free of side effects (no sync, no insert, no change
 * to the document or to another one), or this check would run it twice.
 */
export async function postingAccountsOf(doc: Doc): Promise<string[]> {
  const getPosting = (
    doc as unknown as {
      getPosting?: () => Promise<{ entries?: { account?: unknown }[] } | null>;
    }
  ).getPosting;
  if (typeof getPosting !== 'function') {
    return [];
  }
  let posting: { entries?: { account?: unknown }[] } | null;
  try {
    posting = await getPosting.call(doc);
  } catch {
    // A posting that cannot be built is refused elsewhere (the posting
    // itself throws); this check only names disabled accounts.
    return [];
  }
  const accounts = new Set<string>();
  for (const entry of posting?.entries ?? []) {
    if (typeof entry.account === 'string' && entry.account) {
      accounts.add(entry.account);
    }
  }
  return [...accounts];
}

/** Of `doc`'s posting accounts, the disabled ones, sorted. */
export async function disabledPostingAccounts(doc: Doc): Promise<string[]> {
  const accounts = await postingAccountsOf(doc);
  if (!accounts.length) {
    return [];
  }
  const rows = (await doc.fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'disabled'],
    filters: { name: ['in', accounts] },
  })) as { name: string; disabled?: unknown }[];
  return rows
    .filter(
      (r) => r.disabled === true || r.disabled === 1 || r.disabled === '1'
    )
    .map((r) => r.name)
    .sort();
}

export function disabledAccountsMessage(
  label: string,
  accounts: string[]
): string {
  const list = accounts.map((a) => `"${a}"`).join(', ');
  return `${label} posts to ${
    accounts.length === 1 ? 'the disabled account' : 'the disabled accounts'
  } ${list}: a disabled account takes no new postings. Move the line to another account (or enable the account again) and request a new approval. Nothing was posted.`;
}
