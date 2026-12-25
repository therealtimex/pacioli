/**
 * Issue 290: the owner corrects the points of a sale in another currency a
 * version before counted on its own amount: to the rule, entered on each
 * document, never points already used. All data is made up.
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import { correctLoyaltyPoints } from 'agent-tools/loyaltyCorrection';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { runInCompany } from 'agent-tools/companyContext';
import {
  earnedPointsSpent,
  loyaltyShortfallsOf,
  updatePartyPoints,
} from 'models/helpers';
import { makeCredential } from 'server/credentials';
import test from 'tape';
import { triedTwice } from './triedTwice360';
import { accountName, setupVnTestFyo } from './vnFixture';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
const VND = 1 / 25400;
const OWNER = 'owner-key-for-points-correction-0123456789';
const AGENT = 'agent-key-for-points-correction-0123456789';
let seq = 0;

const read = async (tool: string, input: Any = {}): Promise<Any> =>
  (await invokeAgentTool(fyo, tool, input)).result;
const write = (tool: string, input: Any): Promise<Any> =>
  read(tool, {
    idempotencyKey: `correction-290-${++seq}`,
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
async function sell(party: string, currency: string, extra: Any = {}) {
  const exchangeRate = { VND, EUR: 1.2, USD: 1 }[currency];
  const rate = { VND: 254000, EUR: 300, USD: 10000 }[currency]!;
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party,
    account: accountName('131'),
    date: parseCalendarDate('2026-09-01'),
    currency,
    exchangeRate,
    items: [
      {
        item: 'X',
        quantity: 3,
        rate: fyo.pesa(rate),
        account: accountName('5111'),
      },
    ],
    ...extra,
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
}
const entriesOf = async (invoice: string) =>
  (await fyo.db.getAll('LoyaltyPointEntry', {
    fields: ['name', 'loyaltyPoints', 'postingDate', 'expiryDate'],
    filters: { invoice },
    orderBy: 'created',
    order: 'asc',
  })) as Any[];
/** As versions up to 0.4.43 counted it: on its own total; or `none`. */
async function before(party: string, currency: string, own: number) {
  const sale = await sell(party, currency);
  for (const { name } of await entriesOf(sale.name))
    if (own)
      await fyo.db.update('LoyaltyPointEntry', {
        name,
        loyaltyPoints: own,
        purchaseAmount: sale.grandTotal.store,
      });
    else await fyo.db.delete('LoyaltyPointEntry', name);
  return sale;
}
const OLD_VND = 1524000;
async function giveBack(sale: Any, quantity: number): Promise<Any> {
  const ret = (await sale.getReturnDoc()) as Any;
  await ret.items[0].set('quantity', -quantity);
  ret.returnReason = 'issue 290';
  ret.date = parseCalendarDate('2026-09-02');
  await ret.sync();
  await ret.submit();
  return ret;
}
const net = async (doc: Any) =>
  (await entriesOf(doc.name)).reduce((n, e) => n + e.loyaltyPoints, 0);
const left = async (...docs: Any[]) =>
  (await Promise.all(docs.map(net))).reduce((a, b) => a + b, 0);
const page = (party: string, more: Any = {}) =>
  read('get_customer_loyalty', { party, ...more });
/** As the contact in memory has them, which the next change starts from. */
const contactPoints = async (party: string) =>
  ((await fyo.doc.getDoc('Party', party)) as Any).loyaltyPoints;
const offered = async (party: string, sale: Any) =>
  (await page(party)).foreignSales.find((s: Any) => s.invoice === sale.name)
    ?.correction;
const correct = (sale: Any, points: number, extra: Any = {}) =>
  correctLoyaltyPoints(fyo, {
    sale: sale.name,
    points,
    reason: 'counted in VND',
    approverId: 'Owner',
    approverKind: 'human',
    ...extra,
  });
const refusal = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    return [(e as Any).code, (e as Any).details?.reason ?? null];
  }
  return null;
};
const entryCount = async () =>
  (await fyo.db.getAllRaw('LoyaltyPointEntry', { fields: ['name'] })).length;
