/**
 * #120 SG6b-1: the till receipt of a GST-registered Singapore company, and
 * the till close's list of items sold with no GST code.
 *
 * A receipt is "registered" when the company is Singapore's
 * (`isSingaporeCompany`) and has a GST registration number (SG5,
 * sgIdentifiers.ts). Only such a receipt's model carries `sg`; every other
 * receipt's model is unchanged, with no new key.
 *
 * - **The lines.** Each line's Singapore sales code (`SG_GST_SALES_CODES`,
 *   regional/sg.ts) is its template's name, as the A4 tax invoice reads it
 *   (sgTaxInvoice.ts): a line with no template, or another template, has
 *   none (kind `none`). The rate is the one its own template stores.
 *   #120 SG9a: SRLVG is standard-rated, as SR is; SRCA-S (customer
 *   accounting) has a kind of its own. The till offers neither, but an
 *   item whose default template is one reaches a till sale.
 * - **Mixed:** the lines are not all standard-rated (SR or SRLVG; a line
 *   with no code counts as not). Only a mixed sale's lines are marked on
 *   the receipt.
 * - **GST** is the stored tax rows: one row per rate the lines' own
 *   templates charge. With one rate (Singapore's codes have only SR's 9%)
 *   the row is the stored tax total. With several, each rate's GST on the
 *   bases the stored rows were worked out on (`lineTaxes`), rounded, the
 *   residue against the stored total on the largest, as the A4 does. A
 *   mixed sale's row gives its base: the GST base of the lines at that
 *   rate, as the sale or refund was taxed, so a draft and its posted copy
 *   read the same base (issue 120, sweep 3).
 *   No row when the stored tax is zero (the receipt then does as before).
 * - **"Price Payable includes GST"** (IRAS Record Keeping Guide 5.2.5) shows
 *   on a sale (never a refund) with at least one standard-rated line (SR or
 *   SRLVG), no line without a code, and no SRCA-S line (#120 SG9a: its GST
 *   is the customer's to account for).
 *
 * The code→kind table is sgTaxInvoice.ts's, copied (SG6b-2 brings the two
 * together). The model holds stored strings; the renderer (receipt.ts) and
 * the screen (TillReceipt.vue) only choose words.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { Money } from 'pesa';
import {
  isSingaporeCompany,
  SG_GST_SALES_CODES,
  SgSalesCode,
} from 'regional/sg';
import { moneyToString } from '../money';
import { sgIdentifiers } from '../sgIdentifiers';

/** A line's kind of supply, by its code; `none`: no Singapore supply code. */
export type SgReceiptKind =
  | 'standard'
  | 'zero'
  | 'exempt'
  | 'outOfScope'
  | 'customerAccounting'
  | 'none';

/** sgTaxInvoice.ts's KIND_OF, copied. */
const KIND_OF: Record<SgSalesCode, SgReceiptKind> = {
  SR: 'standard',
  ZR: 'zero',
  ES33: 'exempt',
  ESN33: 'exempt',
  OS: 'outOfScope',
  SRLVG: 'standard',
  'SRCA-S': 'customerAccounting',
};

export interface SgReceiptLine {
  /** The line's Singapore sales code; null with no template or another one. */
  code: SgSalesCode | null;
  /** The rate its own template stores, in percent ("9"); null with no template. */
  rate: string | null;
  kind: SgReceiptKind;
}

export interface SgReceipt {
  /** The company's GST registration number, as stored (SG5). */
  gstRegistrationNumber: string;
  /** The company's UEN, as stored (SG5); null when not recorded. */
  uen: string | null;
  /** One per line of the receipt, in order. */
  lines: SgReceiptLine[];
  /**
   * GST per rate, from the stored tax rows; `base` only on a mixed sale.
   * Empty when the stored tax is zero.
   */
  gst: { rate: string; base: string | null; amount: string }[];
  /** The lines are not all standard-rated (SR or SRLVG). */
  mixed: boolean;
  /** Every line is standard-rated: SR, or since #120 SG9a SRLVG. */
  allStandardRated: boolean;
  /** A line has no Singapore supply code (none, or another template). */
  anyUncoded: boolean;
  /** "Price Payable includes GST" shows. */
  priceIncludesGst: boolean;
}

/** A registered Singapore company's UEN and GST number; null otherwise. */
async function registered(
  fyo: Fyo
): Promise<{ gstRegistrationNumber: string; uen: string | null } | null> {
  if (!isSingaporeCompany(fyo)) return null;
  const ids = await sgIdentifiers(fyo);
  return ids?.gstRegistrationNumber
    ? { gstRegistrationNumber: ids.gstRegistrationNumber, uen: ids.uen }
    : null;
}

const asMoney = (fyo: Fyo, v: unknown): Money =>
  v && typeof (v as Money).add === 'function'
    ? (v as Money)
    : fyo.pesa(String(v ?? 0));

