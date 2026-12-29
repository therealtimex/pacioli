/**
 * Issues 289 and 291: a period's return beside what earlier versions showed,
 * what to do about it in each direction, and [22] after a changed period.
 * Synthetic TT133 company, posted directly.
 */
import test from 'tape';
import { ModelNameEnum } from 'models/types';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { heldTaxRows } from 'models/baseModels/Invoice/heldTaxRows';
import { earlierPeriodChanged } from '../vatReturnChanges';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { updatedAt } from './vatReturnMoment';
import { accountName as at, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

const post = async (
  type: 'Sales' | 'Purchase',
  date: string,
  ...lines: [string, number][]
) => {
  const doc = fyo.doc.getNewDoc(`${type}Invoice`, {
    party: type,
    account: at(type === 'Sales' ? '131' : '331'),
    date: dateFromISO(date),
    items: lines.map(([tax, amount]) => ({
      item: 'Thing',
      quantity: 1,
      rate: fyo.pesa(amount),
      tax,
    })),
  }) as Any;
  await doc.sync();
  await doc.submit();
  return doc.name as string;
};
const read = async (period: string, more: Any = {}) => {
  await updatedAt(fyo);
  return (await invokeAgentTool(fyo, 'get_vat_return', { period, ...more }))
    .result as Any;
};
const line = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);
const warned = (r: Any) =>
  r.issues.some((i: Any) => i.code === 'EARLIER_PERIOD_CHANGED');
/** The changed lines as id: [before, now], the effect and the causes. */
const brief = (c: Any) =>
  c && {
    lines: Object.fromEntries(
      c.lines.map((l: Any) => [l.id, [Number(l.before), Number(l.now)]])
    ),
    effect: c.effect,
    amount: c.amount && Number(c.amount),
    causes: c.causes.map((x: Any) => [x.why, x.documents, Number(x.vat ?? 0)]),
  };

