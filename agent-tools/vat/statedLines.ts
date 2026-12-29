/**
 * Issue 455: [37] and [38] of a return as the owner stated them on the VAT
 * return page, each the whole line. One signed entry of the approver's log
 * (setVatLines.ts); the last one for a period counts. Pacioli never changes a
 * figure in it, and the books, [22] and the filed returns don't read it.
 *
 * An entry that today's key didn't sign isn't counted, but it is named: that a
 * figure can't be checked isn't the same as that there is none.
 */
import type { Fyo } from 'fyo';
import { companyTimeZoneSync, dateIn } from 'models/companyTimeZone';
import { parseUnits, Units } from '../decimal';
import {
  ACTION_SIGNED_FIELDS,
  actionRowVerifies,
  APPROVER_ACTION,
} from '../selfApproval';
import { keyOf } from '../signInEnd';
import type { NamedFor, NamedLine } from './namedLines';

/** The act's name in the approver's log. */
export const SET_VAT_LINES = 'set_vat_lines';

export interface StatedDetail {
  period: string;
  /** In whole đồng; 0 is an answer, null is none. Both null: taken back. */
  lines: Record<NamedLine, string | null>;
  /** What Pacioli named for them then, as if nothing had been stated. */
  namedThen: NamedFor[];
}
export interface StatedLines extends StatedDetail {
  actionId: string;
  by: string;
  reason: string;
  /** The company's day, YYYY-MM-DD. */
  savedOn: string | null;
  /** It can't be checked with today's key, so it isn't counted. */
  unchecked?: true;
}

type Row = Record<string, unknown>;
const placeOf = (id: string) => Number(/-(\d+)$/.exec(id)?.[1] ?? 0);

function readRow(
  row: Row,
  key: string | null,
  timeZone: string
): StatedLines | null {
  let detail: StatedDetail;
  try {
    detail = (JSON.parse(String(row.detail)) as { stated: StatedDetail })
      .stated;
    if (typeof detail.period !== 'string' || !detail.lines) return null;
  } catch {
    return null; // Damaged: it doesn't say of which period it is.
  }
  const at = new Date(row.created as string);
  const isChecked = !!key && actionRowVerifies(key, row);
  return {
    ...detail,
    actionId: String(row.name),
    by: String(row.approverId),
    reason: String(row.reason ?? ''),
    savedOn: Number.isNaN(at.getTime()) ? null : dateIn(at, timeZone),
    ...(isChecked ? {} : { unchecked: true as const }),
  };
}

/** By period, the last entry; one that takes the figures back leaves none. */
export async function statedLines(fyo: Fyo): Promise<Map<string, StatedLines>> {
  const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: [...ACTION_SIGNED_FIELDS, 'created'],
    filters: { action: SET_VAT_LINES },
  })) as Row[];
  if (!rows.length) return new Map();
  const key = keyOf(fyo);
  const { timeZone } = companyTimeZoneSync(fyo);
  const last = new Map<string, StatedLines>();
  for (const x of rows
    .flatMap((r) => readRow(r, key, timeZone) ?? [])
    .sort((a, b) => placeOf(a.actionId) - placeOf(b.actionId)))
    last.set(x.period, x);
  for (const [period, x] of last)
    if (x.lines['37'] === null && x.lines['38'] === null && !x.unchecked)
      last.delete(period);
  return last;
}

/** What counts of it for a line; null: nothing is stated that counts. */
export const statedFor = (
  x: StatedLines | undefined,
  line: NamedLine
): Units | null =>
  !x || x.unchecked || x.lines[line] === null
    ? null
    : parseUnits(x.lines[line]) ?? null;
