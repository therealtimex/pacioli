/**
 * Issue 299: what the return tells a file from before it: the sales whose
 * lines were counted wrongly, what they were and are, and [22] of the period
 * after. Also a charge that isn't VAT, which isn't called VAT. Synthetic TT133
 * company, posted directly.
 */
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { M, sameRateSetup, sell } from './sameRateSales299';
import { splitAt, updatedAt } from './vatReturnMoment';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });
// Months in 2097: an update between them is after the postings, whatever today
// is. A file is told only of what was posted before its update.
const NEVER = '2000-01-15T05:00:00.000Z';
const read = async (period: string, more: Any = {}) =>
  ((await invokeAgentTool(fyo, 'get_vat_return', { period, ...more })) as Any)
    .result;
const named = (r: Any, code = 'SALES_BESIDE_CHARGE') => {
  const i = r.issues.find((x: Any) => x.code === code);
  const num = (v: Any) => (v === undefined ? undefined : Number(v) / M);
  return (
    i && {
      documents: i.documents,
      before: [num(i.netBefore), num(i.vatBefore)],
      now: [num(i.net), num(i.vat)],
    }
  );
};

test('299: setup', async (t) => {
  await sameRateSetup(fyo);
  t.pass('ready');
});

const warned = async (period: string, more: Any = {}) =>
  (await read(period, more)).issues.some(
    (i: Any) => i.code === 'EARLIER_PERIOD_CHANGED'
  );

test('299: only the value was wrong: told, and [22] isn’t in doubt', async (t) => {
  await updatedAt(fyo, NEVER);
  await splitAt(fyo);
  const sale = await sell(
    fyo,
    '2026-07-05',
    ['VAT-5-OUT', 10],
    ['Charge10', 20]
  );
  t.deepEqual(named(await read('2026-07')), {
    documents: [sale.name],
    before: [10.666667, 0.5],
    now: [10, 0.5],
  });
  t.notOk(await warned('2026-08'), 'the VAT was right');
});

test('299: VAT that moved between two lines of the return', async (t) => {
  const sale = await sell(
    fyo,
    '2026-08-05',
    ['VAT-5-OUT', 10],
    ['VAT-10-OUT', 100],
    ['Two', 20]
  );
  const r = await read('2026-08');
  t.deepEqual(
    ['31', '33'].map(
      (id) => Number(r.indicators.find((i: Any) => i.id === id).value) / M
    ),
    [0.5, 10]
  );
  t.deepEqual(named(r), {
    documents: [sale.name],
    before: [110, 10.5],
    now: [110, 10.5],
  });
  const said = r.issues.find((x: Any) => x.code === 'SALES_BESIDE_CHARGE');
  t.equal(said.linesOnly, true);
  t.match(
    said.message,
    /on the wrong lines of this return\. The totals are the same: 110000000\.00 before tax and 10500000\.00 VAT/
  );
  t.notOk(await warned('2026-09'), 'its sum is as it was');
});

let first: Any;
test('299: a file from before is told, with what these sales were and are', async (t) => {
  first = await sell(fyo, '2097-04-05', ['VAT-10-OUT', 10], ['Charge10', 20]);
  await splitAt(fyo, NEVER);
  t.equal(
    named(await read('2097-04')),
    undefined,
    'not in a file made with this rule'
  );
  await splitAt(fyo);
  const april = await read('2097-04');
  t.deepEqual(named(april), {
    documents: [first.name],
    before: [10.666667, -1],
    now: [10, 1],
  });
  t.equal(april.changes, undefined, 'it doesn’t need the comparison');
  t.match(
    april.issues.find((x: Any) => x.code === 'SALES_BESIDE_CHARGE').message,
    /Earlier versions of Pacioli counted .* wrongly in this return: 10666667\.00 before tax and -1000000\.00 VAT\. Now it is 10000000\.00 and 1000000\.00\./
  );
  await splitAt(fyo, '2097-03-20T05:00:00.000Z');
  t.equal(named(await read('2097-04')), undefined, 'nor for a later period');
  await splitAt(fyo, '2097-04-20T05:00:00.000Z');
  t.ok(named(await read('2097-04')), 'but for the one it was updated in');
  await splitAt(fyo);
});

