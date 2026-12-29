/**
 * Issue 432: payments that Frappe Books recorded on an invoice in a foreign
 * currency. They hold an amount in the company's currency only. Pacioli makes
 * none itself (assertNotForeignInvoice).
 *
 * What they paid in the invoice's currency is worked out at the invoice's own
 * rate. That is exact only when they paid all of it; else it is an estimate,
 * as the file doesn't say at which rate the money came. So it gives way to what
 * Pacioli's own entries paid (`countOldPayments`), and never refuses money.
 *
 * `foreignInvoicePosition` counts them, by `countOldPayments`. An invoice that
 * has one isn't paid again and gets no credit note.
 */
import type { Fyo } from 'fyo';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import type { InvoicePosition } from './foreignInvoice';

export interface OldForeignPayments {
  /** The payments, by name. */
  payments: string[];
  /** Their days, the first one first. */
  days: string[];
  /** What they paid of this invoice, in the company's currency. */
  paid: Money;
  /** The same for each, the first one first; `estimate`: in its currency. */
  each: { payment: string; day: string; paid: Money; estimate: Money }[];
  /** The same in the invoice's currency, at its rate, rounded. */
  paidForeign: Money;
  /** The invoice's total in its currency, and in the company's. */
  total: { foreign: Money; base: Money };
}

/** What is left of an invoice with old payments, by its position. */
export interface LeftBesideOldPayments extends OldForeignPayments {
  /** Still owed in the invoice's currency; 0 when paid, never below. */
  foreign: Money;
  /** The book value left, with posted year-end rates in it. */
  base: Money;
  /**
   * What posted year-end rates have booked too much, as they counted what was
   * paid as open: signed like the book value; 0 without such rates.
   */
  revaluedTooMuch: Money;
}

const decimalsOf = (currency: unknown) =>
  getCurrencyMinorUnit(String(currency))?.decimals ?? 2;

/**
 * The live payments on a foreign invoice, or null without one; with `asOf`
 * (YYYY-MM-DD) those dated on or before it.
 */
export async function oldForeignPayments(
  fyo: Fyo,
  schemaName: string,
  name: string,
  asOf?: string
): Promise<OldForeignPayments | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'amount'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { parent: string; amount: unknown }[];
  if (!rows.length) return null;
  const live = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
        fields: ['name', 'date'],
        filters: {
          name: ['in', [...new Set(rows.map((row) => row.parent))]],
          submitted: true,
          cancelled: false,
        } as never,
      })) as { name: string; date: unknown }[]
    )
      .map(({ name, date }) => [name, calendarDateString(date) ?? ''] as const)
      .filter(([, day]) => !asOf || day <= asOf)
  );
  const counted = rows.filter((row) => live.has(row.parent));
  if (!counted.length) return null;

  const money = (v: unknown) => fyo.pesa(String(v || 0));
  const paid = counted.reduce(
    (sum, row) => sum.add(money(row.amount).abs()),
    fyo.pesa(0)
  );
  const [invoice] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['currency', 'grandTotal', 'baseGrandTotal'],
    filters: { name },
  })) as Record<string, unknown>[];
  const total = {
    foreign: money(invoice?.grandTotal).abs(),
    base: money(invoice?.baseGrandTotal).abs(),
  };
  const atRate = (amount: Money) =>
    total.base.isZero()
      ? fyo.pesa(0)
      : roundHalfAwayFromZero(
          total.foreign.mul(amount).div(total.base),
          decimalsOf(invoice.currency)
        );
  // Rounded together, so that those until any day add up to that day's.
  let until = fyo.pesa(0);
  const each = counted
    .map((row) => ({
      payment: row.parent,
      day: live.get(row.parent)!,
      paid: money(row.amount).abs(),
    }))
    .sort((a, b) => (a.day + a.payment < b.day + b.payment ? -1 : 1))
    .map((one) => {
      const before = until;
      until = until.add(one.paid);
      return { ...one, estimate: atRate(until).sub(atRate(before)) };
    });
  return {
    payments: [...new Set(counted.map((row) => row.parent))].sort(),
    days: counted.map((row) => live.get(row.parent)!).sort(),
    paid,
    each,
    total,
    paidForeign: atRate(paid),
  };
}

