/**
 * Pacioli (lead core2-task r9 item 4; verifier-2's r23 note): goods received
 * not yet invoiced (InventorySettings.stockReceivedButNotBilled; Vietnam
 * 3389), by receipt, at a date. Read-only, like foreignInvoicesNotRevalued:
 * for the agent and the approver at period close.
 *
 * A purchase receipt credits the account; the purchase invoice for it debits
 * it (a tracked item's purchase line goes to that account). Each live ledger
 * entry on the account is put to a receipt through its document:
 *
 * - the receipt itself, and its returns (`returnAgainst`);
 * - the invoices linked to it: made from it (the invoice's `backReference`)
 *   or the one it was made from (the receipt's `backReference`), and their
 *   returns.
 *
 * Goods receipts that share a bill are one entry (#459): `receipts` names them
 * all. So are a bill and goods receipts made from the same order lines, where
 * neither has a link of its own.
 *
 * A correction as #460 describes it is a posted journal entry that names a goods
 * receipt in its reference or remark, alone or with the same goods taken out and
 * in on this account. It counts only if it brings the entry to exactly 0; then
 * the entry says so (`correctedBy`) and has no price differences any more.
 *
 * Anything else on the account (an invoice with no receipt, a journal entry)
 * is listed as `unattributed`, so the receipts' open amounts and it add up
 * to the account's balance at the date.
 *
 * `priceDifferences` lists, per entry, the units billed at another rate than
 * they came at (company currency, per stock unit; billedPrices.ts): the
 * variance a fully invoiced receipt leaves on the account.
 *
 * Not to be mistaken for salesAcrossPeriods.ts's function of the same name.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { BilledLine, CameLine, priceDifferencesOf } from './billedPrices';
import { decimalsOf } from './valuation';
import {
  CORRECTION_LINK,
  DiscountNotCleared,
  discountNotCleared,
} from './receiptDiscountCorrection';

export interface ReceiptPriceDifference {
  item: string;
  /** The receipt's rate (company currency, per stock unit). */
  receiptRate: Money;
  /** The linked invoice's rate (company currency, per stock unit). */
  invoiceRate: Money;
  invoice: string;
  /** The quantity the invoice bills (stock unit). */
  quantity: number;
  /** (invoiceRate − receiptRate) × quantity. */
  difference: Money;
}

export interface ReceiptNotBilled {
  /** The oldest of `receipts`. */
  receipt: string;
  /** All goods receipts whose bills belong together. */
  receipts: string[];
  /** Of the oldest, and of the last one. */
  date: string;
  lastDate: string;
  party: string;
  /** Linked purchase invoices posted on or before the date. */
  invoices: string[];
  /** Credited by the receipt (less its returns). */
  received: Money;
  /** Debited by its linked invoices (less their returns). */
  billed: Money;
  /** Credited by the entries of `correctedBy`; 0 without any. */
  corrected: Money;
  /** Issue 460: what corrected its difference, exactly to 0. */
  correctedBy: { referenceType: string; referenceName: string }[];
  /** received − billed + corrected: what is still on the account for it. */
  open: Money;
  priceDifferences: ReceiptPriceDifference[];
  /**
   * Issue 221: linked invoices posted before their discount before tax was
   * taken off stock and the cost of goods sold, whose discount is still
   * here: draft_receipt_discount_correction clears it.
   */
  discountsNotCleared: DiscountNotCleared[];
}

export interface ReceivedNotBilled {
  asOf: string;
  account: string | null;
  /** Receipts with an open amount or a price difference, oldest first. */
  receipts: ReceiptNotBilled[];
  /** Entries on the account not put to a receipt (credit − debit). */
  unattributed: {
    referenceType: string;
    referenceName: string;
    amount: Money;
  }[];
  /** The account's balance at the date (credit − debit). */
  balance: Money;
  /** Receipts' open amounts plus the unattributed equal the balance. */
  ties: boolean;
}

type Row = Record<string, unknown>;

