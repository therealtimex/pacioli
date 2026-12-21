/**
 * Issue 245 round 3 (task dw3): a payment's money is exact in the company
 * currency.
 *
 * The approval signs a posting at the currency's minor unit
 * (agent-tools/postingPreview.ts), while the ledger posts the payment's
 * stored values as they are. A payment holding a value finer than the minor
 * unit (half a đồng, a tenth of a cent) would so be signed as one amount and
 * posted as another. Its `amount`, `writeoff` and each `for` row's amount
 * must therefore be whole minor units: a payment is always in the company
 * currency (a foreign invoice is settled by a journal entry, #5).
 *
 * - Payment.validate refuses to post one (at submit, while stored as a
 *   draft; never a posted payment's cancel or repair).
 * - The agent tools ask the same question before drafting, requesting an
 *   approval and approving one (agent-tools/paymentPrecision.ts).
 *
 * The one exception (lead's BLOCKED-1 decision): an invoice whose live
 * stored outstanding is itself finer (a file from before WP1.1's rounding)
 * can be settled by exactly that, in full, on its one row (and as the
 * payment's amount when it is the payment's only row); never by a finer
 * write-off. Its signed posting still rounds (follow-ups).
 *
 * Nothing is rounded: a draft holding such a value can still be saved,
 * opened, corrected and discarded. A currency whose minor unit isn't known
 * (not in the table, or not a power of ten) isn't checked.
 */
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { isPesa } from 'fyo/utils';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';

export type MoneyPrecisionCode = 'AMOUNT_TOO_PRECISE' | 'WRITE_OFF_TOO_PRECISE';

/** A value finer than the minor unit, and the exact values nearest it. */
export interface InexactValue {
  /** The value exactly, trailing zeros dropped ("29000.5"). */
  value: string;
  decimals: number;
  /**
   * The exact values either side of it, at the minor unit: toward zero,
   * then away from it. Only the one away from zero when the one toward zero
   * is zero (a positive amount can't be zero).
   */
  nearest: string[];
}

const DECIMAL = /^(-?)(\d*)(?:\.(\d*))?$/;

/**
 * `value` (a decimal string, any number of trailing zeros) when it is finer
 * than `decimals` places; null when it is exact, or not a decimal string.
 * By value: "29000.0" is exact at 0 places, "29.50" at 2.
 */
export function inexactAt(
  value: string,
  decimals: number
): InexactValue | null {
  const match = DECIMAL.exec(value.trim());
  if (!match) return null;
  const [, sign, intDigits, fracDigits = ''] = match;
  const frac = fracDigits.replace(/0+$/, '');
  if (frac.length <= decimals) return null;
  const int = intDigits.replace(/^0+(?=\d)/, '') || '0';
  const scale = 10n ** BigInt(decimals);
  const down = BigInt(int) * scale + BigInt(frac.slice(0, decimals) || '0');
  const format = (units: bigint) => {
    const digits = units.toString().padStart(decimals + 1, '0');
    return `${sign}${
      decimals
        ? `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`
        : digits
    }`;
  };
  return {
    value: `${sign}${int}.${frac}`,
    decimals,
    nearest: down === 0n ? [format(1n)] : [format(down), format(down + 1n)],
  };
}

/** The company currency and its minor unit; null when the unit isn't known. */
export function companyMinorUnit(
  fyo: Doc['fyo']
): { currency: string; decimals: number } | null {
  const currency = fyo.singles.SystemSettings?.currency;
  const decimals = getCurrencyMinorUnit(currency)?.decimals;
  return currency && decimals !== undefined ? { currency, decimals } : null;
}

/** "29000 or 29001"; "1, the smallest VND amount" when only one is named. */
export function nearestWords(inexact: InexactValue, currency: string): string {
  const [a, b] = inexact.nearest;
  return b ? `${a} or ${b}` : `${a}, the smallest ${currency} amount`;
}

/** A payment's value finer than the company currency, the first found. */
export interface PaymentInexact extends InexactValue {
  code: MoneyPrecisionCode;
  field: 'amount' | 'writeoff' | 'for';
  /** For a `for` row: its index and the invoice it settles. */
  row?: number;
  invoice?: string;
  currency: string;
  /** "The write-off 29000.5 has more decimals than VND has (0), so this payment can't post exactly." */
  sentence: string;
}

const storedValue = (value: unknown): string | null => {
  const store = (value as Money | undefined)?.store;
  return typeof store === 'string' ? store : null;
};

/**
 * Lead's BLOCKED-1 decision (option A): the one exception, for an invoice
 * whose live stored outstanding is itself finer than the minor unit (a
 * file from before WP1.1's rounding). Settling exactly that in full keeps
 * the finer value the invoice already holds; nothing is invented, rounded
 * or rewritten. True when `value` equals `outstanding` by value, by
 * magnitude (a return's outstanding is negative), and `outstanding` is
 * finer than `decimals`.
 */
