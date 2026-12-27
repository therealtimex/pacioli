/**
 * Books as a version before issue 380 could leave them: a goods return that
 * leaves a value where no goods are, and a debit note cancelled while the goods
 * return that went by it stands. Both are refused now, unless there is no way.
 */
import { ReturnsSince } from 'models/inventory/returnsSince';
import { WorthAlones } from 'models/inventory/stockWorth';

export async function before380<T>(act: () => Promise<T>): Promise<T> {
  const [worth, since] = [WorthAlones.assertNone, ReturnsSince.assertNone];
  WorthAlones.assertNone = () => Promise.resolve(null);
  ReturnsSince.assertNone = () => Promise.resolve();
  try {
    return await act();
  } finally {
    WorthAlones.assertNone = worth;
    ReturnsSince.assertNone = since;
  }
}