const codeOf = (template: unknown): SgSalesCode | null =>
  (SG_GST_SALES_CODES as readonly string[]).includes(String(template ?? ''))
    ? (template as SgSalesCode)
    : null;

/**
 * A posted invoice read with the discounting it posted with, `on` (its
 * discount getters return 0 while discounting is off). Issue 120 (sweep
 * 3): no longer always on, as sgTaxInvoice.ts's `asPosted` still reads
 * it: a sale made while discounting was off, whose lines still carry a
 * discount, posted with none.
 */
function asPosted(invoice: Invoice, on: boolean): Invoice {
  return Object.create(invoice, {
    enableDiscounting: { get: () => on },
  }) as Invoice;
}

/** The template's stored rate (its details summed); null when unreadable. */
async function templateRate(
  invoice: Invoice,
  template: string
): Promise<number | null> {
  try {
    const tax = await invoice.getTax(template);
    return ((tax.details as Doc[] | undefined) ?? []).reduce(
      (a, d) => a + Number(d.rate ?? 0),
      0
    );
  } catch {
    return null;
  }
}

/**
 * Each line's GST base and GST, on the bases its stored tax rows were
 * worked out on (Invoice.storedTaxBaseWay), each at its template's rates;
 * a line without a template has neither. Issue 120 (sweep 3): not the way
 * a draft's tax would be worked out now (getTaxItems): a refund after tax
 * that completes its sale reads the full price there, while its stored
 * rows, and so its posted copy, are on the spread base.
 */
async function lineTaxes(
  invoice: Invoice
): Promise<{ base: Money | null; gst: Money }[]> {
  const fyo = invoice.fyo;
  const way = await invoice.storedTaxBaseWay();
  const bases = invoice.basesOf(await invoice.computeTaxBase(way));
  const out: { base: Money | null; gst: Money }[] = [];
  for (const [i, item] of ((invoice.items ?? []) as Doc[]).entries()) {
    const template = (item.tax as string | undefined) || '';
    let base: Money | null = null;
    let gst = fyo.pesa(0);
    if (template) {
      const details =
        ((await invoice.getTax(template)).details as Doc[] | undefined) ?? [];
      for (const d of details) {
        base ??= bases[i];
        gst = gst.add(bases[i].mul(Number(d.rate ?? 0) / 100));
      }
    }
    out.push({ base, gst });
  }
  return out;
}

/**
 * The receipt's Singapore part, or null when it isn't registered (another
 * country, or no GST registration number). `norm` writes a stored amount at
 * the currency's minor unit, as the rest of the receipt does.
 */
export async function sgReceiptOf(
  fyo: Fyo,
  doc: Doc,
  norm: (v: string) => string,
  isReturn: boolean
): Promise<SgReceipt | null> {
  const ids = await registered(fyo);
  if (!ids) return null;
  const stored = doc as Invoice;
  // Issue 120 (sweep 3): a draft is read with the discounting its posting
  // will take (Invoice.loadPostedDiscounting: a till sale by its saved
  // totals, a refund as its invoice posted). A posted one with the
  // discounting its own stored totals tell, and on when they don't tell:
  // a posted refund after tax has no answer of its own yet. That `?? true`
  // stands in for w1215's fix to postedWithDiscounting (issue 120); once
  // it lands, a posted one should take the model's one reading too.
  await stored.loadPostedDiscounting();
  const invoice = stored.isSubmitted
    ? asPosted(stored, (await stored.postedWithDiscounting()) ?? true)
    : stored;
  const items = (invoice.items ?? []) as Doc[];

  const lines: SgReceiptLine[] = [];
  const rates: (number | null)[] = [];
  for (const item of items) {
    const template = (item.tax as string | undefined) || '';
    const code = codeOf(template);
    const rate = template ? await templateRate(invoice, template) : null;
    rates.push(rate);
    lines.push({
      code,
      rate: rate === null ? null : String(rate),
      kind: code ? KIND_OF[code] : 'none',
    });
  }
  // #120 SG9a: SRLVG is standard-rated, as SR is.
  const allStandardRated =
    lines.length > 0 && lines.every((l) => l.kind === 'standard');
  const mixed = lines.length > 0 && !allStandardRated;
  const anyUncoded = lines.some((l) => l.code === null);
  // #120 SG9a: SRCA-S's GST is the customer's to account for, so the price
  // never "includes GST".
  const anyCustomerAccounting = lines.some(
    (l) => l.kind === 'customerAccounting'
  );

  // GST: the stored tax rows, by the rate of the lines' own templates.
  const zero = fyo.pesa(0);
  const sum = (values: Money[]) => values.reduce((a, b) => a.add(b), zero);
  const total = sum(
    ((invoice.taxes ?? []) as Doc[]).map((t) => asMoney(fyo, t.amount))
  );
  const show = (m: Money) => norm(moneyToString(m));
  let gst: SgReceipt['gst'] = [];
  if (!total.isZero()) {
    const charged = [
      ...new Set(rates.filter((r): r is number => (r ?? 0) > 0)),
    ].sort((a, b) => b - a);
    const taxed = await lineTaxes(invoice);
    const baseAt = (rate: number) =>
      sum(
        taxed
          .filter((x, i) => rates[i] === rate && x.base)
          .map((x) => x.base as Money)
      );
    if (!charged.length) {
      // GST stored with no line charging it: the rows as stored.
      gst = ((invoice.taxes ?? []) as Doc[]).map((t) => ({
        rate: String(Number(t.rate ?? 0)),
        base: null,
        amount: show(asMoney(fyo, t.amount)),
      }));
    } else if (charged.length === 1) {
      gst = [
        {
          rate: String(charged[0]),
          base: mixed ? show(baseAt(charged[0])) : null,
          amount: show(total),
        },
      ];
    } else {
      const parts = charged.map((rate) => ({
        rate,
        amount: invoice.roundToMinorUnit(
          sum(taxed.filter((_, i) => rates[i] === rate).map((x) => x.gst))
        ),
      }));
      const residue = total.sub(sum(parts.map((p) => p.amount)));
      const largest = parts.reduce((a, p) =>
        p.amount.abs().gt(a.amount.abs()) ? p : a
      );
      largest.amount = largest.amount.add(residue);
      gst = parts.map((p) => ({
        rate: String(p.rate),
        base: mixed ? show(baseAt(p.rate)) : null,
        amount: show(p.amount),
      }));
    }
  }

  return {
    gstRegistrationNumber: ids.gstRegistrationNumber,
    uen: ids.uen,
    lines,
    gst,
    mixed,
    allStandardRated,
    anyUncoded,
    priceIncludesGst:
      !isReturn &&
      lines.some((l) => l.kind === 'standard') &&
      !anyUncoded &&
      !anyCustomerAccounting,
  };
}

