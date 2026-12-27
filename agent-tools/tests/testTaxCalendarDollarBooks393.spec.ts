/**
 * Issue 393: the tax calendar of a company in Vietnam with its books in
 * dollars. What a return gives is in đồng, what only the ledger gives is in
 * dollars, a payment counts at its own đồng, and the two are never added.
 * Made-up companies, 25,000 đồng to the dollar.
 */
import test from 'tape';
import { ownerBrief } from '../packs/ownerBrief';
import { parseUnits } from '../decimal';
import { cashForecast } from '../finance/forecast';
import { payPartWith } from '../finance/tax/common';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { Any, closeAll, company, n, Row, view } from './taxCalendar393Kit';

test('393: VAT of a month that has ended, not paid', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.post('2026-07-01', ['1121-01', 10_000], ['4111', -10_000]);
  const r = await c.calendar('2026-08-10');
  t.deepEqual(view(r.of('vn-vat-2026-07')), [
    7_500_000,
    'VND',
    0,
    7_500_000,
    'unpaid',
  ]);
  t.deepEqual(
    [r.totals.unpaid, r.totals.inVnd].flatMap((x: Any) =>
      typeof x === 'object' ? [n(x.unpaid), n(x.overdue)] : [n(x)]
    ),
    [0, 7_500_000, 0],
    'the totals, each in its own currency'
  );
  const s = r.spendable;
  t.deepEqual(
    [s.spendable, s.why, n(s.cash), n(s.total), n(s.inVnd.total)],
    [null, 'TAX_IN_VND', 10_000, 0, 7_500_000]
  );
  t.deepEqual(
    [n(s.inVnd.dueWithin30.amount), s.inVnd.dueWithin30.obligations],
    [7_500_000, ['vn-vat-2026-07']]
  );
  t.match(s.sentence.en, /7,500,000 đồng/);
  t.match(s.sentence.en, /isn't worked out/);
  t.match(s.sentence.vi, /7\.500\.000 đồng/);
  const tie = r.ties.find((x: Any) => x.queue === 'vn-vat');
  t.equal(tie.compared, false, 'nothing is held against the account');
  const late = await c.calendar('2026-09-01');
  t.equal(n(late.totals.inVnd.overdue), 7_500_000);
});

test('393: the example of the issue, paid by each kind of entry', async (t) => {
  for (const [name, pay, value, expected] of [
    [
      'a rate is recorded',
      [
        ['33311', 300],
        ['1121-01', -300],
      ],
      '25000',
      0,
    ],
    [
      'the slip’s đồng exactly, from the dollars that left',
      [
        ['33311', 300],
        ['1121-01', -299.4],
        ['gain', -0.6],
      ],
      '25050.1002004',
      0,
    ],
    [
      'entered in đồng',
      [
        ['33311', 300],
        ['1121-09', -300, 7_500_000],
      ],
      null,
      0,
    ],
    [
      'in đồng at another rate, with a gain',
      [
        ['33311', 300],
        ['1121-09', -294, 7_500_000],
        ['gain', -6],
      ],
      null,
      0,
    ],
    [
      'and with a loss',
      [
        ['33311', 300],
        ['loss', 6],
        ['1121-09', -306, 7_500_000],
      ],
      null,
      0,
    ],
    [
      'part of it',
      [
        ['33311', 100],
        ['1121-01', -100],
      ],
      '25000',
      5_000_000,
    ],
    [
      'a lower rate',
      [
        ['33311', 300],
        ['1121-01', -300],
      ],
      '24990',
      3_000,
    ],
  ] as [string, Row[], string | null, number][]) {
    const c = await company();
    const s = c.fyo.singles.AccountingSettings as Any;
    const own = new Map([
      ['gain', s.exchangeGainAccount],
      ['loss', s.exchangeLossAccount],
    ]);
    await c.invoice(true, '2026-07-10', 7_500_000);
    const entry = await c.add(
      'JournalEntry',
      {
        entryType: 'Journal Entry',
        date: dateFromISO('2026-08-15'),
        accounts: pay.map(([k, amount, vnd]) => ({
          account: own.get(k) ?? c.acc(k),
          [amount > 0 ? 'debit' : 'credit']: c.fyo.pesa(Math.abs(amount)),
          ...(vnd
            ? {
                currency: 'VND',
                exchangeRate: Math.abs(amount) / vnd,
                foreignCredit: vnd,
              }
            : {}),
        })),
      },
      true
    );
    if (value) await c.rate(entry, value);
    const r = await c.calendar('2026-08-31');
    const o = r.of('vn-vat-2026-07');
    t.deepEqual(
      [n(o.unpaid), n(r.totals.inVnd.unpaid), n(r.totals.unpaid)],
      [expected, expected, 0],
      name
    );
    if (!expected) t.equal(typeof r.spendable.spendable, 'string');
  }
});

