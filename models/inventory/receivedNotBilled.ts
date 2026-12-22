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
 * Anything else on the account (an invoice with no receipt, a journal entry)
 * is listed as `unattributed`, so the receipts' open amounts and it add up
 * to the account's balance at the date.
 *
 * `priceDifferences` lists, per receipt, the items whose linked invoice was
 * at another rate than the receipt (company currency, per stock unit): the
 * variance a fully invoiced receipt leaves on the account.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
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
  receipt: string;
  date: string;
  party: string;
  /** Linked purchase invoices posted on or before the date. */
  invoices: string[];
  /** Credited by the receipt (less its returns). */
  received: Money;
  /** Debited by its linked invoices (less their returns). */
  billed: Money;
  /** received − billed: what is still on the account for this receipt. */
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
        fields: ['name', 'date', 'party', 'backReference', 'returnAgainst'],
        filters: { submitted: true, cancelled: false },
      })) as Row[]
    ).map((r): Row => ({ ...r, isReturn: !!r.returnAgainst }));
  const receipts = await live(ModelNameEnum.PurchaseReceipt);
  const invoices = await live(ModelNameEnum.PurchaseInvoice);

  // Each document → the receipt it belongs to.
  const owner = new Map<string, string>();
  const key = (type: string, name: string) => `${type}\u0000${name}`;
  const originals = receipts.filter((r) => !r.isReturn);
  for (const r of originals) {
    owner.set(
      key(ModelNameEnum.PurchaseReceipt, String(r.name)),
      String(r.name)
    );
  }
  for (const r of receipts.filter((x) => x.isReturn && x.returnAgainst)) {
    owner.set(
      key(ModelNameEnum.PurchaseReceipt, String(r.name)),
      String(r.returnAgainst)
    );
  }
  const invoiceOwner = new Map<string, string>();
  for (const r of originals) {
    if (r.backReference) {
      invoiceOwner.set(String(r.backReference), String(r.name));
    }
  }
  const receiptNames = new Set(originals.map((r) => String(r.name)));
  for (const inv of invoices.filter((x) => !x.isReturn)) {
    const ref = String(inv.backReference ?? '');
    if (ref && receiptNames.has(ref)) {
      invoiceOwner.set(String(inv.name), ref);
    }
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
  for (const r of originals) {
    const name = String(r.name);
    // A receipt dated after the date is listed when its invoice is on the
    // account by then (invoiced before the goods came).
    const date = storedCalendarDate(r.date as string) ?? '';
    const acc = byReceipt.get(name);
    if (!acc) {
      continue;
    }
    const priceDifferences = await differences(fyo, name, [...acc.invoices]);
    const discountsNotCleared: DiscountNotCleared[] = [];
    for (const invoice of [...acc.invoices].sort()) {
      const left = await discountNotCleared(fyo, invoice, asOf);
      if (left) discountsNotCleared.push(left);
    }
    const open = acc.received.sub(acc.billed);
    if (
      open.isZero() &&
      !priceDifferences.length &&
      !discountsNotCleared.length
    ) {
      continue;
    }
    out.push({
      receipt: name,
      date,
      party: String(r.party ?? ''),
      invoices: [...acc.invoices].sort(),
      received: acc.received,
      billed: acc.billed,
      open,
      priceDifferences,
      discountsNotCleared,
    });
  }
  out.sort((a, b) =>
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
  const sum = [...byReceipt.values()]
    .reduce((a, x) => a.add(x.received).sub(x.billed), zero)
    .add(other.reduce((a, x) => a.add(x.amount), zero));
  return {
    asOf,
    account,
    receipts: out,
    unattributed: other,
    balance,
    ties: sum.eq(balance),
  };
}

/** Items whose linked invoice rate differs from the receipt's. */
async function differences(
  fyo: Fyo,
  receipt: string,
  invoices: string[]
): Promise<ReceiptPriceDifference[]> {
  if (!invoices.length) {
    return [];
  }
  const receiptLines = (await fyo.db.getAllRaw(
    ModelNameEnum.PurchaseReceiptItem,
    { fields: ['item', 'rate', 'quantity'], filters: { parent: receipt } }
  )) as Row[];
  const rateOf = new Map<string, Money>();
  for (const l of receiptLines) {
    if (!rateOf.has(String(l.item))) {
      rateOf.set(String(l.item), fyo.pesa(String(l.rate ?? 0)));
    }
  }
  const out: ReceiptPriceDifference[] = [];
  for (const invoice of invoices) {
    const exchangeRate =
      Number(
        (await fyo.getValue(
          ModelNameEnum.PurchaseInvoice,
          invoice,
          'exchangeRate'
        )) ?? 1
      ) || 1;
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoiceItem, {
      fields: ['item', 'rate', 'quantity'],
      filters: { parent: invoice },
    })) as Row[];
    for (const l of lines) {
      const receiptRate = rateOf.get(String(l.item));
      if (!receiptRate) {
        continue;
      }
      const invoiceRate = inBooks(fyo.pesa(String(l.rate ?? 0)), exchangeRate);
      if (invoiceRate.eq(receiptRate)) {
        continue;
      }
      const quantity = Number(l.quantity ?? 0);
      out.push({
        item: String(l.item),
        receiptRate,
        invoiceRate,
        invoice,
        quantity,
        difference: invoiceRate.sub(receiptRate).mul(quantity),
      });
    }
  }
  return out;
}
