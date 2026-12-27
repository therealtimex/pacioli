/**
 * Issue 319: a return of an invoice or a bill that is spread over months, on
 * the return's own approval, when it leaves a schedule with more booked than
 * is left: how much, and that "Prepaid and deferred" says after it posts what
 * is still to correct. Whoever approved the return didn't see it there.
 *
 * Read live, for display only: not in contentHash, the snapshot or the
 * signature. Month end has the same until it is corrected (`returned` of
 * allocationStates, those with `toCorrect`).
 *
 * Also schedules made from a journal entry linked to the invoice or bill
 * (linkedSchedules.ts), each with its `entry`.
 */
import type { Doc } from 'fyo/model/doc';
import { bookedPastReturn } from 'models/allocations/allocations';
import type { ReturnedSource } from 'models/allocations/allocations';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { linkedSchedulesNote } from './linkedSchedules';
import { dateToISO } from './money';
import { postingOf } from './postingPreview';
import type { PostingLine } from './postingPreview';
import type { ReturnedMonthsView } from './viewTypes';

const INVOICES: string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

export async function returnedMonthsNote(
  doc: Doc
): Promise<ReturnedMonthsView[] | null> {
  const all = [
    ...((await ownSchedules(doc)) ?? []),
    ...((await linkedSchedulesNote(doc)) ?? []),
  ];
  return all.length ? all : null;
}

async function ownSchedules(doc: Doc): Promise<ReturnedMonthsView[] | null> {
  const { fyo } = doc;
  const type = doc.schemaName;
  if (!INVOICES.includes(type) || !doc.returnAgainst || doc.cancelled)
    return null;
  const source = String(doc.returnAgainst);
  const spread = await fyo.db.getAllRaw(ModelNameEnum.AllocationSchedule, {
    fields: ['name'],
    filters: { sourceType: type, sourceName: source },
    limit: 1,
  });
  if (!spread.length) return null;
  let lines: PostingLine[];
  try {
    lines = await postingOf(doc);
  } catch {
    // It can't post as it is: the approval says that by itself.
    return null;
  }
  const amount = (prepaid: boolean, account: string): Money => {
    const net = lines
      .filter((l) => l.account === account)
      .reduce((a, l) => a.add(l.debit).sub(l.credit), fyo.pesa(0));
    return prepaid ? net.neg() : net;
  };
  const found = await bookedPastReturn(fyo, {
    type,
    source,
    name: String(doc.name ?? ''),
    date: dateToISO(doc.date) ?? '',
    amount,
  });
  return found.length
    ? found.map((x) => ({
        schedule: x.schedule,
        source: { schemaName: type, name: source },
        words: x.words,
      }))
    : null;
}

/** Month end: the schedules with months still to take back; absent if none. */
export function returnedMonthsOut(
  list: ReturnedSource[],
  limit: number
): { returnedMonths?: ReturnedMonthsView[] } {
  const open = list.filter((x) => x.toCorrect);
  return open.length
    ? {
        returnedMonths: open.slice(0, limit).map((x) => ({
          schedule: x.schedule,
          source: x.source,
          returns: x.returns.map((r) => r.name),
          words: x.words,
        })),
      }
    : {};
}
