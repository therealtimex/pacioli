/**
 * Issue 290: points on a sale in another currency go by its total in the
 * books' currency, at its own rate; and what is said of the sales a version
 * before that counted on their own amount. All data is made up.
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import { foreignSalePoints } from 'models/baseModels/LoyaltyProgram/foreignSalePoints';
import { pointsEarnedOn } from 'models/helpers';
import test from 'tape';
import { accountName, setupVnTestFyo } from './vnFixture';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const usdBooks = getTestFyo();
let fyo = usdBooks;
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const VND = 1 / 25400;
const NO_ROW = 'no entry';
let seq = 0;

const read = async (tool: string, input: Any = {}): Promise<Any> =>
  (await invokeAgentTool(fyo, tool, input)).result;
const write = (tool: string, input: Any): Promise<Any> =>
  read(tool, {
    idempotencyKey: `points-290-${++seq}`,
    agentId: 'points-test',
    reason: 'issue 290',
    ...input,
  });

async function customer(currency: string, program = 'Club') {
  const name = `Customer ${++seq} ${currency}`;
  await write('create_party', { name, role: 'Customer', currency });
  await write('set_customer_loyalty_program', { party: name, program });
  return name;
}
async function sell(
  party: string,
  currency: string,
  exchangeRate: number,
  rates: number[],
  extra: Any = {},
  quantity = 3
): Promise<Any> {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party,
    account: accountName('131'),
    date: parseCalendarDate('2026-09-01'),
    currency,
    exchangeRate,
    items: rates.map((rate) => ({
      item: 'X',
      quantity,
      rate: fyo.pesa(rate),
      account: accountName('5111'),
    })),
    ...extra,
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
}
/**
 * The sale with the entry versions up to 0.4.43 made: points, tier and amount
 * by its own total (762,000 VND: 1,524,000, Gold), or none under every tier.
 */
async function asBefore(selling: Promise<Any>): Promise<Any> {
  const sale = await selling;
  for (const { name } of (await fyo.db.getAllRaw('LoyaltyPointEntry', {
    fields: ['name'],
    filters: { invoice: sale.name },
  })) as Any[])
    await fyo.db.delete('LoyaltyPointEntry', name);
  const program = (await fyo.doc.getDoc(
    'LoyaltyProgram',
    sale.loyaltyProgram
  )) as Any;
  const earned = pointsEarnedOn(program, sale.grandTotal);
  if (earned) {
    const expiryDate = new Date(sale.date);
    expiryDate.setDate(expiryDate.getDate() + program.expiryDuration);
    await fyo.doc
      .getNewDoc('LoyaltyPointEntry', {
        loyaltyProgram: sale.loyaltyProgram,
        loyaltyProgramTier: earned.tier.tierName,
        customer: sale.party,
        invoice: sale.name,
        postingDate: sale.date,
        expiryDate,
        purchaseAmount: sale.grandTotal,
        loyaltyPoints: earned.points,
      })
      .sync();
  }
  return sale;
}
async function giveBack(sale: Any, quantity: number): Promise<Any> {
  const ret = (await sale.getReturnDoc()) as Any;
  await ret.items[0].set('quantity', -quantity);
  ret.returnReason = 'issue 290';
  ret.date = parseCalendarDate('2026-09-02');
  await ret.sync();
  await ret.submit();
  return ret;
}
const entry = async (name: string) => {
  const rows = (await fyo.db.getAll('LoyaltyPointEntry', {
    fields: ['loyaltyPoints', 'loyaltyProgramTier', 'purchaseAmount'],
    filters: { invoice: name },
  })) as Any[];
  return rows.length
    ? [
        rows.reduce((n, r) => n + r.loyaltyPoints, 0),
        rows[0].loyaltyProgramTier,
        rows[0].purchaseAmount.float,
      ]
    : NO_ROW;
};
const listed = async (party: string) =>
  (await read('list_foreign_sale_points', { party })).sales.map((s: Any) => [
    s.points,
    s.byRule,
    s.difference,
    s.used,
  ]);
