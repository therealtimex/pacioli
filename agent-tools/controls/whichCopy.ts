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
import { AGENT_APPROVAL } from '../approvals';
import { AGENT_APPROVAL_BATCH } from '../batches';
import { parseUnits, ZERO } from '../decimal';
import type { Finding } from './duplicates';

export type WhyAsk =
  | 'moreThanTwo'
  | 'twoSuppliers'
  | 'notTheSame'
  | 'whichIsLater'
  | 'copyHasMore'
  | 'waitsForApproval'
  | 'somethingHangsOnIt'
  | 'periodClosed';

export type WhichCopy =
  | { copy: string; stays: string; isDraft: boolean; ask: null }
  | {
      ask: WhyAsk;
      copy?: string;
      stays?: string;
      isDraft?: boolean;
      /** `copyHasMore`: what only the later one has. */
      has?: 'invoiceNumber' | 'invoiceDate' | 'sourceFile' | 'tax';
      /** `waitsForApproval`: approved, and not posted or cancelled yet. */
      isApproved?: boolean;
    };

type Row = Record<string, unknown>;
const PI = ModelNameEnum.PurchaseInvoice;
const PI_ITEM = 'PurchaseInvoiceItem';
const SOURCE_FILE = 'SourceFileLink';
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const amount = (v: unknown) => String(parseUnits(v) ?? ZERO);

/**
 * Pacioli's own logs: they say what was done with a document, and nothing in
 * the books hangs on them. Approvals are asked for apart. A table that isn't
 * here counts, so one that is added later makes it a question.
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
  'ControlFindingAnswer',
  'OwnerNotice',
]);
const NAMING: ReadonlySet<string> = new Set(['Data', 'Link', 'DynamicLink']);

const columns = (schema: Schema | undefined, wanted: string[]) =>
  wanted.filter((w) => schema?.fields.some((f) => f.fieldname === w));

async function read(
  fyo: Fyo,
  schemaName: string,
  wanted: string[],
  filters: Record<string, unknown>
): Promise<Row[]> {
  return (await fyo.db.getAllRaw(schemaName, {
    fields: columns(fyo.schemaMap[schemaName], wanted),
    filters: filters as never,
  })) as Row[];
}

/** The row isn't cancelled, nor is the document whose line it is. */
async function stands(fyo: Fyo, schema: Schema, row: Row): Promise<boolean> {
  if (Number(row.cancelled)) return false;
  const parent = str(row.parentSchemaName);
  const above = schema.isChild ? fyo.schemaMap[parent] : undefined;
  if (!above?.fields.some((f) => f.fieldname === 'cancelled')) return true;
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
        ['name', 'cancelled', 'parent', 'parentSchemaName'],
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
 * An open approval of it: to post a draft, or to cancel what is posted. The
 * pending one first: rejected, it takes the approved one back too.
 */
async function openApproval(
  fyo: Fyo,
  bill: string
): Promise<'pending' | 'approved' | null> {
  const found = new Set<string>();
  const of = { referenceType: PI, referenceName: bill };
  const alone = await read(
    fyo,
    AGENT_APPROVAL,
    ['name', 'status', 'consumedAt'],
    of
  );
  for (const a of alone) if (!a.consumedAt) found.add(str(a.status));
  for (const item of await read(
    fyo,
    'AgentApprovalBatchItem',
    ['parent', 'consumedAt'],
    of
  )) {
    if (item.consumedAt) continue;
    const [batch] = await read(fyo, AGENT_APPROVAL_BATCH, ['status'], {
      name: str(item.parent),
    });
    if (batch) found.add(str(batch.status));
  }
  return found.has('pending')
    ? 'pending'
    : found.has('approved')
    ? 'approved'
    : null;
}

/** The lines, without their tax; and each one's tax. */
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
    }))
    .sort((a, b) => (a.line + a.tax < b.line + b.tax ? -1 : 1));
  return {
    lines: JSON.stringify(lines.map((l) => l.line)),
    taxes: lines.map((l) => l.tax),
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
  if ((await files(copy)).some((f) => !kept.includes(f)))
    return 'sourceFile' as const;
  return null;
}

/** For a finding of the same bill (`exact`). */
export async function whichCopy(fyo: Fyo, f: Finding): Promise<WhichCopy> {
  const live = f.subject.filter(
    (s) => s.state === 'draft' || s.state === 'posted'
  );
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
  const has = await hasMore(fyo, copy, stays);
  if (has) return { ask: 'copyHasMore', has, ...which };
  if (str(copy.order) || str(copy.backReference))
    return { ask: 'somethingHangsOnIt', ...which };
  const approval = await openApproval(fyo, which.copy);
  if (approval)
    return {
      ask: 'waitsForApproval',
      isApproved: approval === 'approved',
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
