/**
 * Pacioli (issue 287, task wo1): what is said of a purchase invoice draft
 * whose VAT is part of the cost, in a company that can't deduct it
 * (models/baseModels/Invoice/vatInCost.ts posts it).
 *
 * - `amount`: the VAT that is in the cost.
 * - `left`: goods whose VAT, or a price difference, would stay on goods
 *   received not yet invoiced (3389), each with the way that clears it. Every
 *   way is run to the end in testVatInCostNote287.spec.ts. The bill adds its
 *   VAT only to goods of the receipt it was made from, at its price:
 *   - `price`: that receipt has another price than this bill, with or
 *     without its VAT: the difference stays;
 *   - `notTied`: the goods came in with receipts this bill wasn't made from
 *     (an order's bill, a typed one), at another price than the one with VAT;
 *   - `notReceived`: no receipt is known: it has to come in at the price with
 *     VAT, as one made from this bill does.
 * - `earlierYear`: VAT on goods that left in an earlier financial year. It
 *   would be this year's cost, so the owner asks the accountant.
 *
 * Display only: neither hashed nor signed, and nothing is refused.
 */
import type { Doc } from 'fyo/model/doc';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { vatDayOf, vatInCostOf } from 'models/baseModels/Invoice/vatInCost';
import { fiscalYearOf, previousFiscalYear } from 'models/fiscalYear';
import {
  receiptDiscountParts,
  receiptLineAmounts,
} from 'models/inventory/receiptDiscount';
import { receiptRatesOf } from 'models/inventory/valuation';
import { ModelNameEnum } from 'models/types';
import { dateToISO, moneyToString } from './money';
import { NoDeduction, noDeductionOn, whyNoDeduction } from './vatNotDeducted';

export interface VatLeft {
  item: string;
  kind: 'price' | 'notTied' | 'notReceived';
  receipts: string[];
  /** Several receipts fit, and not all of them brought the goods. */
  check: boolean;
  /**
   * What stays on 3389, in the company's currency: more than nothing when
   * the bill is dearer. Null when more than one receipt is behind it.
   */
  amount: string | null;
}

export interface VatInCostNote extends NoDeduction {
  /** The day whose rule applies: the bill's own invoice date, else its date. */
  date: string;
  /** The bill's VAT, in the company's currency. */
  amount: string;
  left: VatLeft[];
  earlierYear: string | null;
  /** The agent's words. */
  message: string;
}

interface GoodsLine {
  item: string;
  batch: string;
  orderItem: string;
  quantity: number;
  /** Company currency: before tax, and with its VAT. */
  net: Money;
  gross: Money;
}

const LIVE = { submitted: true, cancelled: false };

/**
 * Posted receipts of the units this bill bills, by its own link or its
 * order's. An order's bill names no receipt, so its units are taken in the
 * order they came, after those its posted bills cover.
 */
async function linkedReceipts(doc: Invoice, goods: GoodsLine[]) {
  const { fyo } = doc;
  const own = doc.backReference
    ? await liveReceipts(fyo, { name: String(doc.backReference) })
    : [];
  if (own.length) return own.map((r) => r.name);
  const names = new Set<string>();
  const billing = new Map<string, number>();
  for (const g of goods)
    if (g.orderItem)
      billing.set(
        g.orderItem,
        (billing.get(g.orderItem) ?? 0) + Math.abs(g.quantity)
      );
  for (const [orderItem, quantity] of billing) {
    const rowsOf = async (schemaName: string) =>
      (await fyo.db.getAllRaw(schemaName, {
        fields: ['parent', 'quantity'],
        filters: { orderItem },
      })) as { parent: string; quantity: unknown }[];
    const received = await rowsOf('PurchaseReceiptItem');
    const receipts = await liveReceipts(fyo, {
      name: ['in', received.map((r) => r.parent)],
    });
    const billed = await rowsOf('PurchaseInvoiceItem');
    const posted = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
          fields: ['name', 'returnAgainst'],
          filters: { name: ['in', billed.map((r) => r.parent)], ...LIVE },
        } as never)) as { name: string; returnAgainst?: string | null }[]
      )
        .filter((i) => !i.returnAgainst)
        .map((i) => i.name)
    );
    const from = billed
      .filter((r) => posted.has(r.parent))
      .reduce((a, r) => a + Number(r.quantity ?? 0), 0);
    let at = 0;
    for (const { name } of receipts) {
      const units = received
        .filter((r) => r.parent === name)
        .reduce((a, r) => a + Number(r.quantity ?? 0), 0);
      if (at + units > from && at < from + quantity) names.add(name);
      at += units;
    }
  }
  return [...names];
}

