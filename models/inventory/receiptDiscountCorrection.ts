/**
 * Issue 221, condition 5 (lead, 12-18: a journal entry with a link to the
 * invoice): the correction of a Vietnamese purchase invoice made from a
 * receipt and posted before issue 221. Such an invoice left its discount
 * before tax on goods received not yet invoiced (3389), and its goods (or
 * the cost of goods sold) that much too high. Nothing posted moves: an entry
 * drafted by draft_receipt_discount_correction does what the invoice now
 * does, Dr 3389 d / Cr 1561 h / Cr 632 g, with a value-only stock entry of
 * −h on the receipt's lot, split at the end of the entry's day
 * (receiptDiscountParts with `asOf`; tz1's answer, team/task/vn12/
 * ANSWER-221-old-invoices-from-tz1.md). The same function works the split
 * out at drafting and again at posting; one that no longer matches is
 * refused, and the draft is discarded and drafted again.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  ReceiptDiscountPart,
  receiptDiscountParts,
  receiptLineDiscounts,
  receiptOf,
  receivedNotBilledAccount,
  removeDiscountStock,
  writeDiscountStock,
} from './receiptDiscount';
import type { IssuedAmount } from './receiptUnits';
import { storedSwaps } from './noteSwaps';
import { valuedEntries } from './valuation';

/** The tool whose drafts correct an invoice posted before issue 221. */
export const RECEIPT_DISCOUNT_CORRECTION_TOOL =
  'draft_receipt_discount_correction';

/** What such a sale kept can stay when the bill is entered again (issue 330). */
const SOLD_SINCE =
  'Have any goods on this invoice been sold or used since it was posted? If so, ask your accountant before cancelling it.';

/** JournalEntry's link to the invoice it corrects. */
export const CORRECTION_LINK = 'discountCorrectionOf';

export type CorrectionRefusal =
  | 'NOT_FOUND'
  | 'NOT_POSTED'
  | 'CANCELLED'
  | 'RETURN'
  | 'NO_RECEIPT'
  | 'NO_DISCOUNT'
  | 'ALREADY_SPLIT'
  | 'ALREADY_CORRECTED'
  | 'NOTHING_LEFT'
  | 'BEFORE_INVOICE'
  | 'BEFORE_STOCK_MOVES'
  | 'RECEIPT_DISCOUNT_STALE'
  /** Cancelling the invoice: a receipt return that took its discount stands. */
  | 'RETURN_STANDS';

export class ReceiptDiscountCorrectionError extends ValidationError {
  code: CorrectionRefusal;
  constructor(
    code: CorrectionRefusal,
    message: string,
    more: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'ReceiptDiscountCorrectionError';
    this.code = code;
    this.more = { code, ...more };
  }
}

const day = (v: unknown) => calendarDateString(v) ?? String(v).slice(0, 10);

export interface LiveCorrection {
  name: string;
  submitted: boolean;
}

/** Entries correcting `invoice`, drafted or posted, not cancelled. */
export async function liveCorrections(
  fyo: Fyo,
  invoice: string,
  except?: string
): Promise<LiveCorrection[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { [CORRECTION_LINK]: invoice },
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows
    .filter((r) => !r.cancelled && String(r.name) !== except)
    .map((r) => ({ name: String(r.name), submitted: !!r.submitted }));
}

export interface CorrectionPlan {
  invoice: string;
  receipt: string;
  /** The entry's day: the split is at its end. */
  date: string;
  parts: ReceiptDiscountPart[];
  discount: Money;
  /** Off the stock: the receipt's goods, and goods made of them. */
  inStock: Money;
  /** Off the cost of goods sold. */
  sold: Money;
  /** Issue 302: off the accounts units were issued to. */
  issued: IssuedAmount[];
  /** What its receipt still has on 3389 now. */
  open: Money;
  /** The entry's rows: Dr 3389 d, Cr 1561 h, Cr 632 g and the accounts units
   * were issued to (0s left out). */
  lines: {
    account: string;
    debit?: Money;
    credit?: Money;
    costCenter?: string | null;
    project?: string | null;
  }[];
}

