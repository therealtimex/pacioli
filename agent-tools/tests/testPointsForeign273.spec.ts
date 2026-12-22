/**
 * Issues 273 and 276: a sale in đồng on books kept in USD can't be paid with
 * points, so no return of one ever has points to give back. Both ways in
 * refuse it: the agent's tool, and the core for a document made another way.
 * All data is made up.
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import { redeemableLoyaltyPoints } from 'models/helpers';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
let seq = 0;

const write = async (name: string, args: Any): Promise<Any> =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `points-foreign-${++seq}`,
      agentId: 'a',
      reason: 'issue 273',
      ...args,
    })
  ).result;
const refused = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected a refusal');
};
const sales = async () =>
  (await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })).length;

test('issue 273: đồng sales on USD books take no points', async (t) => {
  await write('create_item', {
    name: 'X',
    for: 'Both',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });
  await write('create_loyalty_program', {
    name: 'Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 300,
    expenseAccount: accountName('64227'),
  });
  await write('create_party', {
    name: 'Dong Customer',
    role: 'Customer',
    currency: 'VND',
  });
  await write('set_customer_loyalty_program', {
    party: 'Dong Customer',
    program: 'Club',
  });
  const sale = (extra: Any) =>
    fyo.doc.getNewDoc('SalesInvoice', {
      party: 'Dong Customer',
      account: accountName('131'),
      currency: 'VND',
      exchangeRate: 1 / 25400,
      loyaltyProgram: 'Club',
      items: [
        {
          item: 'X',
          quantity: 3,
          rate: fyo.pesa(254000),
          account: accountName('5111'),
        },
      ],
      ...extra,
    } as Any) as Any;
  // Points to pay with, so having none isn't why it is refused.
  const earned = sale({ date: new Date('2026-09-01') });
  await earned.sync();
  await earned.submit();
  const points = await redeemableLoyaltyPoints(
    fyo,
    'Dong Customer',
    '2026-10-05'
  );
  t.ok(points > 0, `the customer has points: ${points}`);
  const before = await sales();

  const tool = await refused(() =>
    write('create_draft_sales_invoice', {
      party: 'Dong Customer',
      date: '2026-10-05',
      vndRate: '25400',
      items: [{ item: 'X', quantity: 3, rate: '254000', tax: null }],
      redeemLoyaltyPoints: 1,
    })
  );
  t.ok(
    /points are in USD; this invoice is in VND/.test(
      JSON.stringify([tool.message, tool.details])
    ),
    `the tool refuses it: ${String(tool.message)}`
  );

  const core = await refused(() =>
    sale({
      date: new Date('2026-10-05'),
      redeemLoyaltyPoints: true,
      loyaltyPoints: 1,
    }).sync()
  );
  t.ok(
    /loyalty points are in USD and cannot be redeemed on it/.test(core.message),
    `and so does the core: ${String(core.message)}`
  );
  t.equal(await sales(), before, 'nothing was saved');
  t.end();
});

closeTestFyo(fyo, __filename);
