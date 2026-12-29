/**
 * Issue 427: VAT on sales on accounts below 33311, such as 33311-01, counts
 * since the update of this file, and no earlier version put it on a return.
 * This says how much of it a period has from sales that were posted up to a
 * row of the ledger: up to the record of its return, or up to the update.
 *
 * Sales and their credit notes, as the return reads them. One posted later is
 * new to the return anyway, with all its VAT.
 */
import type { Fyo } from 'fyo';
import { heldTaxMovesOf } from 'models/baseModels/Invoice/heldTax';
import type { HeldTaxRow } from 'models/baseModels/Invoice/heldTaxRows';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { parseUnits, Units, ZERO } from '../decimal';
import { ledgerDateToISO } from '../money';
import { updatedTo, VAT_BELOW_RULES } from '../vatReturnChanges';

/** VAT of one sale; below zero on a credit note. */
export interface SaleBelow33311 {
  name: string;
  date: string;
  /** In the books' currency. */
  vat: Units;
  /** The ledger row that took it back. */
  goneAt?: number;
}

const SALE = ModelNameEnum.SalesInvoice;
/** Its key among the lines that a record keeps; without it: of before. */
export const BELOW = 'below33311';
const LEDGER = ModelNameEnum.AccountingLedgerEntry;
/** At most this many names in one question to the database. */
const NAMES = 500;
const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

export interface Below33311 {
  /** Posted by then, and still in the books. */
  still: SaleBelow33311[];
  /** In the books by then, and cancelled since. */
  gone: SaleBelow33311[];
}

export async function salesBelow33311(
  fyo: Fyo,
  span: { from: string; to: string },
  /** The number of the last ledger row that counts. */
  upTo: number,
  /** 33311 first, then those below it. */
  outputs: string[],
  held: HeldTaxRow[]
): Promise<Below33311> {
  const [main, ...below] = outputs;
  if (!below.length) return { still: [], gone: [] };
  const read = new Set(outputs);
  const under = new Set(below);
  /** By what a sale's tax waits on, and for which account. */
  const moved = (holding: string, releasedTo: string, vat: Units): Units => {
    // Held elsewhere for one of these accounts: on no return before either.
    if (!read.has(holding) && under.has(releasedTo)) return vat;
    // Held on one of these for 33311 itself: earlier versions counted it.
    if (under.has(holding) && releasedTo === main) return -vat;
    return ZERO;
  };
  const holdings = (
    (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['account'],
      filters: { payment_account: ['in', below] },
    })) as { account: string }[]
  ).map((d) => d.account);
  const rows = (
    (await fyo.db.getAllRaw(LEDGER, {
      fields: [
        'name',
        'date',
        'account',
        'debit',
        'credit',
        'referenceName',
        'reverted',
        'reverts',
      ],
      filters: {
        account: ['in', [...new Set([...below, ...holdings])]],
        referenceType: SALE,
        date: span.from
          ? ['>=', span.from, '<=', `${span.to}T23:59:59.999Z`]
          : ['<=', `${span.to}T23:59:59.999Z`],
      } as never,
    })) as Record<string, unknown>[]
  ).filter((r) => !r.reverts && Number(r.name) <= upTo);
  const back = rows
    .filter((r) => Number(r.reverted))
    .map((r) => String(r.name));
  /** Taken back after that row: it was in the books then. */
  const since = new Map<string, number>();
  for (let i = 0; i < back.length; i += NAMES)
    for (const r of (await fyo.db.getAllRaw(LEDGER, {
      fields: ['name', 'reverts'],
      filters: { reverts: ['in', back.slice(i, i + NAMES)] },
    })) as Record<string, unknown>[])
      if (Number(r.name) > upTo) since.set(String(r.reverts), Number(r.name));

  const still = new Map<string, SaleBelow33311>();
  const gone = new Map<string, SaleBelow33311>();
  for (const r of rows) {
    const isGone = !!Number(r.reverted);
    if (isGone && !since.has(String(r.name))) continue;
    const all = isGone ? gone : still;
    const name = String(r.referenceName);
    const its = all.get(name) ?? {
      name,
      date: ledgerDateToISO(r.date) ?? '',
      vat: ZERO,
    };
    if (under.has(String(r.account))) its.vat += u(r.credit) - u(r.debit);
    if (isGone) its.goneAt = since.get(String(r.name));
    all.set(name, its);
  }
  // Debit less credit on the holding account, so a sale's is below zero.
  for (const r of held) {
    const its = r.schemaName === SALE ? still.get(r.name) : undefined;
    if (its) its.vat += moved(r.holding, r.releasedTo, -u(r.amount));
  }
  // The held rows have live documents only.
  for (const its of gone.values()) {
    const sale = (await fyo.doc.getDoc(SALE, its.name)) as Invoice;
    for (const m of await heldTaxMovesOf(fyo, sale))
      its.vat += moved(m.account, m.payment_account, u(m.amount));
  }
  const sorted = (all: Map<string, SaleBelow33311>) =>
    [...all.values()]
      .filter((x) => x.vat !== ZERO)
      .sort(
        (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
      );
  return { still: sorted(still), gone: sorted(gone) };
}

export const vatBelow = (all: SaleBelow33311[]): Units =>
  all.reduce((n, x) => n + x.vat, ZERO);

/**
 * When this file began to count it: the day, and the last ledger row there was
 * then. Null: nothing was posted before, as in a file made since.
 */
export async function belowSince(
  fyo: Fyo
): Promise<{ day: string; upTo: number } | null> {
  const updated = await updatedTo(fyo, VAT_BELOW_RULES);
  if (!updated) return null;
  const [last] = (await fyo.db.getAllRaw(LEDGER, {
    fields: ['name'],
    filters: { created: ['<', updated.toISOString()] },
    orderBy: 'name',
    order: 'desc',
    limit: 1,
  })) as { name: string }[];
  if (!last) return null;
  const { timeZone } = await companyTimeZone(fyo);
  return { day: dateIn(updated, timeZone), upTo: Number(last.name) };
}