function refuse(
  code: CorrectionRefusal,
  message: string,
  more: Record<string, unknown> = {}
): never {
  throw new ReceiptDiscountCorrectionError(code, message, more);
}

/**
 * What the receipt has on 3389: what it and its returns put there, less
 * what its invoices, their debit notes and their corrections cleared.
 */
async function openOn3389(
  fyo: Fyo,
  account: string,
  receipt: string,
  /** The correction being posted: not counted. */
  self?: string
): Promise<Money> {
  const names = async (schemaName: string, filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['name'],
        filters: { ...filters, submitted: true, cancelled: false },
      })) as Record<string, unknown>[]
    ).map((r) => String(r.name));
  const returns = await names(ModelNameEnum.PurchaseReceipt, {
    returnAgainst: receipt,
  });
  const invoices = await names(ModelNameEnum.PurchaseInvoice, {
    backReference: receipt,
  });
  const notes = invoices.length
    ? await names(ModelNameEnum.PurchaseInvoice, {
        returnAgainst: ['in', invoices],
      })
    : [];
  const corrections = invoices.length
    ? (
        await names(ModelNameEnum.JournalEntry, {
          [CORRECTION_LINK]: ['in', invoices],
        })
      ).filter((n) => n !== self)
    : [];
  const mine = new Set([
    ...[receipt, ...returns].map(
      (n) => `${ModelNameEnum.PurchaseReceipt}:${n}`
    ),
    ...[...invoices, ...notes].map(
      (n) => `${ModelNameEnum.PurchaseInvoice}:${n}`
    ),
    ...corrections.map((n) => `${ModelNameEnum.JournalEntry}:${n}`),
  ]);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceType', 'referenceName', 'debit', 'credit'],
    filters: { account, reverted: false },
  })) as Record<string, unknown>[];
  return rows
    .filter((r) =>
      mine.has(`${String(r.referenceType)}:${String(r.referenceName)}`)
    )
    .reduce(
      (a, r) => a.add(String(r.credit ?? 0)).sub(String(r.debit ?? 0)),
      fyo.pesa(0)
    );
}

/**
 * What the invoice's posted debit notes took back, per item: their units
 * and their discount before tax (they posted at the net price too).
 */
export async function debitNotesLess(
  fyo: Fyo,
  invoiceName: string
): Promise<{ item: string; quantity: number; discount: Money }[]> {
  const names = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name'],
      filters: {
        returnAgainst: invoiceName,
        submitted: true,
        cancelled: false,
      },
    })) as Record<string, unknown>[]
  ).map((r) => String(r.name));
  const out: { item: string; quantity: number; discount: Money }[] = [];
  for (const name of names) {
    const note = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      name
    )) as Invoice;
    for (const l of await receiptLineDiscounts(note)) {
      const at = out.find((x) => x.item === l.item);
      const quantity = Math.abs(l.quantity);
      const discount = l.discount.abs();
      if (at) {
        at.quantity += quantity;
        at.discount = at.discount.add(discount);
      } else out.push({ item: l.item, quantity, discount });
    }
  }
  return out;
}

/**
 * What a correction of `invoiceName` dated `date` posts, or why there is
 * none. `self`: the entry being posted, not counted as another correction.
 */
