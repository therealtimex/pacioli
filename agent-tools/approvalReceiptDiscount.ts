/**
 * Issue 221 (the lead's condition 3): `receiptDiscount` on an approval's
 * answer, beside the signed posting: why a Vietnamese purchase invoice made
 * from a receipt posts to stock and to the cost of goods sold. The posting
 * the approval signs holds those rows; this says how they were split. Read
 * live, for display only: not in contentHash, the snapshot, the posting or
 * the signature. A draft's split is what posting it now gives; a posted
 * invoice's is what it posted.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  AverageRest,
  postedCredits,
  storedAverageRests,
} from 'models/inventory/averageRest';
import { billedAgainBy } from 'models/inventory/billedAgain';
import { quantityText } from 'models/inventory/quantities';
import {
  ReceiptDiscountPart,
  receiptDiscountParts,
  receiptLineAmounts,
  receivedNotBilledAccount,
} from 'models/inventory/receiptDiscount';
import type { IssuedAmount, MadeAmount } from 'models/inventory/receiptUnits';
import {
  CORRECTION_LINK,
  assertCorrectionCurrent,
  debitNotesLess,
} from 'models/inventory/receiptDiscountCorrection';
import { noteSwaps, storedSwaps } from 'models/inventory/noteSwaps';
import { noteBackParts } from 'models/inventory/receiptBilling';
import { datedBeforeReturn } from 'models/inventory/datedBeforeReturn';
import { returnOffPrice } from 'models/inventory/returnOffPrice';
import type { StockMovement } from 'models/inventory/StockMovement';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import {
  decimalsOf,
  documentLineValues,
  keyOf,
} from 'models/inventory/valuation';
import type { LineValues } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { moneyToString } from './money';
import { postedSplits } from './postedSplit';
import type {
  AverageRestView,
  BeforeReturnView,
  ReceiptDiscount,
  ReturnPriceView,
} from './viewTypes';

interface Shown {
  receiptDiscount?: ReceiptDiscount;
  averageRest?: AverageRestView[];
  returnPrice?: ReturnPriceView[];
  beforeReturn?: BeforeReturnView[];
}

/** `{ receiptDiscount }` for a purchase invoice with one; else nothing. */
export async function withReceiptDiscount(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
): Promise<Shown> {
  const out = await discountOf(fyo, approval);
  // Issue 302: a schedule or an asset made of what is on such an account.
  for (const r of out.receiptDiscount?.rows ?? [])
    for (const x of r.issued ?? []) {
      const root = await fyo.getValue(
        ModelNameEnum.Account,
        x.account,
        'rootType'
      );
      if (root !== 'Expense') x.notExpense = true;
    }
  return out;
}

async function discountOf(
  fyo: Fyo,
  approval: { schemaName: string; name: string }
): Promise<Shown> {
  const { schemaName, name } = approval;
  if (schemaName === ModelNameEnum.JournalEntry)
    return withCorrection(fyo, name);
  if (
    schemaName === ModelNameEnum.Shipment ||
    schemaName === ModelNameEnum.StockMovement
  )
    return withBeforeReturn(fyo, schemaName, name);
  if (schemaName === ModelNameEnum.PurchaseReceipt)
    return {
      ...(await withReceiptReturn(fyo, name)),
      ...(await withReturnPrice(fyo, name)),
    };
  if (
    schemaName !== ModelNameEnum.PurchaseInvoice ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  const doc = (await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as Invoice;
  if (doc.isReturn) return withNote(doc);
  const parts = await receiptDiscountParts(doc);
  const otherLine = await billOtherLine(doc);
  if (!parts.length)
    return otherLine
      ? {
          receiptDiscount: {
            receipt: String(doc.backReference),
            posted: Boolean(doc.submitted),
            otherLine,
            rows: [],
          },
        }
      : {};
  // Issue 343: a bill for units of a debit note has none that went back.
  const again = Boolean(await billedAgainBy(doc));
  const { receiptDiscount } = view(
    parts,
    Boolean(doc.submitted),
    undefined,
    again
  );
  return {
    receiptDiscount: {
      ...receiptDiscount,
      ...(otherLine ? { otherLine } : {}),
    },
  };
}

/**
 * Issue 358: what goods kept, sold or used change by, when the bill leaves out
 * goods of another line than those that went back before it came.
 */
async function billOtherLine(bill: Invoice): Promise<string | undefined> {
  if (!bill.backReference) return undefined;
  try {
    const amount = (await noteSwaps(bill)).reduce(
      (a, s) => a.add(s.amount),
      bill.fyo.pesa(0)
    );
    return amount.isZero() ? undefined : moneyToString(amount);
  } catch {
    // Can't post as it stands: the can't-post stop says why.
    return undefined;
  }
}

/**
 * Issue 221, condition 5: a journal entry correcting an invoice posted
 * before issue 221. A draft's split is what posting it now gives (none if
 * posting it now would be refused: the gate says why); a posted one's is
 * what it posted.
 */
async function withCorrection(
  fyo: Fyo,
  name: string
): Promise<{ receiptDiscount?: ReceiptDiscount }> {
  if (!(await fyo.db.exists(ModelNameEnum.JournalEntry, name))) return {};
  const entry = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name, {
    skipDocumentCache: true,
  });
  const invoice = entry.get(CORRECTION_LINK) as string | undefined;
  if (!invoice) return {};
  const posted = Boolean(entry.submitted || entry.cancelled);
  let parts: ReceiptDiscountPart[];
  if (posted) {
    const doc = (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      invoice
    )) as Invoice;
    parts = await receiptDiscountParts(doc, {
      storedIn: { schemaName: ModelNameEnum.JournalEntry, name },
      less: await debitNotesLess(fyo, invoice),
    });
  } else {
    // Product/UX S2-2: never a split other than the rows it would post; a
    // draft that no longer matches has none (the can't-post stop says why).
    try {
      const plan = await assertCorrectionCurrent(entry);
      if (!plan) return {};
      parts = plan.parts;
    } catch {
      return {};
    }
  }
  if (!parts.length) return {};
  return view(parts, Boolean(entry.submitted), invoice);
}