test('393: đồng that aren’t a round number of cents', async (t) => {
  // 370,370 đồng are 14.8148 dollars; the books have 14.81.
  for (const [name, rows, value] of [
    [
      'from the đồng account',
      [
        ['33311', 14.81],
        ['1121-09', -14.81, 370_370],
      ],
      null,
    ],
    [
      'with the bank’s fee in the same entry',
      [
        ['33311', 14.81],
        ['6422', 0.2],
        ['1121-09', -15.01, 375_372],
      ],
      null,
    ],
    [
      'from the dollar account, at the slip’s đồng ÷ the dollars',
      [
        ['33311', 14.81],
        ['1121-01', -14.81],
      ],
      '25008.102633356',
    ],
  ] as [string, Row[], string | null][]) {
    const c = await company();
    await c.invoice(true, '2026-07-10', 370_370);
    const pay = await c.post('2026-08-15', ...rows);
    if (value) await c.rate(pay, value);
    const r = await c.calendar('2026-08-31');
    t.deepEqual([n(r.of('vn-vat-2026-07').unpaid), r.overpaid], [0, []], name);
  }
});

test('393: two taxes in one entry are only known to half a cent', async (t) => {
  // 370,370 of VAT and 2,500,000 of corporate tax: 25,001 đồng to the dollar
  // for both, and the books don't say which had more.
  const both = async (vat: number, vnd: number, ...more: Row[]) => {
    const c = await company();
    await c.invoice(true, '2026-07-10', vat);
    if (more[0]?.[0] === '3334') await c.setAside(100);
    const others = more.reduce((x, [, amount]) => x + amount, 0);
    await c.post('2026-08-15', ['33311', 14.81], ...more, [
      '1121-09',
      -Number((14.81 + others).toFixed(2)),
      vnd,
    ]);
    const r = await c.calendar('2026-08-31');
    const vatOf = r.of('vn-vat-2026-07');
    return [
      n(vatOf.unpaid),
      r.overpaid,
      [...vatOf.payments, ...vatOf.corrections].map(
        (p: Any) => p.note?.split(' ')[0]
      ),
      n(r.of('vn-cit-2026-Q2')?.unpaid),
    ];
  };
  const cit: Row = ['3334', 100];
  t.deepEqual(
    await both(370_370, 2_870_370, cit),
    [0, [], ['105.00'], 0],
    'short'
  );
  t.deepEqual(
    await both(370_160, 2_870_370, cit),
    [0, [], ['105.00'], 0],
    'over'
  );
  t.deepEqual(
    await both(370_390, 2_870_370, cit),
    [0, [], ['125.00'], 0],
    'half a cent is 125 đồng'
  );
  t.deepEqual(
    await both(370_391, 2_870_370, cit),
    [126, [], [undefined], 0],
    'a đồng more stays open'
  );
  t.deepEqual(
    await both(370_370, 370_266),
    [104, [], [undefined], undefined],
    'VAT alone: 104 short is short'
  );
  t.deepEqual(
    await both(370_370, 375_266, ['6422', 0.2]),
    [0, [], ['104.00'], undefined],
    'with a bank fee'
  );
});

