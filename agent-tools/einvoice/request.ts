/**
 * Pacioli (#114, plan-114 §1): the company's e-invoice settings, and the
 * request for one posted sales invoice, built from what the invoice prints
 * (printModel: the posted lines, taxes and totals, and the addresses it was
 * issued with, #50) and from what its approval signed (core-dev's reading
 * S3-2): the e-invoice block (`einvoiceBlockOf`, #114 round 2) gives the
 * template, the series, the seller's name, tax code and email, and the
 * buyer's tax code and email. A party or a setting edited after posting
 * doesn't change what is sent.
 *
 * Round 6a (contract-114-6a §5): a credit note's adjusting request, the same
 * way, plus the `original` its approval signed (adjusting.ts) and its
 * amounts as a decrease: negative.
 */
import type { Fyo } from 'fyo';
import { currentEInvoiceBlock } from 'models/einvoice/einvoiceBlock';
import { einvoiceSymbolFor, einvoiceSymbolOf } from 'models/einvoice/symbol';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { dateToISO, moneyToString, sumMoney } from '../money';
import { printModel, PrintParty } from '../print/printModel';
import { signedAdjustingOf } from './adjusting';
import { clientRefOf, IssueKind, IssueParty, IssueRequest } from './provider';

export interface EInvoiceSettings {
  provider: string;
  environment: 'sandbox' | 'production';
  template: string | null;
  series: string | null;
  /** Posted sales invoices dated on or after this day are issued. */
  from: string;
}

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

// core r107: the rule moved to models/einvoice/symbol.ts, so the company's
// settings refuse a pair that breaks it at save; re-exported here unchanged.
export {
  einvoiceSymbolOf,
  SYMBOL_CHECK_TEXT,
  SYMBOL_ISSUE_TEXT,
  symbolIssueText,
} from 'models/einvoice/symbol';
export type { SymbolIssue } from 'models/einvoice/symbol';

/** The symbol alone (null when there is none, or the pair breaks the symbol rule). */
export const einvoiceSymbol = (
  template: string | null | undefined,
  series: string | null | undefined
): string | null => einvoiceSymbolOf(template, series).symbol;

/**
 * The company's e-invoice settings, or null when e-invoicing is off: not a
 * Vietnamese company, or no `einvoiceFrom` or provider set. Read as stored
 * (a date as its calendar day in any zone, lead r129).
 */
export async function einvoiceSettings(
  fyo: Fyo
): Promise<EInvoiceSettings | null> {
  if (str(fyo.singles.AccountingSettings?.country) !== 'Vietnam') return null;
  const rows = (await fyo.db.getSingleValues(
    ...[
      'einvoiceProvider',
      'einvoiceEnvironment',
      'einvoiceTemplate',
      'einvoiceSeries',
      'einvoiceFrom',
    ].map((fieldname) => ({ fieldname, parent: 'AccountingSettings' }))
  )) as { fieldname: string; value: unknown }[];
  const v = (f: string) => rows.find((r) => r.fieldname === f)?.value;
  const provider = str(v('einvoiceProvider'));
  const from = dateToISO(v('einvoiceFrom'));
  if (!provider || !from) return null;
  return {
    provider,
    environment:
      str(v('einvoiceEnvironment')) === 'production' ? 'production' : 'sandbox',
    template: str(v('einvoiceTemplate')),
    series: str(v('einvoiceSeries')),
    from,
  };
}

function partyOf(p: PrintParty | null): IssueParty {
  return {
    name: p?.name ?? '',
    taxId: p?.taxId ?? null,
    address: p?.address?.formatted || null,
    email: p?.email ?? null,
  };
}

/** A tax template's rate in percent (its rows summed); null with none. */
async function rateOf(
  fyo: Fyo,
  tax: string | null,
  cache: Map<string, number | null>
): Promise<number | null> {
  if (!tax) return null;
  if (cache.has(tax)) return cache.get(tax) ?? null;
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['rate'],
    filters: { parent: tax },
  })) as { rate: number | string | null }[];
  const rate = rows.length
    ? rows.reduce((a, r) => a + Number(r.rate ?? 0), 0)
    : null;
  cache.set(tax, rate);
  return rate;
}

/**
 * The request for an original e-invoice of posted sales invoice `invoice`.
 * Its clientRef is fixed by the company file and the invoice, so a request
 * built again is the same one.
 *
 * With an e-invoice block (a posted invoice's signed one; a draft's as a
 * save would store it now), the template, series, seller and the buyer's
 * tax code and email are the block's; `settings` and master data are read
 * only for an invoice without one (a preview of one that isn't issued).
 */
export function originalRequest(
  fyo: Fyo,
  invoice: string,
  settings: EInvoiceSettings
): Promise<IssueRequest> {
  return buildRequest(fyo, invoice, settings, 'original');
}

