import type { RateCheckView } from '../../agent-tools/viewTypes';

/** Issue 378: made-up rates of the dollar, for the gallery and the tests. */
const OF = { in: 'VND', of: 'USD' };
const FROM = {
  schemaName: 'PurchaseInvoice',
  name: 'PINV-1007',
  date: '2026-07-01',
};
const books = (document = FROM) => ({ perOne: '26100', ...OF, document });

export const near = (): RateCheckView => ({
  currency: 'USD',
  own: { perOne: '25900', ...OF },
  books: books(),
});
export const far = (
  direction: 'below' | 'above',
  document = FROM
): RateCheckView => ({
  currency: 'USD',
  own: { perOne: direction === 'below' ? '261' : '29000', ...OF },
  books: books(document),
  warning: 'RATE_FAR_FROM_BOOKS',
  direction,
});
export const noRate = (): RateCheckView => ({
  currency: 'EUR',
  own: { perOne: '30200', in: 'VND', of: 'EUR' },
  books: null,
});
/** Only a Delegate approved the document that the books' rate comes from. */
export const notApproved = (): RateCheckView => {
  const low = far('below');
  return { ...low, books: { ...low.books!, approved: false } };
};
/** A rate of 1 between two currencies: the books have none, or 1 as well. */
export const atOne = (inBooks = false): RateCheckView => ({
  currency: 'USD',
  own: { perOne: '1', ...OF },
  books: inBooks ? { ...books(), perOne: '1', isOne: true } : null,
  isOne: true,
});
/** A right rate, beside a document that was posted at 1. */
export const booksAtOne = (): RateCheckView => ({
  ...far('above'),
  books: { ...books(), perOne: '1', isOne: true },
});
