/**
 * Issue 214: a customer whose points are below zero (the sale that earned them
 * was cancelled or returned after they were used) can still buy and return.
 * Every sale and credit note was refused ("only has -70 points"), also one
 * without points. Using more points than there are stays refused.
 * At a till: testTillReturnPoints180.spec.ts. Synthetic books.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { Any, Country, returnsCompany } from './returnsWithin';

/** 100 points earned, 90 used, 20 earned; the first sale undone: -70. */
async function belowZero(country: Country, undo: 'cancel' | 'return') {
  const c = await returnsCompany(country);
  const { fyo } = c;
  const k = country === 'Vietnam' ? 1000 : 1;
  let seq = 0;
  const write = async (tool: string, input: Any) =>
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `below-zero-${++seq}-key`,
      agentId: 'a',
      reason: 'test',
      ...input,
    });
  const [{ name: expenseAccount }] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    limit: 1,
  })) as Any[];
  const sell = async (date: string, total: number, extra: Any = {}) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Buyer',
      date: parseCalendarDate(date),
      items: [{ item: 'One', quantity: 1, rate: fyo.pesa(total * k) }],
      ...extra,
    } as Any) as Invoice;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const credit = async (sale: Invoice, date: string) => {
    const doc = (await sale.getReturnDoc()) as Invoice;
    doc.returnReason = 'test';
    await doc.set('date', parseCalendarDate(date));
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const points = async () =>
    Number(await fyo.getValue('Party', 'Buyer', 'loyaltyPoints')) / k;
  const redeemable = async (asOf: string) =>
    (
      (
        await invokeAgentTool(fyo, 'get_customer_loyalty', {
          party: 'Buyer',
          asOf,
        })
      ).result as Any
    ).redeemable / k;
  const use = (n: number) => ({
    loyaltyProgram: 'Club',
    redeemLoyaltyPoints: true,
    loyaltyPoints: n * k,
  });

  const older = await sell('2026-02-01', 10);
  await write('create_loyalty_program', {
    name: 'Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 30,
    expenseAccount,
  });
  await write('set_customer_loyalty_program', {
    party: 'Buyer',
    program: 'Club',
  });
  const earned = await sell('2026-03-01', 100);
  await sell('2026-03-16', 50, use(90));
  const small = await sell('2026-03-17', 20);
  if (undo === 'cancel') await earned.cancel();
  else await credit(earned, '2026-03-20');
  return { fyo, sell, credit, points, redeemable, use, older, small };
}

const outcome = async (run: () => Promise<Invoice>) => {
  try {
    return (await run()).submitted ? 'posted' : 'not posted';
  } catch (err) {
    return (err as Error).message;
  }
};

for (const [country, undo] of [
  ['United States', 'cancel'],
  ['United States', 'return'],
  ['Vietnam', 'cancel'],
] as [Country, 'cancel' | 'return'][])
  test(`${country}: points at -70 after a ${undo}`, async (t) => {
    const b = await belowZero(country, undo);
    try {
      t.equal(await b.points(), -70, 'below zero');
      // What can be used is counted by the points still valid, as before: the
      // 20 earned since.
      t.equal(await b.redeemable('2026-03-18'), 20, '20 can be used');
      for (const [what, extra] of [
        ['21 points', b.use(21)],
        ['1 point, not marked as used', { loyaltyPoints: 1 }],
      ] as [string, Any][])
        t.match(
          await outcome(() => b.sell('2026-03-18', 50, extra)),
          /^Buyer only has/,
          `a sale with ${what}: refused`
        );
      t.equal(
        await outcome(() => b.credit(b.older, '2026-03-21')),
        'posted',
        'a credit note of a sale from before the program'
      );
      t.equal(await b.points(), -70, 'which changes no points');
      t.equal(
        await outcome(() => b.sell('2026-03-22', 60)),
        'posted',
        'a sale without points'
      );
      t.equal(await b.points(), -10, 'its 60 count');
      t.equal(
        await outcome(() => b.credit(b.small, '2026-03-22')),
        'posted',
        'a credit note of a sale that earned 20'
      );
      t.equal(await b.points(), -30, 'its 20 are taken back');
      await b.sell('2026-03-23', 40);
      t.equal(await b.points(), 10, 'above zero again, once enough is earned');

      const can = await b.redeemable('2026-03-24');
      t.match(
        await outcome(() => b.sell('2026-03-24', 50, b.use(can + 1))),
        /only has/,
        `one more than the ${can} that can be used: refused`
      );
      t.match(
        await outcome(() =>
          b.sell('2026-03-24', 50, {
            loyaltyPoints: 11 * b.use(1).loyaltyPoints,
          })
        ),
        /only has/,
        'more than the balance, not marked as used: refused'
      );
      t.equal(
        await outcome(() => b.sell('2026-03-24', 50, b.use(10))),
        'posted',
        'a sale with the 10: posted'
      );
      t.equal(await b.points(), 0, 'and none are left');
    } finally {
      await b.fyo.close();
    }
  });
