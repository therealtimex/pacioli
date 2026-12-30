/**
 * Task small75: what an approver's page is given to decide on, one approval's
 * or a batch's, in one place: for the read, and for the check that the notes
 * are still those that were shown (notesShown.ts).
 *
 * It only reads. The callers wait in the company's queue already, a passkey's
 * decision inside its transaction, so nothing here may queue, open a
 * transaction, write or use the network: it would wait for itself.
 *
 * The answers of issue 310 aren't in it: they have their own check
 * (asking/beside.ts).
 */
import type { Fyo } from 'fyo';
import {
  ApprovalRecord,
  describeApproval,
  returnsPlannedIn,
} from './approvals';
import { batchPointsBackByName, withLoyaltyPoints } from './approvalPointsBack';
import { withReceiptDiscount } from './approvalReceiptDiscount';
import { withClosedOrder } from './closedOrder';
import { withRestStays } from './restStays';
import { withTaxRates } from './approvalTaxRates';
import { BatchRecord, describeBatch, getBatchItems } from './batches';
import { withBeforeItsBill } from './beforeItsBill';
import { withControlFindings } from './controls/findings';
import { withCostsNothing } from './costsNothing';
import { withDateGoes } from './dateGoes';
import { datedAsInvoice, withDatedAsInvoice } from './datedAsInvoice';
import {
  batchDepreciationsLeftOut,
  withDepreciationLeftOut,
} from './depreciationLeftOut';
import { batchPayrollMonths, withPayrollMonth } from './payroll/olderRules';
import { withDiscountGoes } from './discountGoes';
import { approvalFixedAssetWarnings } from './fixedAssetDraftWarnings';
import { withForeignLines } from './foreignLines';
import { withKeepsCost } from './keepsCost';
import { batchCashCosts, withCashCost } from './notByBank';
import { batchPointsSpentByName } from './pointsSpent';
import { withRateCheck } from './rateCheck';
import { withTaxChosen } from './taxChosen';
import { importSourceOf } from './tools/csvImport';
import { claimReceiptsOf } from './tools/expenseClaims';
import type { ApprovalView, BatchView } from './viewTypes';
import { batchWriteOffsOnto, withWriteOffOnto } from './writeOffOnto';
import { batchCountAsPaid, withCountsAsPaid } from './countsAsPaid';
import { batchOpensOnlyIn, withOpensOnlyIn } from './opensOnlyIn';
import {
  batchForeignPaidBefore,
  withForeignPaidBefore,
} from './foreignPaidBefore';
import { batchHeldTaxNotes, withHeldTaxNotes } from './heldTaxNotes';

/** One approval, with all that stands beside what is signed. */
export async function approvalRead(
  fyo: Fyo,
  record: ApprovalRecord
): Promise<ApprovalView> {
  return {
    ...(await describeApproval(fyo, record)),
    // #96: a claim's lines without a receipt; outside what is signed.
    claimReceipts: await claimReceiptsOf(fyo, record.schemaName, record.name),
    // Task pr1: each rate in its tax rows; outside what is signed.
    ...(await withTaxRates(fyo, record)),
    ...withForeignLines(fyo, record),
    // Issue 378: its rate beside the books'; display only.
    ...(await withRateCheck(fyo, record)),
    // Issues 201, 197: what it does to loyalty points, likewise.
    ...(await withLoyaltyPoints(fyo, record)),
    ...(await withCostsNothing(fyo, record)),
    // Issue 326: a bill entered earlier and dated later; not signed.
    ...(await withBeforeItsBill(fyo, record)),
    // Issue 281: the later documents a cancel leaves at their cost.
    ...(await withKeepsCost(fyo, record)),
    // Issue 335: its discount can't be entered again.
    ...(await withDiscountGoes(fyo, record)),
    // Issue 345: its date is taken once it is cancelled.
    ...(await withDateGoes(fyo, record)),
    // Task small75: dated as its invoice, as no date was given.
    ...(await withDatedAsInvoice(fyo, record)),
    // Issue 293: bills it pays in cash; live, not signed.
    ...(await withCashCost(fyo, record)),
    // Issues 245, 250: display only.
    ...(await withWriteOffOnto(fyo, record)),
    ...(await withCountsAsPaid(fyo, record)),
    ...(await withOpensOnlyIn(fyo, record)),
    ...(await withForeignPaidBefore(fyo, record)),
    ...(await withHeldTaxNotes(fyo, record)),
    ...(await withDepreciationLeftOut(fyo, record)),
    ...(await withPayrollMonth(fyo, record)),
    // Issue 221: why a purchase invoice posts to stock and 632.
    ...(await withReceiptDiscount(fyo, record)),
    // Issue 440: what can stay on the cost of goods sold.
    ...(await withRestStays(fyo, record)),
    // An invoice of a closed order, or its cancel.
    ...(await withClosedOrder(fyo, record)),
    // Issue 256: a tax Pacioli chose, from the recorded call.
    ...(await withTaxChosen(fyo, record)),
    // Issue 237: open control findings, outside what is signed: one appearing
    // after the request never makes it stale.
    ...(await withControlFindings(fyo, record)),
    // Task fa3 (#246): depreciation booked twice; live, not signed, never
    // stale, never a refusal.
    ...(await approvalFixedAssetWarnings(fyo, record)),
  } as ApprovalView;
}

