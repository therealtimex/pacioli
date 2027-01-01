/**
 * #63 (lead r94/r95/r96): whether posting a stock draft would be refused by
 * valuation, asked before a Human decides.
 *
 * The rule is the core's: `assertOutflowsPostable` (models/inventory/
 * valuation.ts) throws exactly as posting would (an outflow dated before
 * later outflows that hold its lots by their record, under FIFO; the
 * stock left worth less than nothing; a linked purchase return's lot checks), reads
 * only and writes nothing. Nothing of it is copied here: the tools only
 * say it in their words, on a field.
 *
 * - request_approval and request_batch_approval refuse such a draft
 *   (BUSINESS_RULE_VIOLATION, the core's words), so no approval is asked
 *   for a document that can't post, and no approver is shown a cost that
 *   would never be booked. A batch asks inside its projection, so its
 *   earlier drafts count as posting will.
 * - The stock draft tools say it in `warnings` (the draft is still made).
 * - Submit keeps the core's own refusal: an approval decided before, or
 *   stock that moved since, still meets it there.
 *
 * Valuation only. The quantity forward check (the stock manager's) is asked
 * when drafting (stockTrace) and at submit; between them only the request's
 * pages ask it, to say why it can't post (`quantityRefusal`, issue 215).
 */
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { assertAllocationSourcesLive } from 'models/allocations/allocations';
import type { Transfer } from 'models/inventory/Transfer';
import { assertCancelCosts, KeepsCost } from 'models/inventory/costsTaken';
import { creditFirst } from 'models/inventory/creditFirst';
import { assertMadeCancel } from 'models/inventory/madeCancel';
import {
  assertNoSwapStands,
  LaterGoodsError,
} from 'models/inventory/noteSwaps';
import { returnProblem } from 'models/inventory/stockReturn';
import {
  LaterDocument,
  LaterDocumentsError,
  TooFewLeftError,
  WorthLeftError,
} from 'models/inventory/stockWorth';
import { assertOutflowsPostable } from 'models/inventory/valuation';
import { assertCorrectionCurrent } from 'models/inventory/receiptDiscountCorrection';
import { leaveCancelWaiting } from './cancelWords';
import { draftedBefore } from './draftedBefore';
import { AgentToolError } from './errors';
import { hasPostedBills } from './receiptCancelOrder';
import {
  sayCreditFirst,
  wholeOrder,
  withCheck,
  withOwnCheck,
} from './creditCheck';
import { keepsCostRow, laterDocumentRows } from './keepsCost';

/**
 * The core's refusal if posting `doc` now would be refused by valuation,
 * else null. Only a draft is asked (a posted or cancelled document has
 * nothing to post). Any other error is not a refusal: it is thrown.
 */
export async function outflowRefusal(doc: Doc): Promise<string | null> {
  if (doc.submitted || doc.cancelled) return null;
  try {
    await assertOutflowsPostable(doc);
    // Issue 221 (Product/UX S2-2): a correction of a purchase invoice's
    // discount whose goods moved since it was drafted.
    await assertCorrectionCurrent(doc);
    // Issue 282: an allocation of a schedule whose source is cancelled.
    await assertAllocationSourcesLive(doc);
    // Issue 364: a goods return that others or a bill have overtaken.
    // Issue 379: or one made before it asked about goods at another price.
    return (await returnProblem(doc))?.why ?? (await draftedBefore(doc));
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err;
    return err.message;
  }
}

/**
 * Issue 215: the core's refusal if posting `doc` now would find too few goods
 * (the stock manager's check, asked as the document's submit asks it), else
 * null. For the pages of a request that waits or is approved: the goods were
 * there when it was drafted. It reads only. A line with serial numbers isn't
 * asked inside a batch (`inBatch`): that check reads the posted entries alone,
 * not what the batch's earlier drafts bring in.
 */
export async function quantityRefusal(
  doc: Doc,
  inBatch = false
): Promise<string | null> {
  // By its shape, not its class: importing Transfer here makes a cycle
  // (models/inventory/StockTransfer, testImportCycle137).
  const stock = doc as Partial<Transfer> & Doc;
  if (
    typeof stock._getTransferDetails !== 'function' ||
    typeof stock._getStockManager !== 'function' ||
    doc.submitted ||
    doc.cancelled
  )
    return null;
  const lines = stock._getTransferDetails();
  if (inBatch && lines.some((l) => l.serialNumber)) return null;
  try {
    await stock._getStockManager().validateTransfers(lines);
    return null;
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err;
    return err.message;
  }
}