/** With the books' currency for a while, the core lets a customer use points. */
async function inBooksCurrency<T>(party: string, run: () => Promise<T>) {
  const doc = (await fyo.doc.getDoc('Party', party)) as Any;
  const was = doc.currency;
  await doc.setAndSync('currency', 'USD');
  const out = await run();
  await doc.setAndSync('currency', was);
  return out;
}
const use = (party: string, points: number) =>
  inBooksCurrency(party, () =>
    sell(party, 'USD', { redeemLoyaltyPoints: true, loyaltyPoints: points })
  );

test('issue 290: programs and an item', async (t) => {
  await write('create_item', {
    name: 'X',
    for: 'Both',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });
  const program = (name: string, tiers: Any[], expiryDays = 300) =>
    write('create_loyalty_program', {
      name,
      fromDate: '2020-01-01',
      toDate: '2099-12-31',
      tiers,
      pointValue: 0.01,
      expiryDays,
      expenseAccount: accountName('64227'),
    });
  const base = { name: 'Base', pointsPerUnit: 1, minimumSpent: '0.00' };
  const gold = { name: 'Gold', pointsPerUnit: 2, minimumSpent: '1000.00' };
  await program('Club', [base, gold]);
  await program('Short', [base, gold], 5);
  await program('Changed', [base]);
  await program('From 1000', [
    { name: 'Only', pointsPerUnit: 1, minimumSpent: '1000.00' },
  ]);
  t.end();
});

test('issue 290: a correction, and what comes after it', async (t) => {
  for (const [what, then, want] of [
    ['nothing', async () => [], 30],
    ['a third back', async (s) => [await giveBack(s, 1)], 20],
    [
      'that cancelled',
      async (s) => {
        const ret = await giveBack(s, 1);
        await ret.cancel();
        return [ret];
      },
      30,
    ],
    ['all of it back', async (s) => [await giveBack(s, 3)], 0],
    [
      'the sale cancelled',
      async (s) => {
        await s.cancel();
        return [];
      },
      0,
    ],
  ] as [string, (sale: Any) => Promise<Any[]>, number][]) {
    const party = await customer('VND');
    const sale = await before(party, 'VND', OLD_VND);
    const offer = await offered(party, sale);
    t.deepEqual(
      [offer.points, offer.entries],
      [-1523970, [{ invoice: sale.name, points: -1523970 }]],
      'one entry: nothing was returned'
    );
    await updatePartyPoints(fyo, party);
    t.equal(await fyo.getValue('Party', party, 'loyaltyPoints'), 1524000);
    // Issue 360: with passkeys, what the owner's device shows and signs.
    const [one, two] = await triedTwice(fyo, () => correct(sale, offer.points));
    t.equal(one.length, 1);
    t.deepEqual(one, two, 'the same each time, so it can be confirmed');
    const done = await correct(sale, offer.points);
    t.deepEqual([done.points, done.left], [-1523970, 30]);
    t.deepEqual((await page(party)).foreignSales, [], 'by the rule now');
    t.equal((await page(party)).points, 30, 'the customer’s points too');
    t.equal(
      await fyo.getValue('Party', party, 'loyaltyPoints'),
      30,
      'and as the contact keeps them'
    );
    t.equal(await left(sale, ...(await then(sale))), want, `then ${what}`);
  }
  t.end();
});

test('issue 290: a sale partly returned before', async (t) => {
  for (const [what, then, want] of [
    ['nothing', async () => [], 20],
    ['the second third back', async (s) => [await giveBack(s, 1)], 10],
    ['the rest back', async (s) => [await giveBack(s, 2)], 0],
    [
      'the first return cancelled',
      async (_, ret) => {
        await ret.cancel();
        return [];
      },
      30,
    ],
  ] as [string, (sale: Any, ret: Any) => Promise<Any[]>, number][]) {
    const party = await customer('VND');
    const sale = await before(party, 'VND', OLD_VND);
    const ret = await giveBack(sale, 1);
    const offer = await offered(party, sale);
    t.deepEqual(
      [offer.points, offer.entries],
      [
        -1015980,
        [
          { invoice: sale.name, points: -1523970 },
          { invoice: ret.name, points: 507990 },
        ],
      ],
      'one correction, entered on each document'
    );
    await correct(sale, offer.points);
    t.deepEqual([await net(sale), await net(ret)], [30, -10], 'as by the rule');
    const [first, ...rest] = [
      ...(await entriesOf(sale.name)),
      ...(await entriesOf(ret.name)),
    ].map((e) => [String(e.postingDate), String(e.expiryDate)]);
    t.ok(
      rest.every((r) => String(r) === String(first)),
      'with the dates of the points it corrects'
    );
    t.equal(await left(sale, ret, ...(await then(sale, ret))), want, what);
  }
  t.end();
});

