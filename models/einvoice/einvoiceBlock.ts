/**
 * Pacioli (#114 round 2, lead core-task r96; plan-114 §4): what a
 * Vietnamese e-invoice prints from master data, signed by the invoice's
 * approval, and the refusal of a plain cancel of an invoice whose e-invoice
 * was issued.
 *
 * **The snapshot.** A sales invoice that the e-invoice sweep would issue
 * (`issuesEInvoice`: the company is Vietnamese with `einvoiceProvider` and
 * `einvoiceFrom` set; dated on or after `einvoiceFrom`; not a credit note,
 * not a till sale, no series or number of its own) keeps in
 * `einvoiceSnapshot` the values its e-invoice prints that the invoice
 * doesn't hold: the template and series, the seller's name, tax code and
 * email, the buyer's tax code and email. It's #50's address snapshot again:
 * - a draft re-reads it on every save, the posting's own save included;
 * - once stored as submitted, it's fixed.
 *
 * Any other invoice keeps null.
 *
 * **The block.** `einvoiceBlockOf(doc)` is the snapshot with each line's
 * stock unit, in the invoice's posting content as `einvoice` only when the
 * snapshot is set (models/posting/postingContent.ts). Every other invoice's
 * content, and every approval stored before, hash exactly as before.
 *
 * The approval signs the block, so a change after approval to any value in
 * it makes the approval stale at posting. That covers a tax code, an email,
 * the series, a unit, and e-invoicing switched on or off.
 *
 * **The cancel.** `assertCancellableEInvoice` (Invoice.beforeCancel, every
 * path that cancels) refuses to cancel a sales invoice:
 * - whose e-invoice was issued (`issued`, `awaiting-code`): it is corrected
 *   by an adjusting or a replacing e-invoice, round 6;
 * - whose e-invoice may be in flight (`queued`, `sending`, `unknown`).
 *
 * The check reads the `EInvoiceIssue` records whatever the settings say
 * now: an issued e-invoice exists even once e-invoicing is off. A `refused`
 * one issued nothing, so its invoice can be cancelled.
 *
 * **The credit note (round 6a-core, contract-114-6a.md §1–§3 with core-dev's
 * C1 and C2).** A sales credit note against an invoice whose e-invoice
 * Pacioli issued signs an `adjusting` block: the company's template and
 * series, the seller and buyer as for an original, and `original`, the
 * original's e-invoice as issued (series, number and the tax authority's
 * code from its `EInvoiceIssue` record; template and date from the original
 * invoice's own signed block and date). `adjustingEInvoiceOf` says whether,
 * or why not. Any other credit note keeps null, and hashes as before.
 *
 * `assertAdjustableEInvoice` (Invoice.beforeSubmit, every path that posts)
 * refuses a credit note whose original's e-invoice isn't issued yet
 * (EINVOICE_PENDING: posted and waiting for the sweep, queued, sending,
 * unknown, awaiting-code) or was refused (EINVOICE_ORIGINAL_NOT_ISSUED): an
 * adjusting e-invoice names the original's number.
 *
 * The credit note's own cancel is round 2's check: its adjusting record's
 * `invoice` is the credit note.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { companyToday } from 'models/companyTimeZone';
import { einvoiceSymbolFor } from 'models/einvoice/symbol';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDateToDate, toCalendarDate } from 'utils/dates';

/** The e-invoice block of an invoice's posting content (contract r96 §2). */
export interface EInvoiceBlock {
  kind: 'original' | 'adjusting';
  template: string | null;
  /**
   * core r113: the series with the invoice's year (C27TAA), as the symbol
   * prints it; a block signed before r113 holds the series as stored then.
   */
  series: string | null;
  /**
   * core r113 (the lead's (b)): the symbol the approval signs, built from
   * the invoice's own date (einvoiceSymbolFor: 1C27TAA); null when the pair
   * makes none. Absent from blocks signed before r113: such an approval
   * reads stale once (einvoice.symbolUnsigned).
   */
  symbol?: string | null;
  seller: { name: string | null; taxId: string | null; email: string | null };
  buyer: { taxId: string | null; email: string | null };
  units: (string | null)[];
  /** Only when `kind` is 'adjusting': the e-invoice it adjusts. */
  original?: EInvoiceOriginalRef;
}