test('393: two taxes in one entry, paid at another rate', async (t) => {
  // VAT of 300 dollars and corporate tax of 500, set aside at 25,000; the
  // 20,000,000 đồng that paid them cost 784.31: a gain of 15.69.
  for (const [name, ...more] of [
    ['a gain', ['1121-09', -784.31, 20_000_000], ['515', -15.69]],
    ['a loss', ['1121-09', -816.33, 20_000_000], ['635', 16.33]],
    [
      'and a bank fee of 11,000 đồng',
      ['1121-09', -784.74, 20_011_000],
      ['6422', 0.43],
      ['515', -15.69],
    ],
  ] as [string, ...Row[]][]) {
    const c = await company();
    await c.invoice(true, '2026-07-10', 7_500_000);
    await c.setAside(500);
    await c.post('2026-08-15', ['33311', 300], ['3334', 500], ...more);
    const r = await c.calendar('2026-08-31');
    t.deepEqual(
      ['vn-vat-2026-07', 'vn-cit-2026-Q2'].map((id) => n(r.of(id).unpaid)),
      [0, 0],
      name
    );
    t.deepEqual(r.overpaid, [], `${name}: nothing beyond`);
  }
  // Input VAT set off in the same entry takes 100 of the 300 off.
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.invoice(false, '2026-07-11', 2_500_000);
  await c.setAside(500);
  await c.post(
    '2026-08-15',
    ['33311', 300],
    ['1331', -100],
    ['3334', 500],
    ['1121-09', -686.27, 17_500_000],
    ['515', -13.73]
  );
  const r = await c.calendar('2026-08-31');
  t.deepEqual(
    [
      n(r.of('vn-vat-2026-07').unpaid),
      n(r.of('vn-cit-2026-Q2').unpaid),
      r.overpaid,
    ],
    [0, 0, []],
    'with input VAT set off'
  );
});

test('393: a payment whose đồng nobody recorded', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.invoice(true, '2026-08-10', 2_500_000);
  const name = await c.post('2026-08-15', ['33311', 300], ['1121-01', -300]);
  const r = await c.calendar('2026-09-10');
  for (const [id, owed] of [
    ['vn-vat-2026-07', 7_500_000],
    ['vn-vat-2026-08', 2_500_000],
  ] as const) {
    const o = r.of(id);
    t.deepEqual(
      [o.amount, o.status, o.code, n(o.owed)],
      [null, 'notSized', 'TAX_PAYMENT_WITHOUT_VND', owed],
      id
    );
    t.ok(o.reason.includes(name) && /payment slip/.test(o.fact), 'and how');
  }
  t.deepEqual(
    [n(r.totals.unpaid), n(r.totals.inVnd.unpaid), r.spendable.spendable],
    [0, 0, null],
    'no amount, and nothing said to be free to spend'
  );
  t.deepEqual(
    [r.spendable.sentence.en, r.spendable.sentence.vi],
    [
      "Cash: −300 USD. What is left to spend isn't worked out: 3 tax items in đồng can't be sized yet.",
      'Tiền hiện có: −300 USD. Chưa tính được số tiền còn có thể chi: 3 khoản thuế tính bằng đồng chưa xác định được số tiền.',
    ],
    'no zero that reads as nothing to pay'
  );
  await c.rate(name, '25000');
  const then = await c.calendar('2026-09-10');
  t.deepEqual(
    [then.of('vn-vat-2026-07').status, n(then.of('vn-vat-2026-08').unpaid)],
    ['paid', 2_500_000],
    'once the rate is recorded'
  );
  const [p] = then.of('vn-vat-2026-07').payments;
  t.deepEqual(
    [n(p.amount), p.vndRate, p.vndRateSource],
    [7_500_000, '25000', 'Sample payment slip'],
    'with its rate and where it is from'
  );
});

test('393: what a payment without đồng doesn’t reach stays known', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.invoice(true, '2026-08-10', 2_500_000);
  await c.invoice(true, '2026-09-05', 1_250_000);
  await c.rate(
    await c.post('2026-08-15', ['33311', 300], ['1121-01', -300]),
    '25000'
  );
  await c.post('2026-09-08', ['33311', 500], ['1121-01', -500]);
  const r = await c.calendar('2026-09-10');
  t.deepEqual(
    ['07', '08', '09'].map((m) => {
      const o = r.of(`vn-vat-2026-${m}`);
      return [n(o.amount), o.currency, n(o.paid), o.status];
    }),
    [
      [7_500_000, 'VND', 7_500_000, 'paid'],
      [null, 'VND', 0, 'notSized'],
      [50, 'USD', 0, 'unpaid'],
    ],
    'the month before it, and the running one'
  );
});