test('issue 290: returned after the customer left the program', async (t) => {
  const party = await customer('VND');
  const [part, whole] = [
    await before(party, 'VND', OLD_VND),
    await before(party, 'VND', OLD_VND),
  ];
  await write('set_customer_loyalty_program', { party, program: null });
  const third = await giveBack(part, 1);
  await giveBack(whole, 3);
  t.equal(await offered(party, whole), undefined, 'all back: none to correct');
  const offer = await offered(party, part);
  t.equal(offer.points, -1015980);
  await correct(part, offer.points);
  t.deepEqual([await net(part), await net(third)], [30, -10]);
  t.end();
});

test('issue 290: points already used stay', async (t) => {
  const party = await customer('VND');
  const sale = await before(party, 'VND', OLD_VND);
  const ret = await giveBack(sale, 1);
  const used = await use(party, 600000);
  const offer = await offered(party, sale);
  t.deepEqual(
    [offer.points, offer.entries],
    [
      -416000,
      [
        { invoice: sale.name, points: -923990 },
        { invoice: ret.name, points: 507990 },
      ],
    ],
    'the limit is on the sale’s entry; the return’s is whole'
  );
  await correct(sale, offer.points);
  t.equal(await left(sale, ret), 600000, 'what was used is left');
  t.deepEqual(await loyaltyShortfallsOf(fyo, party), [], 'no sale is short');
  const now = (await page(party)).foreignSales;
  t.deepEqual(
    now.map((s: Any) => [
      s.points,
      s.byRule,
      s.used,
      s.correction,
      s.corrected,
    ]),
    [[600000, 20, 599980, null, true]],
    'still named, with nothing more to correct'
  );
  t.deepEqual(await refusal(() => correct(sale, 0)), [
    'CONFLICT',
    'POINTS_CHANGED',
  ]);
  await inBooksCurrency(party, () => used.cancel());
  const rest = await offered(party, sale);
  t.deepEqual(
    [rest.points, rest.entries],
    [-599980, [{ invoice: sale.name, points: -599980 }]],
    'the sale that used them cancelled: the rest, on the sale alone'
  );
  await correct(sale, rest.points);
  t.equal(await left(sale, ret), 20);

  const other = await customer('VND');
  const second = await before(other, 'VND', OLD_VND);
  const back = await giveBack(second, 1);
  await use(other, 600000);
  await correct(second, -416000);
  await back.cancel();
  t.equal(
    await left(second, back),
    600010,
    'a cancel gives the rule’s 10 back'
  );
  t.end();
});

test('issue 290: two sales whose points one use needs', async (t) => {
  const party = await customer('VND');
  const sales = [
    await before(party, 'VND', OLD_VND),
    await before(party, 'VND', OLD_VND),
  ];
  await use(party, 1000000);
  for (const [sale, points] of [
    [sales[0], -1523970],
    [sales[1], -524030],
  ] as [Any, number][]) {
    t.equal((await offered(party, sale)).points, points);
    await correct(sale, points);
    t.deepEqual(await loyaltyShortfallsOf(fyo, party), [], 'none is short');
  }
  t.equal(await left(...sales), 1000000, 'exactly what was used');
  t.end();
});

test('issue 290: too few points, and points that have expired', async (t) => {
  const party = await customer('EUR');
  const sale = await before(party, 'EUR', 900);
  const ret = await giveBack(sale, 1);
  const offer = await offered(party, sale);
  t.deepEqual(
    [offer.points, offer.entries, offer.lastDay],
    [
      840,
      [
        { invoice: sale.name, points: 1260 },
        { invoice: ret.name, points: -420 },
      ],
      '2027-06-27',
    ],
    'with the last day they can be used'
  );
  await correct(sale, 840);
  t.equal(await left(sale, ret), 1440);
  const late = await customer('EUR', 'Short');
  const old = await before(late, 'EUR', 900);
  t.equal((await offered(late, old)).lastDay, '2026-09-05', 'over by now');
  t.end();
});

