/**
 * A goods receipt with bills: what has to be cancelled before it, in one list.
 * Its cancel was refused three times, one after the other: for the goods that
 * went on, for the bill, and then for the bill's debit note. The list is
 * worked out by the documents' own checks (models/inventory/cancelOrder.ts).
 *
 * It says so only where a posted bill made from the receipt stands, and that
 * refuses the cancel as before: nothing else is refused, and nothing allowed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { cancelOrder } from 'models/inventory/cancelOrder';
import type { CancelOrder, CancelStep } from 'models/inventory/cancelOrder';
import { creditFirst } from 'models/inventory/creditFirst';
import type { CreditFirst } from 'models/inventory/creditFirst';
import { discountGoes, withLostDiscount } from 'models/inventory/billDiscount';
import {
  ANOTHER_WAY,
  BILLS_FILED,
  NO_METHOD,
  whyItKeeps,
} from 'models/inventory/costsTaken';
import type { KeepsCost } from 'models/inventory/costsTaken';
import { inOneRead } from 'models/inventory/readOnce';
import { postedInvoicesFrom } from 'models/inventory/stockLinkChecks';
import { withCheck } from './creditCheck';
import type { CreditCheck } from './creditCheck';
import { AgentToolError } from './errors';
import { rejectedCancels } from './rejectedCancels';

const RECEIPT = 'PurchaseReceipt';
const BILL = 'PurchaseInvoice';
// It claims no more than that: whether there is none isn't known.
const NOT_BY_CANCELLING = 'Pacioli found no cancels that put this right:';
/** Goods sold, used or moved since. */
const WENT_OUT = ['Shipment', 'StockMovement'];

const kindOf = (s: Pick<CancelStep, 'schemaName' | 'isReturn'>) => {
  if (!s.isReturn) return '';
  if (s.schemaName === BILL) return ', a debit note';
  return s.schemaName === RECEIPT
    ? ', a goods return'
    : ', goods your customer brought back';
};
const named = (s: CancelStep) =>
  `${s.schemaName} ${s.name} (${s.date}${kindOf(s)})`;

/** The first of `steps` whose cancel was asked for before and rejected. */
async function rejectedBefore(fyo: Fyo, steps: CancelStep[]) {
  const { listApprovalRecords } = await import('./approvals');
  for (const s of steps) {
    const { schemaName, name } = s;
    const of = { schemaName, name, action: 'cancel' as const };
    if (rejectedCancels(await listApprovalRecords(fyo, of)).length) return s;
  }
  return null;
}

const ACCOUNTANT = 'Cancel nothing, and ask the accountant.';

function whyNoList(at: Exclude<CancelOrder, { keeps: unknown }>): string {
  if ('draft' in at)
    return (
      `Ask the Human whether the draft ${at.draft.schemaName} ` +
      `${at.draft.name} can be discarded; if it is needed, it can be drafted ` +
      `again afterwards. While it is there, not all that stands on this can ` +
      `be cancelled. Once it is gone, ask for this cancel again; it says ` +
      `then what comes next.`
    );
  const { by, words } = at.stop;
  if (by === 'many')
    return `Too many documents would have to be cancelled and entered again. ${ACCOUNTANT}`;
  const later =
    'Cancel nothing yet, and ask the accountant whether it is worth it';
  if (by === 'bank')
    return (
      `${named(at.stop)} is matched with a line of a bank statement. ` +
      `${later}: the match would have to be taken back first.`
    );
  if (by === 'paid')
    return (
      `${named(at.stop)} is paid (${words}). ${later}: the payment would ` +
      `have to be cancelled first, and entered again afterwards.`
    );
  const why = {
    closed: 'is in a closed period.',
    customer: 'stands in the way, and your customer may have it already.',
    other: `can't be cancelled${words ? `: "${words}"` : '.'}`,
  }[by];
  return `${NOT_BY_CANCELLING} ${named(at.stop)} ${why} ${ACCOUNTANT}`;
}

/**
 * The first bill of `steps` that is dated in a month or quarter whose VAT
 * return is recorded as filed. Entered again after that, the next return
 * would name it as one that was missed, and its VAT could be deducted twice.
 */
async function onFiledReturn(fyo: Fyo, steps: CancelStep[]) {
  const bills = steps.filter((s) => s.schemaName === BILL);
  if (!bills.length) return null;
  const { filedReturns } = await import('./vat/filedReturns');
  const { all } = await filedReturns(fyo);
  for (const bill of bills) {
    const filed = all.find((r) => r.from <= bill.date && bill.date <= r.to);
    if (filed)
      return (
        `${NOT_BY_CANCELLING} ${named(bill)} is dated in ${filed.period}, ` +
        `and the VAT return for that is recorded as filed. ${ACCOUNTANT}`
      );
  }
  return null;
}