test('393: a second payment, with no đồng, is dollars paid beyond', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.rate(
    await c.post('2026-08-15', ['33311', 300], ['1121-01', -300]),
    '25000'
  );
  await c.post('2026-08-16', ['33311', 300], ['1121-01', -300]);
  const r = await c.calendar('2026-08-31');
  t.equal(n(r.of('vn-vat-2026-07').unpaid), 0);
  t.deepEqual(
    r.overpaid.map((x: Any) => [n(x.amount), x.currency]),
    [[300, 'USD']]
  );
});

test('393: input VAT set off in the payment’s own entry', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 370_370);
  await c.invoice(false, '2026-07-12', 125_000);
  const entry = await c.post(
    '2026-08-15',
    ['33311', 14.81],
    ['1331', -5],
    ['1121-09', -9.81, 245_370]
  );
  const r = await c.calendar('2026-08-31');
  const o = r.of('vn-vat-2026-07');
  t.deepEqual(
    [n(o.amount), n(o.paid), n(o.unpaid), r.overpaid],
    [245_370, 245_370, 0, []],
    'the đồng that left the bank, no more and no less'
  );
  await c.rate(entry, '25000');
  const again = (await c.calendar('2026-08-31')).of('vn-vat-2026-07');
  t.deepEqual(
    [n(again.paid), n(again.unpaid)],
    [245_370, 0],
    'also when 5 dollars at the rate aren’t what was set off'
  );
  const short = await company();
  await short.invoice(true, '2026-07-10', 370_370);
  await short.invoice(false, '2026-07-12', 125_000);
  await short.post(
    '2026-08-15',
    ['33311', 14.81],
    ['1331', -5],
    ['1121-09', -9.81, 245_270]
  );
  const left = (await short.calendar('2026-08-31')).of('vn-vat-2026-07');
  t.equal(n(left.unpaid), 100, 'all of the money is VAT: 100 short is short');
});

test('393: a credit carried over two months, and a running month', async (t) => {
  const c = await company();
  await c.invoice(false, '2026-07-10', 5_000_000);
  await c.invoice(false, '2026-08-10', 1_000_000);
  await c.invoice(true, '2026-09-10', 8_000_000);
  await c.invoice(true, '2026-10-05', 2_500_000);
  const r = await c.calendar('2026-10-10');
  t.deepEqual(
    ['07', '08', '09', '10'].map((m) => {
      const o = r.of(`vn-vat-2026-${m}`);
      return [n(o.amount), o.currency];
    }),
    [
      [-5_000_000, 'VND'],
      [-6_000_000, 'VND'],
      [2_000_000, 'VND'],
      [100, 'USD'],
    ]
  );
  t.deepEqual(
    [n(r.totals.unpaid), n(r.totals.inVnd.unpaid), n(r.spendable.total)],
    [100, 2_000_000, 100]
  );
  t.deepEqual(
    r.spendable.credits.map((x: Any) => x.currency),
    ['VND', 'VND']
  );
});

test('393: a running month alone is in dollars, as before', async (t) => {
  const c = await company();
  await c.post('2026-07-01', ['1121-01', 10_000], ['4111', -10_000]);
  await c.invoice(true, '2026-07-05', 7_500_000);
  const r = await c.calendar('2026-07-10');
  t.deepEqual(view(r.of('vn-vat-2026-07')).slice(0, 4), [300, 'USD', 0, 300]);
  t.deepEqual(
    [n(r.spendable.spendable), r.spendable.why, n(r.totals.inVnd.unpaid)],
    [9_700, undefined, 0]
  );
});

