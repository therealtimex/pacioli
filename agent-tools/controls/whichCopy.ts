/**
 * Issue 308: two entries of one bill, and which of them is the copy.
 *
 * To cancel or discard one is proposed only when the books prove all of it:
 * it is the same bill, one of the two is the copy, and nothing hangs on that.
 * Whatever can't be proved is a question to the owner, with its reason.
 */
import type { Fyo } from 'fyo';
import type { Schema } from 'schemas/types';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import { parseUnits, ZERO } from '../decimal';
import { discardCovers } from '../lapse';
import type { Finding, MaybeParts } from './duplicates';

export type WhyAsk =
  | 'moreThanTwo'
  | 'twoSuppliers'
  | 'notTheSame'
  | 'maybeParts'
  | 'whichIsLater'
  | 'copyHasMore'
  | 'waitsForApproval'
  | 'somethingHangsOnIt'
  | 'periodClosed';

/** On a line, beside what it costs: where the cost is counted, and its words. */
const LINE_HAS = [
  'costCenter',
  'project',
  'donorRestriction',
  'description',
] as const;
export type Has =
  | 'invoiceNumber'
  | 'invoiceDate'
  | 'sourceFile'
  | 'terms'
  | 'tax'
  | typeof LINE_HAS[number];

export type WhichCopy =
  | { copy: string; stays: string; isDraft: boolean; ask: null }
  | {
      ask: WhyAsk;
      copy?: string;
      stays?: string;
      isDraft?: boolean;
      /** `copyHasMore`: what only the later one has. */
      has?: Has;
      /** `waitsForApproval`: approved, and not posted or cancelled yet. */
      isApproved?: boolean;
      /** Issue 408: approved, and nothing posts under it any more. */
      postsNothing?: true;
      /** `maybeParts`, issue 465: what they come to, and what is on both. */
      parts?: MaybeParts;
    };

type Row = Record<string, unknown>;
const PI = ModelNameEnum.PurchaseInvoice;
const PI_ITEM = 'PurchaseInvoiceItem';
const SOURCE_FILE = 'SourceFileLink';
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const amount = (v: unknown) => String(parseUnits(v) ?? ZERO);

/**
 * Pacioli's own logs: they say what was done with a document, and nothing in
 * the books hangs on them; so do the questions asked about it (issue 310).
 * Approvals are asked for apart. A table that isn't here counts, so one that
 * is added later makes it a question.
 */
const LOGS: ReadonlySet<string> = new Set([
  ModelNameEnum.AccountingLedgerEntry,
  ModelNameEnum.AuditRecord,
  'AgentToolCall',
  'AgentApproval',
  'AgentApprovalBatchItem',
  'AgentApprovalEvent',
  'AgentImportRecord',
  'ApproverAction',
  'AskQuestion',
  'ControlFindingAnswer',
  'OwnerNotice',
]);
const NAMING: ReadonlySet<string> = new Set(['Data', 'Link', 'DynamicLink']);

/** Fields of a purchase bill that only some countries' books have. */
const SOME_COUNTRIES: ReadonlySet<string> = new Set([
  'invoiceSeries',
  'invoiceNumber',
  'invoiceDate',
  'supplierDocumentUuid',
]);
const has = (schema: Schema | undefined, f: string) =>
  !!schema?.fields.some((x) => x.fieldname === f);

/** A name that is no field is a mistake here: left out, it would hide what it asks for. */
const columns = (schemaName: string, schema: Schema | undefined, w: string[]) =>
  w.filter((f) => {
    if (has(schema, f)) return true;
    if (SOME_COUNTRIES.has(f)) return false;
    throw new Error(`${schemaName} has no field ${f}`);
  });

async function read(
  fyo: Fyo,
  schemaName: string,
  wanted: string[],
  filters: Record<string, unknown>
): Promise<Row[]> {
  return (await fyo.db.getAllRaw(schemaName, {
    fields: columns(schemaName, fyo.schemaMap[schemaName], wanted),
    filters: filters as never,
  })) as Row[];
}