/** Live receipts that aren't returns, in the order the goods came. */
async function liveReceipts(fyo: Fyo, filters: Record<string, unknown>) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseReceipt, {
    fields: ['name', 'date', 'created', 'returnAgainst', 'backReference'],
    filters: { ...filters, ...LIVE } as never,
  })) as {
    name: string;
    date: string;
    created: string;
    returnAgainst?: string | null;
    backReference?: string | null;
  }[];
  const when = (r: { date: string; created: string }) =>
    `${dateToISO(r.date) ?? ''} ${String(r.created)}`;
  return rows
    .filter((r) => !r.returnAgainst)
    .sort((a, b) => when(a).localeCompare(when(b)));
}

/** The same amount but for a unit price's own rounding. */
const same = (a: Money, b: Money) => a.sub(b).abs().float < 1;

/**
 * The posted receipts of a line's goods that this bill wasn't made from, at
 * another price than the one with VAT. Tied by an order, whatever their price
 * is; not tied, only when the supplier's receipt of the same goods has no
 * bill and is at the bill's price before VAT. Null: none is known at all.
 */
async function otherReceipts(
  doc: Invoice,
  line: GoodsLine
): Promise<Omit<VatLeft, 'item' | 'kind'> | null> {
  const { fyo } = doc;
  const at = async (name: string) =>
    (await receiptRatesOf(fyo, name)).get(`${line.item}\u0000${line.batch}`);
  const value = (rate: Money) => rate.mul(String(line.quantity));
  const linked = await linkedReceipts(doc, [line]);
  if (linked.length) {
    const apart: string[] = [];
    let amount: Money | null = null;
    for (const name of linked) {
      const rate = (await at(name))?.rate;
      if (rate && same(value(rate), line.gross)) continue;
      apart.push(name);
      if (rate) amount = line.gross.sub(value(rate));
    }
    return {
      receipts: apart.sort(),
      check: false,
      amount: linked.length === 1 && amount ? moneyToString(amount) : null,
    };
  }
  const own = (await liveReceipts(fyo, { party: doc.party ?? '' })).filter(
    (r) => !r.backReference
  );
  const out: string[] = [];
  for (const { name } of own) {
    const billed = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name'],
      filters: { backReference: name, cancelled: false },
    })) as unknown[];
    if (billed.length) continue;
    const rate = await at(name);
    if (
      rate &&
      rate.received === line.quantity &&
      same(value(rate.rate), line.net)
    )
      out.push(name);
  }
  if (!out.length) return null;
  return {
    receipts: out.sort(),
    check: out.length > 1,
    amount: out.length > 1 ? null : moneyToString(line.gross.sub(line.net)),
  };
}

/** What the bill leaves on 3389, per item and batch. */
async function leftOf(doc: Invoice): Promise<VatLeft[]> {
  const out: VatLeft[] = [];
  const seen = new Set<string>();
  const byKey = new Map<string, GoodsLine>();
  for (const l of await receiptLineAmounts(doc)) {
    if (l.vat.isZero() || l.raised) continue;
    const row = doc.items?.[l.index];
    const batch = String(row?.batch ?? '');
    const key = `${l.item}\u0000${batch}`;
    if (l.open) {
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        item: l.item,
        kind: 'price',
        receipts: [l.open.receipt],
        check: false,
        amount: moneyToString(l.open.amount),
      });
      continue;
    }
    if (doc.backReference) {
      // The receipt it was made from had the VAT in its price already; or it
      // doesn't have these goods.
      const made = await receiptRatesOf(doc.fyo, String(doc.backReference));
      if (!made.has(key) && !seen.has(key))
        out.push({
          item: l.item,
          kind: 'notReceived',
          receipts: [],
          check: false,
          amount: null,
        });
      seen.add(key);
      continue;
    }
    const orderItem = String((row as unknown as Doc)?.orderItem ?? '');
    const at = `${key}\u0000${orderItem}`;
    const line = byKey.get(at) ?? {
      item: l.item,
      batch,
      orderItem,
      quantity: 0,
      net: doc.fyo.pesa(0),
      gross: doc.fyo.pesa(0),
    };
    line.quantity += l.quantity;
    line.net = line.net.add(l.beforeDiscount);
    line.gross = line.gross.add(l.beforeDiscount).add(l.vat);
    byKey.set(at, line);
  }
  for (const line of byKey.values()) {
    const found = await otherReceipts(doc, line);
    if (!found)
      out.push({
        item: line.item,
        kind: 'notReceived',
        receipts: [],
        check: false,
        amount: null,
      });
    else if (found.receipts.length)
      out.push({ item: line.item, kind: 'notTied', ...found });
  }
  return out;
}