/** A positive amount as a decrease ("-…"); zero and a negative as they are. */
function decrease(amount: string): string {
  const a = amount.trim();
  return a.startsWith('-') || Number(a) === 0 ? a : `-${a}`;
}

/**
 * The request for the adjusting e-invoice of posted credit note
 * `creditNote` (contract-114-6a §5): `kind: 'adjusting'`, its own clientRef,
 * the template, series, seller and buyer from its signed block as an
 * original's are, `original` as its approval signed it (from the original's
 * record, C2: its template and date from the original invoice), and the
 * amounts negative: each line's amount, the VAT rows and the totals.
 * `original` is null-free only when the block is an adjusting one; a preview
 * of a credit note without one has no `original`.
 */
export async function adjustingRequest(
  fyo: Fyo,
  creditNote: string,
  settings: EInvoiceSettings
): Promise<IssueRequest> {
  const req = await buildRequest(fyo, creditNote, settings, 'adjusting');
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['einvoiceSnapshot'],
    filters: { name: creditNote },
  })) as { einvoiceSnapshot?: unknown }[];
  const original = signedAdjustingOf(row?.einvoiceSnapshot);
  return {
    ...req,
    lines: req.lines.map((l) => ({ ...l, amount: decrease(l.amount) })),
    vat: req.vat.map((v) => ({ ...v, amount: decrease(v.amount) })),
    totals: {
      beforeVat: decrease(req.totals.beforeVat),
      vat: decrease(req.totals.vat),
      total: decrease(req.totals.total),
    },
    ...(original ? { original } : {}),
    adjustment: 'decrease',
  };
}

async function buildRequest(
  fyo: Fyo,
  invoice: string,
  settings: EInvoiceSettings,
  kind: IssueKind
): Promise<IssueRequest> {
  const m = await printModel(fyo, ModelNameEnum.SalesInvoice, invoice);
  const instanceId = str(fyo.singles.SystemSettings?.instanceId) ?? 'unknown';
  const cache = new Map<string, number | null>();
  const doc = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, invoice, {
    skipDocumentCache: true,
  })) as Invoice;
  // #122 (lead L-4): each line before VAT as posted, its own discount and
  // its share of the invoice's netted into it (Invoice.getPostedLineAmounts;
  // a Vietnam company nets both), and that whole discount beside it. So the
  // lines add up to the VAT base and, with the VAT rows, to the total.
  await doc.loadTaxBase();
  const posted = doc.getPostedLineAmounts().lines;
  const items = doc.items ?? [];
  const lines = [];
  for (const [i, l] of m.lines.entries()) {
    const gross = items[i]?.amount;
    const net = posted[i];
    const off = net && gross ? gross.sub(net).abs() : null;
    lines.push({
      name: l.item,
      description: l.description,
      unit: l.entered?.unit ?? l.unit,
      quantity: l.entered?.quantity ?? l.quantity,
      unitPrice: l.entered?.rate ?? l.rate,
      discount: off && !off.isZero() ? moneyToString(off) : l.discount,
      amount: net ? moneyToString(net) : l.amount,
      vatRate: await rateOf(fyo, l.tax, cache),
    });
  }
  const block = await currentEInvoiceBlock(fyo, doc);
  const seller = partyOf(m.company);
  const buyer = partyOf(m.party);
  if (block) {
    seller.name = block.seller.name ?? '';
    seller.taxId = block.seller.taxId;
    seller.email = block.seller.email;
    buyer.taxId = block.buyer.taxId;
    buyer.email = block.buyer.email;
  }
  const vat = m.taxes.map((t) => ({ rate: t.rate, amount: t.amount }));
  const vatTotal = moneyToString(
    sumMoney(
      fyo,
      vat.map((t) => t.amount)
    )
  );
  return {
    clientRef: clientRefOf(instanceId, invoice, kind),
    kind,
    invoice,
    template: block ? block.template : settings.template,
    // core r113 (the lead's (b)): the signed block's series already has the
    // invoice's year; with none (a preview of one not signed), the same
    // builder from the invoice's date.
    // core r119 (core-verify r86 S3-1): a block signed before core r116
    // can hold the series as typed (c26taa); the symbol prints in capitals,
    // and so does what is sent.
    series: block
      ? block.series?.toUpperCase() ?? null
      : einvoiceSymbolFor(settings.template, settings.series, m.date)
          .datedSeries ?? settings.series,
    issueDate: m.date ?? '',
    currency: m.currency,
    exchangeRate: m.exchangeRate,
    seller,
    buyer,
    lines,
    vat,
    totals: {
      beforeVat: posted.length
        ? moneyToString(sumMoney(fyo, posted))
        : m.totals?.netTotal ?? '0.00',
      vat: vatTotal,
      total: m.totals?.grandTotal ?? '0.00',
    },
  };
}
