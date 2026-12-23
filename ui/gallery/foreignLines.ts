/** Issue 318: foreign lines as the server gives them; synthetic. */
import type { ForeignLine, ForeignLines } from '../src/lib/view';

export const dollarsOut = (o: Partial<ForeignLine> = {}): ForeignLine => ({
  account: 'Bank USD',
  currency: 'USD',
  amount: '-400.00',
  rate: { perOne: '25900', in: 'VND', of: 'USD' },
  worked: '10360000.00',
  posted: '10160000.00',
  ...o,
});

export const dongOut = (o: Partial<ForeignLine> = {}): ForeignLine => ({
  account: 'Bank VND',
  currency: 'VND',
  amount: '-254000000.00',
  rate: { perOne: '25400', in: 'VND', of: 'USD' },
  worked: '10000.00',
  ...o,
});

export const foreign = (
  lines: ForeignLine[],
  exchange: ForeignLines['exchange'] = null
): ForeignLines => ({ lines, exchange });