export const issuedView = (issued: IssuedAmount[]) =>
  issued.map((x) => ({
    account: x.account,
    amount: moneyToString(x.amount),
    ...(x.costCenter ? { costCenter: x.costCenter } : {}),
    ...(x.project ? { project: x.project } : {}),
  }));

/** Issues 287, 302: where what is for units that left the stock went. */
export const wentToView = (p: {
  issued?: IssuedAmount[];
  made?: MadeAmount[];
}) => ({
  ...(p.issued?.length ? { issued: issuedView(p.issued) } : {}),
  ...(p.made?.length
    ? {
        made: p.made.map((x) => ({
          item: x.item,
          location: x.location,
          left: x.left,
          amount: moneyToString(x.amount),
        })),
      }
    : {}),
});

function view(
  parts: ReceiptDiscountPart[],
  posted: boolean,
  corrects?: string,
  again = false
): { receiptDiscount: ReceiptDiscount } {
  return {
    receiptDiscount: {
      receipt: parts[0].receipt,
      posted,
      ...(corrects ? { corrects } : {}),
      ...(parts.some((p) => p.raised) ? { vat: true as const } : {}),
      rows: parts.map((p) => ({
        item: p.item,
        location: p.location,
        units: p.units,
        left: p.left,
        discount: moneyToString(p.discount),
        inStock: moneyToString(p.inStock),
        sold: moneyToString(p.sold),
        ...(p.back && !p.back.isZero()
          ? { [again ? 'cleared' : 'back']: moneyToString(p.back) }
          : {}),
        ...wentToView(p),
      })),
    },
  };
}

/**
 * Issue 221 S3 (the lead's condition 4): a debit note's split: its units
 * taken back at the receipt's rate, and where their discount goes back.
 * Nothing when all go back at net (it posts as before).
 */
async function withNote(
  note: Invoice
): Promise<{ receiptDiscount?: ReceiptDiscount }> {
  let parts: Awaited<ReturnType<typeof noteBackParts>>;
  let vat = false;
  let otherLine = note.fyo.pesa(0);
  let rounding = note.fyo.pesa(0);
  try {
    parts = await noteBackParts(note);
    for (const s of await noteSwaps(note))
      if (s.cents) rounding = rounding.add(s.amount);
      else otherLine = otherLine.add(s.amount);
    vat = (await receiptLineAmounts(note)).some((l) => l.raised);
  } catch {
    // Can't post as it stands: the can't-post stop says why.
    return {};
  }
  if (!parts.length && otherLine.isZero() && rounding.isZero()) return {};
  const receipt =
    parts[0]?.receipt ??
    (await note.fyo.getValue(
      ModelNameEnum.PurchaseInvoice,
      note.returnAgainst!,
      'backReference'
    ));
  return {
    receiptDiscount: {
      receipt: String(receipt ?? ''),
      posted: Boolean(note.submitted),
      kind: 'note',
      ...(vat ? { vat: true as const } : {}),
      ...(otherLine.isZero() ? {} : { otherLine: moneyToString(otherLine) }),
      ...(rounding.isZero()
        ? {}
        : {
            rounding: {
              amount: moneyToString(rounding),
              currency: String(note.currency),
            },
          }),
      rows: parts.map((p) => ({
        item: p.item,
        location: p.location,
        units: p.units,
        left: p.stockUnits,
        discount: moneyToString(p.toStock.add(p.toSales)),
        inStock: moneyToString(p.toStock),
        sold: moneyToString(p.toSales),
        atNet: p.atNet,
        rated: p.rated,
        ...(p.noted ? { noted: p.noted } : {}),
        ...wentToView(p),
      })),
    },
  };
}

