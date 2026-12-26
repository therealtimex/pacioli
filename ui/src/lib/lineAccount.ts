/**
 * Issue 381: the account a purchase line posts to, on "New purchase invoice":
 * its item's, in Vietnam a fixed asset account, or one for costs paid in
 * advance (issue 319). The server names both, `fixedAssetAccounts` and
 * `prepaidAccounts`, and holds the rule (agent-tools/lineAccount.ts).
 */
/** `fixedAssetAccounts` of the company's view (agent-tools/lineAccount.ts). */
export interface FixedAssetAccount {
  name: string;
  kind: 'owned' | 'leased' | 'inProgress';
}

/** What to say under a line's own account; none for its item's. */
export function fixedAssetHints(
  assets: readonly FixedAssetAccount[],
  account: string | undefined,
  /** Issue 319: the accounts for costs paid in advance. */
  prepaid: readonly string[] = []
): { key: string; params?: Record<string, string> }[] {
  if (!account) return [];
  if (prepaid.includes(account)) return [{ key: 'draft.lineAccount.prepaid' }];
  const kind = assets.find((a) => a.name === account)?.kind;
  if (kind === 'inProgress') return [{ key: 'draft.lineAccount.progress' }];
  const asset = { key: 'draft.lineAccount.asset' };
  if (kind !== 'leased') return [asset];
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
