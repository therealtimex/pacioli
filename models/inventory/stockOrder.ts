/**
 * Pacioli (issue 184): the one order the stock ledger is read in. What an
 * outflow costs depends on it, so every reader takes it from here.
 *
 * By calendar day. Within a day:
 * 1. entries posted before this file was updated to days, in the order they
 *    had then: by their stored moment, then as posted. Their costs were
 *    worked out in it;
 * 2. entries posted since, as posted. They hold their day and no time.
 * Before both: the second entry of a pair that moves a bill's part to a later
 * year (issue 301). It gives units their value back before they leave that
 * day, though it is posted after they did.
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

/** Issue 301 (valuation's YearMark), as stored or read. */
const givesBack = (r: Row): boolean => {
  if (Number(r.quantity ?? 0) !== 0) return false;
  let lots = r.lots;
  if (typeof lots === 'string') {
    if (!lots.includes('"year"')) return false;
    try {
      lots = JSON.parse(lots);
    } catch {
      return false;
    }
  }
  return (
    Array.isArray(lots) &&
    lots.some((l: { year?: { part?: string } }) => l.year?.part === 'second')
  );
};

/**
 * Issue 404 (averageRest.ts): whether `lots`, as stored or read, are those of
 * the entry that a goods return at average cost writes beside its units'.
 */
export const isAverageRest = (lots: unknown): boolean => {
  if (typeof lots === 'string') {
    if (!lots.includes('"average"')) return false;
    try {
      lots = JSON.parse(lots);
    } catch {
      return false;
    }
  }
  return (
    Array.isArray(lots) &&
    (lots[0] as { average?: unknown } | undefined)?.average !== undefined
  );
};

/**
 * Issue 404: such an entry goes with its units' entry, which may have been
 * posted in the same moment: before it when it adds value, else after it. So
 * the stock is never worth less than nothing between the two.
 */
function withTheirUnits<T extends Row>(rows: T[]): T[] {
  const rests = rows.filter((r) => isAverageRest(r.lots));
  if (!rests.length) return rows;
  const out = rows.filter((r) => !rests.includes(r));
  const same = (a: Row, b: Row) =>
    a.referenceType === b.referenceType &&
    a.referenceName === b.referenceName &&
    a.item === b.item &&
    a.location === b.location &&
    (a.batch || '') === (b.batch || '');
  for (const r of rests) {
    const its = out.flatMap((x, i) =>
      Number(x.quantity) && same(x, r) ? [i] : []
    );
    const adds = !String(r.value ?? 0).startsWith('-');
    if (its.length) out.splice(adds ? its[0] : its.at(-1)! + 1, 0, r);
    else out.push(r);
  }
  return out;
}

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
  const sorted = rows
    .map((r, i) => {
      const at = ms(r.created);
      const since = at >= update;
      return {
        r,
        i,
        day: storedCalendarDate(r.date as string) ?? '',
        first: givesBack(r) ? 0 : 1,
        group: r.pending ? 2 : since ? 1 : 0,
        // Old rows, and pending ones, stay as given.
        at: since && !r.pending ? at : 0,
      };
    })
    .sort(
      (a, b) =>
        (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) ||
        a.first - b.first ||
        a.group - b.group ||
        a.at - b.at ||
        a.i - b.i
    )
    .map(({ r, day }) => ({ ...r, calendarDate: day }));
  return withTheirUnits(sorted);
}

/** When a row was entered, as a number; undefined for a draft's. */
export function enteredAt(r: object): number | undefined {
  const at = ms((r as { created?: unknown }).created);
  return Number.isNaN(at) ? undefined : at;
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
    fields: [
      ...new Set([
        ...fields,
        ...['name', 'date', 'created', 'quantity', 'lots', 'value'],
        ...['referenceType', 'referenceName', 'item', 'location', 'batch'],
      ]),
    ],
    filters,
    orderBy: ['date', 'created', 'name'],
    order: 'asc',
  })) as Row[];
  return inStockOrder(rows, await stockDatesUpdatedAt(fyo));
}