test('393: VAT from before July, in dollars, is paid first', async (t) => {
  const c = await company();
  await c.post(
    '2026-06-10',
    ['1121-01', 2_200],
    ['5113', -2_000],
    ['33311', -200]
  );
  await c.invoice(true, '2026-07-10', 7_500_000);
  const older = await c.post('2026-07-20', ['33311', 150], ['1121-01', -150]);
  const r = await c.calendar('2026-08-10');
  t.deepEqual(
    [view(r.of('vn-vat-2026-06')), view(r.of('vn-vat-2026-07'))],
    [
      [200, 'USD', 150, 50, r.of('vn-vat-2026-06').status],
      [7_500_000, 'VND', 0, 7_500_000, 'unpaid'],
    ],
    'without a rate, and July stays known'
  );
  t.ok(older);
  const both = await c.post('2026-08-12', ['33311', 200], ['1121-01', -200]);
  await c.rate(both, '25000');
  const then = await c.calendar('2026-08-15');
  t.deepEqual(
    [n(then.of('vn-vat-2026-06').unpaid), n(then.of('vn-vat-2026-07').unpaid)],
    [0, 7_500_000 - 150 * 25_000],
    'the rest of a payment goes on in đồng'
  );
});

test('393: paid beyond what is due', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.rate(
    await c.post('2026-08-15', ['33311', 310], ['1121-01', -310]),
    '25000'
  );
  const r = await c.calendar('2026-08-31');
  t.deepEqual(
    r.overpaid.map((x: Any) => [n(x.amount), x.currency]),
    [[250_000, 'VND']]
  );
});

test('393: a contractor’s VAT in the same payment', async (t) => {
  for (const inDong of [false, true]) {
    const c = await company();
    await c.add('Party', {
      name: 'X',
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    });
    await c.invoice(true, '2026-07-10', 7_500_000);
    await c.post(
      '2026-07-15',
      ['331', 800, undefined, 'X'],
      ['33311', -40],
      ['1121-01', -760]
    );
    const pay = await c.post(
      '2026-08-15',
      ['33311', 340],
      inDong ? ['1121-09', -340, 8_500_000] : ['1121-01', -340]
    );
    if (!inDong) await c.rate(pay, '25000');
    const r = await c.calendar('2026-08-31');
    const theirs = r.obligations.find((o: Any) => o.kind === 'FCT');
    t.deepEqual(
      [view(r.of('vn-vat-2026-07'))?.slice(1, 4), view(theirs)?.slice(1, 4)],
      [
        ['VND', 7_500_000, 0],
        ['USD', 40, 0],
      ],
      inDong ? 'entered in đồng' : 'with a recorded rate'
    );
  }
});

test('393: corporate tax by quarter, and what is left of the year', async (t) => {
  const c = await company();
  const set = await c.post('2026-09-30', ['821', 500], ['3334', -500]);
  await c.rate(set, '25000');
  const paid = await c.post('2026-10-10', ['3334', 300], ['1121-01', -300]);
  const before = await c.calendar('2026-10-15');
  const unsized = before.unknown.find((o: Any) => o.kind === 'CIT provisional');
  t.deepEqual(
    [unsized.code, before.spendable.spendable],
    ['VND_RATE_MISSING', null],
    'not known, and nothing said to be free to spend'
  );
  t.equal(
    unsized.reason,
    `the books don't say how many đồng ${paid} came to, so 2026 isn't known`,
    'in words, with the entry'
  );
  t.ok(
    /the đồng on the payment slip ÷.*else: ask the accountant$/.test(
      unsized.fact
    ),
    unsized.fact
  );
  await c.rate(paid, '26000');
  const r = await c.calendar('2026-10-15', { annualEstimate: '20000000' });
  t.deepEqual(view(r.of('vn-cit-2026-Q3')).slice(0, 4), [
    12_500_000,
    'VND',
    7_800_000,
    4_700_000,
  ]);
  t.deepEqual(view(r.of('vn-cit-final-2026')).slice(0, 4), [
    7_500_000,
    'VND',
    0,
    7_500_000,
  ]);
  t.deepEqual([n(r.totals.unpaid), n(r.totals.inVnd.unpaid)], [0, 12_200_000]);
  t.equal(r.ties.find((x: Any) => x.queue === 'vn-cit').compared, false);
});