/**
 * The original e-invoice an adjusting one names (contract-114-6a §2, C2):
 * `series`, `number` and `authorityCode` from the original's record as
 * issued; `template` from the original invoice's signed block (what it was
 * issued under; null only if the company had no template then); `date`, the
 * original invoice's calendar day.
 */
export interface EInvoiceOriginalRef {
  invoice: string;
  template: string | null;
  series: string;
  number: string;
  date: string;
  authorityCode: string | null;
}

export type AdjustingReason =
  | 'not-a-credit-note'
  | 'einvoicing-off'
  | 'before-einvoicing'
  | 'till-sale'
  | 'issued-elsewhere'
  | 'paid-in-points'
  | 'original-not-issued-here'
  | 'original-pending'
  | 'original-refused';

export type AdjustingCheck =
  | { issues: true; original: EInvoiceOriginalRef }
  | {
      issues: false;
      reason: AdjustingReason;
      record?: { name: string; status: string };
    };

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

function calendarDay(value: unknown): string | null {
  if (typeof value === 'string') {
    const stored = storedCalendarDateToDate(value);
    if (stored) return toCalendarDate(stored);
  }
  if (value instanceof Date && !Number.isNaN(+value)) {
    return toCalendarDate(value);
  }
  return null;
}

async function singleValues(
  fyo: Fyo,
  parent: string,
  fieldnames: string[]
): Promise<Record<string, unknown>> {
  const rows = (await fyo.db.getSingleValues(
    ...fieldnames.map((fieldname) => ({ fieldname, parent }))
  )) as { fieldname: string; value: unknown }[];
  const out: Record<string, unknown> = {};
  for (const r of rows) out[r.fieldname] = r.value;
  return out;
}

/**
 * The company's e-invoicing as the core reads it: on (with its first day,
 * template and series) for a Vietnamese company with a provider and
 * `einvoiceFrom` set, else null. The same rule as tools-dev's
 * `einvoiceSettings` (agent-tools/einvoice/request.ts).
 */
export async function einvoicingOf(fyo: Fyo): Promise<{
  from: string;
  template: string | null;
  series: string | null;
  taxId: string | null;
} | null> {
  if (str(fyo.singles.AccountingSettings?.country) !== 'Vietnam') return null;
  const v = await singleValues(fyo, ModelNameEnum.AccountingSettings, [
    'einvoiceProvider',
    'einvoiceFrom',
    'einvoiceTemplate',
    'einvoiceSeries',
    'taxId',
  ]);
  const from = calendarDay(v.einvoiceFrom);
  if (!str(v.einvoiceProvider) || !from) return null;
  return {
    from,
    template: str(v.einvoiceTemplate),
    series: str(v.einvoiceSeries),
    taxId: str(v.taxId),
  };
}

/**
 * core r113b (Product/UX S3-1 on r113): the symbol an invoice dated the
 * company's today (its zone, #84) prints, and that year, so pages and the
 * agent read it rather than build it: (1, CTAA) on 2026-12-10 is 1C26TAA,
 * 2026. Null for both when the pair makes none.
 */
export async function einvoiceSymbolToday(
  fyo: Fyo,
  template: string | null | undefined,
  series: string | null | undefined,
  now: Date = new Date()
): Promise<{
  symbol: string | null;
  symbolYear: number | null;
  symbolNext: string | null;
}> {
  const today = await companyToday(fyo, now);
  const built = einvoiceSymbolFor(template, series, today);
  if (!built.symbol || built.year === null) {
    return { symbol: null, symbolYear: null, symbolNext: null };
  }
  // core r113c (ui-dev's r158b): next year's symbol, only in the company's
  // December, so the page says "from 1 January, …" exactly when it is due.
  const symbolNext =
    today.slice(5, 7) === '12'
      ? einvoiceSymbolFor(template, series, `${built.year + 1}-01-01`).symbol
      : null;
  return { symbol: built.symbol, symbolYear: built.year, symbolNext };
}

