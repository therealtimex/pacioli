/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319: a sales invoice's line on an account for income in advance, and
 * who can't have one. Synthetic (shared rule 9).
 */
import test from 'tape';
import { getApprovalTool } from '../tools/approvals';
import { getBatchApprovalTool } from '../tools/batches';
import { Any, closeAll, Company, group, make, status } from './vatCompany287';

const SI = 'SalesInvoice';
const DAY = '2026-08-05';
const method = (value: string, effectiveFrom = '2026-01-01') => ({
  vatMethod: { method: value, effectiveFrom },
});
const DEDUCTS = method('deduction');
const YEAR = {
  item: 'Dịch vụ',
  quantity: 1,
  rate: '12000000',
  tax: 'VAT-10-OUT',
};
const on = (account: string | null, more: Any = {}) => ({
  ...YEAR,
  account,
  ...more,
});
const sell = (c: Company, items: Any[], more: Any = {}) =>
  c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: DAY,
    items,
    ...more,
  });
const codes = (p: Promise<Any>) =>
  p.then(
    () => null,
    (e: Any) =>
      e.details?.issues?.map((i: Any) => i.code) ?? [
        e.details?.reason ?? e.details?.coreCode ?? String(e.message),
      ]
  );
const rowsOf = async (c: Company, name: string) =>
  (
    (await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name },
    })) as Any[]
  )
    .map((r) => [r.account, Number(r.debit) - Number(r.credit)] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));

for (const type of ['tt133', 'tt99'])
  test(`319: ${type}, an invoice on 3387 posts there, its VAT in its month`, async (t) => {
    const c = await make(type, DEDUCTS);
    const a3387 = c.acc('3387');
    const ahead = await sell(c, [on('3387')]);
    t.deepEqual(ahead.deferredLines.lines, [
      { line: 1, account: a3387, byItem: false },
    ]);
    t.match(ahead.deferredLines.message, /create_allocation_schedule/);
    const plain = await sell(c, [YEAR]);
    t.equal(plain.deferredLines, undefined, 'nothing on its income account');
    await c.post(SI, ahead.name);
    await c.post(SI, plain.name);
    t.deepEqual(
      await rowsOf(c, ahead.name),
      (await rowsOf(c, plain.name))
        .map(([x, v]) => [x === c.acc('5113') ? a3387 : x, v] as const)
        .sort((x, y) => x[0].localeCompare(y[0])),
      'the same rows, but for the account'
    );
  });

test('319: which accounts an invoice’s line may name', async (t) => {
  const c = await make('tt133', DEDUCTS);
  for (const account of ['5111', '242', '2111', '3388', '131', '711'])
    t.deepEqual(
      await codes(sell(c, [on(account)])),
      ['LINE_ACCOUNT_NOT_ALLOWED'],
      account
    );
  const e = await sell(c, [on('5111')]).catch((x: Any) => x);
  t.deepEqual(e.details.issues[0].allowed, ['deferredIncome']);
  const own = await sell(c, [on('5113')]);
  t.equal(own.items[0].account, c.acc('5113'), 'the item’s own, by its code');
  t.equal(own.deferredLines, undefined);
  t.deepEqual(await codes(sell(c, [on('99999')])), ['LINE_ACCOUNT_NOT_USABLE']);
  t.deepEqual(await codes(sell(c, [on('3387', { item: 'Hàng' })])), [
    'LINE_ACCOUNT_STOCK_ITEM',
  ]);
  const { name } = await sell(c, [on('3387')]);
  const update = (items: Any[]) =>
    c.write('update_draft_invoice', {
      schemaName: SI,
      name,
      party: 'KH',
      date: DAY,
      items,
    });
  t.deepEqual(await codes(update([YEAR])), ['LINE_ACCOUNT_LEFT_OUT']);
  t.equal((await update([on('3387')])).deferredLines.lines.length, 1, 'kept');
  t.equal((await update([on(null)])).deferredLines, undefined, 'taken off');
});

test('319: who pays tax by revenue can’t, by the invoice’s day', async (t) => {
  const refused: [string, Any, string][] = [
    ['micro', group(1), 'LINE_ACCOUNT_TAX_ON_REVENUE'],
    ['micro', group(2), 'LINE_ACCOUNT_TAX_ON_REVENUE'],
    ['micro', group(3), 'LINE_ACCOUNT_TAX_ON_REVENUE'],
    ['micro', undefined, 'LINE_ACCOUNT_TAX_NOT_KNOWN'],
    ['household', status('revenuePercent'), 'LINE_ACCOUNT_TAX_ON_REVENUE'],
    ['landlord', undefined, 'LINE_ACCOUNT_TAX_ON_REVENUE'],
    ['tt133', method('direct'), 'LINE_ACCOUNT_TAX_ON_REVENUE'],
    ['tt133', undefined, 'LINE_ACCOUNT_TAX_NOT_KNOWN'],
    ['cooperative', DEDUCTS, 'LINE_ACCOUNT_TAX_NOT_KNOWN'],
  ];
  for (const [type, settings, code] of refused) {
    const c = await make(type, settings);
    t.deepEqual(
      await codes(sell(c, [on('3387', { tax: null })])),
      [code],
      `${type} ${JSON.stringify(settings ?? 'nothing said')}`
    );
  }
  const four = await make('micro', group(4));
  t.ok((await sell(four, [on('3387')])).deferredLines, 'group 4 can');

  const c = await make('tt133', DEDUCTS);
  const { name } = await sell(c, [on('3387')]);
  await c.set(method('direct', '2026-08-01'));
  t.deepEqual(
    await codes(c.write('request_approval', { schemaName: SI, name })),
    ['LINE_ACCOUNT_TAX_ON_REVENUE'],
    'changed since the draft: the request is refused'
  );
  t.ok(
    (await sell(c, [on('3387')], { date: '2026-07-31' })).deferredLines,
    'a day before it can'
  );
});

test('319: an item that is on 3387 itself goes on as before', async (t) => {
  const c = await make('micro', group(1));
  // create_item refuses such an account; an older file can have one.
  await c.fyo.doc
    .getNewDoc('Item', {
      name: 'Thuê năm',
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: c.acc('3387'),
      expenseAccount: c.acc('6422'),
    })
    .sync();
  const draft = await sell(c, [{ ...YEAR, item: 'Thuê năm', tax: null }]);
  t.equal(draft.deferredLines.lines[0].byItem, true);
  await c.post(SI, draft.name);
  t.equal((await c.balances('3387'))[3387], -12000000, 'posted there');
});

test('319: the tools name what they read for it', (t) => {
  for (const [tool, fields] of [
    [
      getApprovalTool,
      ['prepaidLines', 'deferredLines', 'unpaid', 'taxOnRevenue'],
    ],
    [
      getBatchApprovalTool,
      ['billsWithPrepaidLines', 'invoicesWithDeferredLines'],
    ],
  ] as const)
    for (const f of fields)
      t.ok(tool.description.includes(`\`${f}\``), `${tool.name}: ${f}`);
  t.end();
});

test('close', closeAll);
