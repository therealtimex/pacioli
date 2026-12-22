/**
 * Issue 276: the rate of a document in đồng on books kept in another
 * currency, given as the bank prints it (`vndRate`, "25400": the đồng for
 * one USD) and stored as 1/25400 (models/baseModels/Invoice/bookRate.ts).
 * The company-currency amount of one đồng, `exchangeRate`, has at most 6
 * decimals in the tools: 0.000039 is 25,641 đồng for a dollar. So a new
 * document in đồng doesn't take it; a draft saved with one keeps it until
 * its rate changes.
 */
import type { Fyo } from 'fyo';
import { printedRate } from 'models/baseModels/Invoice/bookRate';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import type { FieldIssue } from './errors';
import { s } from './spec';

/** The input field, for a `what` (an invoice, an order). */
export const vndRateInput = (what: string, more = '') => ({
  vndRate: s.optional(
    s.money({
      positive: true,
      description: `Issue 276: only for ${what} in VND on books kept in another currency, and then required, instead of exchangeRate: the đồng for one unit of the books' currency, as the bank prints it ("25400" for 25,400 đồng to 1 USD). Amounts are the đồng divided by it, exactly.${more} Pacioli never picks a rate.`,
    })
  ),
});

/** True for `currency` VND on books kept in another currency. */
export function dongOnForeignBooks(fyo: Fyo, currency: unknown): boolean {
  const company = companyCurrency(fyo);
  return currency === 'VND' && !!company && company !== 'VND';
}

/** 1 / vndRate as a string: the rate as it is stored. */
export const storedVndRate = (vndRate: string) => String(1 / Number(vndRate));

/** `{ vndRate }` of a stored rate given that way, for an answer; else {}. */
export function vndRateView(
  fyo: Fyo,
  currency: unknown,
  exchangeRate: unknown
): { vndRate?: string } {
  const printed = dongOnForeignBooks(fyo, currency)
    ? printedRate(exchangeRate)
    : null;
  return printed ? { vndRate: printed } : {};
}

export interface RatesGiven {
  exchangeRate?: string;
  vndRate?: string;
}

/**
 * The rate to store for a document in `currency`, from what was given; or
 * the problem. `subject` starts the sentence ("Party "X" is in VND, so the
 * invoice is in VND"); `stored` is the draft's own rate, when it is in VND.
 */
export function documentRate(
  fyo: Fyo,
  currency: string,
  given: RatesGiven,
  subject: string,
  stored?: number | null,
  /** What the tool calls the books-currency amount of one unit. */
  field = 'exchangeRate'
): { exchangeRate?: string; issue?: FieldIssue } {
  const company = companyCurrency(fyo);
  const { exchangeRate, vndRate } = given;
  if (!dongOnForeignBooks(fyo, currency)) {
    if (vndRate === undefined) return { exchangeRate };
    return {
      issue: {
        field: 'vndRate',
        message: `is only for a document in VND on books kept in another currency. ${subject}${
          currency === company
            ? ', the company currency, and takes no rate'
            : `: give ${field}, the ${company} amount of one ${currency}`
        }`,
      },
    };
  }
  const ask = `give vndRate, the đồng for one ${company} as your bank prints it ("25400")`;
  if (exchangeRate !== undefined) {
    if (vndRate === undefined && stored && Number(exchangeRate) === stored)
      return { exchangeRate };
    return {
      issue: {
        field,
        message: `${subject}: ${ask}, and leave ${field} out. ${field} has at most 6 decimals, too few for one đồng: 0.000039 would be 25,641 đồng for one ${company}, not 25,400`,
      },
    };
  }
  if (vndRate === undefined)
    return {
      issue: {
        field: 'vndRate',
        message: `${subject}: ${ask}. Pacioli never picks a rate`,
      },
    };
  return { exchangeRate: storedVndRate(vndRate) };
}