/** Refuses `doc` on `field` (BUSINESS_RULE_VIOLATION) if valuation would. */
export async function assertDraftPostable(
  doc: Doc,
  field: string
): Promise<void> {
  const refusal = await outflowRefusal(doc);
  if (!refusal) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${notPostable(doc, refusal)} No approval was requested.`,
    {
      field,
      schemaName: doc.schemaName,
      name: doc.name as string,
      coreError: 'ValidationError',
    }
  );
}

/**
 * Issue 208: a cancel that would leave goods worth less than nothing can't
 * happen (the core refuses it). Nor, issue 281, one that would leave later
 * documents with a cost that counted it while they can be made again. Said at
 * the request and at the decision (`what`) too, with the documents to cancel
 * first (`details.cancelFirst`, the latest first) and those that keep their
 * cost in any case (`details.keepsCost`). Nor one that leaves too few goods
 * for what followed when no steps are found for it (`TOO_FEW_GOODS_LEFT`).
 * Nor, issue 415, one that a later document's goods counted on, with what to
 * cancel first, the newest first (`LATER_GOODS_COUNTED_ON_IT`).
 */
export async function assertCancelKeepsStockWorth(
  doc: Doc,
  field: string,
  what?: string
): Promise<void> {
  // Its bills go first, and with them all of this: the cancel's trial says so
  // in one list (receiptCancelOrder.ts), not this and then the bills.
  if (await hasPostedBills(doc)) return;
  // Issue 415: what posting the cancel asks first, by the same function.
  try {
    if (['PurchaseReceipt', 'PurchaseInvoice'].includes(doc.schemaName))
      await assertNoSwapStands(doc);
    await assertMadeCancel(doc);
    await assertCancelCosts(doc);
  } catch (err) {
    if (!(err instanceof ValidationError)) throw err;
    // Issue 485: more goes before this debit note than the check names: the
    // cancel's trial says all of it, as with a document's bills.
    if ((await wholeOrder(doc.fyo, itemOf(doc), err)) !== err) return;
    await sayCreditFirst(doc.fyo, err, itemOf(doc));
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      what
        ? `${what} can't be approved: ${err.message} ${leaveCancelWaiting()}`
        : `${field}: ${err.message} No approval was requested.`,
      {
        field,
        reason: 'STOCK_WORTH_BELOW_ZERO',
        schemaName: doc.schemaName,
        name: doc.name as string,
        ...(await laterDetails(doc, err)),
      }
    );
  }
}

const itemOf = (doc: Doc) => ({
  schemaName: doc.schemaName,
  name: String(doc.name),
});

/** The reason, and the documents, of a refusal that is about later ones. */
async function laterDetails(doc: Doc, err: ValidationError) {
  const { fyo } = doc;
  const rows = (keeps: LaterDocument[]) =>
    keeps.length ? { keepsCost: (keeps as KeepsCost[]).map(keepsCostRow) } : {};
  // No steps are named, but this many depend on it, or more.
  const atLeast = (n?: number) => (n ? { dependents: n, more: true } : {});
  if (err instanceof WorthLeftError)
    return { reason: 'STOCK_WORTH_BELOW_ZERO', ...atLeast(err.dependents) };
  if (err instanceof TooFewLeftError)
    return {
      reason: 'TOO_FEW_GOODS_LEFT',
      ...atLeast(err.dependents),
      ...rows(err.keeps),
    };
  if (err instanceof LaterGoodsError)
    return {
      reason: 'LATER_GOODS_COUNTED_ON_IT',
      // None where the accountant has to look first (issue 480).
      ...(err.cancelFirst.length
        ? {
            cancelFirst: await withOwnCheck(
              fyo,
              itemOf(doc),
              withCheck(
                err.cancelFirst,
                await creditFirst(fyo, err.cancelFirst)
              )
            ),
          }
        : {}),
    };
  if (err instanceof LaterDocumentsError)
    return {
      reason: err.reason,
      cancelFirst: await withOwnCheck(
        fyo,
        itemOf(doc),
        await laterDocumentRows(fyo, err.cancelFirst)
      ),
      ...rows(err.keeps),
    };
  return {};
}

/**
 * The same details on the cancel's own refusal, when the goods went out after
 * it was approved. Any other error stays as it is.
 */
export async function cancelRefusal(doc: Doc, err: unknown): Promise<unknown> {
  const whole = await wholeOrder(doc.fyo, itemOf(doc), err);
  if (whole !== err) return whole;
  await sayCreditFirst(doc.fyo, err, itemOf(doc));
  if (
    !(
      err instanceof LaterGoodsError ||
      err instanceof LaterDocumentsError ||
      err instanceof TooFewLeftError ||
      err instanceof WorthLeftError
    )
  )
    return err;
  return new AgentToolError('BUSINESS_RULE_VIOLATION', err.message, {
    field: 'name',
    schemaName: doc.schemaName,
    name: doc.name as string,
    ...(await laterDetails(doc, err)),
  });
}

/** `<schema> <name> can't post as it stands: <the core's words>` */
export function notPostable(doc: Doc, refusal: string): string {
  return `${doc.schemaName} ${String(
    doc.name
  )} can't post as it stands: ${refusal.replace(/^it can't post: /, '')}`;
}

/** A stock draft's `warnings`, when posting it now would be refused. */
export async function outflowWarnings(
  doc: Doc
): Promise<{ warnings?: { code: string; message: string }[] }> {
  const refusal = await outflowRefusal(doc);
  return refusal
    ? {
        warnings: [
          {
            code: 'NOT_POSTABLE',
            message: `${notPostable(
              doc,
              refusal
            )} request_approval refuses it as it stands.`,
          },
        ],
      }
    : {};
}
