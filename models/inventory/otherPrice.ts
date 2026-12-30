/**
 * Pacioli (issue 460): a bill has goods at another price than their goods
 * receipt, so the difference stays on goods received, not yet invoiced, and the
 * stock or the cost of goods sold is wrong by as much.
 *
 * - `billAtOtherPrice`: on the bill's draft, as if it were posted.
 * - `leftAtOtherPrice`: at Month end, what posted bills left and nothing has put
 *   right.
 *
 * Both go by the report's own rule (receivedNotBilled.ts, billedPrices.ts), so
 * all three say the same. Read-only.
 *
 * A bill that has an order but no goods receipt is compared only when it is
 * sure which goods it is for (isUnsure). Otherwise neither says anything: a
 * bill for goods on their way at a new price is right.
 *
 * What puts it right, beside what the report sees (`correctedBy`, a debit note
 * for the price):
 * - an entry on the account that names the goods receipt or its bill takes its
 *   amount off that one;
 * - entries that name none do only if together they are exactly what all named
 *   ones leave;
 * - where two items of one goods receipt come to 0, an entry that names it on
 *   whatever account, as none on this one can show it.
 * Never without an entry: two goods receipts that even out are both wrong.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  BilledLine,
  comparePrices,
  isRounding,
  isUnsure,
  PriceDifference,
} from './billedPrices';
import {
  billedLine,
  isNamedIn,
  linesFor,
  ReceiptNotBilled,
  receivedNotBilled,
  readOrders,
  textsOf,
  ordersOf,
  together,
} from './receivedNotBilled';
import { decimalsOf } from './valuation';

type Row = Record<string, unknown>;
const { PurchaseInvoice, PurchaseReceipt, JournalEntry } = ModelNameEnum;
const text = (v: unknown) => String(v ?? '');
const OF_DOCS = [
  ...['name', 'date', 'party', 'backReference', 'returnAgainst', 'order'],
  ...['submitted', 'cancelled'],
];

export interface BillAtOtherPrice {
  account: string;
  /** What would stay: above 0 on its credit side. */
  amount: Money;
  differences: (PriceDifference & { receipts: string[] })[];
}

/**
 * Of a bill that is a draft. `before`: goods receipts and bills that a batch
 * posts before it. A bill in another currency isn't compared: its price moves
 * with the exchange rate.
 */
export async function billAtOtherPrice(
  draft: Doc,
  before: string[] = []
): Promise<BillAtOtherPrice | null> {
  const { fyo } = draft;
  const account = text(
    fyo.singles.InventorySettings?.stockReceivedButNotBilled
  );
  if (
    !account ||
    draft.schemaName !== PurchaseInvoice ||
    draft.submitted ||
    draft.cancelled ||
    draft.returnAgainst ||
    !(draft.backReference || draft.order) ||
    (Number(draft.exchangeRate ?? 1) || 1) !== 1
  )
    return null;
  const read = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: OF_DOCS,
        filters: { party: text(draft.party), cancelled: false },
      })) as Row[]
    ).filter(
      (r) =>
        r.name !== draft.name &&
        !Number(r.cancelled) &&
        (Number(r.submitted) || before.includes(text(r.name)))
    );
  const [receipts, bills] = [
    await read(PurchaseReceipt),
    await read(PurchaseInvoice),
  ];
  const own: Row = {
    name: draft.name,
    backReference: draft.backReference,
    order: draft.order,
  };
  const isReturn = (r: Row) => !!r.returnAgainst;
  const originals = receipts
    .filter((r) => !isReturn(r))
    .sort(
      (a, b) =>
        text(a.date).localeCompare(text(b.date)) ||
        text(a.name).localeCompare(text(b.name))
    );
  const { firstOf, invoiceOwner, onlyOrder } = await together(fyo, originals, [
    ...bills.filter((b) => !isReturn(b)),
    own,
  ]);
  const first = invoiceOwner.get(text(draft.name));
  if (!first) return null;
  const names = (all: Row[], of: (r: Row) => string | undefined) =>
    all.filter((r) => of(r) === first).map((r) => text(r.name));
  const its = {
    receipts: names(originals, (r) => firstOf.get(text(r.name))),
    returns: names(receipts.filter(isReturn), (r) =>
      firstOf.get(text(r.returnAgainst))
    ),
    invoices: names(
      bills.filter((b) => !isReturn(b)),
      (r) => invoiceOwner.get(text(r.name))
    ),
    notes: names(bills.filter(isReturn), (r) =>
      invoiceOwner.get(text(r.returnAgainst))
    ),
  };
  const lines = await linesFor(fyo, [its]);
  const { came, billed } = lines.goodsOf(its);
  const mine: BilledLine[] = ((draft.items ?? []) as Doc[]).map((l) =>
    billedLine(
      fyo,
      {
        parent: draft.name,
        item: l.item,
        rate: (l.rate as Money).store,
        quantity: l.quantity,
      },
      1
    )
  );
  const orders = ordersOf(
    [...its.invoices, String(draft.name)],
    onlyOrder,
    await readOrders(fyo, onlyOrder.values(), before)
  );
  const compared = comparePrices(came, [...billed, ...mine], true);
  const differences = compared.differences
    .filter(
      (x) =>
        x.invoice === draft.name &&
        !isRounding(x, decimalsOf(fyo)) &&
        !(
          orders &&
          isUnsure(x.item, came, compared.notBilled, its.receipts, orders)
        )
    )
    .map((x) => ({
      ...x,
      receipts: its.receipts.filter((name) =>
        lines.came.get(name)?.some((l) => l.item === x.item)
      ),
    }));
  if (!differences.length) return null;
  return {
    account,
    amount: differences.reduce((a, x) => a.sub(x.difference), fyo.pesa(0)),
    differences,
  };
}

