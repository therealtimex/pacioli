/**
 * Issue 111 A (task vn11): the year's related-party transactions of a
 * company keeping its books in USD: each document in VND at its own recorded
 * rate, every missing rate refused at once. Synthetic data (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const ME = 'Parent Co (sample)';
const read = async () =>
  (
    await invokeAgentTool(fyo, 'get_related_party_transactions', {
      year: 2026,
    })
  ).result as Any;
const post = async (schema: string, values: Record<string, unknown>) => {
  const doc = fyo.doc.getNewDoc(schema, values as DocValueMap);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc.name as string;
};
const docs: { referenceType: string; referenceName: string }[] = [];
const rates = async (list: string[]) =>
  await invokeAgentTool(fyo, 'set_vnd_rates', {
    idempotencyKey: `related-usd-${list.join('-')}`,
    agentId: 'related-agent',
    reason: 'related year in USD',
    rates: list.map((rate, i) => ({
      ...docs[i],
      rate,
      source: 'Sample bank, on the day',
    })),
  });

test('setup: a sale, a machine and interest, none with a VND rate yet', async () => {
  // Interest on the very account exchange losses are posted to.
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.set('exchangeLossAccount', accountName('635-05'));
  await settings.sync();
  for (const [name, itemType, income, expense] of [
    ['Service', 'Service', '5113-05', '64227'],
    ['Machine', 'Product', '5113-05', '2111'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        itemType,
        for: 'Both',
        rate: fyo.pesa(1),
        incomeAccount: accountName(income),
        expenseAccount: accountName(expense),
      })
      .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: ME,
      role: 'Both',
      relatedParty: 'a',
    })
    .sync();
  const invoice = (
    schema: string,
    account: string,
    item: string,
    usd: number
  ) =>
    post(schema, {
      party: ME,
      account: accountName(account),
      date: parseCalendarDate('2026-03-10'),
      items: [{ item, rate: fyo.pesa(usd), quantity: 1 }],
    });
  docs.push(
    {
      referenceType: 'SalesInvoice',
      referenceName: await invoice('SalesInvoice', '131', 'Service', 1000),
    },
    {
      referenceType: 'PurchaseInvoice',
      referenceName: await invoice('PurchaseInvoice', '331', 'Machine', 40),
    },
    {
      referenceType: 'JournalEntry',
      referenceName: await post('JournalEntry', {
        entryType: 'Journal Entry',
        date: parseCalendarDate('2026-06-30'),
        accounts: [
          { account: accountName('635-05'), debit: fyo.pesa(10) },
          {
            account: accountName('3388-05'),
            credit: fyo.pesa(10),
            party: ME,
          },
        ],
      }),
    }
  );
});

test('every missing rate is refused at once, the machine’s too, which no profit figure reads', async (t) => {
  try {
    await read();
    t.fail('read without a rate');
  } catch (e) {
    const d = (e as AgentToolError).details as Any;
    t.equal(d?.reason, 'VND_RATE_MISSING');
    t.deepEqual(
      d?.documents.map((x: Any) => x.referenceName).sort(),
      docs.map((x) => x.referenceName).sort()
    );
  }
});

test('each document at its own rate', async (t) => {
  await rates(['25000', '26000', '25500']);
  const r = await read();
  t.equal(r.currency, 'VND');
  t.deepEqual(
    r.rows.map((x: Any) => [x.id, x.sold, x.bought]),
    [
      ['II', '25000000.00', '1295000.00'],
      ['1', '0.00', '1040000.00'],
      ['1.1', '0.00', '1040000.00'],
      ['1.2', '0.00', '0.00'],
      ['2', '25000000.00', '255000.00'],
      ['2.4.2', '0.00', '255000.00'],
    ],
    '1,000 at 25,000; 40 at 26,000; 10 at 25,500'
  );
  t.deepEqual(r.notPlaced.lines, []);
  t.equal(r.sectionII.revenue.total, '25000000.00');
  t.equal(r.sectionII.related, '26295000.00');
  t.deepEqual(
    r.vndFrom.documents
      .map((d: Any) => [d.referenceName, d.rate, d.source])
      .sort(),
    docs
      .map((d, i) => [
        d.referenceName,
        ['25000', '26000', '25500'][i],
        'Sample bank, on the day',
      ])
      .sort()
  );
});

closeTestFyo(fyo, __filename);
