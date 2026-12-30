/**
 * #19: the links between invoices and the receipts or shipments made from
 * them, as a document's view shows them. No imports from the tools, so
 * helpers.ts (serializeInvoice) and tools/stock.ts can both use it.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { AgentToolError, FieldIssue } from './errors';
import { assertReceiptWithoutBills } from './receiptCancelOrder';
import { dimensionKey } from 'models/inventory/lineAllocation';
import { leftToTransfer } from 'models/inventory/quantities';
import { inOneRead } from 'models/inventory/readOnce';
import {
  invoiceDraftProblem as coreInvoiceDraftProblem,
  postedInvoicesFrom,
  transferPastInvoiceProblems,
} from 'models/inventory/stockLinkChecks';

export const TRANSFER_OF: Record<string, string> = {
  SalesInvoice: 'Shipment',
  PurchaseInvoice: 'PurchaseReceipt',
};
export const INVOICE_OF: Record<string, string> = {
  Shipment: 'SalesInvoice',
  PurchaseReceipt: 'PurchaseInvoice',
};

export interface LinkedDocument {
  schemaName: string;
  name: string;
  status: 'Draft' | 'Posted' | 'Cancelled';
}

/** Documents of a schema linked back to `name`, cancelled ones included. */
export async function linkedTo(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<LinkedDocument[]> {
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'submitted', 'cancelled'],
    filters: { backReference: name },
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map((r) => asLinked(schemaName, r));
}

const asLinked = (
  schemaName: string,
  r: Record<string, unknown>
): LinkedDocument => ({
  schemaName,
  name: r.name as string,
  status: r.cancelled ? 'Cancelled' : r.submitted ? 'Posted' : 'Draft',
});

/** What get_stock_ledger says of a shipment's or goods receipt's papers. */
export interface LedgerLinks {
  /** Its invoice, or those drafted from it; empty for none. */
  invoices?: LinkedDocument[];
  /** Of a goods return: what it sends back, and the note it is for. */
  returnAgainst?: { schemaName: string; name: string };
  note?: { schemaName: string; name: string };
}

/**
 * The same links as stockLinksOf shows on a document's page, for many at once:
 * by name, for the shipments or goods receipts of a list.
 */
export async function ledgerLinks(
  fyo: Fyo,
  schemaName: string,
  names: string[]
): Promise<Map<string, LedgerLinks>> {
  const out = new Map<string, LedgerLinks>();
  const invoiceType = INVOICE_OF[schemaName];
  const all = [...new Set(names)];
  const inParts = async (of: string, field: string, values: string[]) => {
    const rows: Record<string, unknown>[] = [];
    // SQLite takes a limited number of values in one question.
    for (let i = 0; i < values.length; i += 5000)
      rows.push(
        ...((await fyo.db.getAllRaw(of, {
          fields: [
            ...['name', 'submitted', 'cancelled'],
            ...['backReference', 'returnAgainst'],
          ],
          filters: { [field]: ['in', values.slice(i, i + 5000)] },
          orderBy: 'name',
          order: 'asc',
        })) as Record<string, unknown>[])
      );
    return rows;
  };
  const docs = await inParts(schemaName, 'name', all);
  const from = docs.flatMap((d) =>
    d.backReference && !d.returnAgainst ? [String(d.backReference)] : []
  );
  const byName = new Map(
    (await inParts(invoiceType, 'name', [...new Set(from)])).map((r) => [
      String(r.name),
      asLinked(invoiceType, r),
    ])
  );
  const madeFrom = new Map<string, LinkedDocument[]>();
  for (const r of await inParts(invoiceType, 'backReference', all)) {
    const its = madeFrom.get(String(r.backReference)) ?? [];
    madeFrom.set(String(r.backReference), [...its, asLinked(invoiceType, r)]);
  }
  for (const d of docs) {
    const name = String(d.name);
    const back = d.backReference ? String(d.backReference) : '';
    if (d.returnAgainst) {
      out.set(name, {
        returnAgainst: { schemaName, name: String(d.returnAgainst) },
        ...(back ? { note: { schemaName: invoiceType, name: back } } : {}),
      });
      continue;
    }
    const its = byName.get(back);
    out.set(name, {
      invoices: back ? (its ? [its] : []) : madeFrom.get(name) ?? [],
    });
  }
  return out;
}

export interface NotTransferred {
  item: string;
  /** #42: only when the invoice's lines of the item have one. */
  costCenter?: string;
  project?: string;
  quantity: number;
}