/** The row isn't cancelled, nor is the document whose line it is. */
async function stands(fyo: Fyo, schema: Schema, row: Row): Promise<boolean> {
  if (Number(row.cancelled)) return false;
  const parent = str(row.parentSchemaName);
  const above = schema.isChild ? fyo.schemaMap[parent] : undefined;
  if (!has(above, 'cancelled')) return true;
  const [doc] = await read(fyo, parent, ['cancelled'], {
    name: str(row.parent),
  });
  return !doc || !Number(doc.cancelled);
}

/**
 * Whether a record names the bill, in any table and any field that can: a
 * payment (a draft too), a return, a receipt, a stock row, an entry that links
 * or settles it, a fixed asset, a schedule, what was withheld for it.
 */
export async function hangsOn(fyo: Fyo, bill: string): Promise<boolean> {
  for (const [schemaName, schema] of Object.entries(fyo.schemaMap)) {
    if (!schema || schema.isSingle || LOGS.has(schemaName)) continue;
    const naming = schema.fields.filter(
      (f) =>
        NAMING.has(f.fieldtype) &&
        !['name', 'parent', 'parentSchemaName', 'parentFieldname'].includes(
          f.fieldname
        )
    );
    for (const { fieldname } of naming)
      for (const row of await read(
        fyo,
        schemaName,
        ['name', 'cancelled', 'parent', 'parentSchemaName'].filter((f) =>
          has(schema, f)
        ),
        { [fieldname]: bill }
      )) {
        const own =
          (schemaName === PI && str(row.name) === bill) ||
          (str(row.parentSchemaName) === PI && str(row.parent) === bill);
        if (!own && (await stands(fyo, schema, row))) return true;
      }
  }
  return false;
}

/**
 * An open approval of it: to post a draft, or to cancel what is posted. One to
 * post it, left over from before it was posted, asks for nothing any more. What
 * holds a draft is what `discard_draft` goes by; a batch only ever posts. The
 * pending one first: rejected, it takes the approved one back too.
 */
async function openApproval(
  fyo: Fyo,
  bill: string,
  isDraft: boolean
): Promise<'pending' | 'approved' | 'unchecked' | null> {
  const { approvals, batches } = await discardCovers(fyo, PI, bill);
  const open = isDraft
    ? [...approvals.filter((a) => a.action === 'submit'), ...batches]
    : approvals.filter((a) => a.action === 'cancel');
  if (!open.length) return null;
  if (open.some((a) => a.status === 'pending')) return 'pending';
  return open.every((a) => a.unchecked) ? 'unchecked' : 'approved';
}

/** The lines, without their tax; each one's tax; and what else is on them. */
async function linesOf(fyo: Fyo, bill: string) {
  const rows = await read(
    fyo,
    PI_ITEM,
    [
      'account',
      'item',
      'quantity',
      'rate',
      'amount',
      'setItemDiscountAmount',
      'itemDiscountAmount',
      'itemDiscountPercent',
      'tax',
      ...LINE_HAS,
    ],
    { parent: bill }
  );
  const lines = rows
    .map((r) => ({
      line: JSON.stringify([
        str(r.account),
        str(r.item),
        ...[r.quantity, r.rate, r.amount].map(amount),
        Number(r.setItemDiscountAmount) ? 1 : 0,
        amount(r.itemDiscountAmount),
        amount(r.itemDiscountPercent),
      ]),
      tax: str(r.tax),
      row: r,
    }))
    .sort((a, b) => (a.line + a.tax < b.line + b.tax ? -1 : 1));
  return {
    lines: JSON.stringify(lines.map((l) => l.line)),
    taxes: lines.map((l) => l.tax),
    /** Each line that has a value there, with it. */
    with: (f: typeof LINE_HAS[number]) =>
      lines
        .filter((l) => str(l.row[f]).trim())
        .map((l) => JSON.stringify([l.line, str(l.row[f]).trim()])),
  };
}

const BILL = [
  'name',
  'party',
  'currency',
  'grandTotal',
  'baseGrandTotal',
  'date',
  'created',
  'submitted',
  'order',
  'backReference',
  'supplierReference',
  'supplierDocumentUuid',
  'invoiceSeries',
  'invoiceNumber',
  'invoiceDate',
  'terms',
  'attachment',
];

