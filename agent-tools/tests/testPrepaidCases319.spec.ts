/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319: a bill spread over its months, where it meets the rest: the cost
 * books of a household and a micro-enterprise, returns, a cancelled bill, a
 * recurring one, and a company in the United States. Synthetic (rule 9).
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { company, refusal } from './rulesCompany359';
import {
  Any,
  closeAll,
  Company,
  group,
  JE,
  LINE,
  make,
  PI,
  status,
} from './vatCompany287';

const SI = 'SalesInvoice';
const spread = (c: Company, code: string, sourceName: string, more: Any = {}) =>
  c.write('create_allocation_schedule', {
    code,
    kind: 'Prepaid Expense',
    sourceType: PI,
    sourceName,
    balanceAccount: '242',
    targetAccount: '6422',
    months: 12,
    ...more,
  });
const posted = async (c: Company, more: Any = {}) => {
  const { name } = await c.bill({
    items: [{ ...LINE, rate: '12000000', account: '242' }],
    ...more,
  });
  await c.post(PI, name);
  return name as string;
};
const month = async (c: Company, m: string) => {
  const d = await c.write('create_draft_allocations', { month: m });
  if (d.journalEntry) await c.post(JE, d.journalEntry.name);
  return d.lines.map((l: Any) => Number(l.amount)) as number[];
};

for (const [who, open, book] of [
  [
    'a household',
    () => make('household', status('taxableIncome')),
    'VN-S2c-HKD',
  ],
  ['a micro-enterprise', () => make('micro', group(2)), 'VN-S2b-DNSN'],
] as const)
  test(`319: ${who}'s cost book has it month by month, once`, async (t) => {
    const c = await open();
    const bill = await posted(c);
    await spread(c, 'CPTT', bill);
    const costs = async (fromDate: string, toDate: string) => {
      const b = await c.read('get_accounting_book', { book, fromDate, toDate });
      const text = JSON.stringify(b.sections);
      const rows = b.sections
        .flatMap((s: Any) => s.rows)
        .filter((r: Any) => r.kind === 'entry');
      return {
        bill: text.includes(bill),
        rows: rows.map((r: Any) =>
          Math.max(
            ...Object.values(r.cells as Record<string, string>)
              .filter((v) => /^\d+(\.\d+)?$/.test(v))
              .map(Number)
          )
        ),
      };
    };
    t.deepEqual(
      await costs('2026-08-01', '2026-08-31'),
      { bill: false, rows: [] },
      'the bill itself is no cost'
    );
    for (const m of ['2026-08', '2026-09'])
      t.deepEqual(await month(c, m), [1100000], `${m}, VAT included`);
    t.deepEqual(await costs('2026-08-01', '2026-08-31'), {
      bill: false,
      rows: [1100000],
    });
    t.deepEqual(
      (await costs('2026-08-01', '2026-09-30')).rows,
      [1100000, 1100000],
      'one a month, and nowhere twice'
    );
  });

test('319: a return before its months are posted, and after some', async (t) => {
  const c = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const line = { ...LINE, quantity: 12, rate: '1000000', account: '242' };
  const give = async (invoice: string, date: string, quantity: number) => {
    const d = await c.write('create_draft_credit_note', {
      invoiceType: PI,
      invoice,
      date,
      returnReason: 'Trả lại',
      lines: [{ item: LINE.item, quantity }],
    });
    t.equal(d.prepaidLines, undefined, 'a debit note isn’t told to spread');
    await c.post(PI, d.name);
    return d.name as string;
  };
  const early = await posted(c, { items: [line] });
  await give(early, '2026-08-06', 6);
  const e = await refusal(() => spread(c, 'SOM', early, { total: '12000000' }));
  t.ok(e.message, `more than is left is refused: ${e.message}`);
  await spread(c, 'SOM', early, { months: 6, total: '6000000' });
  t.deepEqual(await month(c, '2026-08'), [1000000], 'what is left, spread');

  const late = await posted(c, { items: [line] });
  await spread(c, 'TRE', late);
  await month(c, '2026-08');
  await give(late, '2026-09-02', 6);
  const sept = await c.write('create_draft_allocations', { month: '2026-09' });
  t.deepEqual(
    sept.lines.map((l: Any) => [l.schedule, Number(l.amount)]).sort(),
    [
      ['SOM', 1000000],
      ['TRE', 454545],
    ],
    '5,000,000 left over 11 months'
  );
  const { 242: held } = await c.balances('242');
  t.equal(
    held,
    6000000 - 1000000 + 6000000 - 1000000,
    'and 242 holds the rest'
  );
});

