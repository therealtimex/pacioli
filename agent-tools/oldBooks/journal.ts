/**
 * Issue 309, third step: the old journal's vouchers of a period, each with
 * the entry that an import made of it. The import tied the two by the
 * voucher's own content, so the same journal is needed: one that was changed
 * since has other vouchers, and nothing is matched by guessing.
 */
import type { Fyo } from 'fyo';
import { parseCsv } from 'models/bank/csv';

import { ZERO, abs } from '../decimal';
import { JOURNAL_ENTRY } from '../helpers';
import { parseNkc } from '../imports/nkc';
import { AGENT_IMPORT_RECORD } from '../imports/records';
import { dayOf } from './books';
import type { Lines, OldVoucher, PostedEntry } from './causes';

export interface OldJournal {
  vouchers: OldVoucher[];
  /** Those of other days: not compared. */
  outside: OldVoucher[];
  /** Rows with an amount that belong to no voucher. */
  unreadable: { row: number; message: string }[];
  elsewhere: Map<string, Pick<PostedEntry, 'document' | 'schema' | 'date'>>;
}

export async function readOldJournal(
  fyo: Fyo,
  content: string,
  delimiter: string,
  from: string,
  to: string
): Promise<OldJournal> {
  const parsed = parseNkc(parseCsv(content, delimiter));
  const madeOf = new Map(
    (
      (await fyo.db.getAllRaw(AGENT_IMPORT_RECORD, {
        fields: ['sourceKey', 'referenceName'],
        filters: { source: 'nkc', referenceType: JOURNAL_ENTRY },
      })) as { sourceKey: string; referenceName: string }[]
    ).map((r) => [r.sourceKey, r.referenceName])
  );
  const entries = new Map(
    (
      (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
        fields: ['name', 'date', 'submitted', 'cancelled'],
      })) as Record<string, unknown>[]
    ).map((r) => [String(r.name), r])
  );

  const isInside = (v: { voucherDate: string }) =>
    v.voucherDate >= from && v.voucherDate <= to;
  const elsewhere: OldJournal['elsewhere'] = new Map();
  const outside: OldVoucher[] = [];
  const vouchers: OldVoucher[] = [];
  for (const v of parsed.vouchers) {
    const lines: Lines = new Map();
    for (const { account, amount } of v.rows) {
      const was = lines.get(account) ?? { debit: ZERO, credit: ZERO };
      lines.set(
        account,
        amount > ZERO
          ? { ...was, debit: was.debit + amount }
          : { ...was, credit: was.credit + abs(amount) }
      );
    }
    const document = madeOf.get(v.sourceKey) ?? null;
    const entry = document === null ? undefined : entries.get(document);
    const state =
      document === null
        ? 'notImported'
        : !entry
        ? 'gone'
        : entry.cancelled
        ? 'cancelled'
        : entry.submitted
        ? 'posted'
        : 'draft';
    if (isInside(v) && document !== null && entry && state === 'posted') {
      const date = dayOf(entry.date);
      if (date < from || date > to)
        elsewhere.set(document, { document, schema: JOURNAL_ENTRY, date });
    }
    (isInside(v) ? vouchers : outside).push({
      no: v.voucherNo,
      date: v.voucherDate,
      description: v.description,
      rows: v.rows.map((r) => r.row),
      lines,
      refusal: v.refusal?.message ?? null,
      state,
      document,
    });
  }
  return {
    vouchers,
    outside,
    unreadable: [
      ...new Map(
        [...parsed.badRows, ...parsed.unassignedRows].map((r) => [r.row, r])
      ).values(),
    ].sort((a, b) => a.row - b.row),
    elsewhere,
  };
}
