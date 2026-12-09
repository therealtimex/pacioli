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
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDateToDate, toCalendarDate } from 'utils/dates';

/** The e-invoice block of an invoice's posting content (contract r96 §2). */
export interface EInvoiceBlock {
  kind: 'original';
  template: string | null;
  series: string | null;
  seller: { name: string | null; taxId: string | null; email: string | null };
  buyer: { taxId: string | null; email: string | null };
  units: (string | null)[];
}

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
      !str(doc.invoiceSeries) &&
      !str(doc.invoiceNumber)
  );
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
  if (!on || !issuesEInvoice(doc, on)) return null;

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
  // Keys in a fixed order: the stored text is the same for the same values.
  return JSON.stringify({
    kind: 'original',
    template: on.template,
    series: on.series,
    seller: {
      name: str(print.companyName) ?? str(company.companyName),
      taxId: on.taxId,
      email: str(print.email),
    },
    buyer: { taxId: str(party.taxId), email: str(party.email) },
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
    seller: {
      name: s.seller?.name ?? null,
      taxId: s.seller?.taxId ?? null,
      email: s.seller?.email ?? null,
    },
    buyer: { taxId: s.buyer?.taxId ?? null, email: s.buyer?.email ?? null },
    // One per line, in items order: null for a line with no stock unit.
    units: items.map((row) => str(row.unit)),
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
      }. An issued e-invoice is ${correct}, and Pacioli doesn't issue those yet (#114). Nothing was cancelled.`,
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