/**
 * Issue 200: whether a sales invoice, or the credit note of one, was partly
 * paid with loyalty points (given its fields, or its stored row). Its
 * e-invoice isn't issued: before VAT and VAT don't add up to its total, and
 * whether the points lower the total is for an accountant.
 */
export const paidInPoints = (r: Record<string, unknown>): boolean =>
  Boolean(Number(r.redeemLoyaltyPoints ?? 0)) &&
  (Boolean(r.returnAgainst) || Number(r.loyaltyPoints ?? 0) > 0);

/**
 * Whether the sweep would issue sales invoice `doc` with e-invoicing `on`:
 * dated on or after its first day, not a credit note, not a till sale, and
 * without a series or number of its own (one imported from XML was issued
 * elsewhere). The sweep's rule (agent-tools/einvoice/issues.ts), in one
 * place for the core.
 */
export function issuesEInvoice(doc: Doc, on: { from: string } | null): boolean {
  if (!on || doc.schemaName !== ModelNameEnum.SalesInvoice) return false;
  const date = calendarDay(doc.date);
  return Boolean(
    date &&
      date >= on.from &&
      !doc.returnAgainst &&
      !doc.tillSession &&
      !paidInPoints(doc as unknown as Record<string, unknown>) &&
      !str(doc.invoiceSeries) &&
      !str(doc.invoiceNumber)
  );
}

/**
 * Whether sales credit note `doc` gets an adjusting e-invoice block, or why
 * not (contract-114-6a §1, with C1). Reads only. In order:
 * - not a sales credit note; e-invoicing off; dated before `einvoiceFrom`; a
 *   till sale; a series or number of its own: as `issuesEInvoice`;
 * - the original's newest `original` record: `issued` gives the block;
 *   `refused` is original-refused; any other status (queued, sending,
 *   unknown, awaiting-code, or one this core doesn't know) is
 *   original-pending;
 * - no record: original-pending when the original signed an `original`
 *   block (posted, waiting for the sweep: C1), else original-not-issued-here
 *   (posted before e-invoicing, imported, or issued elsewhere).
 */
export async function adjustingEInvoiceOf(
  fyo: Fyo,
  doc: Doc
): Promise<AdjustingCheck> {
  const no = (reason: AdjustingReason): AdjustingCheck => ({
    issues: false,
    reason,
  });
  const against = str(doc.returnAgainst);
  if (doc.schemaName !== ModelNameEnum.SalesInvoice || !against) {
    return no('not-a-credit-note');
  }
  const on = await einvoicingOf(fyo);
  if (!on) return no('einvoicing-off');
  const date = calendarDay(doc.date);
  if (!date || date < on.from) return no('before-einvoicing');
  if (doc.tillSession) return no('till-sale');
  if (str(doc.invoiceSeries) || str(doc.invoiceNumber)) {
    return no('issued-elsewhere');
  }
  if (paidInPoints(doc as unknown as Record<string, unknown>)) {
    return no('paid-in-points');
  }

  const [original] = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['date', 'einvoiceSnapshot'],
    filters: { name: against },
  })) as Record<string, unknown>[];
  const signed = parseSnapshot(original?.einvoiceSnapshot);
  const records = fyo.schemaMap[ModelNameEnum.EInvoiceIssue]
    ? ((await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
        fields: ['name', 'status', 'series', 'number', 'authorityCode'],
        filters: { invoice: against, kind: 'original' },
        orderBy: 'created',
        order: 'desc',
      })) as Record<string, unknown>[])
    : [];
  const rec = records[0];
  if (!rec) {
    return no(
      signed?.kind === 'original'
        ? 'original-pending'
        : 'original-not-issued-here'
    );
  }
  const status = String(rec.status);
  const series = str(rec.series);
  const number = str(rec.number);
  const originalDate = calendarDay(original?.date);
  if (status === 'issued' && series && number && originalDate) {
    return {
      issues: true,
      original: {
        invoice: against,
        template: str(signed?.template),
        series,
        number,
        date: originalDate,
        authorityCode: str(rec.authorityCode),
      },
    };
  }
  return {
    issues: false,
    reason: status === 'refused' ? 'original-refused' : 'original-pending',
    record: { name: String(rec.name), status },
  };
}

