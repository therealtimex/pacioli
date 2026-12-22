/**
 * Issues 289 and 291, finance-architect's reading: what a period's change
 * means is said by its cause (VAT the company owes itself, a credit note), VAT
 * on imports isn't in the supplier's price, and only periods an earlier
 * version can have shown are compared. Synthetic TT133 company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import {
  shownBeforeUntil,
  shownUntil,
  VAT_RETURN_RULES,
} from '../vatReturnChanges';
import { updatedAt } from './vatReturnMoment';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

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
    items: [{ item: 'Thing', quantity: 1, rate: fyo.pesa(amount), tax }],
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
};
const read = async (period: string, more: Any = {}) =>
  (await invokeAgentTool(fyo, 'get_vat_return', { period, ...more }))
    .result as Any;
const warned = (r: Any) =>
  r.issues.some((i: Any) => i.code === 'EARLIER_PERIOD_CHANGED');
const brief = (c: Any) => ({
  lines: Object.fromEntries(
    c.lines.map((l: Any) => [l.id, [Number(l.before), Number(l.now)]])
  ),
  effect: c.effect,
  amount: c.amount && Number(c.amount),
  causes: c.causes.map((x: Any) => x.why),
});

test('289 advice: setup', async (t) => {
  for (const [name, details] of [
    ['Own 10', [['33311', 10]]],
    ['Own held', [['33311', 10, '3388']]],
    ['Assets', [['1332', 10]]],
    [
      'Abroad',
      [
        ['1332', 10],
        ['33311', -10],
      ],
    ],
    [
      'Import goods',
      [
        ['1331', 10],
        ['33312', -10],
      ],
    ],
    [
      'Import assets',
      [
        ['1332', 10],
        ['33312', -10],
      ],
    ],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: details.map(([account, rate, payment_account]) => ({
          account: at(account),
          rate,
          ...(payment_account ? { payment_account: at(payment_account) } : {}),
        })),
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
      .getNewDoc('Party', { name, role, defaultAccount: at(account) })
      .sync();

  await post('Purchase', '2026-07-03', 'VAT-10-IN', 1000000);
  await post('Purchase', '2026-07-04', 'Assets', 1000000);
  for (const month of ['08', '09', '10', '11', '12'])
    await post('Sales', `2026-${month}-02`, 'VAT-10-OUT', 5000000);
  const own = await post('Sales', '2026-08-05', 'Own 10', 1000000);
  const back = withReturnReason(await own.getReturnDoc()) as Any;
  await back.set('date', dateFromISO('2026-09-05'));
  await back.sync();
  await back.submit();
  await post('Purchase', '2026-10-05', 'Abroad', 1000000);
  await post('Purchase', '2026-11-05', 'Import goods', 1000000);
  await post('Purchase', '2026-12-05', 'Import assets', 1000000);
  await updatedAt(fyo);
  t.pass('ready');
});

test('289 advice: [22] changed too: the amount is this month’s own', async (t) => {
  const { changes } = await read('2026-08');
  t.deepEqual(brief(changes).lines[22], [100000, 200000]);
  t.deepEqual(
    [changes.effect, changes.amount, changes.carriedForwardChanged],
    ['tooLittle', '100000.00', true],
    'a missed sale of 1,000,000, though [40] comes to the same'
  );
});

test('289 advice: a credit note alone: that month’s return, not [38]', async (t) => {
  const { changes } = await read('2026-09', { carriedForwardIn: '0' });
  t.deepEqual(
    [changes.effect, changes.amount, brief(changes).causes],
    ['tooMuchSales', '100000.00', ['ownTemplate']]
  );
  t.match(
    changes.message,
    /100000\.00 too much VAT was declared for 2026-09\. Ask the accountant about a supplementary return for that period/
  );
  t.notOk(/\[38\]|purchase VAT/.test(changes.message), changes.message);
});

test('291 advice: VAT the company owes itself, on 1332', async (t) => {
  const { changes } = await read('2026-10', { carriedForwardIn: '0' });
  t.deepEqual(brief(changes), {
    lines: {
      24: [0, 100000],
      25: [0, 100000],
      36: [500000, 400000],
      '40a': [500000, 400000],
      40: [500000, 400000],
    },
    effect: 'selfPaid',
    amount: 100000,
    causes: ['inputVat', 'reverseCharge'],
  });
  t.match(
    changes.message,
    /100000\.00 of this is VAT that the company owes itself.*deducted only if the company has declared and paid it/
  );
  t.notOk(/too much was declared|\[38\]/.test(changes.message));
});

test('291 advice: VAT on imports isn’t in what the supplier is paid', async (t) => {
  const goods = (await read('2026-11', { carriedForwardIn: '0' })).changes;
  t.deepEqual(brief(goods), {
    lines: { 23: [900000, 1000000] },
    effect: null,
    amount: undefined,
    causes: ['reverseCharge'],
  });
  const assets = (await read('2026-12', { carriedForwardIn: '0' })).changes;
  t.deepEqual(
    [brief(assets).lines[23], brief(assets).lines[24], assets.effect],
    [undefined, [0, 100000], 'tooMuch'],
    'on 1332: [23] as it was, and no VAT on 33311 to ask about'
  );
});

test('289 advice: the periods that began before an update', (t) => {
  const zone = 'Asia/Ho_Chi_Minh';
  const of = (at: string) =>
    [false, true].map((quarterly) => shownUntil(new Date(at), zone, quarterly));
  t.deepEqual(of('2026-10-15T05:00:00Z'), ['2026-11-01', '2027-01-01']);
  t.deepEqual(of('2026-08-31T05:00:00Z'), ['2026-09-01', '2026-10-01']);
  t.deepEqual(of('2026-12-20T18:00:00Z'), ['2027-01-01', '2027-01-01']);
  t.deepEqual(
    of('2026-09-30T18:00:00Z'),
    ['2026-11-01', '2027-01-01'],
    '1 October in Vietnam'
  );
  t.end();
});

test('289 advice: a later period never showed the old figures', async (t) => {
  // The file is updated tomorrow; what follows is dated from that month on.
  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
  await updatedAt(fyo, tomorrow.toISOString());
  const until = (await shownBeforeUntil(fyo, false))!;
  const [y, m] = until.split('-').map(Number);
  const month = (n: number) =>
    new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  const said = async (period: string) => {
    const r = await read(period);
    return [Boolean(r.changes), warned(r)];
  };
  await post('Sales', `${month(0)}-05`, 'Own 10', 1000000);
  await post('Purchase', `${month(0)}-06`, 'Assets', 1000000);
  t.deepEqual(
    [await said(month(0)), await said(month(1))],
    [
      [false, true],
      [false, true],
    ],
    'it began after the update; [22] still has the periods before'
  );
  await post('Sales', `${month(-1)}-05`, 'Own 10', 1000000);
  t.deepEqual(await said(month(-1)), [true, true], 'the month of the update');
});

test('289 advice: a file made with these rules has nothing to compare', async (t) => {
  await fyo.db.update('PatchRun', {
    name: VAT_RETURN_RULES,
    created: new Date('2019-01-01T00:00:00.000Z'),
  } as Any);
  t.equal(await shownBeforeUntil(fyo, false), null, 'nothing posted before');
  await fyo.db.delete('PatchRun', VAT_RETURN_RULES);
  t.equal(await shownBeforeUntil(fyo, false), null, 'no moment known');
});

test('289 advice: a sale that holds its VAT isn’t clear, and the return says why', async (t) => {
  await post('Sales', '2026-07-20', 'Own held', 1000000);
  const july = await read('2026-07');
  t.equal(july.ownTemplates, undefined);
  t.match(
    july.issues.find((i: Any) => i.code === 'SALES_ON_OWN_TEMPLATE')?.message ??
      '',
    /doesn't show which line.*only with one row on 33311, at 10%, 8% or 5%/
  );
});
closeTestFyo(fyo, __filename);