export async function correctionPlan(
  fyo: Fyo,
  invoiceName: string,
  date: string,
  self?: string
): Promise<CorrectionPlan> {
  const settings = fyo.singles.InventorySettings;
  const account = receivedNotBilledAccount(fyo);
  const stockInHand = settings?.stockInHand;
  const cogs = settings?.costOfGoodsSold;
  if (!(await fyo.db.exists(ModelNameEnum.PurchaseInvoice, invoiceName)))
    refuse('NOT_FOUND', `No purchase invoice ${invoiceName}.`);
  const invoice = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    invoiceName
  )) as Invoice;
  if (invoice.cancelled)
    refuse(
      'CANCELLED',
      `${invoiceName} is cancelled: it posts nothing to correct.`
    );
  if (!invoice.submitted)
    refuse(
      'NOT_POSTED',
      `${invoiceName} is a draft: posting it now takes its discount off stock and the cost of goods sold itself.`
    );
  if (invoice.isReturn)
    refuse(
      'RETURN',
      `${invoiceName} is a debit note, not the invoice of a receipt.`
    );
  const receipt = await receiptOf(invoice);
  if (!receipt)
    refuse(
      'NO_RECEIPT',
      `${invoiceName} wasn't made from a posted purchase receipt, so it posted its discount with the goods' cost already.`
    );
  if (!account || !stockInHand || !cogs)
    refuse(
      'NO_DISCOUNT',
      'Inventory Settings has no account for goods received not yet invoiced, stock or the cost of goods sold.'
    );
  const lines = await receiptLineDiscounts(invoice);
  if (!lines.length)
    refuse(
      'NO_DISCOUNT',
      `${invoiceName} has no discount before tax on goods received with ${receipt}.`
    );
  if ((await receiptDiscountParts(invoice)).length)
    refuse(
      'ALREADY_SPLIT',
      `${invoiceName} took its discount off stock and the cost of goods sold when it posted: nothing to correct.`
    );
  const others = await liveCorrections(fyo, invoiceName, self);
  if (others.length)
    refuse(
      'ALREADY_CORRECTED',
      `${invoiceName} is corrected by ${others
        .map((o) => `${o.name} (${o.submitted ? 'posted' : 'a draft'})`)
        .join(', ')}. One correction per invoice: ${
        others.some((o) => !o.submitted)
          ? 'post or discard that draft'
          : 'cancel that one first to draft it again'
      }.`,
      { corrections: others.map((o) => o.name) }
    );
  const invoiceDate = day(invoice.date);
  if (date < invoiceDate)
    refuse(
      'BEFORE_INVOICE',
      `The correction is dated ${date}, before ${invoiceName} (${invoiceDate}). Date it on or after the invoice.`
    );
  // Not dated back before goods that moved since: a posted outflow's cost
  // doesn't change, so the split at the entry's day would lower units it
  // already took (tz1, 12-18). Read in the stock order (valuation).
  const goods = [...new Set(lines.map((l) => l.item))];
  const moved = (await valuedEntries(fyo, '9999-12-31', goods))
    .map((r) => r.date)
    .reduce((a, d) => (d > a ? d : a), '');
  if (moved > date)
    refuse(
      'BEFORE_STOCK_MOVES',
      `The correction is dated ${date}, but ${goods.join(
        ', '
      )} moved in stock on ${moved}. Date it on or after ${moved}.`,
      { movedOn: moved }
    );
  const less = await debitNotesLess(fyo, invoiceName);
  const parts = await receiptDiscountParts(invoice, { asOf: date, less });
  if (!parts.length)
    refuse(
      'NOTHING_LEFT',
      `${invoiceName}'s debit notes took back all its goods and their discount. Nothing to correct.`
    );
  const zero = fyo.pesa(0);
  const sum = (f: (p: ReceiptDiscountPart) => Money) =>
    parts.reduce((a, p) => a.add(f(p)), zero);
  const discount = sum((p) => p.discount);
  const { issued, made } = wentTo(parts);
  const inStock = sum((p) => p.inStock).add(made);
  const sold = issued.reduce(
    (a, x) => a.sub(x.amount),
    sum((p) => p.sold).sub(made)
  );
  // At posting its own rows aren't counted (they aren't there yet).
  const before = await openOn3389(fyo, account, receipt, self);
  if (!before.gte(discount))
    refuse(
      'NOTHING_LEFT',
      `${receipt} has ${before.round(
        2
      )} left on ${account} from ${invoiceName}, less than its discount ${discount.round(
        2
      )}: it was cleared another way. Nothing to correct.`,
      { open: before.round(2), discount: discount.round(2) }
    );
  return {
    invoice: invoiceName,
    receipt,
    date,
    parts,
    discount,
    inStock,
    sold,
    issued,
    open: before,
    lines: [
      { account, debit: discount },
      ...(inStock.isZero() ? [] : [{ account: stockInHand, credit: inStock }]),
      ...issued.map(({ account, costCenter, project, amount }) => ({
        account,
        credit: amount,
        costCenter,
        project,
      })),
      ...(sold.isZero() ? [] : [{ account: cogs, credit: sold }]),
    ],
  };
}