/** The VAT on goods that left before the bill's financial year. */
async function earlierYearOf(doc: Invoice): Promise<Money | null> {
  const { fyo } = doc;
  const day = dateToISO(doc.date);
  if (!day) return null;
  const now = (await receiptDiscountParts(doc)).filter((p) => p.raised);
  if (!now.length) return null;
  const received = dateToISO(
    await fyo.getValue(ModelNameEnum.PurchaseReceipt, now[0].receipt, 'date')
  );
  const year = await fiscalYearOf(fyo, day);
  if (!received || received >= year.start) return null;
  const { end } = await previousFiscalYear(fyo, year);
  const then = (await receiptDiscountParts(doc, { asOf: end })).filter(
    (p) => p.raised
  );
  const sold = (parts: typeof now) =>
    parts.reduce((a, p) => a.add(p.sold), fyo.pesa(0)).neg();
  // Units back with the supplier by then aren't in what is sold now.
  const [a, b] = [sold(then), sold(now)];
  const amount = a.lt(b) ? a : b;
  return amount.isZero() || amount.isNegative() ? null : amount;
}

const AGAIN =
  'If a request holds the draft (DRAFT_IN_APPROVAL): the approver rejects a waiting one first; for an approved one, update_draft_invoice with the same content but another line description takes it out of date, and then discard_draft works.';
const SOLD_FIRST =
  'If some of the goods are already sold, or a period is closed or a return filed, the owner asks the accountant first; what left the stock since is cancelled before the receipt and made again after it, on its own date.';

function leftWords(l: VatLeft): string {
  const names = l.receipts.join(', ');
  const stays = l.amount
    ? `${l.amount} would stay on goods received not yet invoiced (3389)`
    : 'a difference would stay on goods received not yet invoiced (3389)';
  if (l.kind === 'price')
    return `${l.item}: receipt ${names} has another price than this bill, so ${stays}, and the VAT isn't added to the goods. Check both against the supplier's invoice. The bill is wrong: correct it with update_draft_invoice. The receipt is wrong: tell the owner; with their go-ahead discard this bill, cancel the receipt, receive the goods again at the invoice's price, and make the bill from the new receipt with draft_invoice_from_receipt. ${SOLD_FIRST}`;
  if (l.kind === 'notReceived')
    return `${l.item}: no receipt is known. Once this bill is posted, receive the goods from it with draft_receipt_from_invoice: that takes the price with VAT. A receipt at the price without VAT would leave the VAT on 3389.`;
  if (l.receipts.length === 1)
    return `${l.item}: the goods came in with ${names}, which this bill wasn't made from, so ${stays}. discard_draft this bill and make it from the receipt with draft_invoice_from_receipt (the same invoiceSeries, invoiceNumber and invoiceDate): that adds the VAT to the goods.`;
  return `${l.item}: ${
    l.check
      ? `several receipts fit (${names}); ask the owner which one brought these goods`
      : `the goods came in with ${names}, which this bill wasn't made from`
  }, so ${stays}. ${
    l.check
      ? 'Then discard_draft this bill and make it from that receipt with draft_invoice_from_receipt (the same invoiceSeries, invoiceNumber and invoiceDate): that adds the VAT to the goods.'
      : `A bill can be made from one receipt only. Tell the owner. With their go-ahead: discard this bill, cancel those receipts and receive the goods again at the price including VAT, then make the bill again. ${SOLD_FIRST}`
  }`;
}

/** The note on a draft; null when no VAT of it is in the cost. */
export async function vatInCostNote(doc: Doc): Promise<VatInCostNote | null> {
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    doc.submitted ||
    doc.cancelled ||
    doc.isReturn
  )
    return null;
  const invoice = doc as Invoice;
  const inCost = await vatInCostOf(invoice);
  if (!inCost) return null;
  const amount = [...inCost.shares.values()].reduce(
    (a, m) => a.add(m),
    doc.fyo.pesa(0)
  );
  const date = vatDayOf(invoice);
  if (amount.isZero() || !date) return null;
  const who = await noDeductionOn(doc.fyo, date);
  if (!who) return null;
  const left = await leftOf(invoice);
  const earlier = await earlierYearOf(invoice);
  const note = {
    ...who,
    date,
    amount: moneyToString(amount),
    left,
    earlierYear: earlier ? moneyToString(earlier) : null,
  };
  return {
    ...note,
    message: [
      `${whyNoDeduction(
        note
      )} The bill keeps its VAT as the supplier printed it; ${
        note.amount
      } posts to the cost, not to 133.`,
      ...left.map(leftWords),
      ...(left.some((l) => l.kind !== 'notReceived') ? [AGAIN] : []),
      ...(note.earlierYear
        ? [
            `${note.earlierYear} of the VAT is on goods that left in an earlier financial year, and this bill puts it in this year's cost. Tell the owner to ask the accountant before it is approved.`,
          ]
        : []),
    ].join(' '),
  };
}

/** `{ vatInCost }` for an answer, only when there is something to say. */
export async function vatInCostField(
  doc: Doc
): Promise<{ vatInCost?: VatInCostNote }> {
  const note = await vatInCostNote(doc);
  return note ? { vatInCost: note } : {};
}