export interface LeftAtOtherPrice {
  receipt: ReceiptNotBilled;
  /** What is left: above 0 on the account's credit side. */
  amount: Money;
  /** Entries that name it and don't put it right. */
  entries: string[];
}

export interface AllLeftAtOtherPrice {
  account: string;
  receipts: LeftAtOtherPrice[];
  /** What entries that name none of them took off, if anything. */
  unnamed: Money | null;
}

/** On `toDate`, the oldest first; not what has been put right since. */
export async function leftAtOtherPrice(
  fyo: Fyo,
  toDate: string,
  /** Month end shares its reading of the account. */
  read: typeof receivedNotBilled = receivedNotBilled
): Promise<AllLeftAtOtherPrice | null> {
  const then = await read(fyo, toDate);
  const wrong = then.receipts.filter((x) => x.byPrice);
  if (!wrong.length || !then.account) return null;
  // An entry of a later day puts it right all the same: not entered twice.
  // From that day's start: the next day's can be stored as this one's, in UTC.
  const [later] = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: { account: then.account, date: ['>', toDate] },
    limit: 1,
  });
  const now = later ? await read(fyo, '9999-12-31') : then;
  const isPutRight = (x: ReceiptNotBilled) => {
    const its = now.receipts.filter((y) =>
      y.receipts.some((name) => x.receipts.includes(name))
    );
    return !its.some((y) => y.byPrice);
  };
  const zero = fyo.pesa(0);
  const entries = now.unattributed.filter(
    (u) => u.referenceType === (JournalEntry as string)
  );
  const docs = await textsOf(
    fyo,
    entries.map((e) => e.referenceName)
  );
  const left = wrong
    .filter((x) => !isPutRight(x))
    .map((x) => ({
      receipt: x,
      amount: x.byPrice!.amount,
      entries: [] as string[],
    }));
  let unnamed = zero;
  for (const e of entries) {
    const doc = docs.get(e.referenceName);
    if (!doc || doc.entryType === 'Opening Entry') continue;
    const named = now.receipts.filter((x) => isNamedIn(x, doc));
    const its = left.filter((x) => isNamedIn(x.receipt, doc));
    if (!named.length && !its.length) unnamed = unnamed.add(e.amount);
    const all = its.reduce((a, x) => a.add(x.amount), zero);
    if (its.length === 1) {
      its[0].amount = its[0].amount.add(e.amount);
      its[0].entries.push(e.referenceName);
    } else if (its.length && all.add(e.amount).isZero())
      for (const x of its) {
        x.amount = zero;
        x.entries.push(e.referenceName);
      }
  }
  // Two items that come to 0: any entry that names it.
  const evened = left.filter((x) => x.amount.isZero() && !x.entries.length);
  const said = evened.length
    ? await textsOf(
        fyo,
        (
          (await fyo.db.getAllRaw(JournalEntry, {
            fields: ['name'],
            filters: { submitted: true, cancelled: false },
          })) as Row[]
        ).map((r) => text(r.name))
      )
    : null;
  const smallest = 10 ** -decimalsOf(fyo);
  const open = left.filter(
    (x) =>
      !(
        x.entries.length &&
        Math.abs(x.amount.float) <=
          x.receipt.byPrice!.differences.length * smallest + 1e-6
      ) &&
      !(
        evened.includes(x) &&
        [...said!.values()].some((doc) => isNamedIn(x.receipt, doc))
      )
  );
  if (!open.length) return null;
  const sum = open.reduce((a, x) => a.add(x.amount), zero);
  if (!unnamed.isZero() && sum.add(unnamed).isZero()) return null;
  return {
    account: then.account,
    receipts: open,
    unnamed: unnamed.isZero() ? null : unnamed,
  };
}