/** The list, then all that has to be known before the first of it goes. */
async function theList(
  fyo: Fyo,
  steps: CancelStep[],
  keeps: KeepsCost[],
  credit: CreditFirst
): Promise<string> {
  const one = steps.length === 1;
  const discounts = await withLostDiscount(
    fyo,
    steps.filter((s) => s.schemaName === BILL).map((s) => s.name)
  );
  const soldSince =
    keeps.length || steps.some((s) => WENT_OUT.includes(s.schemaName));
  // What decides whether any of it should go comes before the list: whoever
  // works from the top would have begun by then.
  return [
    'Ask the Human before you ask for any cancel.',
    ...(credit ? [credit.words] : []),
    ...(soldSince
      ? [
          `Is it only the price? Then don't cancel sold goods for it: ask the ` +
            `accountant.`,
        ]
      : []),
    BILLS_FILED,
    ...(discounts.length ? [discountGoes(discounts), NO_METHOD] : []),
    ...(steps.length > 5 ? [ANOTHER_WAY] : []),
    ...(keeps.length
      ? [
          `${keeps.length} later ${
            keeps.length > 1
              ? 'documents keep their cost'
              : 'document keeps its cost'
          } in any case: ${keeps.map(whyItKeeps).join('; ')}.`,
        ]
      : []),
    `Otherwise, first cancel ${one ? '' : 'these, in this order: '}${steps
      .map(named)
      .join(', ')}. Then cancel this one. Ask for each cancel once the one ` +
      `before it is cancelled: each needs its own approval.`,
    `Then enter this one as it should be, if the goods did come, and after ` +
      (one
        ? `it the bill, if it still holds: each with its own date, the bill `
        : `it what still holds of the others, the earliest first: each with ` +
          `its own date, the bills `) +
      `with the supplier's same number.`,
  ].join(' ');
}

/** What the refusal has as data, for the words around it (postingTrial.ts). */
export interface WayFirst {
  /** All that goes before it, in an order that works. */
  cancelFirst?: (CancelStep & CreditCheck)[];
  /** What to check before the first of them; it has it as well. */
  checkFirst?: string;
  /** The draft that has to go before a list can be worked out. */
  discardFirst?: { schemaName: string; name: string };
  /** The list, or why there is none, and what to do. */
  way: string;
}

async function wayFirst(fyo: Fyo, doc: Doc): Promise<WayFirst> {
  try {
    const order = await cancelOrder(doc);
    if (!('steps' in order))
      return {
        ...('draft' in order ? { discardFirst: order.draft } : {}),
        way: whyNoList(order),
      };
    const { steps, keeps } = order;
    const rejected = await rejectedBefore(fyo, steps);
    if (rejected)
      return {
        way:
          `The cancel of ${named(rejected)} was asked for before, and ` +
          `rejected. Cancel nothing, and ask who decides whether all of it ` +
          `should go.`,
      };
    const filed = await onFiledReturn(fyo, steps);
    if (filed) return { way: filed };
    const credit = await creditFirst(fyo, steps);
    return {
      cancelFirst: withCheck(steps, credit),
      ...(credit ? { checkFirst: credit.words } : {}),
      way: await theList(fyo, steps, keeps, credit),
    };
  } catch (error) {
    // The cancel is refused for its bills whatever happens here.
    return {
      way:
        `Pacioli couldn't work out what has to be cancelled first ` +
        `(${error instanceof Error ? error.message : String(error)}). ` +
        ACCOUNTANT,
    };
  }
}

export const hasPostedBills = async (doc: Doc) =>
  doc.schemaName === RECEIPT &&
  (await postedInvoicesFrom(doc.fyo, doc)).length > 0;

/** Refuses a receipt's cancel while bills made from it stand. */
export async function assertReceiptWithoutBills(
  fyo: Fyo,
  doc: Doc
): Promise<void> {
  if (!(await hasPostedBills(doc))) return;
  const bills = await postedInvoicesFrom(fyo, doc);
  const first = await inOneRead(fyo, () => wayFirst(fyo, doc));
  const why =
    `${RECEIPT} ${String(doc.name)} has ${
      bills.length > 1 ? 'posted bills' : 'a posted bill'
    } made from it (${bills.join(', ')}); cancelling it would leave ` +
    `${bills.length > 1 ? 'them' : 'that bill'} billing goods sent back.`;
  throw new AgentToolError(
    'CONFLICT',
    `${why} Nothing was cancelled. ${first.way}`,
    {
      field: 'name',
      invoices: bills.map((name) => ({
        ...{ schemaName: BILL, name, status: 'Posted' },
      })),
      // What a page shows: it names the documents of a way itself.
      words:
        first.cancelFirst || first.discardFirst ? why : `${why} ${first.way}`,
      ...first,
    }
  );
}
