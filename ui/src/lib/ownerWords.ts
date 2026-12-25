/**
 * Task vn12 piece 7, step 3 (issues 112, 116): the pages an owner without a
 * chart of accounts keeps, in plain words. Only where the owner's menu is
 * shown (`hasOwnerMenu`): every other company, and a viewer, reads the
 * accountant's words. The figures never differ, only what they are called.
 */
import { amt, drcr } from './format';
import { toUnits } from './money';
import { hasOwnerMenu } from './nav';

/** Keys with an owner's version, stored as `<key>.owner`. */
export const OWNER_WORDED: ReadonlySet<string> = new Set([
  'bank.col.ledger',
  'chart.range',
  'close.ready',
  'close.readyReview',
  'close.item.trialBalance',
  'close.item.trialBalance.ok',
  'close.item.yearStart',
  'close.item.yearStartSince',
  'close.tbNotBalanced',
  'home.close.item.trialBalance',
  'home.close.item.yearStart',
  'home.close.item.yearStartSince',
  'stock.trace.intro',
  'stock.ledger.title',
  'stock.ledger.intro',
  'assets.intro',
  'till.sessions.intro',
  'tax.intro',
  'cardClearing.what',
  'vatReturn.notFilled.23a',
  'settings.orgType.short',
  'settings.cardClearing.short',
  'vatReturn.ledgerTitle',
  'vatReturn.source.ledger',
  'vatReturn.ties',
  'vatReturn.differs',
  'vatReturn.issue.ledgerDiffers',
  'tax.fixedAssets.name',
  'tax.fixedAssets.offer',
  'vatReturn.issue.SALES_ON_OWN_TEMPLATE',
  'vatReturn.issue.SALES_ON_OWN_TEMPLATE.notes',
  'vatReturn.changes.why.inputVat',
]);

/** The key to read for this company: the owner's version where there is one. */
export const plain = (key: string): string =>
  OWNER_WORDED.has(key) && hasOwnerMenu() ? `${key}.owner` : key;

/**
 * An account's name without its number, for an owner. With the other names
 * on the page given, it keeps the number where two would read the same.
 */
export function accountWords(name: string, among: readonly string[] = []) {
  if (!hasOwnerMenu()) return name;
  const bare = (n: string) => n.replace(/^\d[\d.-]* - /, '');
  const same = among.filter((n) => bare(n) === bare(name)).length > 1;
  return same ? name : bare(name);
}

/** A bank balance: an owner reads a minus where an accountant reads Cr. */
export function balanceWords(balance: unknown, currency?: string | null) {
  return hasOwnerMenu() && toUnits(balance) !== null
    ? amt(String(balance).trim(), currency)
    : drcr(balance, currency);
}