test('299: nothing to tell for sales that count as before', async (t) => {
  await sell(fyo, '2097-06-05', ['VAT-10-OUT', 10], ['VAT-5-OUT', 20]);
  await sell(fyo, '2097-06-06', ['Charge10', 20]);
  await sell(fyo, '2097-06-06', [null, 10], ['Charge10', 20]);
  await sell(fyo, '2097-06-07', ['Own10', 20], ['VAT-10-OUT', 3]);
  const back = await sell(
    fyo,
    '2097-06-08',
    ['VAT-10-OUT', 10],
    ['Charge10', 20]
  );
  const note = withReturnReason(await back.getReturnDoc()) as Any;
  await note.set('date', dateFromISO('2097-06-09'));
  await note.sync();
  await note.submit();
  t.equal(
    named(await read('2097-06')),
    undefined,
    'nor for a sale returned whole in the same return'
  );
});

test('299: the next period: use the filed [43], not the books', async (t) => {
  await updatedAt(fyo, NEVER);
  t.ok(await warned('2097-07'), 'an earlier sale has other VAT now');
  t.notOk(await warned('2097-07', { carriedForwardIn: '0' }), 'stated: no');
  await splitAt(fyo, NEVER);
  t.notOk(await warned('2097-07'), 'nor in a file made with this rule');
  await splitAt(fyo, '2097-02-15T05:00:00.000Z');
  t.notOk(
    await warned('2097-07'),
    'nor for sales that no version before it can have shown'
  );
  await splitAt(fyo);
});

test('299: beside another change: the comparison names these sales too', async (t) => {
  const own = await sell(fyo, '2097-08-05', ['Own10', 10]);
  const mixed = await sell(
    fyo,
    '2097-08-06',
    ['VAT-10-OUT', 10],
    ['Charge10', 20]
  );
  const both = await sell(fyo, '2097-08-07', ['Own10', 10], ['Charge10', 20]);
  const held = await sell(fyo, '2097-08-07', ['Held5', 10], ['Charge5', 20]);
  // Two templates, and the same by both rules.
  await sell(fyo, '2097-08-08', ['VAT-5-OUT', 10], ['Two', 20]);
  await updatedAt(fyo);
  const august = await read('2097-08');
  t.deepEqual(
    august.changes.causes.map((c: Any) => [c.why, c.documents]),
    [
      ['ownTemplate', [own.name, both.name, held.name]],
      ['besideCharge', [mixed.name]],
    ],
    'each sale by one cause'
  );
  t.deepEqual(
    august.changes.lines
      .filter((l: Any) => l.id === '28')
      .map((l: Any) => [Number(l.before) / M, Number(l.now) / M]),
    [[-0.5, 4]]
  );
  t.equal(named(august), undefined, 'and no sale is told twice');
  const april = await read('2097-04');
  t.deepEqual(
    [april.changes, named(april)?.documents],
    [undefined, [first.name]],
    'with no other change: the note alone'
  );
  await updatedAt(fyo, NEVER);
  t.deepEqual(
    named(await read('2097-08'))?.documents,
    [mixed.name, both.name, held.name],
    'a file of 0.4.44 to 0.4.49 showed all of them'
  );
});

test('299: with other input VAT too, the two are never netted', async (t) => {
  await sell(fyo, '2097-12-05', ['VAT-10-OUT', 10], ['Charge10', 20]);
  const bill = fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'Customer',
    account: at('331'),
    date: dateFromISO('2097-12-06'),
    items: [
      { item: 'Thing', quantity: 1, rate: fyo.pesa(10 * M), tax: 'Assets' },
    ],
  }) as Any;
  await bill.sync();
  await bill.submit();
  await updatedAt(fyo);
  const { changes } = await read('2097-12', { carriedForwardIn: '0' });
  t.deepEqual(
    [changes.effect, changes.causes.map((c: Any) => c.why)],
    ['both', ['inputVat', 'besideCharge']]
  );
  await updatedAt(fyo, NEVER);
});