/** Of the parts' `sold`: each account's part, and that on goods made. */
export function wentTo(
  parts: Pick<ReceiptDiscountPart, 'sold' | 'issued' | 'made'>[]
): { issued: IssuedAmount[]; made: Money } {
  const issued: IssuedAmount[] = [];
  for (const x of parts.flatMap((p) => p.issued ?? [])) {
    const same = issued.find(
      (y) =>
        y.account === x.account &&
        y.costCenter === x.costCenter &&
        y.project === x.project
    );
    if (same) same.amount = same.amount.add(x.amount);
    else issued.push({ ...x });
  }
  const zero = parts[0].sold.sub(parts[0].sold);
  const made = parts
    .flatMap((p) => p.made ?? [])
    .reduce((a, x) => a.add(x.amount), zero);
  return { issued, made };
}

/** Debit less credit per account of a plan's or an entry's rows. */
function netByAccount(
  fyo: Fyo,
  rows: { account?: unknown; debit?: unknown; credit?: unknown }[]
): Map<string, Money> {
  const out = new Map<string, Money>();
  for (const r of rows) {
    const a = String(r.account ?? '');
    out.set(
      a,
      (out.get(a) ?? fyo.pesa(0))
        .add(fyo.pesa(String(r.debit ?? 0)))
        .sub(fyo.pesa(String(r.credit ?? 0)))
    );
  }
  for (const [a, m] of out) if (m.isZero()) out.delete(a);
  return out;
}

const plans = new WeakMap<Doc, CorrectionPlan>();

/**
 * JournalEntry.validate, while a draft: one correction per invoice.
 */
export async function assertOneCorrection(doc: Doc): Promise<void> {
  const invoice = doc.get(CORRECTION_LINK) as string | undefined;
  if (!invoice) return;
  const others = await liveCorrections(doc.fyo, invoice, String(doc.name));
  if (others.length)
    refuse(
      'ALREADY_CORRECTED',
      `${invoice} is corrected by ${others
        .map((o) => `${o.name} (${o.submitted ? 'posted' : 'a draft'})`)
        .join(', ')}. One correction per invoice.`,
      { corrections: others.map((o) => o.name) }
    );
}

/**
 * JournalEntry.beforeSubmit (before the posting gate): the split is worked
 * out again at the entry's day; rows that no longer match are refused, and
 * the entry stays a draft. Also asked by issue 215's page read and decision
 * gate (agent-tools outflowRefusal), so a stale draft can't be approved.
 * Returns the plan it matched (null for an entry that corrects nothing).
 */
export async function assertCorrectionCurrent(
  doc: Doc
): Promise<CorrectionPlan | null> {
  const invoice = doc.get(CORRECTION_LINK) as string | undefined;
  if (!invoice) return null;
  const plan = await correctionPlan(
    doc.fyo,
    invoice,
    day(doc.get('date')),
    String(doc.name)
  );
  const want = netByAccount(
    doc.fyo,
    plan.lines.map((l) => ({ ...l, debit: l.debit, credit: l.credit }))
  );
  const have = netByAccount(
    doc.fyo,
    ((doc.get('accounts') as Doc[] | undefined) ?? []).map((r) => ({
      account: r.account,
      debit: r.debit,
      credit: r.credit,
    }))
  );
  const same =
    want.size === have.size &&
    [...want].every(([a, m]) => have.get(a)?.eq(m) ?? false);
  if (!same)
    refuse(
      'RECEIPT_DISCOUNT_STALE',
      `${String(doc.name)} no longer matches ${invoice}'s discount split at ${
        plan.date
      }: goods of ${
        plan.receipt
      } moved since it was drafted. Nothing was posted. Discard it and draft it again.`,
      {
        name: String(doc.name),
        expected: plan.lines.map((l) => ({
          account: l.account,
          debit: l.debit?.round(2) ?? '0.00',
          credit: l.credit?.round(2) ?? '0.00',
        })),
      }
    );
  plans.set(doc, plan);
  return plan;
}