export async function receivedNotBilled(
  fyo: Fyo,
  asOf: string
): Promise<ReceivedNotBilled> {
  const account =
    (fyo.singles.InventorySettings?.stockReceivedButNotBilled as string) ||
    null;
  const zero = fyo.pesa(0);
  if (!account) {
    return {
      asOf,
      account,
      receipts: [],
      unattributed: [],
      balance: zero,
      ties: true,
    };
  }

  const entries = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceType', 'referenceName', 'debit', 'credit', 'date'],
      filters: { account, reverted: false },
    })) as Row[]
  ).filter((e) => (storedCalendarDate(e.date as string) ?? '') <= asOf);

  // A return is one with returnAgainst (isReturn isn't stored).
  const live = async (schemaName: string) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [
          'name',
          'date',
          'party',
          'backReference',
          'returnAgainst',
          'order',
        ],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).map((r): Row => ({ ...r, isReturn: !!r.returnAgainst }));
  const receipts = await live(ModelNameEnum.PurchaseReceipt);
  const invoices = await live(ModelNameEnum.PurchaseInvoice);

  // Each document → the entry it belongs to, by that entry's first receipt.
  const key = (type: string, name: string) => `${type}\u0000${name}`;
  const originals = receipts
    .filter((r) => !r.isReturn)
    .map(
      (r): Row => ({ ...r, day: storedCalendarDate(r.date as string) ?? '' })
    )
    .sort(
      (a, b) =>
        String(a.day).localeCompare(String(b.day)) ||
        String(a.name).localeCompare(String(b.name))
    );
  const { firstOf, invoiceOwner } = await together(
    fyo,
    originals,
    invoices.filter((x) => !x.isReturn)
  );
  const owner = new Map<string, string>();
  for (const r of receipts) {
    const of = firstOf.get(String(r.isReturn ? r.returnAgainst : r.name));
    if (of) owner.set(key(ModelNameEnum.PurchaseReceipt, String(r.name)), of);
  }
  // Issue 221: a correction of an invoice's discount belongs to its receipt.
  const corrections = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', CORRECTION_LINK],
    filters: { submitted: true, cancelled: false },
  })) as Row[];
  for (const c of corrections) {
    const of = invoiceOwner.get(String(c[CORRECTION_LINK] ?? ''));
    if (c[CORRECTION_LINK] && of) {
      owner.set(key(ModelNameEnum.JournalEntry, String(c.name)), of);
    }
  }
  for (const inv of invoices) {
    const of = inv.isReturn
      ? invoiceOwner.get(String(inv.returnAgainst ?? ''))
      : invoiceOwner.get(String(inv.name));
    if (of) {
      owner.set(key(ModelNameEnum.PurchaseInvoice, String(inv.name)), of);
    }
  }

  const byReceipt = new Map<
    string,
    { received: Money; billed: Money; invoices: Set<string> }
  >();
  const unattributed = new Map<string, Money>();
  let balance = zero;
  for (const e of entries) {
    const amount = fyo
      .pesa(String(e.credit ?? 0))
      .sub(fyo.pesa(String(e.debit ?? 0)));
    balance = balance.add(amount);
    const type = String(e.referenceType);
    const name = String(e.referenceName);
    const of = owner.get(key(type, name));
    if (!of) {
      const k = key(type, name);
      unattributed.set(k, (unattributed.get(k) ?? zero).add(amount));
      continue;
    }
    const acc = byReceipt.get(of) ?? {
      received: zero,
      billed: zero,
      invoices: new Set<string>(),
    };
    if (type === ModelNameEnum.PurchaseReceipt) {
      acc.received = acc.received.add(amount);
    } else {
      acc.billed = acc.billed.sub(amount);
      const inv = invoices.find((x) => String(x.name) === name);
      if (inv && !inv.isReturn) {
        acc.invoices.add(name);
      }
    }
    byReceipt.set(of, acc);
  }

  const out: ReceiptNotBilled[] = [];
  for (const [first, acc] of byReceipt) {
    // A receipt dated after the date is listed when its invoice is on the
    // account by then (invoiced before the goods came).
    const its = originals.filter((r) => firstOf.get(String(r.name)) === first);
    const [r] = its;
    if (!r) continue;
    const names = its.map((x) => String(x.name));
    const own = [...acc.invoices].sort();
    const discountsNotCleared: DiscountNotCleared[] = [];
    for (const invoice of own) {
      const left = await discountNotCleared(fyo, invoice, asOf);
      if (left) discountsNotCleared.push(left);
    }
    out.push({
      receipt: first,
      receipts: names,
      date: String(r.day),
      lastDate: its.map((x) => String(x.day)).reduce((a, b) => (b > a ? b : a)),
      party: String(r.party ?? ''),
      invoices: own,
      received: acc.received,
      billed: acc.billed,
      corrected: zero,
      correctedBy: [],
      open: acc.received.sub(acc.billed),
      priceDifferences: await differences(fyo, names, own),
      discountsNotCleared,
    });
  }
  await putCorrections(fyo, out, unattributed, entries);
  const listed = out.filter(
    (x) =>
      !x.open.isZero() ||
      x.priceDifferences.length ||
      x.correctedBy.length ||
      x.discountsNotCleared.length
  );
  listed.sort((a, b) =>
    a.date === b.date
      ? a.receipt.localeCompare(b.receipt)
      : a.date < b.date
      ? -1
      : 1
  );

  const other = [...unattributed.entries()]
    .filter(([, amount]) => !amount.isZero())
    .map(([k, amount]) => {
      const [referenceType, referenceName] = k.split('\u0000');
      return { referenceType, referenceName, amount };
    });
  const sum = out
    .reduce((a, x) => a.add(x.open), zero)
    .add(other.reduce((a, x) => a.add(x.amount), zero));
  return {
    asOf,
    account,
    receipts: listed,
    unattributed: other,
    balance,
    ties: sum.eq(balance),
  };
}

