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

/**
 * tools r149 (Product/UX r148 S3-2), r150 (Product/UX r149 S4s): why a
 * template and series can't make a symbol under Circular 91/2026 Art. 4
 * (cl. 1: the template symbol is one digit, 1–9; cl. 2: the invoice symbol
 * is six characters):
 * - `templateMissing`: no template is set;
 * - `template`: the template isn't one digit;
 * - `templateDigit`: a seven-character series whose first digit isn't the
 *   template (template "2", series "1C26TAA": one of the two is wrong);
 * - `seriesLength`: the series isn't six characters (nor seven with its
 *   template in front).
 */
export type SymbolIssue =
  | 'templateMissing'
  | 'template'
  | 'templateDigit'
  | 'seriesLength';

export const SYMBOL_ISSUE_TEXT: Record<SymbolIssue, string> = {
  templateMissing:
    'No template (mẫu số) is set (Circular 91/2026 Art. 4: a one-digit template, then a six-character series).',
  template:
    'The template (mẫu số) isn’t one digit from 1 to 9 (Circular 91/2026 Art. 4).',
  templateDigit:
    'The series starts with a digit other than the template’s (Circular 91/2026 Art. 4: a one-digit template, then a six-character series), so one of the two is wrong.',
  seriesLength:
    'The series (ký hiệu) isn’t six characters (Circular 91/2026 Art. 4).',
};

/**
 * tools r151 (Product/UX r150 S4): two faults (a template one, then the
 * series' length: the only pair `issues` can hold) in one sentence, the
 * rule cited once.
 */
const SYMBOL_TWO_FAULTS_TEXT: Record<'templateMissing' | 'template', string> = {
  templateMissing:
    'No template (mẫu số) is set and the series (ký hiệu) isn’t six characters (Circular 91/2026 Art. 4: a one-digit template, then a six-character series).',
  template:
    'The template (mẫu số) isn’t one digit from 1 to 9 and the series (ký hiệu) isn’t six characters (Circular 91/2026 Art. 4).',
};

/** The issues in words, then whom to check with; null for none. */
export function symbolIssueText(issues: SymbolIssue[]): string | null {
  if (!issues.length) return null;
  const first = issues[0];
  const faults =
    issues.length === 2 && (first === 'templateMissing' || first === 'template')
      ? SYMBOL_TWO_FAULTS_TEXT[first]
      : issues.map((i) => SYMBOL_ISSUE_TEXT[i]).join(' ');
  return `${faults} ${SYMBOL_CHECK_TEXT}`;
}

/** tools r150: said once after the issues: whom to ask, and where they are set. */
export const SYMBOL_CHECK_TEXT =
  'Check the template and series with your provider before invoices are approved. They are Pacioli’s e-invoice settings (Accounting Settings, set with e-invoicing); no owner page or agent tool changes them yet.';

/**
 * tools r148 (issue 114, from core r102), r149, r150: the symbol as the
 * invoice prints it, Circular 91/2026 Art. 4: the template symbol (ký hiệu
 * mẫu số), one digit, then the invoice symbol (ký hiệu), six characters
 * ("1" and "C26TAA": 1C26TAA). A seven-character series stored with its
 * own template in front ("1C26TAA" beside "1") is the two joined: the
 * template is never added twice. A pair that breaks the rule has no
 * symbol, and says why: `issues`, the template's then the series' (both
 * when both are wrong; a series beginning with a digit isn't compared with
 * a template that is itself wrong), `issue` the first. No series: no
 * symbol and no issue. Display only: the request sends the stored template
 * and series as approved. The UI's symbolOf (ui/src/lib/einvoices.ts) has
 * the same rule; agent-tools/tests/einvoiceSymbolCases.ts runs one table of
 * cases against both.
 */
export function einvoiceSymbolOf(
  template: string | null | undefined,
  series: string | null | undefined
): {
  symbol: string | null;
  issue: SymbolIssue | null;
  issues: SymbolIssue[];
} {
  const s = series?.trim() ?? '';
  if (!s) return { symbol: null, issue: null, issues: [] };
  const t = template?.trim() ?? '';
  const issues: SymbolIssue[] = [];
  if (!t) issues.push('templateMissing');
  else if (!/^[1-9]$/.test(t)) issues.push('template');
  const joined = s.length === 7 && /^[1-9]$/.test(s[0]);
  if (joined) {
    if (!issues.length && s[0] !== t) issues.push('templateDigit');
  } else if (s.length !== 6) issues.push('seriesLength');
  if (issues.length) return { symbol: null, issue: issues[0], issues };
  return { symbol: joined ? s : `${t}${s}`, issue: null, issues };
}

/** The symbol alone (null when there is none, or the pair breaks Art. 4). */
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
    clientRef: clientRefOf(instanceId, invoice, kind),
    kind,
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
