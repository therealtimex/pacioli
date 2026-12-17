/**
 * Issue 111 A (task vn11): the year's related-party transactions of a
 * company keeping its books in USD: each document in VND at its own recorded
 * rate, every missing rate refused at once. Synthetic data (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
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

const rated = async (
  referenceType: string,
  referenceName: string,
  rate: string
) =>
  await invokeAgentTool(fyo, 'set_vnd_rates', {
    idempotencyKey: `related-usd-${referenceName}`,
    agentId: 'related-agent',
    reason: 'related year in USD',
    rates: [
      { referenceType, referenceName, rate, source: 'Sample bank, on the day' },
    ],
  });

test('a loan on a VND account: the đồng entered, not dollars at a rate', async (t) => {
  const tool = async (name: string, args: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `related-usd-${name}-${JSON.stringify(args).length}`,
        agentId: 'related-agent',
        reason: 'a loan in VND',
        ...args,
      })
    ).result as Any;
  for (const [parent, code] of [
    ['1121', '1121-09'],
    ['3411', '3411-09'],
  ])
    await createSubAccount(fyo, {
      parent,
      code,
      name: `VND ${parent} (sample)`,
      currency: 'VND',
    });
  const draft = await tool('create_draft_journal_entry', {
    date: '2026-07-01',
    lines: [
      {
        account: '1121-09',
        foreignDebit: '25500100',
        exchangeRate: '0.00004',
      },
      {
        account: '3411-09',
        foreignCredit: '25500100',
        exchangeRate: '0.00004',
        party: ME,
      },
    ],
  });
  await (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, draft.name)).submit();
  const r = await read();
  t.equal(r.notOnForm.loans[0]?.borrowed, '25500100.00');
});

test('what an invoice posts beyond its lines is said on dollar books too (verdict v17, S4)', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('6421'),
  } as DocValueMap);
  await invokeAgentTool(fyo, 'create_loyalty_program', {
    idempotencyKey: 'related-usd-club',
    agentId: 'related-agent',
    reason: 'points',
    name: 'Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 300,
    expenseAccount: accountName('642290'),
  });
  await (
    await fyo.doc.getDoc(ModelNameEnum.Party, ME)
  ).setAndSync('loyaltyProgram', 'Club');
  const sell = async (date: string, more: Record<string, unknown>) =>
    await post('SalesInvoice', {
      party: ME,
      account: accountName('131'),
      date: parseCalendarDate(date),
      items: [{ item: 'Service', rate: fyo.pesa(200), quantity: 1 }],
      loyaltyProgram: 'Club',
      ...more,
    });
  await rated('SalesInvoice', await sell('2026-08-01', {}), '25000');
  const name = await sell('2026-08-02', {
    redeemLoyaltyPoints: true,
    loyaltyPoints: 50,
    setDiscountAmount: true,
    discountAmount: fyo.pesa(10),
    discountAfterTax: true,
  });
  await rated('SalesInvoice', name, '26000');
  const r = await read();
  t.deepEqual(
    r.notPlaced.lines
      .filter((l: Any) => l.name === name)
      .map((l: Any) => [l.why, l.sold, l.bought]),
    [
      ['discount', '-260000.00', '0.00'],
      ['invoiceRest', '-1300000.00', '0.00'],
    ],
    '10 USD off and 50 points at 1 USD, at 26,000'
  );
});

closeTestFyo(fyo, __filename);
