/**
 * Declared imports on the purchase list (Vietnam, issue 403): the customs
 * slips by the return they are on, and what the bills on the list have of the
 * same goods, so that the list adds up to [23] and [24] of the return.
 */
import type { Fyo } from 'fyo';
import { formatUnits, parseUnits, ZERO } from '../decimal';
import { billedOf, customsToday } from './customs';
import type { FiledReturn } from './filedReturns';

export interface ImportRow {
  declaration: string;
  declaredOn: string;
  party: string;
  /** Null: no VAT at import, so there is no slip. */
  slip: string | null;
  /** The day from which it can be deducted. */
  day: string;
  /** The return it is on. */
  period: string | null;
  net: string;
  vat: string;
}
export interface ListedImports {
  rows: ImportRow[];
  net: string;
  vat: string;
  /** In the net of the bills on this list, and in `net` or on another return. */
  onBills: string;
  /** The list with them: [23] and [24], for a whole filing period. */
  total: { net: string; vat: string };
  note: string;
}

export const LISTED_IMPORTS_NOTE =
  'Imports with a customs declaration count by the VAT slip, on the return in `period`, with the value from the declaration. `onBills` is what the bills in this list have for the same goods, also when their slip is on another return: it is taken off in `total`, so nothing counts twice. Ask for whole filing periods: a slip is listed when the first day of its return is in the dates asked for.';

/** Undefined where no import has been declared, or none touches the list. */
export async function listedImports(
  fyo: Fyo,
  filed: FiledReturn[],
  { from, to }: { from: string; to: string },
  list: {
    rows: { invoice: string; net: string }[];
    total: { net: string; vat: string };
  }
): Promise<ListedImports | undefined> {
  const customs = await customsToday(fyo, filed);
  if (!customs) return undefined;
  const here = customs.on(from, to);
  const onBills = await billedOf(fyo, customs, list);
  const rows = [
    ...here.slips.map((s) => ({
      declaration: s.declaration.number,
      declaredOn: s.declaration.date,
      party: s.declaration.party,
      slip: s.slipNo,
      day: s.day,
      period: 'on' in s.place ? s.place.on : null,
      net: formatUnits(s.value),
      vat: formatUnits(s.vat),
    })),
    ...here.free.map(({ declaration: d, value }) => ({
      declaration: d.number,
      declaredOn: d.date,
      party: d.party,
      slip: null,
      day: d.date,
      period: null,
      net: formatUnits(value),
      vat: formatUnits(ZERO),
    })),
  ].sort(
    (a, b) =>
      a.day.localeCompare(b.day) || a.declaration.localeCompare(b.declaration)
  );
  if (!rows.length && onBills === ZERO) return undefined;
  const u = (text: string) => parseUnits(text) ?? ZERO;
  return {
    rows,
    net: formatUnits(here.value),
    vat: formatUnits(here.vat),
    onBills: formatUnits(onBills),
    total: {
      net: formatUnits(u(list.total.net) - onBills + here.value),
      vat: formatUnits(u(list.total.vat) + here.vat),
    },
    note: LISTED_IMPORTS_NOTE,
  };
}