const program = (name: string, tiers: Any[], extra: Any = {}) =>
  write('create_loyalty_program', {
    name,
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers,
    pointValue: 0.01,
    expiryDays: 300,
    expenseAccount: accountName('64227'),
    ...extra,
  });

const item = () =>
  write('create_item', {
    name: 'X',
    for: 'Both',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });

test('issue 290: programs and an item', async (t) => {
  await item();
  await program('Club', [
    { name: 'Base', pointsPerUnit: 1, minimumSpent: '0.00' },
    { name: 'Gold', pointsPerUnit: 2, minimumSpent: '1000.00' },
  ]);
  await program('From 1000', [
    { name: 'Only', pointsPerUnit: 1, minimumSpent: '1000.00' },
  ]);
  await program('Half', [
    { name: 'Half', pointsPerUnit: 0.5, minimumSpent: '0.00' },
  ]);
  t.end();
});

test('issue 290: what a sale earns', async (t) => {
  const cases: [string, string, number, number[], number, Any][] = [
    // The rounded rows: a cent under the tier, though 1,000.00 converted.
    [
      'three lines',
      'VND',
      VND,
      [8466666, 8466667, 8466667],
      1,
      [1000, 'Base', 999.99],
    ],
    ['one line', 'VND', VND, [25400000], 1, [2000, 'Gold', 1000]],
    ['30 USD of VND', 'VND', VND, [254000], 3, [30, 'Base', 30]],
    ['a stronger currency', 'EUR', 1.2, [300], 3, [2160, 'Gold', 1080]],
    ['under the tier by its rate', 'EUR', 0.9, [370], 3, [999, 'Base', 999]],
    ['the books’ own', 'USD', 1, [333.5], 3, [2002, 'Gold', 1000.5]],
  ];
  for (const [what, currency, rate, rates, quantity, want] of cases) {
    const party = await customer(currency);
    const sale = await sell(party, currency, rate, rates, {}, quantity);
    t.deepEqual(await entry(sale.name), want, what);
    t.deepEqual(await listed(party), [], 'by the rule, so not listed');
    const back = await giveBack(sale, quantity);
    if (rates.length === 1) {
      const kept = (await entry(sale.name))[0] + (await entry(back.name))[0];
      t.equal(kept, 0, 'returned whole, none is left');
    }
  }
  const party = await customer('VND', 'Half');
  await sell(party, 'VND', VND, [254000 * 1.1]);
  t.deepEqual(await listed(party), [], 'half a point a unit: not listed');
  t.end();
});

test('issue 290: sales from before the rule', async (t) => {
  const party = await customer('VND');
  const sale = await asBefore(sell(party, 'VND', VND, [254000]));
  t.deepEqual(await entry(sale.name), [1524000, 'Gold', 762000], 'as it was');
  t.deepEqual(await listed(party), [[1524000, 30, 1523970, 0]]);
  const page = await read('get_customer_loyalty', { party });
  t.deepEqual(
    page.entries.map((e: Any) => [e.invoiceTotal, e.invoiceOwnTotal]),
    [['30.00', { currency: 'VND', total: '762000.00' }]],
    'its total in the books’ currency'
  );
  t.equal(page.foreignSales.length, 1, 'and the sale is on the page');
  t.equal(page.foreignSales[0].returned, false);

  const third = await giveBack(sale, 1);
  t.equal((await entry(third.name))[0], -508000, 'a third of what it earned');
  t.deepEqual(await listed(party), [[1016000, 20, 1015980, 0]], 'what is left');
  t.equal(
    (await read('list_foreign_sale_points', { party })).sales[0].returned,
    true
  );
  await third.cancel();
  t.deepEqual(await listed(party), [[1524000, 30, 1523970, 0]], 'cancelled');
  await giveBack(sale, 1);
  const rest = await giveBack(sale, 2);
  t.equal((await entry(rest.name))[0], -1016000, 'the rest takes the rest');
  t.deepEqual(await listed(party), [], 'nothing left of it');

  const undone = await asBefore(sell(party, 'VND', VND, [254000]));
  await undone.cancel();
  t.deepEqual(await listed(party), [], 'nor of a cancelled one');
  t.end();
});