test('393: a dollar left on 3334 by the rates hides nothing', async (t) => {
  const c = await company();
  await c.post('2026-07-01', ['1121-01', 10_000], ['4111', -10_000]);
  await c.rate(
    await c.post('2026-09-30', ['821', 500], ['3334', -500]),
    '25000'
  );
  await c.rate(
    await c.post('2026-10-10', ['3334', 499], ['1121-01', -499]),
    '25050.1002004'
  );
  const r = await c.calendar('2026-10-15');
  t.equal(n(r.of('vn-cit-2026-Q3').unpaid), 0);
  t.equal(
    n(r.spendable.spendable),
    9_501,
    'the year’s remainder isn’t known, but nothing of it is booked'
  );
});

test('393: the cash forecast has no đồng in its rows', async (t) => {
  const c = await company();
  await c.post('2026-07-01', ['1121-01', 10_000], ['4111', -10_000]);
  await c.invoice(true, '2026-07-10', 7_500_000);
  const r = JSON.parse(
    JSON.stringify(
      await cashForecast(
        { fyo: c.fyo } as Any,
        {
          asOf: '2026-08-10',
          horizon: '13weeks',
          tax: true,
          taxFacts: { vatFrequency: 'monthly' },
        } as Any
      )
    )
  ) as Any;
  t.notOk(/7500000/.test(JSON.stringify(r.rows)), 'in no row');
  const [o] = r.tax.inVnd.obligations;
  t.deepEqual(
    [o.obligation, n(o.unpaid), o.date],
    ['vn-vat-2026-07', 7_500_000, '2026-08-20']
  );
  t.match(r.tax.inVnd.note, /in no row/);
  t.equal(r.tax.check.ties, true, 'and the rest adds up');
});

test('393: an entry that takes VAT off without paying it, or adds some', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  const off = await c.post('2026-08-12', ['33311', 100], ['711', -100]);
  const more = await c.post('2026-07-13', ['811', 40], ['33311', -40]);
  await c.rate(off, '25000');
  await c.rate(more, '25000');
  const o = (await c.calendar('2026-08-31')).of('vn-vat-2026-07');
  t.deepEqual(
    [n(o.amount), n(o.paid), n(o.corrected ?? 0), n(o.unpaid)],
    [7_500_000, 0, 2_500_000, 5_000_000],
    'the first counts at its đồng; the second is in no return'
  );
  t.deepEqual(
    o.ask,
    [
      `More can be to pay than shown: ${more} puts 40.00 USD on 33311 that isn’t on an invoice in the return, so it isn’t counted here. Ask the accountant what it is.`,
    ],
    'and the calendar says so'
  );
});

test('393: a refund, and a credit from before the returns', async (t) => {
  const c = await company();
  await c.post('2026-06-10', ['1331', 80], ['1121-01', -80]);
  await c.invoice(false, '2026-07-10', 5_000_000);
  await c.invoice(true, '2026-08-10', 1_000_000);
  const back = await c.post('2026-08-20', ['1121-01', 120], ['1331', -120]);
  const july = (await c.calendar('2026-08-10')).of('vn-vat-2026-07');
  t.equal(n(july.amount), -5_000_000, 'the books’ 80 dollars aren’t in it');
  t.match(july.ask.join(' '), /credit of 80(\.00)? USD .*\[43\]/);
  const lost = (await c.calendar('2026-09-10')).of('vn-vat-2026-08');
  t.equal(n(lost.amount), -4_000_000);
  t.match(
    lost.ask.join(' '),
    new RegExp(
      `The VAT to pay can be higher than shown: .*${back} took VAT off`
    )
  );
  const later = (await c.calendar('2026-10-10')).of('vn-vat-2026-09');
  t.match(
    later.ask.join(' '),
    new RegExp(back),
    'as long as the credit goes on'
  );
  await c.rate(back, '25000');
  const known = (await c.calendar('2026-09-10')).of('vn-vat-2026-08');
  t.deepEqual([n(known.amount), known.ask], [-1_000_000, undefined]);
});