function parseSnapshot(raw: unknown): Record<string, unknown> | null {
  const text = str(raw);
  if (!text) return null;
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function storedSubmitted(doc: Doc): Promise<boolean> {
  if (!doc.name || !(await doc.fyo.db.exists(doc.schemaName, doc.name))) {
    return false;
  }
  const [row] = (await doc.fyo.db.getAllRaw(doc.schemaName, {
    fields: ['submitted'],
    filters: { name: doc.name },
  })) as { submitted?: unknown }[];
  return Boolean(row?.submitted);
}

/**
 * The e-invoice's master-data values for `doc` as a save would store them
 * now, as JSON: null when the sweep wouldn't issue it. Reads only.
 */
async function snapshotNow(doc: Doc): Promise<string | null> {
  const fyo = doc.fyo;
  const on = await einvoicingOf(fyo);
  if (!on) return null;
  let original: EInvoiceOriginalRef | null = null;
  if (doc.schemaName === ModelNameEnum.SalesInvoice && str(doc.returnAgainst)) {
    const check = await adjustingEInvoiceOf(fyo, doc);
    if (!check.issues) return null;
    original = check.original;
  } else if (!issuesEInvoice(doc, on)) {
    return null;
  }

  const print = await singleValues(fyo, ModelNameEnum.PrintSettings, [
    'companyName',
    'email',
  ]);
  const company = await singleValues(fyo, ModelNameEnum.AccountingSettings, [
    'companyName',
  ]);
  const party = str(doc.party)
    ? (
        (await fyo.db.getAllRaw(ModelNameEnum.Party, {
          fields: ['taxId', 'email'],
          filters: { name: doc.party as string },
        })) as Record<string, unknown>[]
      )[0] ?? {}
    : {};
  // core r113 (the lead's (b)): the series takes the year of the
  // invoice's own date (a credit note's: its own), and the block signs the
  // symbol it prints; a pair that makes none keeps the series as stored.
  const built = einvoiceSymbolFor(
    on.template,
    on.series,
    calendarDay(doc.date)
  );
  // Keys in a fixed order: the stored text is the same for the same values.
  return JSON.stringify({
    kind: original ? 'adjusting' : 'original',
    template: on.template,
    series: built.datedSeries ?? on.series,
    symbol: built.symbol,
    seller: {
      name: str(print.companyName) ?? str(company.companyName),
      taxId: on.taxId,
      email: str(print.email),
    },
    buyer: { taxId: str(party.taxId), email: str(party.email) },
    // Last, and only for an adjusting block: an original's text is as before.
    ...(original ? { original } : {}),
  });
}

/**
 * The formula value of `einvoiceSnapshot`: undefined (keep) once stored as
 * submitted; else the e-invoice's master-data values as JSON when the sweep
 * would issue the invoice, null when it wouldn't.
 */
export async function einvoiceSnapshotFormula(
  doc: Doc
): Promise<string | null | undefined> {
  if (await storedSubmitted(doc)) return undefined;
  return snapshotNow(doc);
}

/**
 * agent-dev's ask (answer-r96-114-einvoice-block.md §3): the block `doc`
 * would have if saved now, with nothing saved or written, so that a request
 * or a decision can see that master data moved since the draft's last save
 * before a person approves. A posted invoice's block is fixed: its stored
 * one.
 */
export async function currentEInvoiceBlock(
  fyo: Fyo,
  doc: Doc
): Promise<EInvoiceBlock | null> {
  if (doc.fyo !== fyo) throw new Error('currentEInvoiceBlock: another Fyo');
  if (await storedSubmitted(doc)) return einvoiceBlockOf(doc);
  return blockFrom(await snapshotNow(doc), doc);
}

/**
 * The e-invoice block of `doc`'s posting content, or null when it has no
 * snapshot (not issued through Pacioli, or posted before #114 round 2).
 * Synchronous, from the stored snapshot and the lines' units, as the
 * posting content is.
 */
export function einvoiceBlockOf(doc: Doc): EInvoiceBlock | null {
  return blockFrom(str(doc.einvoiceSnapshot), doc);
}

/** A snapshot's block with each line's stock unit (null when it has none). */
function blockFrom(raw: string | null, doc: Doc): EInvoiceBlock | null {
  if (!raw) return null;
  const s = JSON.parse(raw) as Omit<EInvoiceBlock, 'units'>;
  const items = (Array.isArray(doc.items) ? doc.items : []) as Doc[];
  return {
    kind: s.kind,
    template: s.template ?? null,
    series: s.series ?? null,
    // core r113: only when signed with one (a block from before keeps its
    // shape, and its hash).
    ...('symbol' in s ? { symbol: s.symbol ?? null } : {}),
    seller: {
      name: s.seller?.name ?? null,
      taxId: s.seller?.taxId ?? null,
      email: s.seller?.email ?? null,
    },
    buyer: { taxId: s.buyer?.taxId ?? null, email: s.buyer?.email ?? null },
    // One per line, in items order: null for a line with no stock unit.
    units: items.map((row) => str(row.unit)),
    // agent-dev's D1: the adjusting block's `original`, so a comparison of
    // the stored and the current block sees it move.
    ...(s.kind === 'adjusting' && s.original
      ? {
          original: {
            invoice: s.original.invoice,
            template: s.original.template ?? null,
            series: s.original.series,
            number: s.original.number,
            date: s.original.date,
            authorityCode: s.original.authorityCode ?? null,
          },
        }
      : {}),
  };
}

export type EInvoiceCancelCode = 'EINVOICE_ISSUED' | 'EINVOICE_PENDING';

/** A cancel the core refused because of the invoice's e-invoice. */
export class EInvoiceCancelError extends Error {
  constructor(
    readonly code: EInvoiceCancelCode,
    message: string,
    readonly einvoice: {
      name: string;
      status: string;
      series: string | null;
      number: string | null;
    }
  ) {
    super(message);
    this.name = 'EInvoiceCancelError';
  }
}

const ISSUED = ['issued', 'awaiting-code'];
const PENDING = ['queued', 'sending', 'unknown'];

/**
 * Refuses to cancel sales invoice `invoice` while it has an e-invoice issued
 * (EINVOICE_ISSUED) or one that may be (EINVOICE_PENDING). Nothing to check
 * for any other document, or for one never sent or refused by the provider.
 */
export async function assertCancellableEInvoice(invoice: Doc): Promise<void> {
  if (invoice.schemaName !== ModelNameEnum.SalesInvoice || !invoice.name) {
    return;
  }
  const fyo = invoice.fyo;
  if (!fyo.schemaMap[ModelNameEnum.EInvoiceIssue]) return;
  const records = (await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
    fields: ['name', 'status', 'series', 'number'],
    filters: { invoice: invoice.name as string },
    orderBy: 'created',
    order: 'asc',
  })) as Record<string, unknown>[];
  const rec =
    records.find((r) => ISSUED.includes(String(r.status))) ??
    records.find((r) => PENDING.includes(String(r.status)));
  if (!rec) return;

  const status = String(rec.status);
  const series = str(rec.series);
  const number = str(rec.number);
  const einvoice = { name: String(rec.name), status, series, number };
  const label = `Sales Invoice ${String(invoice.name)}`;
  const correct =
    'corrected by an adjusting or a replacing e-invoice, not by cancelling the invoice in the books';

  if (ISSUED.includes(status)) {
    const which = [
      series ? `series ${series}` : null,
      number ? `number ${number}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    throw new EInvoiceCancelError(
      'EINVOICE_ISSUED',
      `${label} can't be cancelled: its e-invoice was issued${
        which ? ` (${which})` : ''
      }${
        status === 'awaiting-code' ? " and awaits the tax authority's code" : ''
      }. An issued e-invoice is ${correct}: ${
        invoice.returnAgainst
          ? "it is the credit note's adjusting e-invoice, and correcting that takes another adjusting e-invoice, which Pacioli doesn't issue yet (#114)"
          : 'post a credit note against it, which Pacioli issues as an adjusting e-invoice (a replacing one comes later, #114)'
      }. Nothing was cancelled.`,
      einvoice
    );
  }

  const why =
    status === 'queued'
      ? 'its e-invoice is queued to be sent to the provider'
      : status === 'sending'
      ? 'its e-invoice is being sent to the provider'
      : "whether its e-invoice was issued isn't known yet (the owner's retry looks it up with the provider first)";
  throw new EInvoiceCancelError(
    'EINVOICE_PENDING',
    `${label} can't be cancelled yet: ${why}, so cancelling it now could leave an issued e-invoice for a cancelled invoice. Once the provider answers: refused, and it can be cancelled; issued, and it's ${correct}. Nothing was cancelled.`,
    einvoice
  );
}

export type EInvoiceAdjustCode =
  | 'EINVOICE_PENDING'
  | 'EINVOICE_ORIGINAL_NOT_ISSUED';

/**
 * A credit note's posting the core refused because the e-invoice it would
 * adjust isn't issued (contract-114-6a §3). `invoice` is the original;
 * `einvoice` its record, null while it has none yet (C1).
 */
export class EInvoiceAdjustError extends Error {
  constructor(
    readonly code: EInvoiceAdjustCode,
    message: string,
    readonly invoice: string,
    readonly einvoice: {
      name: string;
      status: string;
      series: string | null;
      number: string | null;
    } | null
  ) {
    super(message);
    this.name = 'EInvoiceAdjustError';
  }
}

/**
 * Refuses to post sales credit note `doc` while the e-invoice of the
 * invoice it reduces isn't issued yet (EINVOICE_PENDING) or was refused
 * (EINVOICE_ORIGINAL_NOT_ISSUED). A no-op for anything else, and for a
 * credit note `adjustingEInvoiceOf` lets through (issued, or no e-invoice to
 * adjust). Reads the same check as the snapshot, so the two never disagree.
 */
export async function assertAdjustableEInvoice(doc: Doc): Promise<void> {
  if (
    doc.schemaName !== ModelNameEnum.SalesInvoice ||
    !str(doc.returnAgainst)
  ) {
    return;
  }
  const check = await adjustingEInvoiceOf(doc.fyo, doc);
  if (check.issues) return;
  if (
    check.reason !== 'original-pending' &&
    check.reason !== 'original-refused'
  ) {
    return;
  }
  const original = String(doc.returnAgainst);
  let einvoice: EInvoiceAdjustError['einvoice'] = null;
  if (check.record) {
    const [rec] = (await doc.fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
      fields: ['name', 'status', 'series', 'number'],
      filters: { name: check.record.name },
    })) as Record<string, unknown>[];
    einvoice = {
      name: check.record.name,
      status: check.record.status,
      series: str(rec?.series),
      number: str(rec?.number),
    };
  }
  const label = `Credit note ${String(doc.name ?? '(new)')}`;
  const of = `the e-invoice of ${original}, which it reduces,`;

  if (check.reason === 'original-refused') {
    throw new EInvoiceAdjustError(
      'EINVOICE_ORIGINAL_NOT_ISSUED',
      `${label} can't be posted: the provider refused the e-invoice of ${original}, so there's nothing to adjust. Cancel ${original} (nothing was issued) and draft it again, or have the owner retry its e-invoice, then post the credit note. Nothing was posted.`,
      original,
      einvoice
    );
  }
  const status = check.record?.status;
  const why =
    status === undefined
      ? `${of} isn't sent to the provider yet`
      : status === 'queued'
      ? `${of} is queued to be sent to the provider`
      : status === 'sending'
      ? `${of} is being sent to the provider`
      : status === 'awaiting-code'
      ? `${of} was issued and is waiting for the tax authority's code`
      : status === 'unknown'
      ? `whether the e-invoice of ${original} (which it reduces) was issued isn't known yet: the owner's retry looks it up with the provider first`
      : `${of} isn't issued yet (${status})`;
  throw new EInvoiceAdjustError(
    'EINVOICE_PENDING',
    `${label} can't be posted yet: ${why}. An adjusting e-invoice names the original's number, so post the credit note once the original's e-invoice is issued. Nothing was posted.`,
    original,
    einvoice
  );
}