/** Old payments as a position counts them. */
export interface CountedOldPayments extends OldForeignPayments {
  /** What each counts for in the invoice's currency; together `counted`. */
  each: (OldForeignPayments['each'][number] & { foreign: Money })[];
  counted: Money;
  /** The position without them. */
  before: { foreign: Money; base: Money };
}

/**
 * What the old payments take off `before`, the position without them. Their
 * share in the invoice's currency is an estimate: where Pacioli's own entries
 * paid more than that leaves, it counts for less, the last payment first, so
 * nothing goes below 0.
 */
export function countOldPayments(
  old: OldForeignPayments,
  before: CountedOldPayments['before']
): CountedOldPayments {
  const zero = before.foreign.sub(before.foreign);
  const most = before.foreign.isPositive() ? before.foreign : zero;
  const counted = old.paidForeign.gt(most) ? most : old.paidForeign;
  let left = counted;
  return {
    ...old,
    counted,
    before,
    each: old.each.map((one) => {
      const foreign = one.estimate.gt(left) ? left : one.estimate;
      left = left.sub(foreign);
      return { ...one, foreign };
    }),
  };
}

/** What is left by the estimate alone; null for an invoice without one. */
export async function leftBesideOldPayments(
  fyo: Fyo,
  schemaName: string,
  name: string,
  position: InvoicePosition | null,
  asOf?: string
): Promise<LeftBesideOldPayments | null> {
  const old = position?.old;
  if (!position || !old) return null;
  const { before } = old;
  const zero = fyo.pesa(0);
  const rest = before.foreign.sub(old.paidForeign);
  const foreign = rest.isPositive() ? rest : zero;
  const base = before.base.sub(old.paid);
  return {
    ...old,
    foreign,
    base,
    revaluedTooMuch: (await isRevalued(fyo, schemaName, name, asOf))
      ? rest.isPositive()
        ? base.sub(foreign.mul(before.base).div(before.foreign))
        : revaluedWhenPaid({ ...position, ...before }, old.total)
      : zero,
  };
}

/**
 * What year-end rates still have in the books for an invoice with nothing
 * left: the position's book value less its value at the invoice's own rate.
 * What the old payments paid is in neither, so money that was paid twice isn't
 * called a gain or loss of the rates. Below a cent of the invoice's currency
 * it is only rounding.
 */
function revaluedWhenPaid(
  position: InvoicePosition,
  total: OldForeignPayments['total']
): Money {
  const zero = position.base.sub(position.base);
  if (total.foreign.isZero()) return zero;
  const atRate = (foreign: Money) => foreign.mul(total.base).div(total.foreign);
  const much = position.base.sub(atRate(position.foreign));
  const cent = zero.add(1 / 10 ** decimalsOf(position.currency));
  return much.abs().lt(atRate(cent)) ? zero : much;
}

/** What to say of an invoice with nothing left: who paid it, and where. */
export function paidByOld(
  fyo: Fyo,
  name: string,
  old: OldForeignPayments
): string {
  return (
    `${name} is paid, with the ${fyo.format(old.paid, 'Currency')} that ` +
    `Frappe Books recorded on it (${old.payments.join(', ')})`
  );
}

/** The payments on it that Frappe Books recorded and that were cancelled. */
export async function cancelledOldPayments(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent'],
    filters: { referenceType: schemaName, referenceName: name },
  })) as { parent: string }[];
  if (!rows.length) return [];
  const gone = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name'],
    filters: {
      name: ['in', [...new Set(rows.map((row) => row.parent))]],
      cancelled: true,
    } as never,
  })) as { name: string }[];
  return gone.map((payment) => payment.name).sort();
}

async function isRevalued(
  fyo: Fyo,
  schemaName: string,
  name: string,
  asOf?: string
) {
  return (await revaluationsOf(fyo, schemaName, name, asOf)).length > 0;
}

/** The days of the live year-end rates on an invoice, the first one first. */
export async function revaluationsOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  asOf?: string
): Promise<string[]> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      fxAdjustment: true,
    },
  })) as { parent: string }[];
  if (!lines.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['date'],
    filters: {
      name: ['in', [...new Set(lines.map((line) => line.parent))]],
      submitted: true,
      cancelled: false,
    } as never,
  })) as { date: unknown }[];
  return [...new Set(entries.map(({ date }) => calendarDateString(date) ?? ''))]
    .filter((day) => !asOf || day <= asOf)
    .sort();
}
