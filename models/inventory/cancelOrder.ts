/**
 * What has to be cancelled before a document, all of it, in an order in which
 * each can be. Nothing here knows what stands on what: each document's own
 * checks are asked, those its cancel runs, as if the ones before it in the
 * list were cancelled already; what they name is asked the same. So the list
 * and the refusals can't differ, and a refusal that names nothing ends it.
 *
 * Reads only. A list is only given when the whole way was asked: half of one
 * would leave documents cancelled and the fault still there.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { JournalEntry } from 'models/baseModels/JournalEntry/JournalEntry';
import { assertNotClearedByBankLine } from 'models/bank/errors';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import { calendarDateString } from 'models/posting/postingContent';
import type { KeepsCost } from './costsTaken';
import { stepsBefore } from './costsTaken';
import { assertNoLaterAverage } from './laterAverage';
import { assertNoMadeStands } from './madeStays';
import { assertNoSwapStands, LaterGoodsError } from './noteSwaps';
import { ReceiptDiscountCorrectionError } from './receiptDiscountCorrection';
import { DocumentRef, refsOf, StandsFirstError } from './standsFirst';
import { postedInvoicesFrom } from './stockLinkChecks';
import type { StockTransfer } from './StockTransfer';
import { TooFewLeftError, WorthLeftError } from './stockWorth';
import { sourceOf } from './valuation';
import { YearMoveError } from './yearMoveEntries';

export interface CancelStep extends DocumentRef {
  date: string;
  isReturn: boolean;
}

export type CancelOrder =
  /** `keeps`: whose cost counted the goods, and stays as it is. */
  | { steps: CancelStep[]; keeps: KeepsCost[] }
  /** A draft in the way: it is deleted, not cancelled. */
  | { draft: DocumentRef }
  | { stop: CancelStep & { by: StopReason; words: string } };
export type StopReason =
  | 'closed'
  | 'bank'
  | 'paid'
  | 'many'
  /** An invoice of our own: the customer has it. */
  | 'customer'
  | 'other';

/** Each needs an approval to go and one to come back. */
export const MOST_TO_CANCEL = 10;
/** An end to the asking. */
const MOST_ASKED = 200;

const { PurchaseReceipt, Shipment, StockMovement } = ModelNameEnum;
const { PurchaseInvoice, SalesInvoice, JournalEntry: ENTRY } = ModelNameEnum;

class Ended extends Error {
  constructor(readonly at: Exclude<CancelOrder, { keeps: KeepsCost[] }>) {
    super('no order');
  }
}

const idOf = (d: DocumentRef) => sourceOf(d.schemaName, d.name);
const stepOf = (doc: Doc): CancelStep => ({
  schemaName: doc.schemaName,
  name: String(doc.name),
  date: calendarDateString(doc.date) ?? '',
  isReturn: !!doc.get('returnAgainst'),
});
const stop = (doc: Doc, by: StopReason, words = '') =>
  new Ended({ stop: { ...stepOf(doc), by, words } });

/** What keeps `k` where it is, if that can be asked itself. */
function standsOn(k: KeepsCost): DocumentRef[] {
  const isSale = k.referenceType === (Shipment as string);
  if (k.why === 'BILL_STANDS') return [k.bill];
  if (k.why === 'RETURNED') return refsOf(k.referenceType, k.returns);
  if (k.why === 'INVOICED')
    return refsOf(isSale ? SalesInvoice : PurchaseInvoice, k.invoices);
  return [];
}

/** `error`'s documents, or null where it names none as data. */
function namedBy(error: unknown): DocumentRef[] | null {
  if (error instanceof StandsFirstError) return error.first;
  if (error instanceof LaterGoodsError) return error.cancelFirst;
  // One that stays only because something stands on it: that is asked.
  if (error instanceof TooFewLeftError || error instanceof WorthLeftError)
    return (error.keeps as KeepsCost[]).flatMap(standsOn);
  if (error instanceof YearMoveError)
    return refsOf(ENTRY, (error.more.entries as string[]) ?? []);
  if (error instanceof ReceiptDiscountCorrectionError) {
    const { corrections, returns } = error.more as Record<string, string[]>;
    return [
      ...refsOf(ENTRY, corrections ?? []),
      ...refsOf(PurchaseReceipt, returns ?? []),
    ];
  }
  return null;
}