test('291 changes: setup', async (t) => {
  for (const [name, details] of [
    ['Own 10', [[at('33311'), 10]]],
    ['Assets', [[at('1332'), 10]]],
    ['Held', [[at('1388'), 10, at('1331')]]],
    [
      'Reverse',
      [
        [at('1331'), 10],
        [at('33311'), -10],
      ],
    ],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: details.map(([account, rate, payment_account]) => ({
          account,
          rate,
          payment_account,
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
  t.pass('ready');
});

test("291 changes: only Pacioli's templates: nothing is said, nothing differs", async (t) => {
  await post('Sales', '2026-07-05', ['VAT-10-OUT', 5000000]);
  await post('Sales', '2026-07-06', ['VAT-8-OUT', 1000000], ['VAT-5-OUT', 300]);
  await post('Purchase', '2026-07-07', ['VAT-10-IN', 1000000]);
  const july = await read('2026-07');
  t.deepEqual([july.changes, warned(july)], [undefined, false]);
  for (const kind of ['sales', 'purchase'] as const) {
    const range = { kind, fromDate: '2026-07-01', toDate: '2026-07-31' };
    t.equal(
      JSON.stringify(await getVatInvoiceList(fyo, range)),
      JSON.stringify(
        await getVatInvoiceList(fyo, { ...range, asBefore: true })
      ),
      `the ${kind} list is the same, byte for byte`
    );
  }
});

test('291 changes: a missed sale: too little was declared', async (t) => {
  await post('Sales', '2026-08-04', ['VAT-10-OUT', 9000000]);
  const own = await post('Sales', '2026-08-05', ['Own 10', 1000000]);
  const august = await read('2026-08', { carriedForwardIn: '0' });
  t.deepEqual(brief(august.changes), {
    lines: {
      27: [9000000, 10000000],
      28: [900000, 1000000],
      32: [9000000, 10000000],
      33: [900000, 1000000],
      34: [9000000, 10000000],
      35: [900000, 1000000],
      36: [900000, 1000000],
      '40a': [900000, 1000000],
      40: [900000, 1000000],
    },
    effect: 'tooLittle',
    amount: 100000,
    causes: [['ownTemplate', [own], 100000]],
  });
  t.ok(
    /100000\.00 too little VAT was declared for 2026-08\. Ask the accountant soon about a supplementary return/.test(
      august.changes.message
    ) && /It isn't a record of what was filed/.test(august.changes.message),
    august.changes.message
  );
});

test('291 changes: missed purchase VAT: too much, or only what is carried', async (t) => {
  await post('Sales', '2026-09-04', ['VAT-10-OUT', 9000000]);
  const van = await post('Purchase', '2026-09-05', ['Assets', 1000000]);
  const desk = await post('Purchase', '2026-09-06', ['Held', 2000000]);
  const september = await read('2026-09', { carriedForwardIn: '0' });
  t.deepEqual(brief(september.changes), {
    lines: {
      23: [3300000, 3000000],
      24: [0, 300000],
      25: [0, 300000],
      36: [900000, 600000],
      '40a': [900000, 600000],
      40: [900000, 600000],
    },
    effect: 'tooMuch',
    amount: 300000,
    causes: [['inputVat', [van, desk], 300000]],
  });
  t.ok(
    /300000\.00 too much was declared.*Don't file that period again.*in \[38\]/.test(
      september.changes.message
    ),
    september.changes.message
  );
  const carried = (await read('2026-09', { carriedForwardIn: '2000000' }))
    .changes;
  t.deepEqual(
    [carried.effect, carried.amount, carried.carried],
    ['carried', undefined, { before: '1100000.00', now: '1400000.00' }],
    'nothing to pay either way: only [43]'
  );
});

test('291 changes: both kinds in one month aren’t netted', async (t) => {
  await post('Sales', '2026-10-04', ['Own 10', 3000000]);
  await post('Purchase', '2026-10-05', ['Assets', 3000000]);
  const { changes } = await read('2026-10', { carriedForwardIn: '0' });
  t.deepEqual(
    [changes.effect, changes.lines.some((l: Any) => l.id === '40')],
    ['both', false],
    'also when the two come to the same tax'
  );
  await post('Sales', '2026-10-06', ['Own 10', 1000000]);
  const more = (await read('2026-10', { carriedForwardIn: '0' })).changes;
  t.deepEqual([more.effect, more.amount], ['both', undefined]);
  t.match(more.message, /corrected in different returns/);
});

test('291 changes: a reverse charge changes only [23]', async (t) => {
  await post('Purchase', '2026-11-05', ['Reverse', 1000000]);
  const { changes } = await read('2026-11', { carriedForwardIn: '0' });
  t.deepEqual(brief(changes), {
    lines: { 23: [900000, 1000000] },
    effect: null,
    amount: undefined,
    causes: [['reverseCharge', changes.causes[0].documents, 0]],
  });
});

test('291 changes: December on 1332, and January with and without [38]', async (t) => {
  await post('Purchase', '2026-12-05', ['Assets', 1000000]);
  // December as it was filed by the old rules: 500,000 to carry forward.
  const filed = '500000';
  const books = await read('2027-01');
  t.ok(warned(books), 'from the books: [22] comes with the sentence');
  t.match(
    books.issues.find((i: Any) => i.code === 'EARLIER_PERIOD_CHANGED').message,
    /use \[43\] of the return for the period just before this one, as first filed.*counted twice.*supplementary return/
  );
  const stated = await read('2027-01', { carriedForwardIn: filed });
  t.deepEqual(
    [warned(stated), line(stated, '43')],
    [false, 500000],
    'as filed: no sentence, and the missed 100,000 is not in it yet'
  );
  const found = await read('2027-01', {
    carriedForwardIn: filed,
    adjustmentUp: '100000',
  });
  t.equal(line(found, '43'), 600000, 'declared in [38]: counted once');
});

test('291 changes: a month after a changed one: "before" is what was shown, the advice is this month’s', async (t) => {
  // More bought than sold: something to carry into January by both rules.
  await post('Purchase', '2026-12-06', ['VAT-10-IN', 40000000]);
  await post('Purchase', '2027-01-05', ['Assets', 2000000]);
  const { changes, ...january } = await read('2027-01');
  const of = (id: string) => {
    const l = changes.lines.find((x: Any) => x.id === id);
    return l && [Number(l.before), Number(l.now)];
  };
  const shown = line(january, '22');
  t.equal(of('22')[1], shown, '[22] now is the return’s');
  t.ok(of('22')[0] < shown, '[22] before had less: 1331 alone');
  t.equal(of('43')[1], line(january, '43'), 'and so is [43]');
  t.equal(of('43')[0], of('22')[0], 'before: nothing in January itself');
  t.equal(changes.carriedForwardChanged, true);
  t.deepEqual(
    january.indicators.find((i: Any) => i.id === '22').otherAccounts,
    [at('1332'), at('1388')],
    '[22] names what is in it besides 1331'
  );
  t.deepEqual(
    [changes.effect, changes.carried].map((x) =>
      x && x.now ? Number(x.now) - Number(x.before) : x
    ),
    ['carried', 200000],
    'January’s own 200,000, not the earlier months’ again'
  );
  t.match(changes.message, /What follows is about 2027-01 alone/);
  const filed = (await read('2027-01', { carriedForwardIn: '500000' })).changes;
  t.deepEqual(
    [filed.carriedForwardChanged, filed.carried],
    [undefined, { before: '500000.00', now: '700000.00' }],
    'with the filed [43], nothing of the earlier months'
  );
});

test('291 changes: each kind by itself warns of [22], from its day on', async (t) => {
  const held = await heldTaxRows(fyo);
  const none = 'no output account';
  const of = async (others: string[], rows: typeof held, output: string) => {
    const out = [];
    for (const day of ['2026-08-05', '2026-08-06', '2026-09-05', '2026-09-07'])
      out.push(await earlierPeriodChanged(fyo, day, others, rows, [output]));
    return out;
  };
  t.deepEqual(await of([], [], none), [false, false, false, false], 'nothing');
  t.deepEqual(
    await of([], [], at('33311')),
    [false, true, true, true],
    'a sale on an own template, on 5 August'
  );
  t.deepEqual(
    await of([at('1332')], [], none),
    [false, false, false, true],
    'a bill on 1332, on 5 September'
  );
  t.deepEqual(
    await of([], held, none),
    [false, false, false, true],
    'a bill that holds its VAT, on 6 September'
  );
});
closeTestFyo(fyo, __filename);