/**
 * Issue 221 S3 (the lead's add): a receipt return's units, as not yet
 * invoiced at the receipt's rate and as invoiced at the rate less their
 * discount, when its receipt's invoices took a discount off the goods.
 */
async function withReceiptReturn(fyo: Fyo, name: string): Promise<Shown> {
  if (!(await fyo.db.exists(ModelNameEnum.PurchaseReceipt, name))) return {};
  const doc = (await fyo.doc.getDoc(ModelNameEnum.PurchaseReceipt, name, {
    skipDocumentCache: true,
  })) as StockTransfer;
  if (!doc.isReturn || !doc.returnAgainst) return {};
  // A return that can't post as it stands (its goods went since: issue
  // 215's can't-post stop says so) has no split to show.
  let values: Awaited<ReturnType<typeof documentLineValues>>;
  try {
    values = await documentLineValues(doc, doc._getTransferDetails());
  } catch {
    return {};
  }
  const lines = doc._getTransferDetails();
  const rows: ReceiptDiscount['rows'] = [];
  let vat = false;
  // Issue 346: what they carried of a bill, for goods sold or used.
  const account = receivedNotBilledAccount(fyo);
  const parts = account ? await doc.carriedOn(account) : [];
  // Issue 404: what the average cost gave the goods that are gone.
  const rests = doc.submitted
    ? await storedAverageRests(doc)
    : values.flatMap((v) => v.rest ?? []);
  const isCarried = [...parts, ...rests].some((x) => !x.amount.isZero());
  // Issue 337: what changes for others, since a debit note named those.
  const swaps = doc.submitted
    ? await storedSwaps(doc)
    : values.flatMap((v) => v.swaps ?? []);
  const { splits, out, own } = await postedSplits(
    doc,
    values,
    isCarried,
    swaps
  );
  let went = fyo.pesa(0);
  for (const [i, s] of splits.entries()) {
    if (!s) continue;
    // Issue 287: dearer than received only by the VAT its invoice added.
    // A posted one also by what it posted: papers since can have taken it off.
    const { net, rate } = values[i].receiptSplit!;
    const each = s.each ?? s.net;
    vat ||=
      net.gt(rate) || (!!doc.submitted && s.billed > 0 && each.gt(s.rate));
    went = went.add(s.rate.mul(quantityText(s.unbilled)));
    went = went.add(each.mul(quantityText(s.billed)));
    rows.push({
      item: String(lines[i].item),
      location: String(lines[i].fromLocation ?? lines[i].toLocation ?? ''),
      units: s.unbilled + s.billed,
      left: 0,
      discount: '0',
      inStock: '0',
      sold: '0',
      unbilled: s.unbilled,
      billed: s.billed,
      rate: moneyToString(s.rate),
      net: moneyToString(each),
      ...(s.leftAt ? { leftAt: s.leftAt } : {}),
    });
  }
  const zero = fyo.pesa(0);
  const moved = swaps.reduce((a, s) => a.add(s.amount), zero);
  // Only a rounding, of goods at their own price: nothing to say.
  const isRounding = own && !moved.abs().gt(own.units / 10 ** decimalsOf(fyo));
  const otherLine = isRounding ? zero : moved;
  // Issue 379: more or less than their price, by rounding: the approver sees it.
  const rounded = doc.submitted ? [] : roundedView(lines, values, account);
  const average =
    rests.length || rounded.length
      ? {
          averageRest: [
            ...restsView(rests, await creditsOf(doc, lines, values)),
            ...rounded,
          ],
        }
      : {};
  if (!rows.length && otherLine.isZero()) return average;
  const carried = parts.reduce(
    (a, x) => a.add(x.amount),
    [...swaps.flatMap((s) => s.gone), ...rests].reduce(
      (a, g) => a.sub(g.amount),
      zero
    )
  );
  return {
    receiptDiscount: {
      receipt: String(doc.returnAgainst),
      posted: Boolean(doc.submitted),
      kind: 'return',
      ...(vat ? { vat: true as const } : {}),
      ...(carried.isZero() ? {} : { carried: moneyToString(carried.abs()) }),
      ...(carried.isNegative() ? { carriedOff: true as const } : {}),
      ...(otherLine.isZero() ? {} : { otherLine: moneyToString(otherLine) }),
      ...(own && !otherLine.isZero()
        ? {
            // Prices for each, times the units: 329,999.99999999998 is 330,000.
            ownCost: moneyToString(
              fyo.pesa(
                (own.isBare ? out : went).sub(otherLine).round(decimalsOf(fyo))
              )
            ),
            ...(own.isBare ? { ownOut: moneyToString(out) } : {}),
            ...(own.isBare && own.isAverage
              ? { atAverage: true as const }
              : {}),
          }
        : {}),
      rows,
    },
    ...average,
  };
}