/**
 * An invoice's quantity not yet received or shipped (stock unit), per item
 * and, #42 (lead r122 item 2), per cost centre and project: the core links
 * a transfer to the lines of its own centre and project
 * (lineAllocation.ts), so one item on two centres has two entries. Lines
 * with the same item, centre and project are summed; in first-line order.
 */
export function remainingByLine(invoice: Doc): NotTransferred[] {
  const out = new Map<string, NotTransferred>();
  for (const row of (invoice.items as Doc[]) ?? []) {
    const item = row.item as string;
    const costCenter = dimensionKey(row.costCenter);
    const project = dimensionKey(row.project);
    const key = [item, costCenter ?? '', project ?? ''].join('\u0000');
    const entry = out.get(key) ?? {
      item,
      ...(costCenter ? { costCenter } : {}),
      ...(project ? { project } : {}),
      quantity: 0,
    };
    entry.quantity += leftToTransfer(row);
    out.set(key, entry);
  }
  return [...out.values()];
}

/**
 * What a document's view shows of its links (nothing when it has none):
 * - an invoice: `madeFrom` (the receipt or shipment it was drafted from),
 *   `stockTransfers` (those drafted from it, with their status) and, once
 *   posted, `notTransferred` (quantity per item still to receive or ship);
 * - a receipt or shipment: `madeFrom` (its invoice), else `invoices` (those
 *   drafted from it).
 */
export async function stockLinksOf(
  fyo: Fyo,
  doc: Doc
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const name = doc.name;
  const transferType = TRANSFER_OF[doc.schemaName];
  const invoiceType = INVOICE_OF[doc.schemaName];
  if (doc.returnAgainst || (!transferType && !invoiceType)) return out;
  if (doc.backReference) {
    out.madeFrom = {
      schemaName: transferType ?? invoiceType,
      name: doc.backReference as string,
    };
  }
  if (transferType) {
    const transfers = name ? await linkedTo(fyo, transferType, name) : [];
    if (transfers.length) out.stockTransfers = transfers;
    if (doc.submitted && !doc.cancelled) {
      const left = remainingByLine(doc).filter((l) => l.quantity);
      if (left.length || transfers.length || doc.backReference) {
        out.notTransferred = left;
      }
    }
  } else if (!doc.backReference && name) {
    const invoices = await linkedTo(fyo, invoiceType, name);
    if (invoices.length) out.invoices = invoices;
  }
  return out;
}

/**
 * The lines of a receipt or shipment made from an invoice that go past what
 * the invoice has not transferred (posted transfers counted), by item, as
 * field issues. lead r75: the rule is the core's
 * (models/inventory/stockLinkChecks.ts, the backstop at posting); only the
 * field is added here, the line of the item each problem names (its first
 * line), so the two can't drift. A problem naming no line is on `items`.
 *
 * #42 (lead r122 item 2): the core also holds each cost centre and project
 * to what the invoice's lines of the item on them have left. That problem
 * is put on the quantity of the first line with that item, centre and
 * project, matched by the core's exact words for it. And (core-dev's r71,
 * on master c828bb0f) a line on a centre and project no invoice line of
 * its item has is refused, naming the line ("line 2 (A) is on …"): put on
 * that line's costCenter, or its project when the invoice has its centre.
 */
export async function transferPastInvoice(
  fyo: Fyo,
  doc: Doc
): Promise<FieldIssue[]> {
  const problems = await transferPastInvoiceProblems(fyo, doc);
  const firstLine = new Map<string, number>();
  const byKey = new Map<string, { index: number; quantity: number }>();
  for (const [i, row] of ((doc.items as Doc[]) ?? []).entries()) {
    if (!firstLine.has(row.item as string))
      firstLine.set(row.item as string, i);
    const centre = dimensionKey(row.costCenter);
    const project = dimensionKey(row.project);
    const key = `of ${String(row.item)} on ${
      centre ? `cost centre ${centre}` : 'no cost centre'
    }, ${project ? `project ${project}` : 'no project'} is more than `;
    const at = byKey.get(key) ?? { index: i, quantity: 0 };
    at.quantity += Number(row.quantity ?? 0);
    byKey.set(key, at);
  }
  const rows = (doc.items as Doc[]) ?? [];
  return problems.map((message) => {
    for (const [i, row] of rows.entries()) {
      const head = `line ${i + 1} (${String(row.item)}) is on `;
      if (!message.startsWith(head)) continue;
      const centre = dimensionKey(row.costCenter);
      const centreWords = centre ? `cost centre ${centre},` : 'no cost centre,';
      const has = message.slice(message.lastIndexOf('(it has: '));
      const field = has.includes(centreWords) ? 'project' : 'costCenter';
      return { field: `items[${i}].${field}`, message };
    }
    for (const [key, { index, quantity }] of byKey) {
      if (message.startsWith(`${quantity} ${key}`))
        return { field: `items[${index}].quantity`, message };
    }
    for (const [item, index] of firstLine) {
      if (message.startsWith(`${item} is not on `))
        return { field: `items[${index}].item`, message };
      if (message.replace(/^\S+ of /, '').startsWith(`${item} is more than `))
        return { field: `items[${index}].quantity`, message };
    }
    return { field: 'items', message };
  });
}