/** JournalEntry.afterSubmit: the value-only stock entries of its split. */
export async function writeCorrectionStock(doc: Doc): Promise<void> {
  if (!doc.get(CORRECTION_LINK)) return;
  const plan = plans.get(doc);
  plans.delete(doc);
  if (plan) await writeDiscountStock(doc, plan.parts);
}

/** JournalEntry.afterCancel: they go with it. */
export async function removeCorrectionStock(doc: Doc): Promise<void> {
  if (!doc.get(CORRECTION_LINK)) return;
  await removeDiscountStock(doc);
}

/**
 * PurchaseInvoice.beforeCancel: not while a correction of it stands; it
 * says which, and what to do.
 */
export async function assertNoCorrectionStands(
  invoice: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const live = (
    await liveCorrections(invoice.fyo, String(invoice.name))
  ).filter((o) => !without?.has(`${ModelNameEnum.JournalEntry}:${o.name}`));
  if (!live.length) return;
  refuse(
    'ALREADY_CORRECTED',
    `${String(invoice.name)} can't be cancelled while ${live
      .map((o) => `${o.name} (${o.submitted ? 'posted' : 'a draft'})`)
      .join(', ')} corrects its discount. ${
      live.some((o) => o.submitted) ? 'Cancel' : 'Discard'
    } that entry first, then cancel the invoice.`,
    { corrections: live.map((o) => o.name) }
  );
}

/**
 * PurchaseInvoice.beforeCancel (verdict v27 S3-1): an invoice that took its
 * discount before tax off the goods (a split on 1561 or 632) can't be
 * cancelled while a return of its receipt dated on or after it stands:
 * that return went back at the price less the discount, and with the
 * invoice gone 3389 and the stock would stay that much off. A return dated
 * before the invoice went back at the full price and does not stop it.
 */
export async function assertNoDiscountedReturnStands(
  invoice: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const fyo = invoice.fyo;
  if (invoice.get('isReturn')) return;
  const settings = fyo.singles.InventorySettings;
  const splitAccounts = [
    settings?.stockInHand as string,
    settings?.costOfGoodsSold as string,
  ].filter(Boolean);
  if (!splitAccounts.length) return;
  const split = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: {
      referenceType: ModelNameEnum.PurchaseInvoice,
      referenceName: String(invoice.name),
      account: ['in', splitAccounts],
      reverted: false,
    },
  })) as unknown[];
  if (!split.length) return;
  await refuseWhileReturnsStand(invoice, invoice, 'invoice', without);
}

/**
 * JournalEntry.beforeCancel (verdict v29): the same for a posted
 * correction of an invoice posted before issue 221. It took the
 * invoice's discount off the goods, so a return of the receipt dated on or
 * after the invoice went back at the price less that discount. (Its
 * invoice can't be cancelled under it, and a return invoice is never
 * corrected, so the invoice stands.)
 */
export async function assertNoReturnStandsOnCorrection(
  entry: Doc,
  /** `sourceOf`: as if these were cancelled already. */
  without?: Set<string>
): Promise<void> {
  const of = entry.get(CORRECTION_LINK) as string | undefined;
  if (!of) return;
  const fyo = entry.fyo;
  if (!(await fyo.db.exists(ModelNameEnum.PurchaseInvoice, of))) return;
  const invoice = await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, of);
  await refuseWhileReturnsStand(invoice, entry, 'entry', without);
}

/**
 * Refuses cancelling `what` (the invoice, or its correction) while a
 * return of the invoice's receipt, dated on or after the invoice, stands.
 * A return dated before the invoice went back at the full price.
 */