test('299: a charge that isn’t VAT isn’t called VAT', async (t) => {
  const sale = await sell(fyo, '2097-09-05', ['Charge10', 20]);
  const r = await read('2097-09');
  const issue = r.issues.find((i: Any) => i.code === 'SALES_WITH_CHARGE');
  t.deepEqual(
    [issue.documents, Number(issue.net), Number(issue.charge), issue.vat],
    [[sale.name], 20 * M, 2 * M, undefined]
  );
  t.match(issue.message, /has a charge that isn't VAT/);
  t.notOk(/add them before you file|VAT:|[0-9] VAT/.test(issue.message));
  t.notOk(r.issues.some((i: Any) => i.code === 'SALES_ON_UNKNOWN_TEMPLATE'));
  const both = await sell(fyo, '2097-10-05', ['Both', 20]);
  const october = await read('2097-10');
  t.deepEqual(
    named(october, 'SALES_ON_UNKNOWN_TEMPLATE')?.documents,
    [both.name],
    'rows on both sides: today’s words'
  );
});

test('299: VAT and a charge in one template: only the VAT is VAT', async (t) => {
  for (const [i, [name, rows]] of (
    [
      [
        'VatAndFee',
        [
          ['33311', 10],
          ['5113', 5],
        ],
      ],
      [
        'HeldAndFee',
        [
          ['3388', 10, '33311'],
          ['711', 5],
        ],
      ],
    ] as [string, [string, number, string?][]][]
  ).entries()) {
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate, payment_account]) => ({
          account: at(account),
          rate,
          ...(payment_account ? { payment_account: at(payment_account) } : {}),
        })),
      })
      .sync();
    const period = `2098-0${i + 3}`;
    await sell(fyo, `${period}-05`, [name, 20]);
    const r = await read(period);
    const issue = r.issues.find((x: Any) => x.code === 'SALES_ON_OWN_TEMPLATE');
    t.deepEqual(
      [Number(issue.net), Number(issue.vat)],
      [21 * M, 2 * M],
      `${name}: 2 of VAT to add; the 1 of charge is in the amount before tax`
    );
  }
});

test('299: the VAT list tool gives nothing that is for the return', async (t) => {
  await sell(fyo, '2098-05-05', ['VAT-10-OUT', 20], ['Charge10', 10]);
  const range = {
    kind: 'sales' as const,
    fromDate: '2098-05-01',
    toDate: '2098-05-31',
  };
  t.equal(
    (await getVatInvoiceList(fyo, range)).splitAnew?.length,
    1,
    'the list has the sale'
  );
  const list = (await invokeAgentTool(
    fyo,
    'get_vat_invoice_list',
    range
  )) as Any;
  t.notOk('splitAnew' in list.result, 'the tool’s answer doesn’t');
});