test('393: a credit of 300 million đồng and more is asked about', async (t) => {
  for (const [vat, asked] of [
    [299_000_000, false],
    [300_000_000, true],
  ] as const) {
    const c = await company();
    await c.invoice(false, '2026-07-10', vat);
    await c.invoice(true, '2026-08-10', 1_000_000);
    const asks = (o: Any, credit: string) =>
      (o.ask ?? []).some(
        (x: string) => x.includes(credit) && /VAT refund/.test(x)
      );
    const august = (await c.calendar('2026-08-31')).of('vn-vat-2026-08');
    t.equal(asks(august, `${vat}.00 VND`), asked, `${vat} đồng, ended`);
    const running = (await c.calendar('2026-09-10')).of('vn-vat-2026-09');
    t.equal(asks(running, ' USD'), asked, 'in the running month, in dollars');
  }
});

test('393: by quarter', async (t) => {
  const c = await company();
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.invoice(false, '2026-09-10', 500_000);
  await c.rate(
    await c.post('2026-10-15', ['33311', 280], ['1121-01', -280]),
    '25000'
  );
  const r = await c.calendar('2026-10-31', { vatFrequency: 'quarterly' });
  t.deepEqual(view(r.of('vn-vat-2026-Q3')), [
    7_000_000,
    'VND',
    7_000_000,
    0,
    'paid',
  ]);
});

