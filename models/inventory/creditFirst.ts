/**
 * Issue 485: a goods return of billed goods can be entered again only for a
 * debit note. Pacioli can't know whether the supplier credited its units, and
 * the debit notes there are may be for others; nor, where only a part of the
 * receipt is billed, whether these units are. So the check is said before any
 * step, wherever steps with such a return are named. Reads only.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { postedAt } from './receiptBilling';
import type { DocumentRef } from './standsFirst';

export type CreditFirst = Awaited<ReturnType<typeof creditFirst>>;

/** What to check before the first cancel, for goods returns `names`. */
export const creditWords = (names: string[]) =>
  `Before cancelling anything, check which units on ${names.join(
    ', '
  )} the supplier billed and whether the supplier credited all of those units. To record the return of billed units again, you'll need a debit note covering them. If any credit is missing or uncertain, or you're unsure you can enter the documents again, leave them in place and ask your accountant. Ask your accountant before cancelling if any affected period is closed, a tax return for it has been filed or a correction has already been made.`;

/** The goods returns among `steps` it is about, and the words; null for none. */
export async function creditFirst(
  fyo: Fyo,
  steps: DocumentRef[]
): Promise<{ names: string[]; words: string } | null> {
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const names = steps
    .filter((s) => s.schemaName === (PurchaseReceipt as string))
    .map((s) => s.name);
  if (!names.length) return null;
  const rows = (await fyo.db.getAllRaw(PurchaseReceipt, {
    fields: ['name', 'returnAgainst', 'backReference'],
    filters: { name: ['in', names] },
  })) as Record<'name' | 'returnAgainst' | 'backReference', string | null>[];
  const returns = rows.filter((r) => r.returnAgainst);
  if (!returns.length) return null;
  const isPosted = { submitted: true, cancelled: false };
  // A return made for a debit note has its credit. The link can be to a bill,
  // too, which is none: a receipt made from one hands it on to its returns.
  const linked = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: {
      name: ['in', returns.map((r) => r.backReference ?? '').filter(Boolean)],
      ...isPosted,
    },
  })) as { name: string; returnAgainst: string | null }[];
  const notes = linked.filter((l) => l.returnAgainst).map((l) => l.name);
  const against = new Map(
    returns
      .filter((r) => !notes.includes(r.backReference ?? ''))
      .map((r) => [String(r.name), String(r.returnAgainst)] as const)
  );
  if (!against.size) return null;
  const receipts = [...new Set(against.values())];
  const made = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name', 'backReference'],
    filters: { backReference: ['in', receipts], ...isPosted },
  })) as { name: string; backReference: string }[];
  // And the bill that a receipt was made from.
  const from = (await fyo.db.getAllRaw(PurchaseReceipt, {
    fields: ['name', 'backReference'],
    filters: { name: ['in', receipts] },
  })) as { name: string; backReference: string | null }[];
  const source = (await fyo.db.getAllRaw(PurchaseInvoice, {
    fields: ['name'],
    filters: {
      name: ['in', from.map((r) => r.backReference ?? '').filter(Boolean)],
      ...isPosted,
    },
  })) as { name: string }[];
  /** Each with the receipt it is for. */
  const bills = [
    ...made,
    ...from
      .filter((r) => source.some((b) => b.name === r.backReference))
      .map((r) => ({ name: String(r.backReference), backReference: r.name })),
  ];
  const at = await postedAt(fyo, [
    ...against.keys(),
    ...bills.map((b) => b.name),
  ]);
  const goes = new Set(
    steps
      .filter((s) => s.schemaName === (PurchaseInvoice as string))
      .map((s) => s.name)
  );
  const isBefore = (name: string, bill: string) =>
    (at.get(name) ?? '9') < (at.get(bill) ?? '');
  const its: string[] = [];
  // In the order of the steps.
  for (const name of names) {
    const receipt = against.get(name);
    const own = bills.filter(
      (b) =>
        b.backReference === receipt &&
        // One that is cancelled too, and came after the goods had gone back,
        // is after them again when all is entered in its order.
        !(goes.has(b.name) && isBefore(name, b.name))
    );
    if (!receipt || !own.length) continue;
    const ownNames = own.map((b) => b.name);
    if (
      ownNames.some((b) => !isBefore(name, b)) ||
      (await countsGoneBack(fyo, receipt, name, ownNames))
    )
      its.push(name);
  }
  return its.length ? { names: its, words: creditWords(its) } : null;
}

/**
 * Whether bills posted after goods return `name` still count what went back.
 * Pacioli's own leave it out, and then it can go back again as it did.
 */
async function countsGoneBack(
  fyo: Fyo,
  receipt: string,
  name: string,
  bills: string[]
): Promise<boolean> {
  const { PurchaseReceipt, PurchaseInvoice } = ModelNameEnum;
  const returns = (await fyo.db.getAllRaw(PurchaseReceipt, {
    fields: ['name'],
    filters: { returnAgainst: receipt, submitted: true, cancelled: false },
  })) as { name: string }[];
  const at = await postedAt(fyo, [...returns.map((r) => r.name), ...bills]);
  const last = bills.map((b) => at.get(b) ?? '').sort()[bills.length - 1];
  const gone = returns
    .map((r) => r.name)
    .filter((r) => r === name || (at.get(r) ?? '9') < last);
  const units = async (schemaName: string, parents: string[]) => {
    const sums = new Map<string, number>();
    for (const row of (await fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: ['item', 'quantity'],
      filters: { parent: ['in', parents] },
    })) as { item: string; quantity: unknown }[])
      sums.set(row.item, (sums.get(row.item) ?? 0) + Number(row.quantity ?? 0));
    return sums;
  };
  const its = await units(PurchaseReceipt, [name]);
  // What came, less what went back: a return's units are below 0.
  const kept = await units(PurchaseReceipt, [receipt, ...gone]);
  const billed = await units(PurchaseInvoice, bills);
  return [...its.keys()].some(
    (item) => (billed.get(item) ?? 0) > (kept.get(item) ?? 0) + 1e-6
  );
}