test('issue 290: returned after the customer left the program', async (t) => {
  for (const [quantity, want] of [
    [3, []],
    [1, [[1016000, 20, 1015980, 0]]],
  ] as [number, unknown[]][])
    for (const program of [null, 'Half']) {
      const party = await customer('VND');
      const sale = await asBefore(sell(party, 'VND', VND, [254000]));
      await write('set_customer_loyalty_program', { party, program });
      const ret = await giveBack(sale, quantity);
      t.equal(ret.loyaltyProgram || null, program, 'the return says that');
      t.deepEqual(await listed(party), want, `${quantity} of 3 back`);
    }
  t.end();
});

test('issue 290: too few points', async (t) => {
  const party = await customer('EUR');
  await asBefore(sell(party, 'EUR', 1.2, [300]));
  t.deepEqual(await listed(party), [[900, 2160, -1260, 0]]);
  const none = await customer('EUR', 'From 1000');
  const sale = await asBefore(sell(none, 'EUR', 1.2, [300]));
  t.equal(await entry(sale.name), NO_ROW, 'under every tier: it earned none');
  const checkFirst = async () => {
    const { sales, customers } = await read('list_foreign_sale_points', {
      party: none,
    });
    return [
      sales.map((s: Any) => [s.points, s.byRule, s.difference, s.reason]),
      customers,
    ];
  };
  const said = [
    [[0, 1080, null, 'EARNED_NONE']],
    [{ party: none, tooMany: 0, tooFew: 0, used: 0 }],
  ];
  t.deepEqual(await checkFirst(), said, 'to check first, not in the sums');
  const club = (await fyo.doc.getDoc('LoyaltyProgram', 'From 1000')) as Any;
  for (const [what, refusing, open] of [
    ['switched off', { isEnabled: false }, { isEnabled: true }],
    ['used up', { maximumUse: 1, used: 1 }, { maximumUse: 0, used: 0 }],
    [
      'outside its dates',
      { fromDate: parseCalendarDate('2026-10-01') },
      { fromDate: parseCalendarDate('2020-01-01') },
    ],
  ] as [string, Any, Any][]) {
    await club.setMultiple(refusing);
    t.deepEqual(await checkFirst(), [[], []], `${what} now: not listed`);
    await club.setMultiple(open);
  }
  t.deepEqual(await checkFirst(), said, 'and listed again');
  t.end();
});

test('issue 290: a sale from before paid with points', async (t) => {
  const party = await customer('VND');
  await asBefore(sell(party, 'VND', VND, [254000]));
  const facts = async () => {
    const { sales, customers } = await read('list_foreign_sale_points', {
      party,
    });
    return [sales.map((s: Any) => s.invoice), customers];
  };
  const before = await facts();
  t.equal(before[0].length, 1, 'the one that earned');
  const paid = await asBefore(sell(party, 'VND', VND, [254000]));
  const [own] = (await fyo.db.getAllRaw('LoyaltyPointEntry', {
    fields: ['name'],
    filters: { invoice: paid.name },
  })) as Any[];
  await fyo.db.update('LoyaltyPointEntry', {
    name: own.name,
    loyaltyPoints: -100,
  });
  const markPaid = (name: string) =>
    fyo.db.update('SalesInvoice', { name, redeemLoyaltyPoints: true });
  await markPaid(paid.name);
  t.deepEqual(
    await facts(),
    [before[0], [{ party, tooMany: 1523970, tooFew: 0, used: 70 }]],
    'it isn’t listed; it used 70 more than the 30 the rule gives'
  );
  // The return saves its sale again, as this process has it.
  const back = await giveBack(paid, 1);
  for (const { name } of [paid, back]) await markPaid(name);
  t.deepEqual((await facts())[0], before[0], 'nor with a return');
  t.end();
});