/**
 * Issue 489: a goods return that posts another amount to goods received, not
 * yet invoiced, than its units at the prices it states. A draft's only.
 */
async function withReturnPrice(fyo: Fyo, name: string): Promise<Shown> {
  if (!(await fyo.db.exists(ModelNameEnum.PurchaseReceipt, name))) return {};
  const doc = (await fyo.doc.getDoc(ModelNameEnum.PurchaseReceipt, name, {
    skipDocumentCache: true,
  })) as StockTransfer;
  try {
    const off = await returnOffPrice(doc);
    if (!off.length) return {};
    return {
      returnPrice: off.map(({ item, account, posts, atPrice }) => ({
        item,
        account,
        posts: moneyToString(posts),
        atPrice: moneyToString(atPrice),
      })),
    };
  } catch {
    // Can't post as it stands: the can't-post stop says why.
    return {};
  }
}

/** Issue 478: a draft dated before goods went back, entered after that. */
async function withBeforeReturn(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<Shown> {
  if (!(await fyo.db.exists(schemaName, name))) return {};
  const doc = (await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as StockTransfer | StockMovement;
  try {
    const beforeReturn = await datedBeforeReturn(doc);
    return beforeReturn.length ? { beforeReturn } : {};
  } catch {
    // Can't post as it stands: the can't-post stop says why.
    return {};
  }
}

/** Issue 379: the last units of a place that take what is left of its value. */
const roundedView = (
  lines: ReturnType<StockTransfer['_getTransferDetails']>,
  values: LineValues[],
  account: string | null
): AverageRestView[] =>
  values.flatMap(({ out, rounding }, i) =>
    out && rounding && account
      ? [
          {
            item: String(lines[i].item),
            location: String(lines[i].toLocation ?? ''),
            credit: moneyToString(out.add(rounding)),
            books: moneyToString(out),
            diff: moneyToString(rounding.neg()),
            account,
            left: 0,
            isRounding: true as const,
          },
        ]
      : []
  );

/** By item, place and batch: what the supplier credits for the units. */
async function creditsOf(
  doc: StockTransfer,
  lines: ReturnType<StockTransfer['_getTransferDetails']>,
  values: LineValues[]
): Promise<Map<string, Money>> {
  if (doc.submitted) return await postedCredits(doc);
  const out = new Map<string, Money>();
  for (const [i, l] of lines.entries()) {
    const k = keyOf(l.item, String(l.toLocation), l.batch);
    const value = values[i].out ?? doc.fyo.pesa(0);
    out.set(k, value.add(out.get(k) ?? doc.fyo.pesa(0)));
  }
  return out;
}

const restsView = (
  rests: AverageRest[],
  credits: Map<string, Money>
): AverageRestView[] =>
  rests.map((r) => {
    const none = r.amount.sub(r.amount);
    const credit = credits.get(keyOf(r.item, r.location, r.batch)) ?? none;
    return {
      item: r.item,
      location: r.location,
      credit: moneyToString(credit),
      books: moneyToString(credit.add(r.amount)),
      diff: moneyToString(r.amount),
      account: r.account,
      left: r.left,
      ...(r.left
        ? { each: moneyToString(r.worth.div(quantityText(r.left))) }
        : {}),
      ...(r.ask ? { ask: true as const } : {}),
    };
  });
