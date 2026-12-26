/**
 * Issue 192: a refused return says its amounts in its own currency. In euros
 * they stood with the books' sign: "gives back ₫ 131,30". Synthetic figures.
 */
import {
  ReturnChargesError,
  ReturnOverSaleError,
} from 'models/baseModels/Invoice/returnLimit';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  closingTest as test,
  returnsCompany,
  sharedAsBefore,
} from './returnsWithin';

const caught = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error as Error;
  }
  return new Error('not refused');
};

for (const [country, rate, sign] of [
  ['Vietnam', 27123.45, '₫'],
  ['United States', 1.1115, '$'],
] as const)
  for (const purchase of [false, true])
    for (const foreign of [true, false]) {
      const what = `${country}: a ${purchase ? 'bill' : 'sale'} in ${
        foreign ? 'euros' : "the books' currency"
      }`;
      test(`issue 192, ${what}: a refused return's amounts`, async (t) => {
        const c = await returnsCompany(country);
        const home = purchase ? 'Maker' : 'Buyer';
        if (foreign)
          await c.call('create_party', {
            name: 'Abroad',
            role: purchase ? 'Supplier' : 'Customer',
            currency: 'EUR',
            defaultAccount: await c.fyo.getValue(
              'Party',
              home,
              'defaultAccount'
            ),
          });
        const terms = {
          purchase,
          ...(foreign ? { party: 'Abroad', exchangeRate: rate } : {}),
        };
        const own = foreign ? '€' : sign;
        const signs = (words: string) =>
          [...new Set(words.match(/[€₫$]/g) ?? [])].join('');

        const sale = await c.post(
          [{ item: 'One', quantity: 2, rate: 1000, percent: 10 }],
          terms
        );
        const over = await caught(() =>
          c.draftReturn(sale, [1], async (doc: Invoice) => {
            await doc.items![0].set('setItemDiscountAmount', false);
            await doc.items![0].set('itemDiscountPercent', 0);
          })
        );
        t.ok(over instanceof ReturnOverSaleError, over.message);
        t.equal(signs(over.message), own, 'gives more than was paid');

        // One line cost little, and half off the whole is shared by prices.
        const uneven = await c.post(
          [
            { item: 'One', quantity: 1, rate: 1000, percent: 60 },
            { item: 'Two', quantity: 1, rate: 1000 },
          ],
          { ...terms, afterTax: true, percent: 50 }
        );
        const charges = await caught(() =>
          sharedAsBefore(() => c.draftReturn(uneven, [1, 0]))
        );
        t.ok(charges instanceof ReturnChargesError, charges.message);
        t.equal(signs(charges.message), own, 'would charge instead');
        t.equal(
          signs((charges as ReturnChargesError).amount),
          own,
          'and the amount that the till says'
        );
        await c.fyo.close();
        t.end();
      });
    }