/**
 * An item sold in a till session on lines with no GST code, or (#120 SG9a)
 * under customer accounting (`code` SRCA-S).
 */
export interface SgUncodedItem {
  item: string;
  /** How many of the session's sales have it on such a line. */
  sales: number;
  /**
   * #120 SG9a: SRCA-S: sold under customer accounting (a till sale almost
   * always coded by mistake). Absent on an item sold with no GST code.
   */
  code?: 'SRCA-S';
}

/**
 * S3-1 (the till close): the items a registered Singapore company sold in
 * `session` on lines with no Singapore sales code (none, or another
 * template), each with its number of sales, by name. #120 SG9a: SRLVG and
 * SRCA-S are codes, so neither is listed as having none; then the items
 * sold on SRCA-S lines (customer accounting, which needs a GST-registered
 * customer and more than S$10,000, unless the supplier applies it
 * regardless of value under IRAS's option [S23 §9.3.3], so at a till
 * almost always a coding mistake), each with `code` SRCA-S, by
 * name. tillWrites.ts passes the one
 * list into the close preview as `sgUncoded`; the page splits it by
 * `code`. Returns and cancelled sales are left out. Null for any other
 * company (the preview then has no such field).
 *
 * SG6b-1 verifier S4-1: it runs inside the till close's transaction, and
 * the list is only advice, so a failed read gives null too (no list),
 * never a refused close.
 */
export async function sgUncodedSold(
  fyo: Fyo,
  session: string
): Promise<SgUncodedItem[] | null> {
  try {
    return await uncodedSold(fyo, session);
  } catch {
    return null;
  }
}

async function uncodedSold(
  fyo: Fyo,
  session: string
): Promise<SgUncodedItem[] | null> {
  if (!(await registered(fyo))) return null;
  const invoices = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['name', 'returnAgainst', 'cancelled'],
    filters: { tillSession: session },
  })) as { name: string; returnAgainst: string | null; cancelled: unknown }[];
  const sales = invoices
    .filter((i) => !i.cancelled && !i.returnAgainst)
    .map((i) => i.name);
  if (!sales.length) return [];
  const rows = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['parent', 'item', 'tax'],
    filters: { parent: ['in', sales] },
  })) as { parent: string; item: string | null; tax: string | null }[];
  const uncoded = new Map<string, Set<string>>();
  const customerAccounting = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.item) continue;
    const code = codeOf(r.tax);
    const byItem = !code
      ? uncoded
      : code === 'SRCA-S'
      ? customerAccounting
      : null;
    if (!byItem) continue;
    const seen = byItem.get(r.item) ?? new Set<string>();
    seen.add(r.parent);
    byItem.set(r.item, seen);
  }
  const byName = (byItem: Map<string, Set<string>>) =>
    [...byItem]
      .map(([item, seen]) => ({ item, sales: seen.size }))
      .sort((a, b) => a.item.localeCompare(b.item));
  return [
    ...byName(uncoded),
    ...byName(customerAccounting).map((u) => ({
      ...u,
      code: 'SRCA-S' as const,
    })),
  ];
}