/**
 * verifier-2 r50 item 1: an invoice made from a receipt or shipment posts
 * only while that document is posted. The core lets the source be cancelled
 * while the invoice is a draft; the invoice would then bill goods sent back
 * (a purchase: stock received but not billed left with a debit no receipt
 * matches). lead r75: the rule is the core's; this names the invoice.
 */
export async function invoiceSourceProblem(
  fyo: Fyo,
  doc: Doc
): Promise<string | null> {
  const problem = await coreInvoiceDraftProblem(fyo, doc);
  if (!problem) return null;
  return problem.startsWith('it ')
    ? `${String(doc.name)} ${problem.slice(3)}`
    : `${String(doc.name)}: ${problem}`;
}

/**
 * verifier-2 r51: a receipt or shipment can't be cancelled while a posted
 * invoice made from it stands (its backReference names it, not a return).
 * The invoice would then bill goods sent back: a purchase leaves stock
 * received but not billed with a debit no receipt matches, a sale stays
 * billed with no cost against it. Cancel the invoice first, as the core
 * already requires the other way round (an invoice with a receipt made from
 * it can't be cancelled). A draft invoice from it is held back at submit.
 */
export async function assertNoPostedInvoiceFrom(fyo: Fyo, doc: Doc) {
  // Of a receipt, all that has to go before it, not the bill alone.
  await assertReceiptWithoutBills(fyo, doc);
  const names = await postedInvoicesFrom(fyo, doc);
  if (!names.length) return;
  const invoiceType = INVOICE_OF[doc.schemaName];
  const posted: LinkedDocument[] = names.map((name) => ({
    schemaName: invoiceType,
    name,
    status: 'Posted',
  }));
  const why = `${doc.schemaName} ${String(
    doc.name
  )} has a posted ${invoiceType} made from it (${names.join(
    ', '
  )}); cancelling it would leave that invoice billing goods ${
    doc.schemaName === 'Shipment' ? 'taken back' : 'sent back'
  }.`;
  throw new AgentToolError(
    'CONFLICT',
    `${why} Cancel the invoice first (request_approval action "cancel", then cancel_document). Nothing was cancelled.`,
    { field: 'name', invoices: posted, words: why }
  );
}

/**
 * Issue 343: whether `invoiceSourceProblem`'s text has its own way on. That of
 * another bill of a receipt does: discarding could lose a supplier's bill.
 */
export const saysWhatToDo = (problem: string) =>
  !problem.includes(' was made from ');

/**
 * Submit (submit_document, a batch): a linked receipt or shipment still
 * within its invoice, and an invoice made from one still backed by it.
 */
export function assertTransferWithinInvoice(fyo: Fyo, doc: Doc) {
  return inOneRead(fyo, () => assertWithinInvoice(fyo, doc));
}

async function assertWithinInvoice(fyo: Fyo, doc: Doc) {
  const source = await invoiceSourceProblem(fyo, doc);
  if (source) {
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${doc.schemaName} ${source}. Nothing was posted${
        saysWhatToDo(source)
          ? ''
          : ': discard the invoice, or draft one for what was received or shipped'
      }.`,
      { field: 'name', issues: [{ field: 'name', message: source }] }
    );
  }
  const issues = await transferPastInvoice(fyo, doc);
  if (!issues.length) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${doc.schemaName} ${String(doc.name)}: ${issues
      .map((i) => i.message)
      .join(
        '; '
      )}. Nothing was posted: change the draft (update_draft_stock_document) or discard it.`,
    { field: 'name', issues }
  );
}