test('299: beside held VAT, a charge may be VAT or not: said so', async (t) => {
  await sell(fyo, '2098-01-05', ['Held5', 20], ['Less10', 10]);
  const sale = await sell(fyo, '2098-01-06', ['Charge10', 20]);
  const r = await read('2098-01');
  const codes = r.issues.map((i: Any) => i.code);
  t.notOk(codes.includes('SALES_WITH_CHARGE'), 'not said to be no VAT');
  t.notOk(codes.includes('SALES_ON_UNKNOWN_TEMPLATE'), 'nor called VAT');
  const less = r.issues.find((i: Any) => i.code === 'SALES_BESIDE_HELD_VAT');
  t.ok(less.documents.includes(sale.name));
  t.match(less.account, /^3388/);
  t.deepEqual(
    [less.documents.length, Number(less.net), Number(less.charge), less.vat],
    [2, 30 * M, 1 * M, undefined]
  );
  t.match(less.message, /can't tell whether it is VAT/);
  t.notOk(/add them|[0-9] VAT/.test(less.message), 'nothing to add to the VAT');
  t.equal(
    Number(r.indicators.find((i: Any) => i.id === '28').value),
    1 * M,
    '[28] has the held VAT'
  );
});

test('299: an account in 333 without a number may be for VAT', async (t) => {
  const name = 'Thuế đầu ra khác';
  await fyo.doc
    .getNewDoc('Account', {
      name,
      rootType: 'Liability',
      parentAccount: at('333'),
      accountType: 'Tax',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Unnumbered',
      details: [{ account: name, rate: 10 }],
    })
    .sync();
  const sale = await sell(fyo, '2097-11-05', ['Unnumbered', 20]);
  const r = await read('2097-11');
  const of = (its: Any, code: string) =>
    its.issues.find((x: Any) => x.code === code);
  const issue = of(r, 'SALES_ON_UNKNOWN_ACCOUNT');
  t.deepEqual(
    [issue.documents, issue.account, Number(issue.net), Number(issue.charge)],
    [[sale.name], name, 20 * M, 2 * M]
  );
  t.notOk('vat' in issue, 'not called VAT');
  t.match(issue.message, /can't tell how much of it is VAT/);
  for (const code of ['SALES_WITH_CHARGE', 'SALES_ON_UNKNOWN_TEMPLATE'])
    t.notOk(of(r, code), `not ${code}`);

  // Beside a charge that isn't VAT, on 33311, and on a clear line's invoice.
  const make = (its: string, rows: [string, number][]) =>
    fyo.doc
      .getNewDoc('Tax', {
        name: its,
        details: rows.map(([account, rate]) => ({ account, rate })),
      })
      .sync();
  await make('UnnumberedFee', [
    [name, 10],
    [at('711'), 5],
  ]);
  await make('UnnumberedVat', [
    [name, 5],
    [at('33311'), 10],
  ]);
  // Held on it until payment, and then on 33311: that is VAT.
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'UnnumberedHeld',
      details: [
        { account: name, rate: 7, payment_account: at('33311') },
        { account: at('711'), rate: 5 },
      ],
    })
    .sync();
  await sell(fyo, '2097-03-05', ['UnnumberedHeld', 20]);
  const held = await read('2097-03');
  t.notOk(of(held, 'SALES_ON_UNKNOWN_ACCOUNT'), 'held VAT isn’t in doubt');
  t.equal(Number(of(held, 'SALES_ON_OWN_TEMPLATE')?.vat), 1.4 * M);
  // In the same month the list then reads that account: a fee stays out of it.
  await sell(fyo, '2097-03-06', ['UnnumberedFee', 20]);
  const beside = of(await read('2097-03'), 'SALES_ON_UNKNOWN_ACCOUNT');
  t.deepEqual(
    [Number(beside?.net), Number(beside?.charge)],
    [21 * M, 2 * M],
    'a known fee is never in the charge'
  );
  // Its 8% ended on 31 December 2026: that is said as well (issue 258).
  await make('UnnumberedCut', [
    [name, 5],
    [at('33311'), 8],
  ]);
  for (const [period, through] of [
    ['2026-11', undefined],
    ['2097-04', '2026-12-31'],
  ]) {
    await sell(fyo, `${period}-05`, ['UnnumberedCut', 10]);
    const cut = of(await read(period!), 'SALES_ON_UNKNOWN_ACCOUNT');
    t.deepEqual(
      [cut?.through, Number(cut?.known), Number(cut?.charge)],
      [through, 0.8 * M, 1.3 * M],
      `${period}: whether its 8% had ended`
    );
    t.equal(
      /31\/12\/2026.*the company owes the difference\. Ask/.test(cut?.message),
      !!through,
      cut?.message
    );
  }

  for (const [i, [tax, net, charge, known]] of (
    [
      ['UnnumberedFee', 21, 2, undefined],
      ['UnnumberedVat', 20, 3, 2],
    ] as [string, number, number, number | undefined][]
  ).entries()) {
    const period = `2097-0${i + 1}`;
    await sell(fyo, `${period}-05`, [tax, 20], ['VAT-10-OUT', 10]);
    const its = await read(period);
    const found = of(its, 'SALES_ON_UNKNOWN_ACCOUNT');
    t.deepEqual(
      [
        Number(found?.net),
        Number(found?.charge),
        found?.known && Number(found.known),
      ],
      [net * M, charge * M, known && known * M],
      `${tax}: what can be VAT; the fee isn’t in it`
    );
    t.equal(
      Number(its.indicators.find((x: Any) => x.id === '33').value),
      1 * M,
      `${tax}: the clear line is on the return`
    );
  }
});

closeTestFyo(fyo, __filename);
