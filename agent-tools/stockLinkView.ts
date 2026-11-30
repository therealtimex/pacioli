/**
 * #19: the links between invoices and the receipts or shipments made from
 * them, as a document's view shows them. No imports from the tools, so
 * helpers.ts (serializeInvoice) and tools/stock.ts can both use it.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { AgentToolError, FieldIssue } from './errors';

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
  return rows.map((r) => ({
    schemaName,
    name: r.name as string,
    status: r.cancelled ? 'Cancelled' : r.submitted ? 'Posted' : 'Draft',
  }));
}

/** An invoice's quantity not yet received or shipped per item (stock unit). */
export function remainingByItem(invoice: Doc): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of (invoice.items as Doc[]) ?? []) {
    const item = row.item as string;
    out[item] = (out[item] ?? 0) + Number(row.stockNotTransferred ?? 0);
  }
  return out;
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
      const left = Object.entries(remainingByItem(doc)).filter(([, q]) => q);
      if (left.length || transfers.length || doc.backReference) {
        out.notTransferred = left.map(([item, quantity]) => ({
          item,
          quantity,
        }));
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
 * the invoice has not transferred (posted transfers counted), by item.
 */
export async function transferPastInvoice(
  fyo: Fyo,
  doc: Doc
): Promise<FieldIssue[]> {
  const invoiceType = INVOICE_OF[doc.schemaName];
  const invoiceName = doc.backReference as string | undefined;
  if (!invoiceType || !invoiceName || doc.returnAgainst) return [];
  if (!(await fyo.db.exists(invoiceType, invoiceName))) return [];
  const invoice = await fyo.doc.getDoc(invoiceType, invoiceName, {
    skipDocumentCache: true,
  });
  const remaining = remainingByItem(invoice);
  const asked: Record<string, { quantity: number; index: number }> = {};
  for (const [i, row] of ((doc.items as Doc[]) ?? []).entries()) {
    const item = row.item as string;
    asked[item] ??= { quantity: 0, index: i };
    asked[item].quantity += Number(row.quantity ?? 0);
  }
  const issues: FieldIssue[] = [];
  for (const [item, { quantity, index }] of Object.entries(asked)) {
    if (!(item in remaining)) {
      issues.push({
        field: `items[${index}].item`,
        message: `${item} is not on ${invoiceName}, which this document was made from`,
      });
    } else if (quantity > remaining[item] + 1e-9) {
      issues.push({
        field: `items[${index}].quantity`,
        message: `${quantity} of ${item} is more than ${invoiceName} has left to ${
          doc.schemaName === 'Shipment' ? 'ship' : 'receive'
        } (${remaining[item]}, in the stock unit)`,
      });
    }
  }
  return issues;
}

/**
 * verifier-2 r50 item 1: an invoice made from a receipt or shipment posts
 * only while that document is posted. The core lets the source be cancelled
 * while the invoice is a draft; the invoice would then bill goods sent back
 * (a purchase: stock received but not billed left with a debit no receipt
 * matches).
 */
export async function invoiceSourceProblem(
  fyo: Fyo,
  doc: Doc
): Promise<string | null> {
  const transferType = TRANSFER_OF[doc.schemaName];
  const source = doc.backReference as string | undefined;
  if (!transferType || !source || doc.returnAgainst) return null;
  if (!(await fyo.db.exists(transferType, source)))
    return `${String(
      doc.name
    )} was made from ${transferType} ${source}, which no longer exists`;
  const row = (await fyo.db.get(transferType, source, [
    'submitted',
    'cancelled',
  ])) as { submitted?: unknown; cancelled?: unknown };
  if (row.cancelled)
    return `${String(
      doc.name
    )} was made from ${transferType} ${source}, which is cancelled: it would bill goods ${
      transferType === 'Shipment' ? 'taken back' : 'sent back'
    }`;
  if (!row.submitted)
    return `${String(
      doc.name
    )} was made from ${transferType} ${source}, which is not posted`;
  return null;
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
  const invoiceType = INVOICE_OF[doc.schemaName];
  if (!invoiceType || doc.returnAgainst) return;
  const posted = (await linkedTo(fyo, invoiceType, doc.name as string)).filter(
    (d) => d.status === 'Posted'
  );
  if (!posted.length) return;
  const names = posted.map((d) => d.name).join(', ');
  throw new AgentToolError(
    'CONFLICT',
    `${doc.schemaName} ${String(
      doc.name
    )} has a posted ${invoiceType} made from it (${names}); cancelling it would leave that invoice billing goods ${
      doc.schemaName === 'Shipment' ? 'taken back' : 'sent back'
    }. Cancel the invoice first (request_approval action "cancel", then cancel_document). Nothing was cancelled.`,
    { field: 'name', invoices: posted }
  );
}

/**
 * Submit (submit_document, a batch): a linked receipt or shipment still
 * within its invoice, and an invoice made from one still backed by it.
 */
export async function assertTransferWithinInvoice(fyo: Fyo, doc: Doc) {
  const source = await invoiceSourceProblem(fyo, doc);
  if (source) {
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${doc.schemaName} ${source}. Nothing was posted: discard the invoice, or draft one for what was received or shipped.`,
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