test('319: a bill cancelled before its months', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c);
  await c.post(PI, bill, 'cancel');
  const v = await c.read('get_allocation_schedules', { asOf: '2026-08-31' });
  t.equal(v.billsWithoutSchedule, undefined, 'it isn’t asked about');
  const e = await refusal(() => spread(c, 'HUY', bill));
  t.notEqual(e.code, 'accepted', `no schedule on it: ${e.message}`);
  t.equal((await c.balances('242'))['242'], 0);
});

test('319: a recurring bill doesn’t repeat it by itself', async (t) => {
  const c = await make('tt133');
  const bill = await posted(c);
  const e = await refusal(() =>
    c.write('create_recurring_template', {
      name: 'Thuê',
      documentType: PI,
      fromDocument: { name: bill },
      frequency: 'monthly',
      startDate: '2026-09-05',
      dayOfMonth: 5,
    })
  );
  t.match(String(e.message), /not to the account of its item/);
});

test('319: the United States', async (t) => {
  const { fyo, tool, leaf } = (await company()) as Any;
  t.teardown(() => fyo.close());
  const bill = (more: Any = {}, line: Any = {}) =>
    tool('create_draft_purchase_invoice', {
      party: 'Seller',
      date: '2026-08-05',
      items: [
        { item: 'Service', quantity: 1, rate: '1200.00', tax: null, ...line },
      ],
      ...more,
    });
  const why = async (more: Any, line: Any) => {
    const e = await refusal(() => bill(more, line));
    return (
      e.details?.issues?.map((i: Any) => i.code).join() ??
      e.details?.reason ??
      e.code
    );
  };
  const asset = await leaf({ rootType: 'Asset', accountType: 'Cash' });
  t.equal(
    await why({}, { account: asset }),
    'LINE_ACCOUNT_NOT_HERE',
    'a chart with no such account: nothing may be named'
  );
  const parent = (await fyo.getValue(
    'Account',
    asset,
    'parentAccount'
  )) as string;
  const top = (await fyo.getValue(
    'Account',
    parent,
    'parentAccount'
  )) as string;
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Prepaid Expenses',
      rootType: 'Asset',
      parentAccount: top || parent,
    })
    .sync();
  const own = { account: 'Prepaid Expenses' };
  t.equal(await why({}, { account: asset }), 'LINE_ACCOUNT_NOT_ALLOWED');
  const { result: context } = (await invokeAgentTool(
    fyo,
    'get_company_context',
    {}
  )) as Any;
  t.deepEqual(context.prepaidAccounts, ['Prepaid Expenses'], 'it is listed');

  const d = await bill({}, own);
  t.match(d.prepaidLines.message, /tax preparer/, 'whose question it is');
  t.doesNotMatch(d.prepaidLines.message, /at most 3 years/);
  t.doesNotMatch(d.prepaidLines.message, /uses the cash method/);

  // A discount before tax posts to an account of its own here.
  const settings = (await fyo.doc.getDoc('AccountingSettings')) as Any;
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: await leaf({ rootType: 'Income' }),
  });
  const discounted = async (line: Any) => {
    const { name } = await bill({}, line);
    const doc = (await fyo.doc.getDoc(PI, name)) as Any;
    await doc.items[0].set('itemDiscountPercent', 10);
    await doc.sync();
    return refusal(() =>
      tool('request_approval', { schemaName: PI, name })
    ) as Promise<Any>;
  };
  const refused = await discounted(own);
  t.equal(
    refused.details?.reason ?? refused.details?.coreCode,
    'PREPAID_LINE_DISCOUNT',
    refused.message
  );
  t.match(String(refused.message), /Give each line its price after/);
  t.equal((await discounted({})).code, 'accepted', 'a cost account as ever');

  // Income in advance: the approval has no sentence on unpaid money here.
  const liability = (await fyo.getValue(
    'Account',
    await leaf({ rootType: 'Liability', accountType: 'Payable' }),
    'parentAccount'
  )) as string;
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Deferred Revenue',
      rootType: 'Liability',
      parentAccount: liability,
    })
    .sync();
  await settings.setAndSync({ enableDiscounting: false });
  const { name, deferredLines } = await tool('create_draft_sales_invoice', {
    party: 'Buyer',
    date: '2026-08-05',
    items: [
      {
        item: 'Service',
        quantity: 1,
        rate: '1200.00',
        tax: null,
        account: 'Deferred Revenue',
      },
    ],
  });
  t.equal(deferredLines.lines.length, 1);
  t.doesNotMatch(deferredLines.message, /hasn't paid/);
  const asked = await tool('request_approval', { schemaName: SI, name });
  const { result: read } = (await invokeAgentTool(fyo, 'get_approval', {
    id: asked.approval.id,
  })) as Any;
  t.equal(read.deferredLines[0].unpaid, undefined);
  const invoice = (await fyo.doc.getDoc(SI, name)) as Any;
  t.equal(invoice.items[0].account, 'Deferred Revenue');
});

test('close', closeAll);