/** What only the copy has and the one that would stay hasn't. */
async function hasMore(fyo: Fyo, copy: Row, stays: Row) {
  const only = (f: string) => !!str(copy[f]) && !str(stays[f]);
  if (
    [
      'invoiceSeries',
      'invoiceNumber',
      'supplierReference',
      'supplierDocumentUuid',
    ].some(only)
  )
    return 'invoiceNumber' as const;
  if (only('invoiceDate')) return 'invoiceDate' as const;
  const files = async (bill: Row) =>
    (
      await read(fyo, SOURCE_FILE, ['sha256'], {
        parent: str(bill.name),
        parentSchemaName: PI,
      })
    ).map((r) => str(r.sha256));
  const kept = await files(stays);
  if (only('attachment') || (await files(copy)).some((f) => !kept.includes(f)))
    return 'sourceFile' as const;
  if (only('terms')) return 'terms' as const;
  return null;
}

/** For a finding of the same bill (`exact`). */
export async function whichCopy(fyo: Fyo, f: Finding): Promise<WhichCopy> {
  const live = f.subject.filter(
    (s) => s.state === 'draft' || s.state === 'posted'
  );
  // Two parts of one invoice can have the same lines: neither is the copy.
  const parts = f.facts.maybeParts as MaybeParts | undefined;
  if (parts) return { ask: 'maybeParts', parts };
  if (live.length !== 2) return { ask: 'moreThanTwo' };
  if (live[0].party !== live[1].party) return { ask: 'twoSuppliers' };
  const rows = await read(fyo, PI, BILL, {
    name: ['in', live.map((s) => s.name)],
  });
  const [a, b] = live.map((s) => rows.find((r) => str(r.name) === s.name)!);
  // The copy: a draft beside a posted bill, else the one entered later.
  const posted = (r: Row) => (Number(r.submitted) ? 1 : 0);
  const entered = (r: Row) => Date.parse(str(r.created)) || 0;
  const later = posted(b) - posted(a) || entered(a) - entered(b);
  if (!later) return { ask: 'whichIsLater' };
  const [copy, stays] = later > 0 ? [a, b] : [b, a];
  const which = {
    copy: str(copy.name),
    stays: str(stays.name),
    isDraft: !posted(copy),
  };
  const [its, others] = [
    await linesOf(fyo, which.copy),
    await linesOf(fyo, which.stays),
  ];
  const day = (r: Row) => str(r.invoiceDate).slice(0, 10);
  const sameButTax =
    str(copy.currency) === str(stays.currency) &&
    its.lines === others.lines &&
    (!day(copy) || !day(stays)
      ? str(copy.date).slice(0, 10) === str(stays.date).slice(0, 10)
      : day(copy) === day(stays));
  if (!sameButTax) return { ask: 'notTheSame', ...which };
  if (its.taxes.some((tax, i) => tax && !others.taxes[i]))
    return { ask: 'copyHasMore', has: 'tax', ...which };
  if (
    amount(copy.grandTotal) !== amount(stays.grandTotal) ||
    JSON.stringify(its.taxes) !== JSON.stringify(others.taxes)
  )
    return { ask: 'notTheSame', ...which };
  const more = await hasMore(fyo, copy, stays);
  if (more) return { ask: 'copyHasMore', has: more, ...which };
  for (const f of LINE_HAS) {
    const kept = others.with(f);
    const isKept = its.with(f).every((l) => {
      const i = kept.indexOf(l);
      return i >= 0 && kept.splice(i, 1).length;
    });
    if (isKept) continue;
    return others.with(f).length
      ? { ask: 'notTheSame', ...which }
      : { ask: 'copyHasMore', has: f, ...which };
  }
  if (str(copy.order) || str(copy.backReference))
    return { ask: 'somethingHangsOnIt', ...which };
  const approval = await openApproval(fyo, which.copy, which.isDraft);
  if (approval)
    return {
      ask: 'waitsForApproval',
      isApproved: approval !== 'pending',
      ...(approval === 'unchecked' ? { postsNothing: true as const } : {}),
      ...which,
    };
  if (await hangsOn(fyo, which.copy))
    return { ask: 'somethingHangsOnIt', ...which };
  if (!which.isDraft) {
    const { lockDate } = await getPeriodLock(fyo);
    if (lockDate && str(copy.date).slice(0, 10) <= lockDate)
      return { ask: 'periodClosed', ...which };
  }
  return { ...which, ask: null };
}
