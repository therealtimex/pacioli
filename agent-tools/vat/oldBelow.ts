/**
 * Issue 427: VAT on sales on accounts below 33311, such as 33311-01, counts
 * since the update of this file. Whether the returns filed before had it is
 * nowhere in the books, and the credit of every later return goes by it. So
 * where a period from before the update has an entry on such an account, [22]
 * of a later one never comes from the books: only from a return recorded as
 * filed, or as stated. Until then it has no value.
 *
 * By the rows, not by their sum: a sale and its credit note, or one that was
 * cancelled, can each have been on a return.
 */
import type { Fyo } from 'fyo';
import { heldTaxMovesOf } from 'models/baseModels/Invoice/heldTax';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { parseUnits, Units, ZERO } from '../decimal';
import { addDays, ledgerDateToISO } from '../money';
import { belowSince } from './below33311';

const LEDGER = ModelNameEnum.AccountingLedgerEntry;

/**
 * The first day of each period that ended before the update and has an entry
 * on an account below 33311 that was posted by then, the earliest first. One
 * entered since for such a period is late, as on 33311 itself.
 */
export async function oldBelowPeriods(
  fyo: Fyo,
  /** 33311 first, then those below it. */
  outputs: string[],
  held: HeldTaxRow[],
  periodStart: (day: string) => string
): Promise<string[]> {
  const below = outputs.slice(1);
  const since = below.length ? await belowSince(fyo) : null;
  if (!since) return [];
  /** The period of the update itself ends after it. */
  const until = periodStart(since.day);
  const before = ['<', addDays(until, 1)];
  const rows = (
    (await fyo.db.getAllRaw(LEDGER, {
      fields: [
        ...['name', 'date', 'debit', 'credit', 'reverts'],
        ...['referenceType', 'referenceName'],
      ],
      filters: { account: ['in', below], date: before } as never,
    })) as Row[]
  ).filter((r) => Number(r.name) <= since.upTo);
  const waiting = held.filter((r) => below.includes(r.releasedTo));
  const isLate = await postedAfter(
    fyo,
    waiting.map((r) => r.name),
    since.upTo
  );
  const waits = await onlyWaiting(fyo, rows, outputs, held);
  const days = [
    ...rows
      .filter((r) => !waits.has(refOf(r)))
      .map((r) => ledgerDateToISO(r.date) ?? ''),
    // Waiting elsewhere for one of them: it counts with its invoice.
    ...waiting.filter((r) => !isLate.has(r.name)).map((r) => r.date),
    ...(await cancelledHeld(fyo, below, before, since.upTo)),
  ].filter((day) => day && day < until);
  return [...new Set(days.map(periodStart))].sort();
}

/** Those of these documents that have an entry after a row of the ledger. */
async function postedAfter(
  fyo: Fyo,
  names: string[],
  upTo: number
): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < names.length; i += 500)
    for (const r of (await fyo.db.getAllRaw(LEDGER, {
      fields: ['name', 'referenceName', 'reverts'],
      filters: { referenceName: ['in', names.slice(i, i + 500)] },
    })) as Row[])
      if (!r.reverts && Number(r.name) > upTo) out.add(String(r.referenceName));
  return out;
}

type Row = Record<string, unknown>;
const refOf = (r: Row) =>
  `${String(r.referenceType)}/${String(r.referenceName)}`;
const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;
const size = (x: Units) => (x < ZERO ? -x : x);

/**
 * Sales, and what was paid of them, whose tax only waits on these accounts for
 * 33311 itself: every version counted it, as if it waited elsewhere.
 */
async function onlyWaiting(
  fyo: Fyo,
  rows: Row[],
  [main, ...below]: string[],
  held: HeldTaxRow[]
): Promise<Set<string>> {
  const out = new Set<string>();
  const templates = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['account'],
    filters: { account: ['in', below], payment_account: main },
    limit: 1,
  })) as unknown[];
  if (!templates.length) return out;
  /** As each was posted, also where it was cancelled since. */
  const posted = new Map<string, Units>();
  for (const r of rows)
    if (!r.reverts)
      posted.set(
        refOf(r),
        (posted.get(refOf(r)) ?? ZERO) + u(r.debit) - u(r.credit)
      );
  const waiting = new Map<string, Units>();
  const add = (of: string, vat: Units) =>
    waiting.set(of, (waiting.get(of) ?? ZERO) + vat);
  for (const r of held)
    if (below.includes(r.holding) && r.releasedTo === main)
      add(`${r.schemaName}/${r.name}`, u(r.amount));
  for (const of of posted.keys()) {
    if (waiting.has(of)) continue;
    // Cancelled, or without such tax: the held rows have live documents only.
    const [type, name] = [of.split('/')[0], of.slice(of.indexOf('/') + 1)];
    if (type === ModelNameEnum.SalesInvoice) {
      const sale = (await fyo.doc.getDoc(type, name)) as Invoice;
      if (sale.isCancelled)
        for (const m of await heldTaxMovesOf(fyo, sale))
          if (below.includes(m.account) && m.payment_account === main)
            add(of, u(m.amount));
    } else if (type === ModelNameEnum.Payment)
      for (const r of (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
        fields: ['amount'],
        filters: {
          ...{ parentSchemaName: type, parent: name, account: main },
          from_account: ['in', below],
        },
      })) as Row[])
        add(of, u(r.amount));
  }
  for (const [of, vat] of waiting) {
    const its = posted.get(of);
    if (its !== undefined && size(its) === size(vat)) out.add(of);
  }
  return out;
}

/** The days of cancelled sales whose tax waited elsewhere for `below`. */
async function cancelledHeld(
  fyo: Fyo,
  below: string[],
  before: string[],
  upTo: number
): Promise<string[]> {
  const holdings = (
    (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['account'],
      filters: { payment_account: ['in', below] },
    })) as { account: string }[]
  ).map((d) => d.account);
  if (!holdings.length) return [];
  const rows = (await fyo.db.getAllRaw(LEDGER, {
    fields: ['name', 'date', 'referenceName'],
    filters: {
      account: ['in', [...new Set(holdings)]],
      referenceType: ModelNameEnum.SalesInvoice,
      reverted: true,
      date: before,
    } as never,
  })) as { name: string; date: unknown; referenceName: string }[];
  const dayOf = new Map(
    rows
      .filter((r) => Number(r.name) <= upTo)
      .map((r) => [r.referenceName, ledgerDateToISO(r.date) ?? ''])
  );
  const out: string[] = [];
  for (const [name, day] of dayOf) {
    const sale = (await fyo.doc.getDoc(
      ModelNameEnum.SalesInvoice,
      name
    )) as Invoice;
    const moves = await heldTaxMovesOf(fyo, sale);
    if (moves.some((m) => below.includes(m.payment_account))) out.push(day);
  }
  return out;
}