test('issue 290: points already used', async (t) => {
  const party = await customer('VND');
  await asBefore(sell(party, 'VND', VND, [254000]));
  await asBefore(sell(party, 'VND', VND, [254000]));
  // No tool changes a customer's currency; the core would let them be used.
  const doc = (await fyo.doc.getDoc('Party', party)) as Any;
  await doc.setAndSync('currency', 'USD');
  const use = async (points: number) =>
    await sell(party, 'USD', 1, [10000], {
      redeemLoyaltyPoints: true,
      loyaltyPoints: points,
    });
  // Each could cover this one alone, so neither's points are missed.
  await use(200000);
  t.deepEqual(
    (await listed(party)).map((s: Any) => s[3]),
    [0, 0],
    'the other sale’s points cover it'
  );
  const all = await read('list_foreign_sale_points', { party });
  t.deepEqual(
    all.customers,
    [{ party, tooMany: 3047940, tooFew: 0, used: 199940 }],
    'but not were both gone: all but the 60 the rule gives'
  );
  t.equal(
    (await read('get_customer_loyalty', { party })).foreignUsed,
    199940,
    'and the customer’s page says that'
  );
  const more = await use(1500000);
  const now = await read('list_foreign_sale_points', { party });
  t.deepEqual(
    now.sales.map((s: Any) => [s.used, s.usedOn]),
    Array(2).fill([175970, [more.name]]),
    '1,700,000 used, 1,524,030 left without the one sale'
  );
  t.ok(/what the customer really paid/.test(now.note), 'with what to say');
  t.end();
});

test('issue 290: a program changed since', async (t) => {
  await program('Changed', [
    { name: 'Base', pointsPerUnit: 1, minimumSpent: '0.00' },
  ]);
  const party = await customer('VND', 'Changed');
  await asBefore(sell(party, 'VND', VND, [254000]));
  const later = await customer('VND', 'Changed');
  await sell(later, 'VND', VND, [254000]);
  // No tool can: a file edited another way.
  const doc = (await fyo.doc.getDoc('LoyaltyProgram', 'Changed')) as Any;
  await doc.collectionRules[0].set('collectionFactor', 3);
  await doc.sync();
  const { sales, customers } = await read('list_foreign_sale_points', {
    party,
  });
  t.deepEqual(
    sales.map((s: Any) => [s.points, s.byRule, s.difference, s.used, s.reason]),
    [[762000, null, null, 0, 'PROGRAM_CHANGED']],
    'said, never guessed'
  );
  t.deepEqual(customers, [{ party, tooMany: 0, tooFew: 0, used: 0 }]);
  t.deepEqual(await listed(later), [], 'a sale by the rule needs no guess');
  t.end();
});

test('issue 290: all customers, and nothing written', async (t) => {
  const count = async () =>
    (await fyo.db.getAllRaw('LoyaltyPointEntry', { fields: ['name'] })).length;
  const before = await count();
  const { sales, usedBy } = await foreignSalePoints(fyo);
  t.equal(sales.length, 8, 'every customer’s');
  t.equal(usedBy.size, 4, 'four of them have too many');
  t.equal(await count(), before);
  t.end();
});

closeTestFyo(usdBooks, __filename);

const vndBooks = getTestFyo();
setupVnTestFyo(vndBooks, __filename, { fiscalYear: 2026 });
test('issue 290: books in đồng, a sale in USD', async (t) => {
  fyo = vndBooks;
  await item();
  await program('Club', [
    { name: 'Base', pointsPerUnit: 1, minimumSpent: '0' },
    { name: 'Gold', pointsPerUnit: 2, minimumSpent: '10000000' },
  ]);
  const party = await customer('USD');
  const sale = await sell(party, 'USD', 25400, [40]);
  t.deepEqual(await entry(sale.name), [3048000, 'Base', 3048000], '120 USD');
  t.deepEqual(await listed(party), []);
  await asBefore(sell(party, 'USD', 25400, [200]));
  t.deepEqual(
    await listed(party),
    [[600, 30480000, -30479400, 0]],
    'before: 600 points for 15,240,000 VND'
  );
  t.end();
});
closeTestFyo(vndBooks, __filename);
