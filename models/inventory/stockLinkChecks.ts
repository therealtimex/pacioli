/**
 * Pacioli (#19 in the core, lead core2-task r32 item 3): the two checks a
 * linked receipt, shipment or invoice must pass when it posts, as a
 * backstop on every path (the approver page's too), not only where the
 * agent tools call them first (agent-tools/stockLinkView.ts, the same rules
 * with field-level issues).
 *
 * - A receipt or shipment made from an invoice (`backReference`) stays
 *   within what the invoice has not transferred, by item (posted transfers
 *   counted, through the invoice's stockNotTransferred).
 * - An invoice made from a receipt or shipment posts only while that
 *   document is posted.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';

const INVOICE_OF: Record<string, string> = {
  [ModelNameEnum.Shipment]: ModelNameEnum.SalesInvoice,
  [ModelNameEnum.PurchaseReceipt]: ModelNameEnum.PurchaseInvoice,
};
const TRANSFER_OF: Record<string, string> = {
  [ModelNameEnum.SalesInvoice]: ModelNameEnum.Shipment,
  [ModelNameEnum.PurchaseInvoice]: ModelNameEnum.PurchaseReceipt,
};

/** The lines of a transfer made from an invoice that go past what it has left. */
export async function transferPastInvoiceProblems(
  fyo: Fyo,
  doc: Doc
): Promise<string[]> {
  const invoiceType = INVOICE_OF[doc.schemaName];
  const invoiceName = doc.backReference as string | undefined;
  if (!invoiceType || !invoiceName || doc.returnAgainst) return [];
  if (!(await fyo.db.exists(invoiceType, invoiceName))) return [];
  // Raw rows, no document loaded: getDoc (even skipping the cache) puts a
  // new instance in the cache, and the transfer's afterSubmit then updates
  // that one's stockNotTransferred, not the invoice a caller holds.
  const rows = (await fyo.db.getAllRaw(`${invoiceType}Item`, {
    fields: ['item', 'stockNotTransferred'],
    filters: { parent: invoiceName },
  })) as { item: string; stockNotTransferred?: unknown }[];
  const remaining: Record<string, number> = {};
  for (const row of rows) {
    remaining[row.item] =
      (remaining[row.item] ?? 0) + Number(row.stockNotTransferred ?? 0);
  }
  const asked: Record<string, number> = {};
  for (const row of (doc.items as Doc[]) ?? []) {
    const item = row.item as string;
    asked[item] = (asked[item] ?? 0) + Number(row.quantity ?? 0);
  }
  const problems: string[] = [];
  for (const [item, quantity] of Object.entries(asked)) {
    if (!(item in remaining)) {
      problems.push(
        `${item} is not on ${invoiceName}, which this document was made from`
      );
    } else if (quantity > remaining[item] + 1e-9) {
      problems.push(
        `${quantity} of ${item} is more than ${invoiceName} has left to ${
          doc.schemaName === ModelNameEnum.Shipment ? 'ship' : 'receive'
        } (${remaining[item]}, in the stock unit)`
      );
    }
  }
  return problems;
}

/** An invoice made from a receipt or shipment that is no longer posted. */
export async function invoiceSourceProblem(
  fyo: Fyo,
  doc: Doc
): Promise<string | null> {
  const transferType = TRANSFER_OF[doc.schemaName];
  const source = doc.backReference as string | undefined;
  if (!transferType || !source || doc.returnAgainst) return null;
  if (!(await fyo.db.exists(transferType, source))) {
    return `it was made from ${transferType} ${source}, which no longer exists`;
  }
  const row = (await fyo.db.get(transferType, source, [
    'submitted',
    'cancelled',
  ])) as { submitted?: unknown; cancelled?: unknown };
  if (row.cancelled) {
    return `it was made from ${transferType} ${source}, which is cancelled: it would bill goods ${
      transferType === ModelNameEnum.Shipment ? 'taken back' : 'sent back'
    }`;
  }
  if (!row.submitted) {
    return `it was made from ${transferType} ${source}, which is not posted`;
  }
  return null;
}
