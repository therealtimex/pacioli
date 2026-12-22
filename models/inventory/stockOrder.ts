/**
 * Pacioli (issue 184): the one order the stock ledger is read in. What an
 * outflow costs depends on it, so every reader takes it from here.
 *
 * By calendar day. Within a day:
 * 1. entries posted before this file was updated to days, in the order they
 *    had then: by their stored moment, then as posted. Their costs were
 *    worked out in it;
 * 2. entries posted since, as posted. They hold their day and no time.
 *
 * The stored text can't tell the two apart (on a computer in UTC they look
 * the same), so the update's time does: when the patch below ran in this
 * file. A new company has it from its first minute, so all its entries are
 * in posting order.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { QueryFilter } from 'utils/db/types';
import { storedCalendarDate } from 'utils/dates';

/** The patch whose run is the update's time (backend/patches/index.ts). */
export const STOCK_DATES_BY_DAY = 'stockDatesByDay184';

type Row = Record<string, unknown>;
export type InOrder<T> = T & { calendarDate: string };

const ms = (v: unknown) =>
  v instanceof Date ? v.getTime() : Date.parse(String(v ?? ''));

/**
 * `rows` in that order. Give them by stored date, then created, then name,
 * with `created` and `name` in each. `updatedAt`: when the file was updated,
 * null where it never was (then every row keeps the old order).
 * A row marked `pending` isn't posted yet: after all others of its day.
 */
export function inStockOrder<T extends Row>(
  rows: T[],
  updatedAt: string | null
): InOrder<T>[] {
  const update = updatedAt === null ? NaN : ms(updatedAt);
  return rows
    .map((r, i) => {
      const at = ms(r.created);
      const since = at >= update;
      return {
        r,
        i,
        day: storedCalendarDate(r.date as string) ?? '',
        group: r.pending ? 2 : since ? 1 : 0,
        // Old rows, and pending ones, stay as given.
        at: since && !r.pending ? at : 0,
      };
    })
    .sort(
      (a, b) =>
        (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) ||
        a.group - b.group ||
        a.at - b.at ||
        a.i - b.i
    )
    .map(({ r, day }) => ({ ...r, calendarDate: day }));
}

/**
 * Whether `a` was posted before `b` (rows with `created`), whatever their
 * dates. Not when either time can't be read.
 */
export const postedBefore = (a: Row, b: Row): boolean =>
  ms(a.created) < ms(b.created);

/** When this file was updated to days; null: it wasn't. */
export async function stockDatesUpdatedAt(fyo: Fyo): Promise<string | null> {
  const [run] = (await fyo.db.getAllRaw(ModelNameEnum.PatchRun, {
    fields: ['created'],
    filters: { name: STOCK_DATES_BY_DAY },
  })) as { created?: string }[];
  return run?.created ?? null;
}

/** Stock ledger entries with `fields`, in that order. */
export async function stockEntriesInOrder(
  fyo: Fyo,
  fields: string[],
  filters: QueryFilter = {}
): Promise<InOrder<Row>[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.StockLedgerEntry, {
    fields: [...new Set([...fields, 'name', 'date', 'created'])],
    filters,
    orderBy: ['date', 'created', 'name'],
    order: 'asc',
  })) as Row[];
  return inStockOrder(rows, await stockDatesUpdatedAt(fyo));
}