test('issue 290: a sale that earned none', async (t) => {
  const party = await customer('EUR', 'From 1000');
  const sale = await before(party, 'EUR', 0);
  const ret = await giveBack(sale, 1);
  t.deepEqual(await entriesOf(ret.name), [], 'nothing to take back');
  t.equal((await offered(party, sale)).points, 720);
  const was = await entryCount();
  await updatePartyPoints(fyo, party);
  const kept = await contactPoints(party);
  t.deepEqual(await refusal(() => correct(sale, 720)), [
    'VALIDATION_ERROR',
    'CONFIRM_WHY',
  ]);
  t.equal(await entryCount(), was, 'refused: nothing written');
  t.equal(await contactPoints(party), kept, 'nor on the contact in memory');
  await correct(sale, 720, { currencyWasWhy: true });
  t.deepEqual([await net(sale), await net(ret)], [1080, -360]);
  t.deepEqual((await page(party)).foreignSales, []);
  await ret.cancel();
  t.equal(await left(sale, ret), 1080);
  const actions = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'reason', 'detail'],
    orderBy: 'created',
    order: 'desc',
  })) as Any[];
  t.equal(actions[0].action, 'correct_loyalty_points');
  t.equal(JSON.parse(actions[0].detail).currencyWasWhy, true, 'kept');
  t.end();
});

test('issue 290: what is refused writes nothing', async (t) => {
  const party = await customer('VND');
  const sale = await before(party, 'VND', OLD_VND);
  const was = await entryCount();
  for (const [what, run, want] of [
    ['another number', () => correct(sale, -1), ['CONFLICT', 'POINTS_CHANGED']],
    [
      'no such sale',
      () => correct({ name: 'SINV-9999' }, -1),
      ['CONFLICT', 'POINTS_CHANGED'],
    ],
    [
      'no reason',
      () => correct(sale, -1523970, { reason: ' ' }),
      ['VALIDATION_ERROR', null],
    ],
    [
      'a Delegate',
      () => correct(sale, -1523970, { approverKind: 'delegate' }),
      ['OWNER_ONLY', null],
    ],
    [
      'the agent',
      () => write('correct_loyalty_points', { sale: sale.name }),
      ['FORBIDDEN', 'OWNER_ONLY'],
    ],
  ] as [string, () => Promise<unknown>, unknown[]][])
    t.deepEqual(await refusal(run), want, what);
  t.equal(await entryCount(), was);

  // The action's record fails: the entries go with it.
  const { doc } = fyo;
  const make = doc.getNewDoc;
  doc.getNewDoc = function (this: typeof doc, ...args: Any[]) {
    if (args[0] === 'ApproverAction') throw new Error('no record');
    return (make as Any).apply(this, args);
  } as Any;
  await updatePartyPoints(fyo, party);
  let failed = '';
  try {
    await correct(sale, -1523970);
  } catch (e) {
    failed = (e as Error).message;
  } finally {
    doc.getNewDoc = make;
  }
  t.equal(failed, 'no record');
  t.equal(await entryCount(), was, 'together or not at all');
  t.equal(await contactPoints(party), 1524000);
  await correct(sale, -1523970);
  t.deepEqual(
    await refusal(() => correct(sale, -1523970)),
    ['CONFLICT', 'POINTS_CHANGED'],
    'twice does nothing'
  );
  t.equal(await net(sale), 30);

  const changed = await customer('VND', 'Changed');
  const old = await before(changed, 'VND', 762000);
  const right = await before(changed, 'VND', 762000);
  await correct(right, -761970);
  const program = (await fyo.doc.getDoc('LoyaltyProgram', 'Changed')) as Any;
  await program.collectionRules[0].set('collectionFactor', 3);
  await program.sync();
  const { foreignSales } = await page(changed);
  t.deepEqual(
    foreignSales.map((s: Any) => [s.invoice, s.reason, s.correction]),
    [[old.name, 'PROGRAM_CHANGED', null]],
    'tiers changed since: none offered, and a corrected one stays right'
  );
  t.end();
});

