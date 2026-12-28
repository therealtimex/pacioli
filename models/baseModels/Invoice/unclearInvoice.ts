/**
 * Issue 412: an invoice, or a return of it, that Frappe Books posted and whose
 * amounts can't be worked out again as they were posted.
 *
 * It didn't round its amounts, taxed some discounts in another way, left the
 * tax out where the discount is after tax, and gave some of its own returns
 * another share, or the wrong sign. A return made here goes by the way that
 * the invoice's stored rows tell (Invoice.wayItsRowsTell): where neither way
 * gives them, it would give back a tax that wasn't charged.
 *
 * Only documents that weren't posted here are asked: what Pacioli posted has
 * an approval, and a return made here a reason. One with rounding in it that
 * still comes to what was posted passes.
 */
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import type { Invoice } from './Invoice';
import { leftoverDiscounts } from './leftoverDiscount';
import { allTogether, givesItsShare } from './returnLimit';
import { returnReasonOf } from './returnReason';
import { isVietnamCompany, taxRowKey } from './vietnamInvoice';

/** Why no return of `original` can be worked out, or null. */
export async function unclearRefusal(
  ret: Invoice,
  original: Invoice
): Promise<string | null> {
  if (!(await isUnclear(ret, original))) return null;
  return ret.fyo
    .t`The amounts on ${original.name!}, or on a return of it, can't be worked out again exactly as they were posted, so a return made now could give back a wrong amount. Invoices and returns from Frappe Books can be like that. Don't give anything back yet: ask your accountant how much to give back and how to record it.`;
}

async function isUnclear(ret: Invoice, original: Invoice): Promise<boolean> {
  if (original.minorUnitDecimals === undefined) return false;
  const before = await original.getSubmittedReturns(ret);
  for (const [i, doc] of before.entries()) {
    // The till's that wait for their session were made here.
    if (!doc.submitted || (await postedHere(doc))) continue;
    if (await givesItsShare(doc, original, before.slice(0, i))) continue;
    if (!(await ownPrice(doc, original))) return true;
  }
  return (
    !(await postedHere(original)) &&
    !(await comesToPosted(original)) &&
    !(await besideLeftover(ret, original)) &&
    !(await takesTheRest(ret, original, before))
  );
}

/**
 * Whether what `ret` gave back can't be judged: its invoice, from another
 * program, doesn't come to its posted amounts here, so the share of its goods
 * worked out here isn't what was charged for them. A return of everything at
 * once is measured by the invoice's own total, so that one can.
 */
export async function shareUnknown(
  ret: Invoice,
  original: Invoice
): Promise<boolean> {
  if ((await postedHere(original)) || (await comesToPosted(original)))
    return false;
  const others = await original.getSubmittedReturns(ret);
  return others.length > 0 || !(await allTogether(ret, original));
}

/**
 * Whether `ret` takes all that is left, and it and the returns before it come
 * to the invoice's total and to each of its taxes: then nothing is misread.
 */
async function takesTheRest(
  ret: Invoice,
  original: Invoice,
  before: Invoice[]
): Promise<boolean> {
  if (!(await allTogether(ret, original))?.exact) return false;
  const left = new Map<string, Money>();
  for (const doc of [original, ...before, ret])
    for (const { account, amount } of doc.taxes ?? [])
      left.set(
        account!,
        (left.get(account!) ?? ret.fyo.pesa(0)).add(amount ?? 0)
      );
  return [...left.values()].every((amount) => amount.isZero());
}

/**
 * Issue 388: a discount that was never charged is why the invoice doesn't come
 * to its total. Its line is refused before this; where nothing tells which
 * line it is, only one without a discount is sure.
 */
async function besideLeftover(
  ret: Invoice,
  original: Invoice
): Promise<boolean> {
  if (!original.getInvoiceDiscountAmount().isZero()) return false;
  const leftover = await leftoverDiscounts(original);
  if (!leftover?.unclear) return !!leftover;
  const takes = await ret.getReturnTakes(original);
  return takes
    .flat()
    .every(({ line }) =>
      original.getDiscountAmount(original.items![line]).isZero()
    );
}

/**
 * Whether it was posted here. The evidence is the approval that was used: the
 * posting gate lets nothing by without one. Books opened without the gate have
 * none, so a return's reason tells too, though only where it was drafted.
 * Frappe Books has none of these. A wrong yes lets a return by as before.
 */
