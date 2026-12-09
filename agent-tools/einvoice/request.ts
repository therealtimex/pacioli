/**
 * Pacioli (#114, plan-114 §1): the company's e-invoice settings, and the
 * request for one posted sales invoice, built from what the invoice prints
 * (printModel: the posted lines, taxes and totals, and the addresses it was
 * issued with, #50) and from what its approval signed (core-dev's reading
 * S3-2): the e-invoice block (`einvoiceBlockOf`, #114 round 2) gives the
 * template, the series, the seller's name, tax code and email, and the
 * buyer's tax code and email. A party or a setting edited after posting
 * doesn't change what is sent.
 */
import type { Fyo } from 'fyo';
import { currentEInvoiceBlock } from 'models/einvoice/einvoiceBlock';
import { ModelNameEnum } from 'models/types';
import { dateToISO, moneyToString, sumMoney } from '../money';
import { printModel, PrintParty } from '../print/printModel';
import { clientRefOf, IssueParty, IssueRequest } from './provider';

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
export async function originalRequest(
  fyo: Fyo,
  invoice: string,
  settings: EInvoiceSettings
): Promise<IssueRequest> {
  const m = await printModel(fyo, ModelNameEnum.SalesInvoice, invoice);
  const instanceId = str(fyo.singles.SystemSettings?.instanceId) ?? 'unknown';
  const cache = new Map<string, number | null>();
  const lines = [];
  for (const l of m.lines)
    lines.push({
      name: l.item,
      description: l.description,
      unit: l.entered?.unit ?? l.unit,
      quantity: l.entered?.quantity ?? l.quantity,
      unitPrice: l.entered?.rate ?? l.rate,
      discount: l.discount,
      amount: l.amount,
      vatRate: await rateOf(fyo, l.tax, cache),
    });
  const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, invoice, {
    skipDocumentCache: true,
  });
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
    clientRef: clientRefOf(instanceId, invoice, 'original'),
    kind: 'original',
    invoice,
    template: block ? block.template : settings.template,
    series: block ? block.series : settings.series,
    issueDate: m.date ?? '',
    currency: m.currency,
    exchangeRate: m.exchangeRate,
    seller,
    buyer,
    lines,
    vat,
    totals: {
      beforeVat: m.totals?.netTotal ?? '0.00',
      vat: vatTotal,
      total: m.totals?.grandTotal ?? '0.00',
    },
  };
}
