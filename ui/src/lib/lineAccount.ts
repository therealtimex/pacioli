/**
 * Issue 381: the account a purchase line posts to, on "New purchase invoice":
 * its item's, in Vietnam a fixed asset account, or one for costs paid in
 * advance (issue 319; the server names those, `prepaidAccounts`). The server
 * holds the rule (agent-tools/lineAccount.ts); this offers what it takes.
 */
import { isVietnam } from './vatReturn';

const FIXED_ASSETS = ['211', '212', '213', '217', '241'];

export interface AccountRow {
  name: string;
  rootType: string;
  parentAccount: string | null;
}

/** Whether an account is numbered with one of `codes`, or under one. */
export function isUnder(
  accounts: readonly AccountRow[],
  name: string,
  codes: readonly string[]
): boolean {
  const seen = new Set<string>();
  let at = accounts.find((a) => a.name === name);
  while (at && !seen.has(at.name)) {
    const { name: own, parentAccount } = at;
    // An account with a number is what its number says.
    if (/^\d/.test(own)) return codes.some((c) => own.startsWith(c));
    seen.add(own);
    at = accounts.find((a) => a.name === parentAccount);
  }
  return false;
}

/** The fixed asset accounts a line can post to, by number; none elsewhere. */
export function fixedAssetChoices(
  accounts: readonly AccountRow[],
  country: string | null | undefined
): string[] {
  if (!isVietnam(country)) return [];
  const groups = new Set(accounts.map((a) => a.parentAccount));
  return accounts
    .filter(
      (a) =>
        a.rootType === 'Asset' &&
        !groups.has(a.name) &&
        isUnder(accounts, a.name, FIXED_ASSETS)
    )
    .map((a) => a.name)
    .sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
}

/** What to say under a line's own account; none for its item's. */
export function fixedAssetHints(
  accounts: readonly AccountRow[],
  account: string | undefined,
  /** Issue 319: the accounts for costs paid in advance. */
  prepaid: readonly string[] = []
): { key: string; params?: Record<string, string> }[] {
  if (!account) return [];
  if (prepaid.includes(account)) return [{ key: 'draft.lineAccount.prepaid' }];
  if (isUnder(accounts, account, ['241']))
    return [{ key: 'draft.lineAccount.progress' }];
  const asset = { key: 'draft.lineAccount.asset' };
  if (!isUnder(accounts, account, ['212', '2112'])) return [asset];
  // The condition first (Product/UX): 2112's own name says "leased".
  const params = { account: /^\d+/.exec(account)?.[0] ?? account };
  return [{ key: 'draft.lineAccount.leased', params }, asset];
}

/**
 * The tax on 1332 that a line on a fixed asset account could have instead of
 * the one chosen, said at Tax and never chosen for the owner; or null.
 */
export function fixedAssetTax(
  line: { account?: string; tax: string },
  taxes: readonly string[],
  prepaid: readonly string[] = []
): string | null {
  if (line.account && prepaid.includes(line.account)) return null;
  const own = `${line.tax}-TSCD`;
  return line.account && line.tax && taxes.includes(own) ? own : null;
}