test('issue 290: only the owner’s key, on the route', async (t) => {
  const party = await customer('VND');
  const sale = await before(party, 'VND', OLD_VND);
  const keys = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'];
  const were = keys.map((k) => process.env[k]);
  [process.env[keys[0]], process.env[keys[1]]] = [OWNER, AGENT];
  const company = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => OWNER,
    agentToken: () => AGENT,
  };
  const post = async (key: string, method = 'POST') => {
    const { status, payload } = await runInCompany(company, () =>
      handleApprovalsRequest(
        {
          method,
          id: 'loyalty-points-correction',
          headers: { authorization: `Bearer ${key}` },
          body: {
            sale: sale.name,
            points: -1523970,
            reason: 'counted in VND',
            approverId: 'Owner',
            approverKind: 'human',
          },
        } as Any,
        { getFyo: () => fyo }
      )
    );
    return [status, (payload as Any).code ?? (payload as Any).left];
  };
  try {
    t.deepEqual(await post(AGENT), [403, 'FORBIDDEN'], 'the agent’s key');
    t.equal((await post('no key at all'))[0], 401);
    const by = {
      approverId: 'Owner',
      approverKind: 'human',
      reason: 'made up',
    };
    for (const kind of ['approver', 'viewer'] as const) {
      const { token } = await makeCredential(
        fyo,
        { kind, fullName: `Sample ${kind}` },
        by as never
      );
      t.equal((await post(token))[0], 403, `a named ${kind}`);
    }
    t.equal((await post(OWNER, 'GET'))[0], 405);
    t.equal(await net(sale), OLD_VND, 'nothing yet');
    t.deepEqual(await post(OWNER), [200, 30]);
  } finally {
    keys.forEach((k, i) =>
      were[i] === undefined ? delete process.env[k] : (process.env[k] = were[i])
    );
  }
  t.end();
});

test('issue 290: the customer’s entries say what it is', async (t) => {
  const party = await customer('VND');
  const sale = await before(party, 'VND', OLD_VND);
  const ret = await giveBack(sale, 1);
  await correct(sale, -1015980);
  const part = {
    sale: sale.name,
    total: -1015980,
    by: 'Owner',
    reason: 'counted in VND',
  };
  t.deepEqual(
    (await page(party, { asOf: '2026-09-30' })).entries
      .map((e: Any) => [
        e.invoice,
        e.points,
        e.correction ?? null,
        e.takenBack ?? false,
        e.redeemable ?? null,
        e.redeemedValue,
      ])
      .sort((a: Any, b: Any) => a[1] - b[1]),
    [
      [sale.name, -1523970, part, false, null, null],
      [ret.name, -508000, null, true, null, null],
      [ret.name, 507990, part, false, null, null],
      [sale.name, 1524000, null, false, true, null],
    ],
    'part of one correction: not taken back, to use or redeemed'
  );
  t.end();
});

test('issue 290: what a later cancel leaves other sales short of', async (t) => {
  const party = await customer('VND');
  const sale = await before(party, 'VND', OLD_VND);
  const used = await use(party, 1000);
  await correct(sale, -1523000);
  const want = [{ sale: used.name, points: 1000 }];
  t.deepEqual((await earnedPointsSpent(sale))?.usedOn, want, 'before it');
  await sale.cancel();
  t.equal(await net(sale), 0);
  t.deepEqual((await earnedPointsSpent(sale))?.usedOn, want, 'and after');

  // Already short by another sale's 30: only what this one takes counts.
  const both = await customer('VND');
  const [first, second] = [
    await before(both, 'VND', OLD_VND),
    await before(both, 'VND', OLD_VND),
  ];
  const last = await use(both, 1000);
  await correct(first, -1523970);
  await correct(second, -1523030);
  await first.cancel();
  await second.cancel();
  t.deepEqual(
    (await earnedPointsSpent(second))?.usedOn,
    [{ sale: last.name, points: 970 }],
    'the correction isn’t read as part of the cancel'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