/**
 * Which goods receipts belong together, by their bills: each one's first, and
 * each bill's. Oldest first in `originals`.
 */
async function together(fyo: Fyo, originals: Row[], bills: Row[]) {
  const at = new Map(originals.map((r, i) => [String(r.name), i]));
  const parent = originals.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const join = (a: number, b: number) => {
    const [x, y] = [root(a), root(b)];
    parent[Math.max(x, y)] = Math.min(x, y);
  };
  const ofBill = new Map<string, number>();
  const put = (bill: string, receipt: number) => {
    const had = ofBill.get(bill);
    if (had === undefined) ofBill.set(bill, receipt);
    else join(had, receipt);
  };
  const names = new Set(bills.map((b) => String(b.name)));
  const hasBill = new Set<number>();
  originals.forEach((r, i) => {
    const bill = String(r.backReference ?? '');
    if (!names.has(bill)) return;
    put(bill, i);
    hasBill.add(i);
  });
  for (const b of bills) {
    const i = at.get(String(b.backReference ?? ''));
    if (i === undefined) continue;
    put(String(b.name), i);
    hasBill.add(i);
  }
  // Both from an order: by its lines, where neither has a link of its own. The
  // order doesn't tell which bill is for which receipt, so two such bills for one
  // order line, and all its receipts without a bill, are one entry.
  const unlinked = bills.filter((b) => b.order && !ofBill.has(String(b.name)));
  const orders = new Set(unlinked.map((b) => String(b.order)));
  const waiting = originals.filter(
    (r, i) => !hasBill.has(i) && orders.has(String(r.order ?? ''))
  );
  if (waiting.length) {
    const ofLine = new Map<string, number[]>();
    for (const l of await linesOf(fyo, 'PurchaseReceiptItem', waiting)) {
      const i = at.get(String(l.parent));
      if (l.orderItem && i !== undefined)
        ofLine.set(String(l.orderItem), [
          ...(ofLine.get(String(l.orderItem)) ?? []),
          i,
        ]);
    }
    for (const l of await linesOf(fyo, 'PurchaseInvoiceItem', unlinked))
      for (const i of ofLine.get(String(l.orderItem ?? '')) ?? [])
        put(String(l.parent), i);
  }
  const first = (i: number) => String(originals[root(i)].name);
  return {
    firstOf: new Map([...at].map(([name, i]) => [name, first(i)])),
    invoiceOwner: new Map([...ofBill].map(([name, i]) => [name, first(i)])),
  };
}

async function linesOf(
  fyo: Fyo,
  schemaName: string,
  docs: Row[]
): Promise<Row[]> {
  const names = docs.map((d) => String(d.name));
  const out: Row[] = [];
  for (let i = 0; i < names.length; i += 500)
    out.push(
      ...((await fyo.db.getAllRaw(schemaName, {
        fields: ['parent', 'orderItem'],
        filters: { parent: ['in', names.slice(i, i + 500)] },
      })) as Row[])
    );
  return out;
}

/** `name` as a whole word: PREC-100 isn't in "PREC-1001". */
function hasName(text: unknown, name: string): boolean {
  const it = String(text ?? '');
  const isPart = (c: string | undefined) => !!c && /[\p{L}\p{N}_-]/u.test(c);
  for (let i = it.indexOf(name); i >= 0; i = it.indexOf(name, i + 1))
    if (!isPart(it[i - 1]) && !isPart(it[i + name.length])) return true;
  return false;
}

/**
 * Issue 460: puts what corrected an entry's difference to it, if it brings it
 * to exactly 0. The journal entry says which goods receipt it is for; a stock
 * movement can't, so it goes by the items, and only where one entry has them.
 * Both on or after the first goods receipt, not the bill: #460 has goods of
 * December corrected on 31 December, before the bill of January is entered.
 */