export async function postedHere(doc: Invoice): Promise<boolean> {
  // A till's document has no approval of its own: its session has.
  if (doc.tillSession || (doc.isReturn && returnReasonOf(doc))) return true;
  const of = { referenceType: doc.schemaName, referenceName: doc.name! };
  // An item of a batch doesn't say what it was for.
  for (const [schemaName, filters] of [
    ['AgentApproval', { ...of, action: 'submit' }],
    ['AgentApprovalBatchItem', of],
  ] as const) {
    const rows = (await doc.fyo.db.getAllRaw(schemaName, {
      fields: ['consumedAt'],
      filters,
    })) as { consumedAt: string | null }[];
    if (rows.some((row) => row.consumedAt)) return true;
  }
  return false;
}

/**
 * Whether an old return gave back another price on purpose, such as 90% for
 * goods that came back used: no discount is on it or its invoice, and its own
 * lines come to its taxes and its total, so nothing in it is misread.
 */
async function ownPrice(ret: Invoice, original: Invoice): Promise<boolean> {
  const doc = await copyOf(ret);
  for (const it of [doc, original])
    if (!it.getTotalDiscount().isZero() || it.redeemsPoints) return false;
  await doc.loadTaxBase();
  const none = doc.fyo.pesa(0);
  const left = new Map<string, Money>();
  const add = (account: string, amount: Money) =>
    left.set(account, (left.get(account) ?? none).add(amount));
  for (const row of (await doc.computeTaxSummary()).rows)
    add(row.account, row.amount);
  let total = doc.netTotal ?? none;
  for (const { account, amount } of doc.taxes ?? []) {
    add(account!, (amount ?? none).neg());
    total = total.add(amount ?? none);
  }
  const near = (amount: Money, figures: number) =>
    amount.abs().mul(2).lte(doc.minorUnit.mul(figures));
  return (
    [...left.values()].every((amount) => near(amount, 1)) &&
    near(total.sub(doc.grandTotal ?? none), (doc.taxes ?? []).length + 2)
  );
}

/**
 * A copy of its own: its tax base is worked out anew. Not from getDoc, which
 * would keep it in the cache in the document's place.
 */
async function copyOf(its: Invoice): Promise<Invoice> {
  const doc = its.fyo.doc.getNewDoc(
    its.schemaName,
    { name: its.name! },
    false
  ) as Invoice;
  await doc.load();
  return doc;
}

/**
 * Whether its lines, taxed the way a return of it takes them, come to each tax
 * and the total that it posted, but for the rounding that wasn't done then.
 * Without a discount or points nothing is there to be read in two ways.
 */
async function comesToPosted(original: Invoice): Promise<boolean> {
  const doc = await copyOf(original);
  await doc.loadPostedDiscounting();
  if (doc.getTotalDiscount().isZero() && !doc.redeemsPoints) return true;
  const none = doc.fyo.pesa(0);
  await doc.loadTaxBase();
  const perRate = isVietnamCompany(doc.fyo);
  const byTax = (
    rows: { account?: string; rate?: number | null; amount?: Money }[]
  ) =>
    rows.reduce((sums, { account, rate, amount }) => {
      const key = taxRowKey(perRate, account ?? '', rate ?? 0);
      return sums.set(key, (sums.get(key) ?? none).add(amount ?? none));
    }, new Map<string, Money>());
  const stored = (doc.taxes ?? []) as Parameters<typeof byTax>[0];
  const posted = byTax(stored);
  const now = byTax((await doc.computeTaxSummary()).rows);
  // Each figure rounds by at most half a unit.
  const near = (a: Money, b: Money, figures: number) =>
    a.sub(b).abs().mul(2).lte(doc.minorUnit.mul(figures));
  if (
    [...new Set([...posted.keys(), ...now.keys()])].some(
      (key) => !near(posted.get(key) ?? none, now.get(key) ?? none, 1)
    )
  )
    return false;
  const total = [...posted.values()]
    .reduce((sum, amount) => sum.add(amount), doc.netTotal ?? none)
    .sub(doc.getCarvedTotalDiscount())
    .sub(await doc.getPostedLoyaltyValue());
  return near(total, doc.grandTotal ?? none, stored.length + 2);
}
