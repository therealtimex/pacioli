/**
 * Pacioli (#19 in the core, lead core2-task r32 item 3): the two checks a
 * linked receipt, shipment or invoice must pass when it posts, as a
 * backstop on every path (the approver page's too), not only where the
 * agent tools call them first (agent-tools/stockLinkView.ts, the same rules
 * with field-level issues).
 *
 * - A receipt or shipment made from an invoice (`backReference`) stays
 *   within what the invoice has not transferred, by item (posted transfers
 *   counted, through the invoice's stockNotTransferred); and, for each
 *   cost centre and project an invoice line of the item has (#42, lead
 *   core-task r70 §2b), within what such lines have left. Where the
 *   invoice's lines of an item carry a cost centre or project, a transfer
 *   line of it must have the centre and project of one of them (lead r71,
 *   option (i)): one on another would be held to the item's total only,
 *   and its cancel would put the units back in line order, not where they
 *   came from. A transfer drafted from the invoice copies them; an
 *   invoice whose lines of the item carry none is unchanged.
 * - An invoice made from a receipt or shipment posts only while that
 *   document is posted; another bill of a receipt, only for units a debit
 *   note took off (issue 343, billedAgain.ts).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { anotherBillProblem, furtherBillProblem } from './billedAgain';
import { discountPastReceipt } from './discountPastReceipt';
import { dimensionKey } from './lineAllocation';
import { isShort, leftToTransfer } from './quantities';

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
    fields: ['item', 'stockNotTransferred', 'costCenter', 'project'],
    filters: { parent: invoiceName },
  })) as {
    item: string;
    stockNotTransferred?: unknown;
    costCenter?: unknown;
    project?: unknown;
  }[];
  // An item's line by its cost centre and project (#42, lead r70 §2b).
  const keyOf = (line: object) => {
    const r = line as Record<string, unknown>;
    return [
      String(r.item),
      dimensionKey(r.costCenter) ?? '',
      dimensionKey(r.project) ?? '',
    ].join('\u0000');
  };
  const remaining: Record<string, number> = {};
  const remainingByKey = new Map<string, number>();
  for (const row of rows) {
    const left = leftToTransfer(row);
    remaining[row.item] = (remaining[row.item] ?? 0) + left;
    remainingByKey.set(
      keyOf(row),
      (remainingByKey.get(keyOf(row)) ?? 0) + left
    );
  }
  const asked: Record<string, number> = {};
  const askedByKey = new Map<string, { row: Doc; quantity: number }>();
  for (const row of (doc.items as Doc[]) ?? []) {
    const item = row.item as string;
    asked[item] = (asked[item] ?? 0) + Number(row.quantity ?? 0);
    const k = keyOf(row);
    const a = askedByKey.get(k) ?? { row, quantity: 0 };
    a.quantity += Number(row.quantity ?? 0);
    askedByKey.set(k, a);
  }
  const verb = doc.schemaName === ModelNameEnum.Shipment ? 'ship' : 'receive';
  const problems: string[] = [];
  // lead r71 (i): a line on a centre and project no invoice line of its
  // item has, where the invoice's lines of it carry any.
  const named = (r: object) => {
    const x = r as Record<string, unknown>;
    const centre = dimensionKey(x.costCenter);
    const project = dimensionKey(x.project);
    return `${centre ? `cost centre ${centre}` : 'no cost centre'}, ${
      project ? `project ${project}` : 'no project'
    }`;
  };
  for (const [i, row] of ((doc.items as Doc[]) ?? []).entries()) {
    const item = String(row.item);
    const ofItem = rows.filter((r) => r.item === item);
    const dimensioned = ofItem.some(
      (r) => dimensionKey(r.costCenter) || dimensionKey(r.project)
    );
    if (!dimensioned || remainingByKey.has(keyOf(row))) {
      continue;
    }
    const has = [...new Set(ofItem.map((r) => named(r)))].join('; ');
    problems.push(
      `line ${i + 1} (${item}) is on ${named(
        row
      )}, which no line of ${item} on ${invoiceName} has (it has: ${has}); a line made from an invoice keeps its line's cost centre and project`
    );
  }
  for (const [item, quantity] of Object.entries(asked)) {
    if (!(item in remaining)) {
      problems.push(
        `${item} is not on ${invoiceName}, which this document was made from`
      );
    } else if (isShort(quantity, remaining[item])) {
      problems.push(
        `${quantity} of ${item} is more than ${invoiceName} has left to ${verb} (${remaining[item]}, in the stock unit)`
      );
    }
  }
  // Within the item's total, a centre's or project's lines can't take more
  // than they have left; a transfer line whose centre and project are on
  // no invoice line of the item is held to the item's total only. An item
  // already past its total is named once, above.
  for (const [k, { row, quantity }] of askedByKey) {
    const item = String(row.item);
    if (
      !remainingByKey.has(k) ||
      !(item in remaining) ||
      isShort(asked[item], remaining[item])
    ) {
      continue;
    }
    const left = remainingByKey.get(k)!;
    if (isShort(quantity, left)) {
      const centre = dimensionKey(row.costCenter);
      const project = dimensionKey(row.project);
      problems.push(
        `${quantity} of ${item} on ${
          centre ? `cost centre ${centre}` : 'no cost centre'
        }, ${
          project ? `project ${project}` : 'no project'
        } is more than ${invoiceName}'s lines of it on them have left to ${verb} (${left}, in the stock unit)`
      );
    }
  }
  return problems;
}

/**
 * The posted invoices made from a receipt or shipment, by name. While one
 * stands, the document can't be cancelled: the invoice would bill goods sent
 * back. A credit note of such an invoice leaves it posted, so it counts.
 * The cancel (agent-tools/stockLinkView.ts) and what a refusal tells the
 * owner to cancel (stockWorth.ts) both ask here.
 */
export async function postedInvoicesFrom(
  fyo: Fyo,
  doc: Doc
): Promise<string[]> {
  const invoiceType = INVOICE_OF[doc.schemaName];
  if (!invoiceType || !doc.name || doc.returnAgainst) return [];
  const rows = (await fyo.db.getAllRaw(invoiceType, {
    fields: ['name'],
    filters: { backReference: doc.name, submitted: true, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return rows.map((r) => r.name);
}

/** Why a draft made from a receipt or shipment can't be posted now, or null. */
export const invoiceDraftProblem = async (
  fyo: Fyo,
  doc: Doc
): Promise<string | null> =>
  (await furtherBillProblem(fyo, doc as Invoice)) ??
  (await invoiceSourceProblem(fyo, doc)) ??
  (await discountPastReceipt(fyo, doc as Invoice));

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
  // Issue 343: another bill of a receipt takes only what a note took off.
  return await anotherBillProblem(fyo, doc as Invoice);
}