export function settlesLegacyOutstanding(
  value: Money,
  outstanding: Money | null | undefined,
  decimals: number
): boolean {
  if (!outstanding || !isPesa(outstanding)) return false;
  if (!inexactAt(outstanding.store, decimals)) return false;
  return value.abs().eq(outstanding.abs());
}

/** An invoice's outstanding as stored now (never a cached document's). */
async function liveOutstanding(
  fyo: Doc['fyo'],
  schemaName: string,
  name: string
): Promise<Money | null> {
  if (!schemaName || !name) return null;
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['outstandingAmount'],
    filters: { name },
  })) as { outstandingAmount?: string | number | null }[];
  return row?.outstandingAmount === undefined || row.outstandingAmount === null
    ? null
    : fyo.pesa(row.outstandingAmount);
}

/**
 * The first of `amount`, `writeoff` and the `for` rows' amounts (in that
 * order) finer than the company currency's minor unit; null when all are
 * exact, or the unit isn't known.
 *
 * The legacy exception (settlesLegacyOutstanding), read against each
 * invoice as it is stored now, so an exemption never outlives the
 * outstanding it matched:
 * - a row is exempt when it is the payment's only row for its invoice and
 *   equals that invoice's live finer outstanding;
 * - `amount` is exempt when the payment has that one row only and equals
 *   it (nothing unallocated);
 * - `writeoff` never is.
 */
export async function paymentInexact(doc: Doc): Promise<PaymentInexact | null> {
  const unit = companyMinorUnit(doc.fyo);
  if (!unit) return null;
  const { currency, decimals } = unit;
  const has = `has more decimals than ${currency} has (${decimals}), so this payment can't post exactly.`;
  const check = (
    value: unknown,
    code: MoneyPrecisionCode,
    field: PaymentInexact['field'],
    what: (v: string) => string,
    more: { row?: number; invoice?: string } = {}
  ): PaymentInexact | null => {
    const stored = storedValue(value);
    const inexact = stored === null ? null : inexactAt(stored, decimals);
    return inexact
      ? {
          ...inexact,
          code,
          field,
          ...more,
          currency,
          sentence: `${what(inexact.value)} ${has}`,
        }
      : null;
  };
  const rows = (doc.for as Doc[] | undefined) ?? [];
  const key = (ref: Doc) =>
    `${String(ref.referenceType ?? '')}\u0000${String(
      ref.referenceName ?? ''
    )}`;
  const exempt: boolean[] = [];
  for (const ref of rows) {
    const amount = ref.amount as Money | undefined;
    const alone = rows.filter((r) => key(r) === key(ref)).length === 1;
    exempt.push(
      !!amount &&
        isPesa(amount) &&
        alone &&
        !!inexactAt(amount.store, decimals) &&
        settlesLegacyOutstanding(
          amount,
          await liveOutstanding(
            doc.fyo,
            ref.referenceType as string,
            ref.referenceName as string
          ),
          decimals
        )
    );
  }
  const amount = doc.amount as Money | undefined;
  const amountExempt =
    rows.length === 1 &&
    exempt[0] &&
    !!amount &&
    isPesa(amount) &&
    amount.abs().eq((rows[0].amount as Money).abs());
  const head =
    (amountExempt
      ? null
      : check(
          doc.amount,
          'AMOUNT_TOO_PRECISE',
          'amount',
          (v) => `The amount ${v}`
        )) ??
    check(
      doc.writeoff,
      'WRITE_OFF_TOO_PRECISE',
      'writeoff',
      (v) => `The write-off ${v}`
    );
  if (head) return head;
  for (const [row, ref] of rows.entries()) {
    if (exempt[row]) continue;
    const invoice = (ref.referenceName as string | undefined) ?? undefined;
    const found = check(
      ref.amount,
      'AMOUNT_TOO_PRECISE',
      'for',
      (v) =>
        invoice
          ? `The amount ${v} allocated to ${invoice}`
          : `The amount ${v} allocated on row ${row + 1}`,
      { row, ...(invoice ? { invoice } : {}) }
    );
    if (found) return found;
  }
  return null;
}

export class PaymentPrecisionError extends ValidationError {
  code: MoneyPrecisionCode;
  inexact: PaymentInexact;
  constructor(inexact: PaymentInexact) {
    super(
      `${inexact.sentence} Change it to ${nearestWords(
        inexact,
        inexact.currency
      )}, then ask for approval again. Nothing was posted.`
    );
    this.code = inexact.code;
    this.inexact = inexact;
    this.name = 'PaymentPrecisionError';
  }
}

/** Payment.validate at submit: refuses a payment that can't post exactly. */
export async function assertPaymentExact(doc: Doc): Promise<void> {
  const inexact = await paymentInexact(doc);
  if (inexact) throw new PaymentPrecisionError(inexact);
}
