/**
 * Issue 281: `keepsCost` beside the cancel of a stock document: the later
 * documents whose cost counted it and that keep that cost, because they can't
 * be made again (invoiced, a till's sale, returned, a closed month) or don't
 * have to be. Worked out by the core (models/inventory/costsTaken.ts), read
 * live, for display only: not in contentHash, the snapshot or the signature.
 *
 * On the request's answer, get_approval and the approver's page while the
 * cancel can still happen, and on the cancel's own answer: a sale made since
 * the approval is in that one too.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { KeepsCost, keepsOfCancel } from 'models/inventory/costsTaken';
import {
  invoicesBehind,
  labelOf,
  LaterDocument,
} from 'models/inventory/stockWorth';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { KeepsCostRow, LaterDocumentRow } from './viewTypes';

/** A bill too: its discount or its VAT may be in its goods' cost. */
const STOCK: string[] = [
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
  ModelNameEnum.PurchaseInvoice,
];
/** The words name this many. */
const NAMED = 5;
/** A request's answer lists this many; the cancel's own lists all. */
const LISTED = 100;

export type KeepsCostSaid = {
  keepsCost?: KeepsCostRow[];
  /** How many there are, when `keepsCost` is only the first of them. */
  keepsCostCount?: number;
  /** What to tell the Human about them. */
  keepsCostNote?: string;
};

/** A later document, as `details.cancelFirst` lists it. */
export function laterDocumentRow(
  d: LaterDocument,
  invoice?: string
): LaterDocumentRow {
  return {
    schemaName: d.referenceType,
    name: d.referenceName,
    date: d.date,
    cost: moneyToString(d.cost),
    lines: d.lines.map(({ batch, cost, ...l }) => ({
      ...l,
      ...(batch ? { batch } : {}),
      cost: moneyToString(cost),
    })),
    ...(d.through.length ? { via: d.through } : {}),
    ...(invoice ? { invoice } : {}),
  };
}

/** The same with the invoice each shipment is made again from. */
export async function laterDocumentRows(
  fyo: Fyo,
  documents: LaterDocument[]
): Promise<LaterDocumentRow[]> {
  const invoices = await invoicesBehind(fyo, documents);
  return documents.map((d) => laterDocumentRow(d, invoices.get(labelOf(d))));
}

/** Why `k` keeps its cost, after its name; nothing without a known reason. */
function because(k: KeepsCost): string {
  switch (k.why) {
    case 'INVOICED':
      return `which stays because it was invoiced (${k.invoices.join(', ')})`;
    case 'TILL_SALE':
      return 'which stays because it is a sale at the till';
    case 'RETURNED':
      return 'which stays because goods of it were returned';
    case 'CLOSED':
      return `which stays because the books are closed up to ${k.lockDate}`;
    case 'USED_BY':
      return k.by
        ? `which keeps its cost because its goods went on into ${k.by}, which stays`
        : '';
    case 'CAME_THROUGH':
      return k.by
        ? `which keeps its cost because its goods came through ${k.by}, which stays`
        : '';
    case 'BILL_STANDS':
      return `which stays because ${k.by}, which stays, put its ${
        k.puts
      } where this document sent the goods (${k.because.replace(/\.$/, '')})`;
    case 'GOODS_WENT_OUT':
      return 'which would have cost something else without it, and needs nothing done again';
  }
}

export function keepsCostRow(k: KeepsCost): KeepsCostRow {
  return {
    ...laterDocumentRow(k),
    why: k.why,
    ...(k.why === 'INVOICED' ? { invoices: k.invoices } : {}),
    ...(k.why === 'CLOSED' ? { lockDate: k.lockDate } : {}),
    ...('by' in k && k.by ? { by: k.by } : {}),
  };
}

/**
 * `{ keepsCost, keepsCostNote }`; nothing when no document keeps its cost.
 * `done`: the cancel's own answer, which names every one of them.
 */
export function saidKeepsCost(
  doc: Doc,
  keeps: KeepsCost[],
  done = false
): KeepsCostSaid {
  if (!keeps.length) return {};
  const { fyo } = doc;
  const label = `${doc.schemaName} ${String(doc.name)}`;
  const n = keeps.length;
  const named = keeps
    .slice(0, NAMED)
    .map((k) =>
      [labelOf(k), fyo.format(k.cost, 'Currency'), because(k)]
        .filter(Boolean)
        .join(', ')
    );
  const more = n > NAMED ? `; and ${n - NAMED} more` : '';
  const note = [
    `${n} later ${
      n > 1 ? 'documents keep costs' : 'document keeps a cost'
    } that counted ${label}: ${named.join('; ')}${more}.`,
    'If that cost is wrong, the stock left is wrong by the same amount the other way, and later sales even it out.',
    'If no goods are left, that amount stays on the stock account until more come in: ask the accountant about it before the year end.',
    "Don't correct it with a journal entry: the stock account would no longer match the stock.",
    'If goods will be left at the year end, ask the accountant whether to take the stock out and bring it back at its right prices.',
    done ? 'Tell the Human.' : 'Tell the Human before they decide.',
  ].join(' ');
  const listed = done ? keeps : keeps.slice(0, LISTED);
  return {
    keepsCost: listed.map(keepsCostRow),
    ...(listed.length < n ? { keepsCostCount: n } : {}),
    keepsCostNote: note,
  };
}

/** The same for an approval's answer, while its cancel can still happen. */
export async function withKeepsCost(
  fyo: Fyo,
  approval: {
    schemaName: string;
    name: string;
    action?: string;
    status?: string;
  }
): Promise<KeepsCostSaid> {
  const { schemaName, name, action, status } = approval;
  if (
    action !== 'cancel' ||
    !STOCK.includes(schemaName) ||
    status === 'rejected' ||
    status === 'superseded' ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  // Once it is cancelled its stock entries are gone: there is nothing to say.
  return saidKeepsCost(doc, await keepsOfCancel(doc));
}
