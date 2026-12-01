/**
 * Pacioli (lead r13 item 3 / r14; #45): payment terms and an invoice's due
 * date.
 *
 * Terms are a number of days: `Party.paymentTermDays`, else the company's
 * default for the invoice's side (`AccountingSettings.salesPaymentTermDays`
 * / `purchasePaymentTermDays`). Empty or 0 means none. The due date is the
 * invoice date plus those days, by calendar day.
 *
 * No cascade (lead r13): the due date is computed when a draft is created
 * and when its date or party is edited, and stored. Changing terms later
 * changes no existing draft, so their approvals stay current. It is never
 * set on a return or a till sale.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate, toCalendarDate } from 'utils/dates';

export const MAX_PAYMENT_TERM_DAYS = 3650;

/** Why `value` is not a valid number of days, or null (empty is valid). */
export function paymentTermDaysProblem(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > MAX_PAYMENT_TERM_DAYS) {
    return `Payment terms are a whole number of days from 0 to ${MAX_PAYMENT_TERM_DAYS}; ${String(
      value
    )} is not.`;
  }
  return null;
}

/**
 * fyo stores an empty Int as 0, so 0 means no terms: on a party, the
 * default applies; as the default, no due date. (Due on the invoice date
 * ages the same as no due date: by the posting date.)
 */
function days(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** The party's days, else the default for the invoice's side; null if none. */
export async function paymentTermDaysFor(
  fyo: Fyo,
  schemaName: string,
  party: string | null | undefined
): Promise<number | null> {
  if (party) {
    const own = days(
      await fyo.getValue(ModelNameEnum.Party, party, 'paymentTermDays')
    );
    if (own !== null) return own;
  }
  const settings = fyo.singles.AccountingSettings;
  return days(
    schemaName === ModelNameEnum.PurchaseInvoice
      ? settings?.purchasePaymentTermDays
      : settings?.salesPaymentTermDays
  );
}

/** `date` + `n` calendar days, as a calendar date (local midnight). */
export function addCalendarDays(date: unknown, n: number): Date | null {
  const day = toCalendarDate(date as Date | string | null | undefined);
  if (!day) return null;
  const [y, m, d] = day.split('-').map(Number);
  const out = new Date(Date.UTC(y, m - 1, d + n));
  return parseCalendarDate(out.toISOString().slice(0, 10));
}