async function refuseWhileReturnsStand(
  invoice: Doc,
  what: Doc,
  kind: 'invoice' | 'entry',
  without?: Set<string>
): Promise<void> {
  const fyo = invoice.fyo;
  const receipt = invoice.get('backReference') as string | undefined;
  if (!receipt || !receivedNotBilledAccount(fyo)) return;
  const from = day(invoice.get('date'));
  const returns = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
      fields: ['name', 'date'],
      filters: { returnAgainst: receipt, submitted: true, cancelled: false },
    })) as { name: string; date: Date | string }[]
  ).filter(
    (r) =>
      day(r.date) >= from &&
      !without?.has(`${ModelNameEnum.PurchaseReceipt}:${r.name}`)
  );
  if (!returns.length) return;
  const names = returns.map((r) => r.name);
  // Issue 358: a bill can have moved an amount between lines, and no discount.
  if (
    kind === 'invoice' &&
    (invoice as Invoice).getTotalDiscount().isZero() &&
    (await storedSwaps(invoice)).length
  )
    refuse(
      'RETURN_STANDS',
      `${String(what.name)} can't be cancelled while ${names.join(
        ', '
      )} stands: this invoice said which goods of ${receipt} went back before it, and that return came after. ${SOLD_SINCE} Cancel the return first (and its debit note, if any), then cancel the invoice.`,
      { returns: names }
    );
  const whose =
    kind === 'invoice'
      ? "this invoice's discount"
      : `${String(
          invoice.name
        )}'s discount, which this entry took off the goods`;
  refuse(
    'RETURN_STANDS',
    `${String(what.name)} can't be cancelled while ${names.join(
      ', '
    )} stands: that return of ${receipt} went back at the price less ${whose}. ${
      kind === 'invoice' ? `${SOLD_SINCE} ` : ''
    }Cancel the return first (and its debit note, if any), then cancel the ${
      kind === 'invoice' ? 'invoice' : 'entry'
    }.`,
    { returns: names }
  );
}

export interface DiscountNotCleared {
  invoice: string;
  /** Its discount before tax still on 3389. */
  discount: Money;
  /** A correction drafted, not posted yet. */
  draft: string | null;
  /**
   * The draft can't post as it stands: the goods moved since it was
   * drafted (Product/UX S2-2). The agent discards it and drafts it again.
   */
  stale: boolean;
}

/**
 * For received-not-billed: an invoice posted before issue 221 whose
 * discount before tax is still on 3389 at `asOf` (no correction posted by
 * then), or null.
 */
export async function discountNotCleared(
  fyo: Fyo,
  invoiceName: string,
  asOf: string
): Promise<DiscountNotCleared | null> {
  if (!receivedNotBilledAccount(fyo)) return null;
  const invoice = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    invoiceName
  )) as Invoice;
  if (!invoice.submitted || invoice.cancelled || invoice.isReturn) return null;
  // Only one made from a goods receipt can have left it: the goods of another
  // came in without it. Its correction is refused as well (NO_RECEIPT).
  if (!(await receiptOf(invoice))) return null;
  const lines = await receiptLineDiscounts(invoice);
  if (!lines.length) return null;
  if ((await receiptDiscountParts(invoice)).length) return null;
  const less = await debitNotesLess(fyo, invoiceName);
  const discount = lines
    .reduce((a, l) => a.add(l.discount), fyo.pesa(0))
    .sub(less.reduce((a, l) => a.add(l.discount), fyo.pesa(0)));
  if (!discount.isPositive()) return null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date', 'submitted', 'cancelled'],
    filters: { [CORRECTION_LINK]: invoiceName },
  })) as Record<string, unknown>[];
  const live = rows.filter((r) => !r.cancelled);
  if (live.some((r) => r.submitted && day(r.date) <= asOf)) return null;
  const draft = live.find((r) => !r.submitted);
  let stale = false;
  if (draft) {
    try {
      await assertCorrectionCurrent(
        await fyo.doc.getDoc(ModelNameEnum.JournalEntry, String(draft.name))
      );
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      stale = true;
    }
  }
  return {
    invoice: invoiceName,
    discount,
    draft: draft ? String(draft.name) : null,
    stale,
  };
}
