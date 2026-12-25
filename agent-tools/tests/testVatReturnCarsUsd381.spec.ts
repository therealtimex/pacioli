/**
 * Issue 381 for a company in Vietnam with its books in USD: the limit is in
 * đồng, and so are the amounts beside a bill. Synthetic company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const M = 1_000_000;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, {
  fiscalYear: 2026,
  currency: 'USD',
  subAccounts: false,
});

test('issue 381 USD: the price and the VAT are in VND', async (t) => {
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      rate: fyo.pesa(1),
      for: 'Purchases',
      itemType: 'Service',
      trackItem: false,
      expenseAccount: at('6422'),
      incomeAccount: at('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Dealer',
      role: 'Supplier',
      currency: 'VND',
      defaultAccount: at('331'),
    })
    .sync();
  const names: string[] = [];
  for (const amount of [2000 * M, 1600 * M]) {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'Dealer',
      account: at('331'),
      date: dateFromISO('2026-08-05'),
      currency: 'VND',
      exchangeRate: 0.00004,
      items: [
        {
          item: 'Thing',
          quantity: 1,
          rate: fyo.pesa(amount),
          tax: 'VAT-10-IN',
          account: at('2111'),
        },
      ],
    }) as Any;
    await doc.sync();
    await doc.submit();
    names.push(doc.name as string);
  }
  const ret = (
    await invokeAgentTool(fyo, 'get_vat_return', { period: '2026-08' })
  ).result as Any;
  const issue = ret.issues.find((i: Any) => i.code === 'BILLS_CAR_LIMIT');
  t.deepEqual(
    issue?.bills.map((b: Any) => [b.invoice, Number(b.net), Number(b.vat)]),
    [[names[0], 2000 * M, 40 * M]],
    'one is over the limit, the other is on it'
  );
  t.equal(
    Number(ret.indicators.find((i: Any) => i.id === '25').value),
    360 * M,
    '[25] has all of the VAT'
  );
});

closeTestFyo(fyo, __filename);