/** What `doc` names first, with `gone` cancelled; none: it can be cancelled. */
async function firstFor(
  doc: Doc,
  gone: Set<string>,
  asking?: Set<string>
): Promise<DocumentRef[]> {
  const { fyo, schemaName } = doc;
  const isTransfer = [PurchaseReceipt, Shipment].includes(
    schemaName as ModelNameEnum
  );
  const hasCosts =
    isTransfer ||
    [StockMovement, PurchaseInvoice].includes(schemaName as never);
  if (isTransfer) {
    const type =
      schemaName === (Shipment as string) ? SalesInvoice : PurchaseInvoice;
    const invoices = refsOf(type, await postedInvoicesFrom(fyo, doc));
    const standing = invoices.filter((i) => !gone.has(idOf(i)));
    if (standing.length) return standing;
  }
  try {
    if (isTransfer) await (doc as StockTransfer).assertNoReturnDocs(gone);
    else if (schemaName !== (StockMovement as string))
      await (doc as Invoice | JournalEntry).assertNothingStands(gone);
    if (schemaName === (PurchaseReceipt as string)) {
      await assertNoSwapStands(doc, gone);
      await assertNoLaterAverage(doc, gone);
    }
    // Issue 480: a value that a goods return has on the goods it made.
    if (schemaName === (StockMovement as string))
      await assertNoMadeStands(doc, gone);
    if (!hasCosts) return [];
    return (await stepsBefore(doc, gone, asking)).first
      .map((d) => ({ schemaName: d.referenceType, name: d.referenceName }))
      .filter((d) => !gone.has(idOf(d)));
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    const first = namedBy(error)?.filter((d) => !gone.has(idOf(d)));
    if (first?.length) return first;
    throw stop(doc, 'other', error.message);
  }
}

/** Ends the list where `doc` can't be cancelled, whatever goes before it. */
async function assertCanGo(fyo: Fyo, doc: Doc): Promise<void> {
  const { lockDate } = await getPeriodLock(fyo);
  if (lockDate && stepOf(doc).date <= lockDate) throw stop(doc, 'closed');
  if (doc.schemaName === (SalesInvoice as string)) throw stop(doc, 'customer');
  if (doc.schemaName === (PurchaseInvoice as string)) {
    const paid = (await (doc as Invoice).getLinkedPayments()).filter(
      (p) => p.submitted && !p.cancelled
    );
    if (paid.length)
      throw stop(doc, 'paid', paid.map((p) => p.name).join(', '));
  }
  try {
    await assertNotClearedByBankLine(doc);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    throw stop(doc, 'bank');
  }
}

/**
 * Whether `d` can be cancelled as it is, with `gone` cancelled. `asking`: who
 * is being asked already; one of those waits for this answer, so it can't.
 */
export async function canGoNow(
  fyo: Fyo,
  d: DocumentRef,
  gone: Set<string>,
  asking: Set<string>
): Promise<boolean> {
  if (asking.has(idOf(d))) return false;
  const doc = await fyo.doc.getDoc(d.schemaName, d.name, {
    skipDocumentCache: true,
  });
  try {
    await assertCanGo(fyo, doc);
    return !(await firstFor(doc, gone, new Set([...asking, idOf(d)]))).length;
  } catch (error) {
    if (error instanceof Ended) return false;
    throw error;
  }
}

export async function cancelOrder(doc: Doc): Promise<CancelOrder> {
  const { fyo } = doc;
  const gone = new Set<string>();
  const steps: CancelStep[] = [];
  let asked = 0;
  const clear = async (d: Doc, under: string[]): Promise<void> => {
    for (;;) {
      if (++asked > MOST_ASKED || steps.length > MOST_TO_CANCEL)
        throw stop(doc, 'many');
      const [next] = await firstFor(d, gone);
      if (!next) return;
      const id = idOf(next);
      if (under.includes(id)) throw stop(d, 'other');
      const it = await fyo.doc.getDoc(next.schemaName, next.name, {
        skipDocumentCache: true,
      });
      if (!it.submitted) throw new Ended({ draft: next });
      await assertCanGo(fyo, it);
      await clear(it, [...under, id]);
      gone.add(id);
      steps.push(stepOf(it));
    }
  };
  try {
    await assertCanGo(fyo, doc);
    await clear(doc, [sourceOf(doc.schemaName, String(doc.name))]);
    return { steps, keeps: (await stepsBefore(doc, gone)).keeps };
  } catch (error) {
    if (error instanceof Ended) return error.at;
    throw error;
  }
}