/** A batch; its page asks for the documents with their contents. */
export async function batchRead(
  fyo: Fyo,
  batch: BatchRecord,
  { items, snapshots }: { items: boolean; snapshots: boolean }
): Promise<BatchView> {
  return withImportSources(
    fyo,
    await describeBatch(fyo, batch, {
      items: snapshots || items,
      snapshots,
      costsNothing: snapshots,
      checkCurrent: batch.status === 'pending',
      // agent-dev's 8220d3d2 review (lead r42): an approved batch is where
      // Post would stop at a disabled account; name it first.
      checkDisabled: batch.status === 'pending' || batch.status === 'approved',
      // Task fa3 (#246): depreciation booked twice, per item.
      fixedAssetWarnings: true,
    })
  );
}

/**
 * #22, lead tools-task r12: each batch item made by import_csv carries
 * `importSource: { mapping, number, importedAt }`, read from its import
 * record (lead r12: not `source`, which sits next to the #36 `sourceHash`).
 * Added to the described batch for the page only: the batch's signed
 * content and hashes are untouched.
 */
async function withImportSources<T>(fyo: Fyo, described: T): Promise<T> {
  const items = (
    described as { items?: { schemaName: string; name: string }[] }
  ).items;
  if (!Array.isArray(items)) return described;
  for (const item of items)
    (item as Record<string, unknown>).importSource = await importSourceOf(
      fyo,
      item.schemaName,
      item.name
    );
  // #96: a claim document's lines without a receipt (not signed either).
  for (const item of items)
    (item as Record<string, unknown>).claimReceipts = await claimReceiptsOf(
      fyo,
      item.schemaName,
      item.name
    );
  // Task pr1: each rate in a shown item's tax rows (not signed either).
  // Issue 197: the batch is judged in the order it posts, all its items.
  const { id, status } = described as { id?: string; status?: string };
  const all = id ? await getBatchItems(fyo, id) : [];
  const spent = await batchPointsSpentByName(fyo, all, status);
  // Issue 273: likewise.
  const back = await batchPointsBackByName(fyo, all, status);
  // Issue 293: likewise, of all its items, not only the page shown.
  Object.assign(
    described as unknown as object,
    await batchCashCosts(fyo, all, status)
  );
  // Issues 245, 250: likewise.
  Object.assign(
    described as unknown as object,
    await batchWriteOffsOnto(fyo, all, status),
    await batchCountAsPaid(fyo, all, status),
    await batchOpensOnlyIn(fyo, all, status),
    await batchForeignPaidBefore(fyo, all, status),
    await batchHeldTaxNotes(fyo, all, status),
    await batchDepreciationsLeftOut(fyo, all, status),
    await batchPayrollMonths(fyo, all, status)
  );
  const dated = await datedAsInvoice(fyo, all);
  if (dated.length)
    Object.assign(described as unknown as object, { datedAsInvoices: dated });
  const plannedBefore = returnsPlannedIn(fyo, all);
  for (const item of items as {
    schemaName: string;
    name: string;
    snapshot?: Record<string, unknown>;
  }[])
    if (item.snapshot)
      Object.assign(
        item,
        await withTaxRates(fyo, { ...item, action: 'submit' }, () =>
          plannedBefore(item)
        ),
        back.has(item.name) ? { pointsBack: back.get(item.name) } : {},
        spent.has(item.name) ? { pointsSpent: spent.get(item.name) } : {}
      );
  return described;
}