test('393: a month whose return is refused', async (t) => {
  const c = await company();
  await c.add('Party', {
    name: 'Buyer',
    role: 'Customer',
    currency: 'USD',
    defaultAccount: c.acc('131'),
  });
  const sale = await c.add(
    'SalesInvoice',
    {
      party: 'Buyer',
      account: c.acc('131'),
      date: dateFromISO('2026-07-10'),
      items: [
        {
          item: 'Tư vấn',
          quantity: 1,
          rate: c.fyo.pesa(300),
          tax: 'VAT-10-OUT',
          account: c.acc('5113'),
        },
      ],
    },
    true
  );
  const r = await c.calendar('2026-08-10');
  const o = r.of('vn-vat-2026-07');
  t.deepEqual(
    [o.amount, o.currency, o.code, r.spendable.spendable, r.spendable.why],
    [null, 'VND', 'VND_RATE_MISSING', null, 'TAX_NOT_KNOWN'],
    `30 dollars are on 33311, and ${sale} has no rate`
  );
  t.match(r.spendable.sentence.en, /2 tax items in đồng can't be sized yet/);
  // Its VAT is paid all the same: that isn't known to be too much.
  const paid = await c.post(
    '2026-08-05',
    ['33311', 30],
    ['1121-09', -30, 750_000]
  );
  const [over, ...more] = (await c.calendar('2026-08-10')).overpaid;
  t.deepEqual(
    [n(over.amount), over.currency, over.notKnown, more],
    [750_000, 'VND', ['vn-vat-2026-07'], []]
  );
  t.match(over.note, /nobody can say yet that too much was paid/);
  await c.rate(paid, '25000');
  await invokeAgentTool(c.fyo, 'set_vnd_rates', {
    idempotencyKey: 't393-sale',
    agentId: 'agent',
    reason: 'the invoice',
    rates: [
      {
        referenceType: 'SalesInvoice',
        referenceName: sale,
        rate: '25000',
        source: 'Sample invoice',
      },
    ],
  });
  const known = await c.calendar('2026-08-10');
  t.deepEqual(
    [view(known.of('vn-vat-2026-07')), known.overpaid],
    [[750_000, 'VND', 750_000, 0, 'paid'], []],
    'with the rate it is that month’s payment'
  );
});

test('393: the owner’s brief says it, never null', async (t) => {
  const c = await company();
  await c.post('2026-07-01', ['1121-01', 10_000], ['4111', -10_000]);
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.add('TaxFilingChoice', {
    choice: 'vatFrequency',
    value: JSON.stringify([{ from: '2026-07', months: 1 }]),
    approverId: 'Owner',
  });
  const r = JSON.parse(
    JSON.stringify(
      await ownerBrief({ fyo: c.fyo } as Any, { asOf: '2026-08-10' })
    )
  ) as Any;
  const said = JSON.stringify(r);
  const find = (x: Any): Any =>
    x && typeof x === 'object'
      ? x.id === 'cash.spendable' && x.status
        ? x
        : Object.values(x).map(find).find(Boolean)
      : undefined;
  const line = find(r);
  t.deepEqual([line?.status, line?.reason], ['unavailable', 'UNKNOWN']);
  t.match(line.fact, /tax is in đồng/);
  t.match(said, /7,500,000 đồng/, 'and the VAT with its currency');
  t.notOk(/Spendable after tax set aside: null/.test(said));
});

test('393: books in đồng have nothing new', async (t) => {
  const c = await company('VND');
  await c.invoice(true, '2026-07-10', 7_500_000);
  await c.post('2026-08-15', ['33311', 7_500_000], ['1121-01', -7_500_000]);
  const r = await c.calendar('2026-08-31');
  t.deepEqual(view(r.of('vn-vat-2026-07')), [
    7_500_000,
    'VND',
    7_500_000,
    0,
    'paid',
  ]);
  t.deepEqual(
    [r.totals.inVnd, r.spendable.inVnd, r.spendable.why],
    [undefined, undefined, undefined]
  );
});

test('393: tax paid from the đồng account is a payment, not a correction', async (t) => {
  // The account in đồng leaves at its own rate: Pacioli books the difference.
  for (const [rate, sign] of [
    [0.00004, 0],
    [0.000041, 1],
    [0.000039, -1],
  ]) {
    const c = await company();
    await c.invoice(true, '2026-08-05', 7_500_000);
    await c.add(
      'JournalEntry',
      {
        entryType: 'Journal Entry',
        date: new Date(2026, 7, 6),
        accounts: [
          {
            account: c.acc('1121-09'),
            currency: 'VND',
            foreignDebit: 50_000_000,
            exchangeRate: rate,
          },
          { account: c.acc('4111'), credit: c.fyo.pesa(50_000_000 * rate) },
        ],
      },
      true
    );
    const name = await c.add(
      'JournalEntry',
      {
        entryType: 'Journal Entry',
        date: new Date(2026, 8, 15),
        accounts: [
          { account: c.acc('33311'), debit: c.fyo.pesa(300) },
          {
            account: c.acc('1121-09'),
            currency: 'VND',
            foreignCredit: 7_500_000,
            exchangeRate: 0.00004,
          },
        ],
      },
      true
    );
    const lines = (await c.fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['isExchangeDifference'],
      filters: { parent: name },
    })) as Any[];
    t.equal(
      lines.some((l) => Number(l.isExchangeDifference)),
      sign !== 0,
      `at ${rate}: ${sign ? 'with' : 'without'} a difference`
    );
    const o = (await c.calendar('2026-09-30')).of('vn-vat-2026-08');
    t.deepEqual(
      [n(o.amount), n(o.paid), n(o.corrected ?? 0), n(o.unpaid)],
      [7_500_000, 7_500_000, 0, 0]
    );
    t.deepEqual(
      o.payments.map((x: Any) => x.name),
      [name]
    );
  }
});

test('393: a fee on the account of the exchange difference is no payment', (t) => {
  const x = (m: number) => parseUnits(String(m))!;
  const row = (account: string, debit: number, credit = 0) => ({
    account,
    party: null,
    debit: x(debit),
    credit: x(credit),
  });
  const part = (fee: number) =>
    payPartWith({ cash: new Set(['bank']), bankOrCash: new Set(['bank']) }, [])(
      {
        schemaName: 'JournalEntry',
        name: 'JV-1',
        date: '2026-09-15',
        rows: [row('tax', 100), row('635', 2 + fee), row('bank', 0, 102 + fee)],
        exchange: new Map([['635', x(-2)]]),
      },
      ['tax'],
      null
    );
  t.deepEqual(
    [part(0).pay, part(0).correction, part(0).mixed],
    [x(100), x(0), []]
  );
  t.deepEqual(
    [part(3).pay, part(3).correction, part(3).mixed],
    [x(0), x(100), ['635']]
  );
  t.end();
});

test('393: close', async (t) => {
  await closeAll();
  t.end();
});
