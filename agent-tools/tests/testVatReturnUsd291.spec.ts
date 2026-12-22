/**
 * Issues 289 and 291 for a company in Vietnam with its books in USD: the
 * return is in VND, read from each invoice; the tie is in USD. And a journal
 * entry straight on 1332, which is a difference and no purchase.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { updatedAt } from './vatReturnMoment';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, {
  fiscalYear: 2026,
  currency: 'USD',
  subAccounts: false,
});
const post = async (
  type: 'Sales' | 'Purchase',
  date: string,
  tax: string,
  amount: number
) => {
  const doc = fyo.doc.getNewDoc(`${type}Invoice`, {
    party: type,
    account: at(type === 'Sales' ? '131' : '331'),
    date: dateFromISO(date),
    currency: 'VND',
    exchangeRate: 0.00004,
    items: [{ item: 'Thing', quantity: 1, rate: fyo.pesa(amount), tax }],
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc.name as string;
};
const read = async (period: string) => {
  await updatedAt(fyo);
  return (await invokeAgentTool(fyo, 'get_vat_return', { period }))
    .result as Any;
};
const line = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);

test('291 USD: setup', async (t) => {
  for (const [name, account, payment_account] of [
    ['Own 10', '33311'],
    ['Assets', '1332'],
    ['Held', '1388', '1331'],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [
          {
            account: at(account),
            rate: 10,
            ...(payment_account
              ? { payment_account: at(payment_account) }
              : {}),
          },
        ],
      })
      .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      rate: fyo.pesa(1),
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      expenseAccount: at('6422'),
      incomeAccount: at('5111'),
    })
    .sync();
  for (const [name, role, account] of [
    ['Sales', 'Customer', '131'],
    ['Purchase', 'Supplier', '331'],
  ])
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role,
        currency: 'VND',
        defaultAccount: at(account),
      })
      .sync();
  t.pass('ready');
});

test('291 USD: the figures in VND, the tie in USD', async (t) => {
  const sale = await post('Sales', '2026-10-05', 'Own 10', 50000000);
  const van = await post('Purchase', '2026-10-06', 'Assets', 10000000);
  const desk = await post('Purchase', '2026-10-07', 'Held', 20000000);
  const r = await read('2026-10');
  t.equal(r.currency, 'VND');
  t.deepEqual(
    ['23', '24', '25', '32', '33', '36'].map((id) => line(r, id)),
    [30000000, 3000000, 3000000, 50000000, 5000000, 2000000],
    'as entered, to the đồng'
  );
  t.deepEqual(
    [
      r.ledger.ties,
      r.ledger.currency,
      Number(r.ledger.outputVat.ledger),
      Number(r.ledger.inputVat.ledger),
    ],
    [true, 'USD', 200, 120],
    'and the books agree'
  );
  t.deepEqual(
    r.changes.causes.map((c: Any) => [c.why, c.documents, Number(c.vat)]),
    [
      ['ownTemplate', [sale], 5000000],
      ['inputVat', [van, desk], 3000000],
    ],
    'what changed, in VND too'
  );
  t.notOk(
    (await read('2026-11')).issues.some(
      (i: Any) => i.code === 'EARLIER_PERIOD_CHANGED'
    ),
    '[22] isn’t from these books, so nothing to warn of'
  );
});

test('291 USD: a journal entry on 1332 is a difference, not a purchase', async (t) => {
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-12-05'),
    accounts: [
      { account: at('1332'), debit: fyo.pesa(100) },
      { account: at('4111'), credit: fyo.pesa(100) },
    ],
  }) as Any;
  await entry.sync();
  await entry.submit();
  const r = await read('2026-12');
  t.deepEqual([line(r, '23'), line(r, '24')], [0, 0], 'on no line');
  t.equal(r.ledger.ties, false);
  t.deepEqual(
    r.ledger.differences.map((d: Any) => [d.name, Number(d.inputVat)]),
    [[entry.name, 100]],
    'named'
  );
  t.equal(r.changes, undefined, 'and no invoice counts otherwise');
});

test('296 USD: a sale whose VAT is held until payment', async (t) => {
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Until paid',
      details: [
        { account: at('3388'), rate: 10, payment_account: at('33311') },
      ],
    })
    .sync();
  const before = await read('2026-12');
  await post('Sales', '2026-12-09', 'Until paid', 20000000);
  const after = await read('2026-12');
  t.deepEqual(
    ['32', '33'].map((id) => line(after, id) - line(before, id)),
    [20000000, 2000000],
    'in VND, as entered'
  );
  const tie = (r: Any) => Number(r.ledger.outputVat.ledger);
  t.equal(tie(after) - tie(before), 80, 'the tie in USD');
  t.equal(
    after.ledger.outputVat.difference,
    before.ledger.outputVat.difference,
    'and it opens no difference'
  );
});
closeTestFyo(fyo, __filename);
