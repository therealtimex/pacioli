/**
 * Issue 254 (task da1): an invoice draft that takes a discount in a company
 * with no discount account. Posting refuses it (Invoice.validate); so does
 * its preview (buildPosting), or the discount would be left out of the rows
 * and the round-off row take it, and an approval sign that.
 * One rule for all: Invoice.discountAccountRefusal.
 */
import { ValidationError } from 'fyo/utils/errors';

export const DISCOUNT_ACCOUNT_MISSING = 'DISCOUNT_ACCOUNT_MISSING';

export class DiscountAccountMissingError extends ValidationError {
  readonly code = DISCOUNT_ACCOUNT_MISSING;
  constructor(message: string, readonly discount: string) {
    super(message);
  }
}