async function putCorrections(
  fyo: Fyo,
  out: ReceiptNotBilled[],
  unattributed: Map<string, Money>,
  entries: Row[]
) {
  const { JournalEntry, StockMovement } = ModelNameEnum;
  const isWrong = (x: ReceiptNotBilled) =>
    x.invoices.length > 0 && (!x.open.isZero() || !!x.priceDifferences.length);
  const wrong = out.filter(isWrong);
  if (!wrong.length) return;
  const dayOf = new Map(
    entries.map((e) => [
      `${String(e.referenceType)}\u0000${String(e.referenceName)}`,
      storedCalendarDate(e.date as string) ?? '',
    ])
  );
  const left = (type: string) =>
    [...unattributed.keys()].filter((k) => k.startsWith(`${type}\u0000`));
  const nameOf = (k: string) => k.split('\u0000')[1];

  const byEntry = new Map<ReceiptNotBilled, string[]>();
  for (const k of left(JournalEntry)) {
    const [doc] = (await fyo.db.getAllRaw(JournalEntry, {
      fields: ['referenceNumber', 'userRemark', 'remarkEn'],
      filters: { name: nameOf(k) },
    })) as Row[];
    if (!doc) continue;
    const said = [doc.referenceNumber, doc.userRemark, doc.remarkEn];
    const its = out.filter((x) =>
      x.receipts.some((name) => said.some((text) => hasName(text, name)))
    );
    const [one] = its;
    if (its.length !== 1 || !isWrong(one)) continue;
    if ((dayOf.get(k) ?? '') < one.date) continue;
    byEntry.set(one, [...(byEntry.get(one) ?? []), k]);
  }
  if (!byEntry.size) return;

  const itemsOf = new Map<ReceiptNotBilled, Set<string>>();
  for (const x of wrong) {
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
      fields: ['item'],
      filters: { parent: ['in', x.receipts] },
    })) as Row[];
    itemsOf.set(x, new Set(lines.map((l) => String(l.item))));
  }
  const moves: { k: string; items: string[] }[] = [];
  for (const k of left(StockMovement)) {
    const lines = (await fyo.db.getAllRaw('StockMovementItem', {
      fields: ['item'],
      filters: { parent: nameOf(k) },
    })) as Row[];
    moves.push({ k, items: lines.map((l) => String(l.item)) });
  }
  const zero = fyo.pesa(0);
  for (const [x, own] of byEntry) {
    const fits = moves
      .filter(
        (m) =>
          m.items.every((i) => itemsOf.get(x)!.has(i)) &&
          (dayOf.get(m.k) ?? '') >= x.date &&
          !wrong.some(
            (y) => y !== x && m.items.some((i) => itemsOf.get(y)!.has(i))
          )
      )
      .map((m) => m.k);
    for (const all of [own, [...own, ...fits]]) {
      const corrected = all.reduce((a, k) => a.add(unattributed.get(k)!), zero);
      if (!x.open.add(corrected).isZero() || corrected.isZero()) continue;
      Object.assign(x, {
        corrected,
        open: zero,
        priceDifferences: [],
        correctedBy: all.map((k) => {
          const [referenceType, referenceName] = k.split('\u0000');
          return { referenceType, referenceName };
        }),
      });
      for (const k of all) unattributed.delete(k);
      break;
    }
  }
}

/** Units billed at another price than they came at, by item. */
async function differences(
  fyo: Fyo,
  receipts: string[],
  invoices: string[]
): Promise<ReceiptPriceDifference[]> {
  if (!invoices.length) return [];
  const came: CameLine[] = [];
  for (const parent of receipts)
    for (const l of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceiptItem, {
      fields: ['item', 'rate', 'quantity', 'location', 'batch'],
      filters: { parent },
    })) as Row[])
      came.push({
        item: String(l.item),
        rate: fyo.pesa(String(l.rate ?? 0)),
        quantity: Number(l.quantity ?? 0),
        place: `${String(l.location ?? '')}\u0000${String(l.batch ?? '')}`,
      });
  // Half of the smallest amount, and what a number can be off.
  const near = 0.5 * 10 ** -decimalsOf(fyo) + 1e-6;
  const billed: BilledLine[] = [];
  for (const invoice of invoices) {
    const exchangeRate =
      Number(
        (await fyo.getValue(
          ModelNameEnum.PurchaseInvoice,
          invoice,
          'exchangeRate'
        )) ?? 1
      ) || 1;
    for (const l of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
      fields: ['item', 'rate', 'quantity'],
      filters: { parent: invoice },
    })) as Row[])
      billed.push({
        item: String(l.item),
        invoice,
        rate: inBooks(fyo.pesa(String(l.rate ?? 0)), exchangeRate),
        quantity: Number(l.quantity ?? 0),
        ...(exchangeRate === 1 ? {} : { near }),
      });
  }
  return priceDifferencesOf(came, billed);
}
