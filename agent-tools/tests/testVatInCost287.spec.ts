/**
 * Issue 287 part 2 (task wo1): a company that can't deduct input VAT posts it
 * to the bill's own lines, and nothing to 133.
 *
 * The amounts are worked out here by hand: a service of 1,000,000 with 10%
 * VAT costs 1,100,000. The bill itself stays as printed: net, VAT, total.
 *
 * Synthetic: names, tax codes and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import {
  Any,
  Company,
  group,
  make,
  opened,
  PI,
  tokenBefore,
} from './vatCompany287';

const LINE = {
  item: 'Dịch vụ',
  quantity: 1,
  rate: '1000000',
  tax: 'VAT-10-IN',
};
const stored = async (c: Company, name: string) =>
  !!(
    (await c.fyo.db.getAllRaw(PI, {
      fields: ['vatPostedTo'],
      filters: { name },
    })) as Any[]
  )[0].vatPostedTo;

test('#287: who can’t deduct has the VAT in the cost', async (t) => {
  for (const [name, type, set, cost] of [
    ['group 1', 'micro', group(1), true],
    ['group 2', 'micro', group(2), true],
    ['group 3', 'micro', group(3), false],
    ['group 4', 'micro', group(4), false],
    ['no group set', 'micro', undefined, false],
    ['a household', 'household', undefined, true],
    ['Circular 133', null, undefined, false],
  ] as [string, string | null, Any, boolean][]) {
    const c = await make(type, set);
    const d = await c.bill();
    t.deepEqual(
      [d.netTotal, d.grandTotal].map(Number),
      [1000000, 1100000],
      `${name}: the bill as printed`
    );
    await c.post(PI, d.name);
    t.deepEqual(
      await c.balances('133', '642', '331'),
      cost
        ? { 133: 0, 642: 1100000, 331: -1100000 }
        : { 133: 100000, 642: 1000000, 331: -1100000 },
      name
    );
    t.equal(await stored(c, d.name), cost, `${name}: stored on it`);
  }
});

test('#287: two lines and two rates: each line its own VAT', async (t) => {
  const c = await make('micro', group(2));
  // 10% of 333,333 and of 666,668 is one row of 100,000; 5% of 200,001 is
  // 10,000. 333,333 / 1,000,001 of 100,000 is 33,333, the last line the rest.
  const lines = [
    ['A', '333333', 'VAT-10-IN'],
    ['B', '666668', 'VAT-10-IN'],
    ['C', '200001', 'VAT-5-IN'],
    ['D', '50000', null],
  ] as [string, string, string | null][];
  for (const [name] of lines)
    await c.write('create_item', {
      name,
      for: 'Purchases',
      itemType: 'Service',
      incomeAccount: c.acc('5113'),
      expenseAccount: c.acc(name === 'B' ? '6421' : '6422'),
      tax: null,
    });
  const d = await c.bill({
    items: lines.map(([item, rate, tax]) => ({ item, quantity: 1, rate, tax })),
  });
  await c.post(PI, d.name);
  t.deepEqual(await c.balances('133', '6421', '6422', '331'), {
    133: 0,
    6421: 666668 + 66667,
    6422: 333333 + 33333 + 200001 + 10000 + 50000,
    331: -1360002,
  });
});

test('#287: the day is the invoice’s own; a return follows its bill', async (t) => {
  const c = await make('micro', group(3));
  const before = await c.bill({ date: '2026-08-05' });
  await c.post(PI, before.name);
  t.deepEqual(await c.balances('133'), { 133: 100000 });
  await c.set(group(2, '2026-09-01'));
  const late = await c.bill({
    date: '2026-09-10',
    invoiceDate: '2026-08-20',
    invoiceSeries: 'C26AAA',
    invoiceNumber: '1',
  });
  await c.post(PI, late.name);
  t.deepEqual(await c.balances('133', '642'), { 133: 200000, 642: 2000000 });
  const after = await c.bill({ date: '2026-09-10' });
  await c.post(PI, after.name);
  t.deepEqual(await c.balances('133', '642'), { 133: 200000, 642: 3100000 });

  const back = async (name: string) => {
    const r = await c.write('create_draft_credit_note', {
      invoiceType: PI,
      invoice: name,
      date: '2026-09-15',
      returnReason: 'Trả lại dịch vụ (mẫu)',
    });
    await c.post(PI, r.name);
    return r.name as string;
  };
  await back(before.name);
  t.deepEqual(
    await c.balances('133', '642'),
    { 133: 100000, 642: 2100000 },
    '133'
  );
  const note = await back(after.name);
  t.deepEqual(
    await c.balances('133', '642'),
    { 133: 100000, 642: 1000000 },
    'cost'
  );
  t.equal(await stored(c, note), true);
  await c.post(PI, note, 'cancel');
  t.deepEqual(await c.balances('133', '642'), { 133: 100000, 642: 2100000 });
  const doc = (await c.doc(PI, after.name)) as Doc;
  t.ok(doc.vatPostedTo, 'kept through the return and its cancel');
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
