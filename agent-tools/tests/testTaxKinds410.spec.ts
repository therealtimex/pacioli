/**
 * Issue 410: two kinds of money on one tax account, in the tax calendar.
 * Nothing on the account is dropped, a payment counts for one kind only where
 * the books tell which, and what they don't tell is asked, at the higher
 * amount. In million đồng.
 */
import test from 'tape';
import { cashForecast } from '../finance/forecast';
import { taxCalendar } from '../finance/taxCalendar';
import { dateFromISO } from '../money';
import { company, M, MONTHLY } from './carCompany381';
import { closeAll } from './vatCompany287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Books = Awaited<ReturnType<typeof company>>;
const QUARTERLY = {
  taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
};
const n = (x: unknown) => Number(x ?? 0) / M;
const QUEUES = ['vn-pit', 'vn-insurance', 'vn-trade-union'];
const mine = (id: string) => QUEUES.some((q) => id.startsWith(`${q}-`));

async function read(c: Books, asOf: string) {
  const got = JSON.parse(
    JSON.stringify(
      await taxCalendar(
        { fyo: c.fyo } as Any,
        { horizon: '13weeks', asOf } as Any
      )
    )
  );
  const all = got.obligations.filter((o: Any) => mine(o.id));
  return {
    all,
    by: (id: string) => all.find((o: Any) => o.id === id),
    /** What is open: [item, unpaid, by when]. */
    open: all
      .filter((o: Any) => n(o.unpaid))
      .map((o: Any) => [o.id.slice(3), n(o.unpaid), o.date.used]),
    asks: (id: string): string =>
      (all.find((o: Any) => o.id === id)?.ask ?? []).join(' '),
    over: got.overpaid
      .filter((x: Any) => QUEUES.includes(x.queue))
      .map((x: Any) => [x.queue, n(x.amount)]),
    ties: got.ties
      .filter((x: Any) => QUEUES.includes(x.queue))
      .every((x: Any) => x.ties),
    codes: got.issues.map((i: Any) => i.code),
    issue: (code: string) => got.issues.find((i: Any) => i.code === code),
    total: n(got.totals.unpaid),
    overdue: n(got.totals.overdue),
    layer: n(got.spendable.layers[1].amount),
    got,
  };
}

/**
 * 1 đồng of the insurance is for health: a company that has all of it on 3383
 * is read otherwise.
 */
const wages = (
  c: Books,
  day: string,
  tax = 5,
  insurance = 0,
  union = 0,
  health = insurance && 1 / M
) =>
  c.entry(
    day,
    (
      [
        ['6421', 100],
        ['3341', -100 + tax + insurance + union],
        ['3335', -tax],
        ['3383', health - insurance],
        ['3384', -health],
        ['3382', -union],
      ] as [string, number][]
    ).filter(([, x]) => x)
  );
/** An earlier month, paid on each account: benefits are apart then. */
const paidApart = async (c: Books, day: string) => {
  await wages(c, day, 0, 10, 0, 1);
  await c.entry(day, [
    ['3383', 9],
    ['3384', 1],
    ['1121', -10],
  ]);
};
/** Profit shared with an owner, 5% of it withheld. */
const share = (c: Books, day: string, tax = 5) =>
  c.entry(day, [
    ['4212', tax * 20],
    ['3335', -tax],
    ['1121', -tax * 19],
  ]);
/** Paid from the bank; `of`: linked to the entry that booked it. */
const pay = async (
  c: Books,
  account: string,
  x: number,
  day: string,
  ...of: (Any | undefined)[]
) => {
  const doc = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO(day),
    accounts: [
      { account: c.acc(account), debit: c.fyo.pesa(Math.round(x * M)) },
      { account: c.acc('1121'), credit: c.fyo.pesa(Math.round(x * M)) },
    ],
    links: of
      .filter(Boolean)
      .map((x) => ({ linkedType: 'JournalEntry', linkedName: x.name })),
  } as Any) as Any;
  await doc.sync();
  await doc.submit();
  return doc;
};

test('410: tax on profit is listed, and its payment isn’t the wage tax’s', async (t) => {
  const c = await company(MONTHLY);
  await wages(c, '2026-10-31');
  const shared = await share(c, '2026-11-15');
  let r = await read(c, '2026-12-01');
  t.deepEqual(
    r.open,
    [
      ['pit-profit-2026-11', 5, '2026-12-21'],
      ['pit-2026-Q4', 5, '2027-02-01'],
    ],
    'both, each by its own day'
  );
  t.equal(r.by('vn-pit-profit-2026-11').label, 'Tax on profit, 2026-11');
  t.equal(r.asks('vn-pit-profit-2026-11'), '', 'nothing to ask');
  t.deepEqual([r.total, r.layer, r.ties], [10, 10, true]);

  const paid = await pay(c, '3335', 5, '2026-12-18');
  r = await read(c, '2026-12-19');
  t.deepEqual(
    r.open.map((x: Any) => x.slice(0, 2)),
    [
      ['pit-profit-2026-11', 5],
      ['pit-2026-Q4', 5],
    ],
    'the same amount: neither says paid'
  );
  t.match(
    r.asks('vn-pit-profit-2026-11'),
    /Was the payment of 2026-12-18 \(JV-\d+, 5000000\.00\) for this, or for .*2026-Q4\? .*If it was for this, nothing is left to pay/
  );
  t.match(r.asks('vn-pit-2026-Q4'), /or for Tax on profit, 2026-11\?/);
  t.equal(r.by('vn-pit-2026-Q4').unpaidAtLeast, '0.00');
  t.match(
    r.issue('TAX_PAYMENT_NOT_PLACED').message,
    /In all, 5000000\.00 is still owed, not 10000000\.00/
  );
  t.deepEqual(r.issue('TAX_PAYMENT_NOT_PLACED').entries, [paid.name]);
  t.deepEqual([r.total, r.layer, r.ties], [5, 5, true], 'counted once');
  t.equal(
    r.by('vn-pit-2026-Q4').countedElsewhere,
    '5000000.00',
    'in the one that is due first'
  );
  r = await read(c, '2026-12-22');
  t.deepEqual([r.overdue, r.total], [5, 5], 'as overdue, once it is');

  // The forecast has it once as well, on the earlier day.
  const f: Any = JSON.parse(
    JSON.stringify(
      await cashForecast(
        { fyo: c.fyo } as Any,
        { horizon: '13weeks', asOf: '2026-12-19', tax: true } as Any
      )
    )
  );
  const lines = f.rows
    .flatMap((x: Any) => x.payments.items)
    .filter((x: Any) => String(x.referenceName).startsWith('vn-pit'));
  t.deepEqual(
    lines.map((x: Any) => [x.referenceName, n(x.amount), x.date.slice(0, 10)]),
    [['vn-pit-profit-2026-11', 5, '2026-12-21']]
  );
  t.ok(f.tax.check.ties, 'and its own check holds');

  await pay(c, '3335', 5, '2027-01-20');
  r = await read(c, '2027-01-21');
  t.deepEqual([r.open, r.total], [[], 0], 'both paid: nothing is asked');
  t.notOk(r.codes.includes('TAX_PAYMENT_NOT_PLACED'));
  await closeAll();

  // Linked, it is known.
  const d = await company(MONTHLY);
  await wages(d, '2026-10-31');
  const its = await share(d, '2026-11-15');
  await pay(d, '3335', 5, '2026-12-18', its);
  r = await read(d, '2026-12-19');
  t.deepEqual(r.open, [['pit-2026-Q4', 5, '2027-02-01']]);
  t.equal(r.by('vn-pit-profit-2026-11').status, 'paid');
  t.ok(shared.name);
  await closeAll();
  t.end();
});

test('410: the same payment in two items of different size', async (t) => {
  const c = await company(MONTHLY);
  await wages(c, '2026-10-31', 8);
  await share(c, '2026-11-15');
  await pay(c, '3335', 4, '2026-12-18');
  const r = await read(c, '2026-12-19');
  t.deepEqual(
    r.all.map((o: Any) => [n(o.unpaid), n(o.unpaidAtLeast)]),
    [
      [5, 1],
      [8, 4],
    ]
  );
  t.deepEqual([r.total, r.layer, r.ties], [9, 9, true], 'once in every sum');
  t.equal(n(r.got.spendable.total), 9);
  // What is still open from before the list is what was open then.
  await closeAll();
  const d = await company(MONTHLY);
  await wages(d, '2025-02-25', 6);
  await pay(d, '3335', 4, '2025-04-20');
  await wages(d, '2026-10-31');
  const old = await read(d, '2026-11-20');
  t.deepEqual(
    [old.open, old.ties],
    [
      [
        ['pit-2026-Q4', 5, '2027-02-01'],
        ['pit-opening', 2, null],
      ],
      true,
    ],
    'the opening: 2 of 6'
  );
  await closeAll();
  t.end();
});

test('410: by its amount, by its day, and with no wages at all', async (t) => {
  let c = await company(MONTHLY);
  await wages(c, '2026-10-31', 7);
  await share(c, '2026-11-15');
  await pay(c, '3335', 5, '2026-12-18');
  let r = await read(c, '2026-12-31');
  t.deepEqual(r.open, [['pit-2026-Q4', 7, '2027-02-01']]);
  t.equal(
    r.by('vn-pit-profit-2026-11').payments[0].counted,
    'by its amount',
    'and it says so'
  );
  await closeAll();

  // VAT by the quarter: both are due on one day.
  c = await company(QUARTERLY);
  await wages(c, '2026-10-31');
  await share(c, '2026-11-15');
  await pay(c, '3335', 5, '2026-12-18');
  r = await read(c, '2026-12-31');
  t.deepEqual(r.open, [['pit-profit-2026-Q4', 5, '2027-02-01']]);
  t.notOk(r.codes.includes('TAX_PAYMENT_NOT_PLACED'), 'nothing is asked');
  await closeAll();

  c = await company(MONTHLY);
  await share(c, '2026-11-15');
  await pay(c, '3335', 5, '2026-12-18');
  r = await read(c, '2026-12-31');
  t.deepEqual([r.open, r.over], [[], []], 'paid, and not a credit');
  await closeAll();
  t.end();
});

test('410: tax booked without wages: the earlier day, and never overdue on it alone', async (t) => {
  const c = await company(MONTHLY);
  await c.entry('2026-11-10', [
    ['6421', 10],
    ['3335', -1],
    ['1121', -9],
  ]);
  let r = await read(c, '2026-12-22');
  t.deepEqual(r.open, [['pit-other-2026-11', 1, '2026-12-21']]);
  t.equal(r.by('vn-pit-other-2026-11').status, 'unpaid', 'not overdue yet');
  t.equal(
    r.asks('vn-pit-other-2026-11'),
    'Due 2026-12-21 if it is tax on other income. If it is tax on wages, with the quarter’s (2026-Q4), by 2027-02-01.'
  );
  r = await read(c, '2027-02-02');
  const late = r.by('vn-pit-other-2026-11');
  t.deepEqual([late.status, late.overdueSince], ['overdue', '2027-02-01']);
  // Any account of 334 makes it wages.
  await c.entry('2027-02-05', [
    ['6421', 10],
    ['3341', -9],
    ['3335', -1],
  ]);
  r = await read(c, '2027-02-06');
  t.equal(r.by('vn-pit-2027-Q1').amount, '1000000.00');
  await closeAll();
  t.end();
});

test('410: a refund is never tax to pay', async (t) => {
  const c = await company(MONTHLY);
  await wages(c, '2026-10-31', 4);
  await pay(c, '3335', 7, '2026-11-20');
  let r = await read(c, '2026-11-30');
  t.deepEqual([r.open, r.over], [[], [['vn-pit', 3]]]);
  const back = (x: number, day: string) =>
    c.entry(day, [
      ['1121', x],
      ['3335', -x],
    ]);
  await back(3, '2026-12-10');
  r = await read(c, '2026-12-31');
  t.deepEqual([r.open, r.over, r.ties], [[], [], true], 'given back');
  await back(1, '2027-01-10');
  r = await read(c, '2027-01-31');
  t.deepEqual(r.open, [['pit-paid-in', 1, null]]);
  t.match(
    r.asks('vn-pit-paid-in'),
    /What is the money that came in with JV-\d+ \(2027-01-10\), 1000000\.00\? .*If the tax office gave tax back, nothing is to pay/
  );
  await closeAll();
  t.end();
});

test('410: insurance, and a benefit for the staff', async (t) => {
  const month = ['insurance-2026-10', 10, '2026-11-30'];
  const flows: [string, (c: Books) => Promise<unknown>, Any[], RegExp?][] = [
    [
      'received, then paid out',
      async (c) => {
        await c.entry('2026-11-05', [
          ['1121', 4],
          ['3383', -4],
        ]);
        await pay(c, '3383', 4, '2026-11-10');
      },
      [month],
    ],
    [
      'claimed, received, paid through 3341',
      async (c) => {
        await c.entry('2026-11-03', [
          ['3383', 4],
          ['3341', -4],
        ]);
        await c.entry('2026-11-05', [
          ['1121', 4],
          ['3383', -4],
        ]);
        await pay(c, '3341', 4, '2026-11-10');
      },
      [month],
    ],
    [
      'claimed and not received yet',
      (c) =>
        c.entry('2026-11-03', [
          ['3383', 4],
          ['3341', -4],
        ]),
      [month],
      /took back what was withheld too much, 6000000\.00 is left to pay/,
    ],
    [
      'received and not paid out',
      (c) =>
        c.entry('2026-11-05', [
          ['1121', 4],
          ['3383', -4],
        ]),
      [month, ['insurance-received', 4, null]],
    ],
    [
      'paid out before the money comes',
      (c) => pay(c, '3383', 4, '2026-11-05'),
      [['insurance-2026-10', 6, '2026-11-30']],
      /^The payment of 2026-11-05 \(JV-\d+\) is counted as insurance, .*, so much more is left to pay\.$/,
    ],
    [
      'the same, and less than 35 in 100 of a month',
      (c) => pay(c, '3383', 3, '2026-11-05'),
      [month],
      /Did the payment of 2026-11-05 \(JV-\d+, 3000000\.00\) go to the insurer, or was it a benefit for staff\? .*went to the insurer, 7000000\.00 is left to pay/,
    ],
    [
      'and then it comes',
      async (c) => {
        await pay(c, '3383', 4, '2026-11-05');
        await c.entry('2026-11-19', [
          ['1121', 4],
          ['3383', -4],
        ]);
      },
      [month],
    ],
    [
      'the insurance in two parts',
      async (c) => {
        await pay(c, '3383', 4, '2026-11-05');
        await pay(c, '3383', 6, '2026-11-19');
      },
      [],
    ],
  ];
  for (const [what, make, open, asks] of flows) {
    const c = await company(MONTHLY);
    await paidApart(c, '2026-07-31');
    await wages(c, '2026-10-31', 0, 10);
    await make(c);
    const r = await read(c, '2026-11-20');
    t.deepEqual(r.open, open, what);
    t.ok(r.ties, `${what}: as the account says`);
    const said = r.asks('vn-insurance-2026-10');
    if (asks) t.match(said, asks, `${what}: asked`);
    else t.equal(said, '', `${what}: nothing is asked`);
    await closeAll();
  }
  t.end();
});

test('410: the union fee is due on the last day of the next month', async (t) => {
  const c = await company(MONTHLY);
  // Decree 105/2026 is in force from 16 May 2026: March's fee was due before.
  for (const m of ['03', '04', '10', '11'])
    await wages(c, `2026-${m}-28`, 0, 0, 2);
  let r = await read(c, '2026-12-31');
  t.deepEqual(r.open, [
    ['trade-union-2026-03', 2, null],
    ['trade-union-2026-04', 2, '2026-05-31'],
    ['trade-union-2026-10', 2, '2026-11-30'],
    ['trade-union-2026-11', 2, '2026-12-31'],
  ]);
  const of = (m: string) => r.by(`vn-trade-union-2026-${m}`);
  t.deepEqual(
    ['03', '04', '10', '11'].map((m) => of(m).status),
    ['unpaid', 'overdue', 'overdue', 'unpaid'],
    'on its last day it isn’t late yet'
  );
  t.deepEqual(
    ['03', '04', '11'].map((m) => [of(m).date.basis, !!of(m).date.onWeekend]),
    [
      ['none', false],
      ['rule', true],
      ['rule', false],
    ],
    '31 May 2026 is a Sunday: not moved, but said'
  );
  t.match(of('11').date.source, /^Decree 105\/2026\/NĐ-CP Art\. 4\(2\)\(a\)/);
  t.match(
    of('11').date.note,
    /can be fined.*ask the union.*every three months/
  );
  t.match(of('03').date.reason, /its time has passed.*pay it before the later/);
  t.equal(r.overdue, 4);
  await pay(c, '3382', 6, '2027-01-02');
  r = await read(c, '2027-01-02');
  t.deepEqual(r.open, [['trade-union-2026-11', 2, '2026-12-31']]);
  t.deepEqual([r.overdue, r.ties], [2, true], 'late a day after');
  await closeAll();
  t.end();
});

test('410: the union fee in an entry of its own, and support from the union', async (t) => {
  const c = await company(MONTHLY);
  await c.entry('2026-10-31', [
    ['6421', 3],
    ['3382', -3],
  ]);
  let r = await read(c, '2026-11-01');
  t.deepEqual(r.open, [['trade-union-2026-10', 3, '2026-11-30']]);
  await c.entry('2026-11-05', [
    ['1121', 2],
    ['3382', -2],
  ]);
  await pay(c, '3382', 2, '2026-11-10');
  r = await read(c, '2026-11-20');
  t.deepEqual(
    r.open,
    [['trade-union-2026-10', 3, '2026-11-30']],
    'support spent'
  );
  await pay(c, '3382', 3, '2026-11-21');
  r = await read(c, '2026-11-30');
  t.deepEqual([r.open, r.over, r.ties], [[], [], true], 'paid, not too much');
  await closeAll();
  t.end();
});

test('410: paid too much: off the next amount, or named beside it', async (t) => {
  // finance-architect: 12 for June 2025 and 8 for July. Nothing is owed.
  const c = await company(MONTHLY);
  for (let i = 0; i < 15; i += 1) {
    const last = new Date(Date.UTC(2025, 6 + i, 0)).toISOString().slice(0, 10);
    await wages(c, last, 5, 10);
    await pay(c, '3383', i === 1 ? 12 : i === 2 ? 8 : 10, last);
  }
  for (const day of ['2026-06-30', '2026-07-01', '2026-07-31', '2026-08-01']) {
    const r = await read(c, day);
    const its = r.open.filter((x: Any) => x[0].startsWith('insurance'));
    t.deepEqual([its, r.ties], [[], true], `${day}: nothing is owed`);
    t.notOk(r.codes.includes('TAX_PAYMENT_NOT_PLACED'));
  }
  await closeAll();

  // On 3383 alone it can have been a benefit: said. Tax can't.
  const d = await company(MONTHLY);
  await wages(d, '2025-06-30', 5, 10);
  await pay(d, '3383', 12, '2025-06-30');
  await pay(d, '3335', 6, '2025-07-20');
  await wages(d, '2026-10-31', 5, 10);
  for (const day of ['2026-11-20', '2026-12-31']) {
    const r = await read(d, day);
    t.deepEqual(
      r.open.map((x: Any) => x.slice(0, 2)),
      [
        ['insurance-2026-10', 8],
        ['pit-2026-Q4', 4],
      ],
      day
    );
    t.match(
      r.asks('vn-insurance-2026-10'),
      /^The payment of 2025-06-30 \(JV-\d+\) is counted as insurance, .*, so much more is left to pay\.$/
    );
    t.match(
      r.asks('vn-pit-2026-Q4'),
      /^JV-\d+ of 2025-07-20 paid more than was open then, and 1000000\.00 of it is taken off here\. If it was for an amount that was never booked, 5000000\.00 is left to pay\.$/
    );
    t.equal(r.by('vn-pit-2026-Q4').unpaidAtMost, '5000000.00');
    t.equal(r.by('vn-insurance-2026-10').unpaidAtMost, '10000000.00');
    t.deepEqual(r.over, []);
    t.ok(r.ties, 'and the account agrees');
  }
  await closeAll();
  t.end();
});

test('410: an opening balance, and two payments of one amount', async (t) => {
  const c = await company(MONTHLY);
  const opening = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Opening Entry',
    date: dateFromISO('2026-01-01'),
    accounts: [
      { account: c.acc('1121'), debit: c.fyo.pesa(10 * M) },
      { account: c.acc('3335'), credit: c.fyo.pesa(10 * M) },
    ],
  } as Any) as Any;
  await opening.sync();
  await opening.submit();
  await wages(c, '2026-01-25', 6);
  await pay(c, '3335', 6, '2026-04-20');
  await pay(c, '3335', 6, '2026-04-28');
  const r = await read(c, '2026-12-01');
  t.deepEqual(r.open, [['pit-opening', 4, null]], 'one is the quarter’s');
  const q1 = r.by('vn-pit-2026-Q1');
  t.deepEqual([n(q1.paid), q1.payments.length], [6, 1]);
  await closeAll();
  t.end();
});

test('410: what the links of a payment say', async (t) => {
  const c = await company(MONTHLY);
  const old = await wages(c, '2025-03-25', 7);
  const wage = await wages(c, '2026-10-31');
  const shared = await share(c, '2026-11-15');
  await pay(c, '3335', 7, '2026-11-20', old);
  let r = await read(c, '2026-12-01');
  t.deepEqual(
    r.open.map((x: Any) => x.slice(0, 2)),
    [
      ['pit-profit-2026-11', 5],
      ['pit-2026-Q4', 5],
    ],
    'an entry from before the list'
  );
  await pay(c, '3335', 5, '2026-12-18', wage, shared);
  r = await read(c, '2026-12-19');
  t.equal(r.total, 5);
  t.ok(r.codes.includes('TAX_PAYMENT_NOT_PLACED'), 'two kinds: asked');
  await closeAll();

  // Linked to an entry of a later day: known, and nothing is said.
  const d = await company(MONTHLY);
  await wages(d, '2026-10-31');
  const later = await share(d, '2026-11-15', 3);
  await pay(d, '3335', 3, '2026-11-10', later);
  r = await read(d, '2026-12-01');
  t.deepEqual(
    r.open.map((x: Any) => x.slice(0, 2)),
    [['pit-2026-Q4', 5]]
  );
  t.deepEqual([r.asks('vn-pit-profit-2026-11'), r.codes], ['', []]);
  await closeAll();
  t.end();
});

test('410: paid before its entry, and the amount is the same', async (t) => {
  // 5 paid on 22 April for profit shared, never booked.
  const c = await company(MONTHLY);
  for (const m of ['01', '02', '03']) await wages(c, `2026-${m}-25`);
  await pay(c, '3335', 15, '2026-03-31');
  await pay(c, '3335', 5, '2026-04-22');
  await wages(c, '2026-04-25');
  let r = await read(c, '2026-04-30');
  t.deepEqual(r.open, [], 'counted');
  const says = (left: string) =>
    new RegExp(
      `^The payment of 2026-04-22 \\(JV-\\d+, 5000000\\.00\\) was made before this was booked\\. It is counted here because the amount is the same\\. If it was for something else, ${left}\\.00 is left to pay\\.$`
    );
  t.match(r.asks('vn-pit-2026-Q2'), says('5000000'), 'and said');
  for (const m of ['05', '06']) await wages(c, `2026-${m}-25`);
  r = await read(c, '2026-06-30');
  t.deepEqual(r.open, [['pit-2026-Q2', 10, null]]);
  // Issue 446: nobody said when June's was paid.
  const june =
    ' 5000000.00 counts here as paid in 2026-06. If that salary was paid in 2026-07, its tax belongs to 2026-Q3. Pacioli makes no return for 2026-Q2. Compare the day of payment on the bank slip or cash voucher with the return as it was filed, and ask the accountant.';
  const said = r.asks('vn-pit-2026-Q2');
  t.ok(said.endsWith(june), said);
  t.match(said.replace(june, ''), says('15000000'), 'the higher amount');
  t.equal(r.by('vn-pit-2026-Q2').unpaidAtMost, '15000000.00');
  t.ok(r.ties);
  await closeAll();

  // One payment for three months: only the last was booked after it.
  const three = await company(MONTHLY);
  await wages(three, '2026-09-25', 0, 6);
  await wages(three, '2026-10-25', 0, 1);
  await pay(three, '3383', 9, '2026-10-26');
  await wages(three, '2026-11-25', 0, 2);
  r = await read(three, '2026-11-30');
  t.deepEqual(r.open, []);
  t.deepEqual(
    ['09', '10'].map((m) => r.asks(`vn-insurance-2026-${m}`)),
    ['', ''],
    'booked before it: no word'
  );
  t.match(
    r.asks('vn-insurance-2026-11'),
    /^The payment of 2026-10-26 \(JV-\d+, 2000000\.00\) was made before this was booked\..*, 2000000\.00 is left to pay\.$/,
    'its part of the payment'
  );
  await closeAll();

  // A part of October that is just what November came to.
  const part = await company(MONTHLY);
  await paidApart(part, '2026-07-31');
  await wages(part, '2026-10-25', 0, 10);
  await pay(part, '3383', 4, '2026-11-20');
  await wages(part, '2026-12-05', 0, 4);
  r = await read(part, '2026-12-10');
  t.deepEqual(
    r.open.map((x: Any) => x.slice(0, 2)),
    [
      ['insurance-2026-10', 6],
      ['insurance-2026-12', 4],
    ],
    'the oldest first'
  );
  t.match(
    r.asks('vn-insurance-2026-10'),
    /^The payment of 2026-11-20 \(JV-\d+, 4000000\.00\) is counted here, because the oldest amount is paid first\. It is about what was booked later for insurance 2026-12\. If it wasn’t for this, 10000000\.00 is left to pay here\. If it was for insurance 2026-12, it counts there instead\.$/
  );
  t.equal(r.by('vn-insurance-2026-10').unpaidAtMost, '10000000.00');
  t.equal(r.asks('vn-insurance-2026-12'), '', 'nothing is counted there');
  await closeAll();

  // A quarter paid twice: that is the next one's, and said.
  const d = await company(MONTHLY);
  for (const m of ['01', '02', '03']) await wages(d, `2026-${m}-25`);
  await pay(d, '3335', 15, '2026-04-29');
  await pay(d, '3335', 15, '2026-04-30');
  for (const m of ['05', '06']) await wages(d, `2026-${m}-25`, 7.5);
  r = await read(d, '2026-06-30');
  t.deepEqual(r.open, []);
  t.match(
    r.asks('vn-pit-2026-Q2'),
    /never booked, 15000000\.00 is left to pay\.$/
  );
  await pay(d, '3335', 15, '2026-07-20');
  await wages(d, '2026-07-25', 15);
  r = await read(d, '2026-07-31');
  t.deepEqual(r.open, [], 'paid again: then it is the third one’s');
  t.match(r.asks('vn-pit-2026-Q3'), /15000000\.00 is left to pay/);
  await closeAll();

  // Insurance and the union fee, paid in their own month: nothing to say.
  const e = await company(MONTHLY);
  for (const m of ['05', '06', '07']) {
    await pay(e, '3383', 10, `2026-${m}-20`);
    await pay(e, '3382', 2, `2026-${m}-20`);
    await wages(e, `2026-${m}-28`, 0, 10, 2);
  }
  await pay(e, '3383', 10, '2026-08-28');
  await wages(e, '2026-09-02', 0, 10);
  r = await read(e, '2026-09-10');
  t.deepEqual([r.open, r.codes], [[], []]);
  t.deepEqual(
    ['insurance-2026-07', 'trade-union-2026-07'].map((x) => r.asks(`vn-${x}`)),
    ['', '']
  );
  t.match(
    r.asks('vn-insurance-2026-09'),
    /^The payment of 2026-08-28 .* because the amount is the same, or nearly\. .*10000000\.00 is left to pay\.$/,
    'in another month: said'
  );
  await closeAll();
  t.end();
});

test('410: a linked payment that was too much pays nothing later in silence', async (t) => {
  const c = await company(MONTHLY);
  const shared = await share(c, '2026-07-28');
  await pay(c, '3335', 10, '2026-08-05', shared);
  await wages(c, '2026-12-28');
  let r = await read(c, '2026-12-30');
  t.deepEqual(r.open, [['pit-2026-Q4', 5, '2027-02-01']]);
  t.deepEqual([r.over, r.ties], [[['vn-pit', 5]], true]);
  t.match(
    r.asks('vn-pit-2026-Q4'),
    /^JV-\d+ of 2026-08-05 paid 5000000\.00 more than was open then, and it isn’t taken off here\. If that was too much, nothing is left to pay\./
  );
  await closeAll();

  const d = await company(MONTHLY);
  const july = await wages(d, '2026-07-31', 0, 10);
  await pay(d, '3383', 20, '2026-08-05', july);
  await wages(d, '2026-12-28', 0, 10);
  r = await read(d, '2026-12-30');
  t.deepEqual([r.open, r.over, r.ties], [[], [], true]);
  t.match(
    r.asks('vn-insurance-2026-12'),
    /^JV-\d+ of 2026-08-05 paid more than was open then, and 10000000\.00 of it is taken off here\..* 10000000\.00 is left to pay\.$/,
    'its link says that it went to the insurer'
  );
  await closeAll();
  t.end();
});

test('410: an opening balance in one entry, and payments a little off', async (t) => {
  // One trial balance on the first day, with wages owed: in an ordinary entry.
  const c = await company(MONTHLY);
  await c.entry('2026-01-01', [
    ['1121', 200],
    ['3341', -80],
    ['3383', -25],
    ['3384', -2],
    ['3385', -1],
    ['3335', -6],
    ['3382', -2],
    ['4111', -84],
  ]);
  let r = await read(c, '2026-01-10');
  t.deepEqual(
    r.open,
    [
      ['insurance-opening', 28, '2026-01-31'],
      ['pit-opening', 6, null],
      ['trade-union-opening', 2, null],
    ],
    'December’s; no day for tax of 2025 (vnTaxDeadlines.ts), nor for that fee'
  );
  t.equal(
    r.by('vn-insurance-opening').label,
    'insurance owed before 2026-01-01'
  );

  // 27.7 of 28, split otherwise, with interest.
  const insurer = (day: string, parts: number[], interest = 0) =>
    c.entry(
      day,
      (
        [
          ['3383', parts[0]],
          ['3384', parts[1]],
          ['3385', parts[2]],
          ['3339', interest],
          [
            '1121',
            -Math.round((parts[0] + parts[1] + parts[2] + interest) * 1000) /
              1000,
          ],
        ] as [string, number][]
      ).filter(([, x]) => x)
    );
  await insurer('2026-01-15', [24.6, 2.1, 1], 0.4);
  r = await read(c, '2026-01-20');
  t.deepEqual(r.open[0], ['insurance-opening', 0.3, '2026-01-31']);
  const payroll = async (day: string) => {
    await c.entry(day, [
      ['6421', 30],
      ['3341', -30],
    ]);
    await c.entry(day, [
      ['6422', 8.7],
      ['3383', -7],
      ['3384', -1.2],
      ['3385', -0.5],
    ]);
    await c.entry(day, [
      ['3341', 4.3],
      ['3383', -3],
      ['3384', -0.8],
      ['3385', -0.5],
    ]);
  };
  // Each a day before its entry, a little less or more.
  for (const [day, x, last, left] of [
    ['2026-01-30', 10.2, '2026-01-31', 0.1],
    ['2026-02-27', 10.1, '2026-02-28', 0],
    ['2026-03-30', 9.9, '2026-03-31', 0.1],
    ['2026-04-29', 9.95, '2026-04-30', 0.15],
  ] as [string, number, string, number][]) {
    await insurer(day, [x, 2, 1], 0.1);
    await payroll(last);
    r = await read(c, last);
    const its = r.all.filter((o: Any) => o.id.startsWith('vn-insurance-'));
    t.equal(
      Math.round(its.reduce((a: number, o: Any) => a + n(o.unpaid), 0) * 1000),
      left * 1000,
      `${last}: only the rest`
    );
    t.deepEqual(
      its
        .flatMap((o: Any) => o.ask ?? [])
        .filter((x: string) => /Did /.test(x)),
      [],
      'and no question'
    );
    // Interest on 3339 was never booked as owed.
    t.deepEqual([r.ties, r.codes], [true, ['TAX_ACCOUNTS_NOT_LISTED']]);
  }
  r = await read(c, '2026-06-10');
  t.notOk(
    r.all.some(
      (o: Any) =>
        o.id.startsWith('vn-insurance-') &&
        o.status === 'overdue' &&
        n(o.unpaid) > 0.2
    ),
    'no month is overdue'
  );
  await closeAll();

  // Marked as an opening entry. In the middle of a quarter: no day for tax.
  for (const [first, on, insurance, tax] of [
    ['2026-08-01', '2026-08-10', '2026-08-31', null],
    ['2026-10-01', '2026-10-10', '2026-10-31', '2026-11-02'],
    ['2026-10-05', '2026-10-10', null, null],
  ] as const) {
    const d = await company(MONTHLY);
    const doc = d.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Opening Entry',
      date: dateFromISO(first),
      accounts: [
        { account: d.acc('1121'), debit: d.fyo.pesa(18 * M) },
        { account: d.acc('3335'), credit: d.fyo.pesa(6 * M) },
        { account: d.acc('3383'), credit: d.fyo.pesa(12 * M) },
      ],
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    r = await read(d, on);
    t.deepEqual(
      [r.by('vn-insurance-opening'), r.by('vn-pit-opening')].map((o) => [
        n(o.unpaid),
        o.date.used,
        o.label.slice(-10),
      ]),
      [
        [12, insurance, first],
        [6, tax, first],
      ]
    );
    await closeAll();
  }

  // Wages or profit shared on the first day: no balance that is carried in,
  // also with capital in the entry of the wages.
  const e = await company(MONTHLY);
  await share(e, '2026-08-03');
  await wages(e, '2026-08-03', 0, 10);
  r = await read(e, '2026-08-10');
  t.deepEqual(r.open.map((x: Any) => x[0]).sort(), [
    'insurance-2026-08',
    'pit-profit-2026-08',
  ]);
  await closeAll();
  t.end();
});

test('410: a little less each month isn’t overdue, a larger rest is', async (t) => {
  const c = await company(MONTHLY);
  // Listed on the last month together, as the oldest amount is paid first.
  const states = [];
  for (const [m, x, day] of [
    ['02', 9.91, '2026-04-10'],
    ['03', 9.98, '2026-05-10'],
    ['04', 9.91, '2026-06-10'],
    ['05', 9.8, '2026-07-10'],
  ] as const) {
    await wages(c, `2026-${m}-25`, 0, 10);
    await pay(c, '3383', x, `2026-${m}-26`);
    const r = await read(c, day);
    const o = r.by(`vn-insurance-2026-${m}`);
    states.push([n(o.unpaid), o.status, r.open.length]);
    if (m === '02')
      t.match(
        r.asks('vn-insurance-2026-02'),
        /^Up to now 90000\.00 less was paid than the payroll says/
      );
  }
  t.deepEqual(states, [
    [0.09, 'partlyPaid', 1],
    [0.11, 'partlyPaid', 1],
    [0.2, 'partlyPaid', 1],
    [0.4, 'overdue', 1],
  ]);
  await closeAll();
  t.end();
});

test('410: an entry with a cost on the first day is no opening balance', async (t) => {
  const c = await company(MONTHLY);
  await c.entry('2026-08-01', [
    ['6421', 50],
    ['3341', -30],
    ['3383', -10],
    ['4111', -10],
  ]);
  const r = await read(c, '2026-08-10');
  t.deepEqual(r.open, [['insurance-2026-08', 10, '2026-09-30']]);
  await closeAll();
  t.end();
});

test('410: insurance paid with the wages, or to an insurer that is named', async (t) => {
  // finance-architect: each month 2 in 100 less, the insurer as a new party.
  for (const role of ['Both', 'Customer', 'Supplier', '']) {
    const c = await company(MONTHLY);
    if (role)
      await (
        c.fyo.doc.getNewDoc('Party', { name: 'BHXH', role }) as Any
      ).sync();
    for (const [m, day] of [
      ['01', '2026-02-15'],
      ['02', '2026-03-15'],
      ['03', '2026-04-15'],
    ]) {
      await c.entry(`2026-${m}-25`, [
        ['6421', 32],
        ['3383', -25.5],
        ['3384', -4.5],
        ['3385', -2],
      ]);
      const rows: [string, number][] = [
        ['3383', 24.86],
        ['3384', 4.5],
        ['3385', 2],
        ['1121', -31.36],
      ];
      const doc = c.fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: dateFromISO(day),
        accounts: rows.map(([a, x]) => ({
          account: c.acc(a),
          [x > 0 ? 'debit' : 'credit']: c.fyo.pesa(Math.abs(x) * M),
          ...(role && x > 0 ? { party: 'BHXH' } : {}),
        })),
      } as Any) as Any;
      await doc.sync();
      await doc.submit();
    }
    const r = await read(c, '2026-05-10');
    t.deepEqual(r.open, [['insurance-2026-03', 1.92, '2026-04-30']], role);
    t.notOk(/Did /.test(r.asks('vn-insurance-2026-03')), 'nothing asked');
    await closeAll();
  }

  // One bank entry for wages and insurance.
  const c = await company(MONTHLY);
  await wages(c, '2026-07-31', 0, 10);
  await c.entry('2026-08-05', [
    ['3341', 20],
    ['3383', 9],
    ['3384', 1.05],
    ['1121', -30.05],
  ]);
  await wages(c, '2026-08-31', 0, 10);
  const r = await read(c, '2026-09-10');
  t.deepEqual(r.open, [['insurance-2026-08', 9.95, '2026-09-30']]);
  t.equal(r.asks('vn-insurance-2026-08'), '');
  await closeAll();
  t.end();
});

test('410: several payments wait: one question, and what is left in all', async (t) => {
  const c = await company(MONTHLY);
  await paidApart(c, '2025-12-25');
  for (const m of ['01', '02', '03']) {
    await wages(c, `2026-${m}-25`, 0, 32);
    await pay(c, '3383', 30, `2026-0${Number(m) + 1}-15`);
    // As much came in for the staff, and none of it is known to be paid out.
    await c.entry(`2026-0${Number(m) + 1}-20`, [
      ['1121', 30.2],
      ['3383', -30.2],
    ]);
  }
  let r = await read(c, '2026-05-10');
  t.deepEqual(
    r.open.map((x: Any) => x[1]),
    [32, 32, 32, 90.6]
  );
  t.match(
    r.asks('vn-insurance-2026-01'),
    /^Did the payments of 2026-02-15 \(JV-\d+, 30000000\.00\), 2026-03-15 \(JV-\d+, 30000000\.00\) and 2026-04-15 \(JV-\d+, 30000000\.00\) go to .*, or were they benefits for staff\? Ask the owner about each\. If all of them went to .*, 6000000\.00 is left to pay in all\.$/
  );
  t.deepEqual(
    ['02', '03'].map((m) => r.asks(`vn-insurance-2026-${m}`)),
    ['', '']
  );
  await closeAll();

  // core-dev: a quarter ahead, in one transfer: said on each month.
  const d = await company(MONTHLY);
  await wages(d, '2026-01-25', 0, 10);
  await d.entry('2026-01-28', [
    ['3383', 26],
    ['3384', 4],
    ['1121', -30],
  ]);
  await wages(d, '2026-02-25', 0, 10);
  await wages(d, '2026-03-25', 0, 10);
  r = await read(d, '2026-04-10');
  t.deepEqual(r.open, []);
  for (const m of ['02', '03']) {
    t.match(
      r.asks(`vn-insurance-2026-${m}`),
      /^JV-\d+ of 2026-01-28 paid more than was open then, and 10000000\.00 of it is taken off here\. If it was for an amount that was never booked, 10000000\.00 is left to pay\.$/
    );
    t.equal(r.by(`vn-insurance-2026-${m}`).unpaidAtMost, '10000000.00');
  }
  await closeAll();
  t.end();
});

test('410: too much for the insurer is no matter of the staff’s money', async (t) => {
  const c = await company(MONTHLY);
  await wages(c, '2026-07-31', 0, 10);
  await c.entry('2026-08-05', [
    ['3383', 10.5],
    ['3384', 1],
    ['1121', -11.5],
  ]);
  await c.entry('2026-08-07', [
    ['1121', 4],
    ['3383', -4],
  ]);
  const r = await read(c, '2026-08-10');
  t.deepEqual(r.open, [['insurance-received', 4, null]]);
  t.notOk(/JV-/.test(r.asks('vn-insurance-received')), 'not named there');
  t.deepEqual(r.over, [['vn-insurance', 1.5]]);
  await closeAll();
  t.end();
});

test('410: all insurance on 3383: oldest first, and said', async (t) => {
  // The lead, 27 December: each month 10 in 100 less, one of ten people left.
  const said =
    /^3 payments from 2026-02-15 \(JV-\d+\) to 2026-04-15 \(JV-\d+\) are counted as insurance, the oldest amount first, though the amounts don’t fit what was open then\. If it was for staff, such as sick pay or money given back to them, so much more is left to pay\.$/;
  const less = async (more?: (c: Books) => Promise<unknown>) => {
    const c = await company(MONTHLY);
    for (const m of ['01', '02', '03']) {
      await wages(c, `2026-${m}-25`, 0, 32, 0, 0);
      await pay(c, '3383', 28.8, `2026-0${Number(m) + 1}-15`);
    }
    await more?.(c);
    const r = await read(c, '2026-05-10');
    await closeAll();
    return r;
  };
  const plain = await less();
  t.deepEqual(plain.open, [['insurance-2026-03', 9.6, '2026-04-30']]);
  t.match(plain.asks('vn-insurance-2026-03'), said);
  t.equal(plain.asks('vn-insurance-2026-01'), '', 'once');
  t.deepEqual(
    ['01', '02', '03'].map(
      (m) => plain.by(`vn-insurance-2026-${m}`).unpaidAtMost
    ),
    ['32000000.00', '32000000.00', '32000000.00']
  );
  t.ok(plain.ties);
  // Money for staff, before or since, but less than any of them: the same.
  for (const [why, more] of [
    [
      'from the insurer',
      (c: Books) =>
        c.entry('2026-05-05', [
          ['1121', 3],
          ['3383', -3],
        ]),
    ],
    [
      'claimed',
      (c: Books) =>
        c.entry('2026-05-05', [
          ['3383', 3],
          ['3341', -3],
        ]),
    ],
    ['health insurance paid apart', (c: Books) => paidApart(c, '2026-05-05')],
  ] as [string, (c: Books) => Promise<unknown>][]) {
    const r = await less(more);
    t.deepEqual(
      ['01', '02', '03'].map((m) => n(r.by(`vn-insurance-2026-${m}`).unpaid)),
      [0, 0, why === 'health insurance paid apart' ? 0 : 9.6],
      why
    );
    t.notOk(/Did the payment/.test(r.asks('vn-insurance-2026-01')));
    t.ok(r.ties);
  }

  // finance-architect: a rest paid by itself, with wages in the entry.
  const rest = await less((c) =>
    c.entry('2026-05-05', [
      ['3383', 5],
      ['3341', 20],
      ['1121', -25],
    ])
  );
  t.deepEqual(rest.open, [['insurance-2026-03', 4.6, '2026-04-30']]);
  t.match(
    rest.asks('vn-insurance-2026-03'),
    /^4 payments from 2026-02-15 \(JV-\d+\) to 2026-05-05 /
  );
  t.ok(rest.ties);

  // In the month before its entry, and not its amount: said as that.
  const d = await company(MONTHLY);
  await pay(d, '3383', 28.8, '2026-01-20');
  await wages(d, '2026-02-05', 0, 32);
  const before = await read(d, '2026-02-10');
  t.deepEqual(before.open, [['insurance-2026-02', 3.2, '2026-03-31']]);
  t.match(
    before.asks('vn-insurance-2026-02'),
    /^The payment of 2026-01-20 \(JV-\d+\) is counted as insurance, the oldest amount first, though the amount doesn’t fit what was open then\. If it was for staff, such as sick pay or money given back to them, so much more is left to pay\.$/
  );
  await closeAll();

  // In halves: no word once both are paid.
  const c = await company(MONTHLY);
  await wages(c, '2026-07-31', 0, 10, 0, 0);
  await pay(c, '3383', 4, '2026-08-05');
  let r = await read(c, '2026-08-10');
  t.deepEqual(r.open, [['insurance-2026-07', 6, '2026-08-31']]);
  t.match(
    r.asks('vn-insurance-2026-07'),
    /^The payment of 2026-08-05 \(JV-\d+\) is counted as insurance, .*, so much more is left to pay\.$/
  );
  t.equal(r.by('vn-insurance-2026-07').unpaidAtMost, '10000000.00');
  await pay(c, '3383', 6, '2026-08-20');
  r = await read(c, '2026-08-25');
  t.deepEqual([r.open, r.asks('vn-insurance-2026-07')], [[], '']);
  // Too much: off the next month.
  await wages(c, '2026-08-31', 0, 10, 0, 0);
  await pay(c, '3383', 15, '2026-09-10');
  await wages(c, '2026-09-30', 0, 10, 0, 0);
  r = await read(c, '2026-10-05');
  t.deepEqual(r.open, [['insurance-2026-09', 5, '2026-10-31']]);
  t.match(
    r.asks('vn-insurance-2026-09'),
    /^The payment of 2026-09-10 \(JV-\d+\) is counted as insurance, /
  );
  t.equal(r.by('vn-insurance-2026-09').unpaidAtMost, '10000000.00', 'once');
  // Paid in the month before its entry: one sentence, not two.
  await pay(c, '3383', 5, '2026-10-06');
  await pay(c, '3383', 6, '2026-10-20');
  await wages(c, '2026-11-05', 0, 10, 0, 0);
  r = await read(c, '2026-11-10');
  t.deepEqual(r.open, [['insurance-2026-11', 4, '2026-12-31']]);
  t.equal(r.by('vn-insurance-2026-11').unpaidAtMost, '10000000.00');
  t.equal(r.by('vn-insurance-2026-11').ask?.length, 1);
  await closeAll();
  t.end();
});

test('410: whom an insurance payment points to', async (t) => {
  for (const [why, role, more, left, asks] of [
    ['3384 with it', '', [['3384', 0.5]], 7.5, false],
    ['interest with it', '', [['3339', 0.1]], 8, false],
    ['3383 alone', '', [], 8, true],
    [
      'wages with it',
      '',
      [
        ['3341', 5],
        ['3384', 0.5],
      ],
      7.5,
      true,
    ],
    ['the insurer named', 'Supplier', [['3384', 0.5]], 7.5, false],
    ['somebody named, for a small amount', 'Both', [['3384', 0.5]], 7.5, true],
    ['somebody named, for more', 'Both', [['3384', 2]], 6, false],
    ['somebody named on 3383 alone', 'Both', [], 10, true],
  ] as [string, string, [string, number][], number, boolean][]) {
    const c = await company(MONTHLY);
    await c.entry('2026-08-31', [
      ['6421', 40],
      ['3341', -30],
      ['3383', -8],
      ['3384', -2],
    ]);
    if (role)
      await (
        c.fyo.doc.getNewDoc('Party', { name: 'Named', role }) as Any
      ).sync();
    const rows = [['3383', 2], ...more] as [string, number][];
    const doc = c.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO('2026-09-10'),
      accounts: [
        ...rows.map(([a, x]) => ({
          account: c.acc(a),
          debit: c.fyo.pesa(x * M),
          ...(role ? { party: 'Named' } : {}),
        })),
        {
          account: c.acc('1121'),
          credit: c.fyo.pesa(rows.reduce((s, [, x]) => s + x, 0) * M),
        },
      ],
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    const r = await read(c, '2026-09-20');
    t.deepEqual(
      [
        n(r.by('vn-insurance-2026-08').unpaid),
        !!r.asks('vn-insurance-2026-08'),
      ],
      [left, asks],
      why
    );
    t.ok(r.ties);
    await closeAll();
  }

  // One question for a payment, on the oldest month that it can have paid.
  const c = await company(MONTHLY);
  await paidApart(c, '2026-05-31');
  await wages(c, '2026-07-31', 0, 10);
  await wages(c, '2026-08-31', 0, 10);
  await c.entry('2026-09-05', [
    ['1121', 14.3],
    ['3383', -14.3],
  ]);
  await pay(c, '3383', 14, '2026-09-10');
  const r = await read(c, '2026-09-20');
  t.match(
    r.asks('vn-insurance-2026-07'),
    /^Did the payment of 2026-09-10 .* If it went to the insurer, nothing is left to pay of insurance 2026-07, and 6000000\.00 is left to pay of insurance 2026-08\.$/
  );
  t.equal(r.asks('vn-insurance-2026-08'), '');
  t.deepEqual(
    ['07', '08'].map((m) => r.by(`vn-insurance-2026-${m}`).unpaidAtLeast),
    ['0.00', '6000000.00']
  );
  await closeAll();
  t.end();
});

test('410: insurance paid account by account', async (t) => {
  const c = await company(MONTHLY);
  await c.entry('2026-08-25', [
    ['6421', 100],
    ['3341', -90],
    ['3383', -8],
    ['3384', -2],
  ]);
  // Money for staff waits too, so that 8 could be both.
  await c.entry('2026-08-26', [
    ['1121', 9],
    ['3383', -9],
  ]);
  await pay(c, '3383', 8, '2026-08-28');
  const r = await read(c, '2026-08-31');
  t.deepEqual(r.open, [
    ['insurance-2026-08', 2, '2026-09-30'],
    ['insurance-received', 9, null],
  ]);
  t.equal(r.asks('vn-insurance-2026-08'), '', 'all of 3383: nothing to ask');
  await closeAll();
  t.end();
});

test('410: a benefit paid while no insurance is open', async (t) => {
  const c = await company(MONTHLY);
  await paidApart(c, '2026-01-31');
  await pay(c, '3383', 3, '2026-05-05');
  let r = await read(c, '2026-05-10');
  t.deepEqual([r.open, r.over], [[], []], 'not paid too much');
  t.match(
    r.issue('TAX_PAYMENT_NOT_PLACED').message,
    /nothing of the insurance is open now\. Ask the owner\./
  );
  await wages(c, '2026-05-31', 0, 10);
  r = await read(c, '2026-05-31');
  t.deepEqual(r.open, [['insurance-2026-05', 10, '2026-06-30']]);
  t.match(
    r.asks('vn-insurance-2026-05'),
    /Did the payment of 2026-05-05 .*went to the insurer, 7000000\.00 is left to pay/
  );
  await c.entry('2026-06-10', [
    ['1121', 3],
    ['3383', -3],
  ]);
  r = await read(c, '2026-06-30');
  t.deepEqual(r.open, [['insurance-2026-05', 10, '2026-06-30']]);
  t.equal(r.asks('vn-insurance-2026-05'), '', 'for staff: nothing more said');
  await closeAll();
  t.end();
});

test('410: insurance rounded otherwise than the payroll', async (t) => {
  const c = await company(MONTHLY);
  for (const [m, paid] of [
    ['08', 9.98],
    ['09', 9.97],
  ] as [string, number][]) {
    await wages(c, `2026-${m}-25`, 0, 10);
    await pay(c, '3383', paid, `2026-${m}-28`);
  }
  const r = await read(c, '2026-12-31');
  t.deepEqual(r.open, [['insurance-2026-09', 0.05, '2026-10-31']]);
  t.equal(r.by('vn-insurance-2026-09').status, 'partlyPaid', 'not overdue');
  t.match(
    r.asks('vn-insurance-2026-09'),
    /^Up to now 50000\.00 less was paid than the payroll says.*compare the insurer’s notices with the payroll\.$/
  );
  await closeAll();

  // Rounded up each month: off the next one, and no word for so little.
  const d = await company(MONTHLY);
  for (const m of ['05', '06', '07', '08']) {
    await wages(d, `2026-${m}-25`, 0, 10);
    await pay(d, '3383', 10.02, `2026-${m}-28`);
  }
  await wages(d, '2026-09-25', 0, 10);
  let up = await read(d, '2026-10-15');
  t.deepEqual(up.open, [['insurance-2026-09', 9.92, '2026-10-31']]);
  t.equal(up.asks('vn-insurance-2026-09'), '');
  t.notOk(up.codes.includes('TAX_PAYMENT_NOT_PLACED'));
  // It doesn't hide 12 for 10, and 8 after it.
  await pay(d, '3383', 12, '2026-10-20');
  await wages(d, '2026-10-25', 0, 10);
  await pay(d, '3383', 8, '2026-10-28');
  up = await read(d, '2026-12-31');
  t.deepEqual([up.open, up.codes, up.ties], [[], [], true]);
  await closeAll();
  t.end();
});

test('410: books that begin with a balance, and nothing entered since September', async (t) => {
  const c = await company(MONTHLY);
  const opening = c.fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Opening Entry',
    date: dateFromISO('2026-01-01'),
    accounts: [
      { account: c.acc('1121'), debit: c.fyo.pesa(10 * M) },
      { account: c.acc('3335'), credit: c.fyo.pesa(10 * M) },
    ],
  } as Any) as Any;
  await opening.sync();
  await opening.submit();
  await pay(c, '3335', 6, '2026-01-20');
  for (let m = 1; m <= 9; m += 1)
    await wages(c, `2026-0${m}-25`, m <= 3 ? 3 : 2);
  await pay(c, '3335', 9, '2026-04-30');
  // The second quarter with the VAT, in one transfer.
  await c.entry('2026-07-30', [
    ['3335', 6],
    ['33311', 20],
    ['1121', -26],
  ]);
  for (const day of ['2026-10-31', '2027-02-01']) {
    const r = await read(c, day);
    t.deepEqual(
      r.open,
      [
        ['pit-2026-Q3', 6, '2026-11-02'],
        ['pit-opening', 4, null],
      ],
      `${day}: the paid quarters are paid, and what is open from before is said`
    );
    t.match(
      r.asks('vn-pit-opening'),
      /^4000000\.00 is still open from the opening balance/
    );
    const q2 = r.by('vn-pit-2026-Q2');
    t.deepEqual(
      [q2.payments.map((p: Any) => [p.date, n(p.amount)]), q2.corrections],
      [[['2026-07-30', 6]], []],
      'one transfer for two taxes is a payment'
    );
    t.ok(r.ties);
  }
  await closeAll();
  t.end();
});

test('410: one transfer for two taxes, and a payment before its entry', async (t) => {
  const c = await company(MONTHLY);
  await pay(c, '3383', 10, '2026-10-29');
  await wages(c, '2026-10-31', 5, 10);
  await share(c, '2026-10-31', 5);
  await c.entry('2026-11-19', [
    ['3335', 5],
    ['33311', 2],
    ['1121', -7],
  ]);
  const r = await read(c, '2026-11-20');
  t.deepEqual(
    r.open.map((x: Any) => x.slice(0, 2)),
    [
      ['pit-profit-2026-10', 5],
      ['pit-2026-Q4', 5],
    ],
    'the wage tax or the tax on profit: asked, as when paid apart'
  );
  t.equal(r.by('vn-insurance-2026-10').status, 'paid');
  t.ok(r.ties);
  await closeAll();
  t.end();
});

test('410: taxes that the calendar doesn’t list are named, once a balance', async (t) => {
  const c = await company(MONTHLY);
  await wages(c, '2026-10-31');
  let r = await read(c, '2026-11-20');
  t.notOk(r.codes.includes('TAX_ACCOUNTS_NOT_LISTED'), 'none: nothing said');
  await c.entry('2026-11-02', [
    ['6422', 3],
    ['3339', -3],
  ]);
  await c.entry('2026-11-10', [
    ['3339', 1],
    ['1121', -1],
  ]);
  r = await read(c, '2026-11-20');
  const said = r.issue('TAX_ACCOUNTS_NOT_LISTED');
  t.deepEqual(
    said.accounts.map((x: Any) => [n(x.balance), x.since]),
    [[2, '2026-11-10']]
  );
  t.match(said.message, /3339.*2000000\.00, unchanged since 2026-11-10/);
  t.equal(r.total, 5, 'and it is in no sum');
  await pay(c, '3339', 2, '2026-11-25');
  r = await read(c, '2026-11-30');
  t.notOk(r.codes.includes('TAX_ACCOUNTS_NOT_LISTED'), 'paid: gone');
  await closeAll();
  t.end();
});

test('410: a bank fee or late interest in the VAT payment is no difference', async (t) => {
  for (const [what, lines, ties] of [
    ['a fee', [20, ['6422', 0.011]], true],
    ['interest for paying late', [20, ['811', 0.3]], true],
    [
      'both, with wage tax',
      [20, ['6422', 0.011], ['811', 0.3], ['3335', 5]],
      true,
    ],
    // A purchase with its VAT on 33311 by mistake: named, as before.
    ['a purchase at 10%', [2, ['6422', 20]], false],
    ['one at 5%', [1, ['6422', 20]], false],
    ['a cost as high as the VAT', [2, ['6422', 2]], false],
    // Money back to a customer without a credit note.
    ['a sale taken back', [2, ['5111', 20]], false],
  ] as [string, [number, ...[string, number][]], boolean][]) {
    const c = await company(MONTHLY);
    await c.sell(20, '2026-07-05');
    await wages(c, '2026-07-25');
    await c.sell(30, '2026-08-05');
    const [vat, ...others] = lines;
    const all = others.reduce((sum, [, x]) => sum + x, vat);
    await c.entry('2026-08-20', [['33311', vat], ...others, ['1121', -all]]);
    const { ret } = await c.read('2026-08');
    t.equal(ret.ledger.ties, ties, what);
    t.equal(ret.ledger.differences.length, ties ? 0 : 1, what);
    t.deepEqual(
      ret.ledger.settlementsLeftOut.map((x: Any) => [x.kind, n(x.outputVat)]),
      ties ? [['payment', -vat]] : [],
      what
    );
    t.equal(
      ret.issues.some((i: Any) => i.code === 'LEDGER_DIFFERS'),
      !ties,
      what
    );
    await closeAll();
  }
  t.end();
});

test('410: only the VAT of the bank’s fee is a difference', async (t) => {
  for (const [what, vatOfFee, fee, isPayment] of [
    ['a fee with its VAT', 0.001, 0.01, true],
    ['VAT without a cost', 1, 0, false],
    ['more VAT than its cost', 1, 0.5, false],
  ] as [string, number, number, boolean][]) {
    const c = await company(MONTHLY);
    await c.sell(20, '2026-07-05');
    await c.sell(30, '2026-08-05');
    await c.entry('2026-08-20', [
      ['33311', 20],
      ['1331', vatOfFee],
      ...((fee ? [['6422', fee]] : []) as [string, number][]),
      // Whole đồng: 20 + 0.001 + 0.01 isn't exact.
      ['1121', -Math.round((20 + vatOfFee + fee) * 1e6) / 1e6],
    ]);
    const { ledger } = (await c.read('2026-08')).ret;
    t.deepEqual(
      [
        n(ledger.outputVat.difference),
        n(ledger.inputVat.difference),
        ledger.differences.map((x: Any) => [n(x.outputVat), n(x.inputVat)]),
        ledger.settlementsLeftOut.map((x: Any) => [x.kind, n(x.outputVat)]),
      ],
      isPayment
        ? [0, vatOfFee, [[0, vatOfFee]], [['payment', -20]]]
        : [-20, vatOfFee, [[-20, vatOfFee]], []],
      what
    );
    await closeAll();
  }
  t.end();
});

test('410: one transfer for VAT and wage tax is no difference on the VAT return', async (t) => {
  const c = await company(MONTHLY);
  await c.sell(20, '2026-07-05');
  await wages(c, '2026-07-25');
  await c.sell(30, '2026-08-05');
  await c.entry('2026-08-20', [
    ['33311', 20],
    ['3335', 5],
    ['1121', -25],
  ]);
  const { ret } = await c.read('2026-08');
  t.deepEqual(
    [
      ret.ledger.ties,
      ret.ledger.differences,
      ret.ledger.settlementsLeftOut.map((x: Any) => [x.kind, n(x.outputVat)]),
      ret.issues.filter((i: Any) => i.code === 'LEDGER_DIFFERS'),
    ],
    [true, [], [['payment', -20]], []]
  );
  // Input VAT can't pay another tax.
  for (const [day, lines] of [
    [
      '2026-09-20',
      [
        ['33311', 10],
        ['3335', 5],
        ['1331', -15],
      ],
    ],
    [
      '2026-10-20',
      [
        ['33311', 10],
        ['3383', 5],
        ['1331', -12],
        ['1121', -3],
      ],
    ],
  ] as [string, [string, number][]][]) {
    await c.entry(day, lines);
    const its = (await c.read(day.slice(0, 7))).ret;
    t.deepEqual(
      [its.ledger.ties, its.ledger.differences.length],
      [false, 1],
      `${day}: said`
    );
  }
  // Money given back to a customer with its VAT isn't a payment of tax.
  await c.entry('2026-08-21', [
    ['33311', 1],
    ['5113', 10],
    ['1121', -11],
  ]);
  const back = (await c.read('2026-08')).ret;
  t.deepEqual(
    [back.ledger.ties, back.ledger.differences.length],
    [false, 1],
    'still a difference'
  );
  await closeAll();
  t.end();
});

/** Whole amounts are round; a part that is paid isn't, so none look alike. */
const SEEDS = (process.env.SEEDS ?? '1,2,3,4,5,6').split(',').map(Number);

test('410: random companies: never less than is owed, and the balance', async (t) => {
  let asked = 0;
  let days = 0;
  for (const seed of SEEDS) {
    let s = seed * 7919 + 1;
    const roll = (k: number) => {
      s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
      return Math.floor((s / 2147483648) * k);
    };
    const c = await company(roll(2) ? MONTHLY : QUARTERLY);
    /** What is really owed: wage tax, other tax, insurance, for staff, fee. */
    const owed = { wage: 0, other: 0, insurance: 0, staff: 0, fee: 0 };
    const docs: Record<string, Any[]> = { wage: [], other: [] };
    const said: string[] = [];
    let bad = '';
    let strays = 0;
    let aheads = 0;
    for (let m = 0; m < 14 && !bad; m += 1) {
      const month = `${2025 + Math.floor((m + 6) / 12)}-${String(
        ((m + 6) % 12) + 1
      ).padStart(2, '0')}`;
      const on = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
      const part = (x: number) =>
        roll(3) ? x : Math.round(x * (200001 + roll(600000))) / M;
      const settle = async (
        kind: 'wage' | 'other' | 'insurance' | 'staff' | 'fee',
        account: string,
        d: number
      ) => {
        if (owed[kind] <= 0) return;
        const x = Math.min(part(owed[kind]), owed[kind]);
        const its = docs[kind];
        const linked = its && !roll(3) ? its[its.length - 1] : undefined;
        await pay(c, account, x, on(d), linked);
        owed[kind] = Math.round((owed[kind] - x) * M) / M;
        said.push(`${on(d)} pay ${kind} ${x}${linked ? ' linked' : ''}`);
      };
      if (roll(4)) await settle('insurance', '3383', 3 + roll(4));
      if (!roll(3)) {
        const x = 2 + roll(5);
        await c.entry(on(8), [
          ['1121', x],
          ['3383', -x],
        ]);
        owed.staff += x;
        said.push(`${on(8)} received ${x}`);
        await settle('staff', '3383', 9 + roll(4));
      }
      if (roll(2)) await settle('other', '3335', 13 + roll(3));
      if (!(m % 3) && roll(4)) await settle('wage', '3335', 16 + roll(3));
      if (roll(2)) await settle('fee', '3382', 19);
      if (!roll(3)) {
        const x = 1 + roll(6);
        docs.other.push(await share(c, on(21), x));
        owed.other += x;
        said.push(`${on(21)} other ${x}`);
      }
      const [a, b, f] = [3 + roll(6), 20 + roll(9), roll(3)];
      // Every third company: insurance before its entry, and tax that nobody
      // booked, paid while nothing else is open.
      if (seed % 3 === 0 && !roll(4)) {
        await pay(c, '3383', b, on(23));
        owed.insurance -= b;
        aheads += 1;
        said.push(`${on(23)} pay insurance before its entry ${b}`);
      }
      if (seed % 3 === 0 && !(owed.wage || owed.other) && !roll(3)) {
        await pay(c, '3335', a, on(22));
        strays += a;
        said.push(`${on(22)} pay tax never booked ${a}`);
      }
      docs.wage.push(await wages(c, on(25), a, b, f));
      owed.wage += a;
      owed.insurance += b;
      owed.fee += f;
      said.push(`${on(25)} wages ${a} ${b} ${f}`);

      const r = await read(c, on(27));
      days += 1;
      const of = (test: (id: string) => boolean, field = 'unpaid') =>
        r.all
          .filter((o: Any) => test(o.id))
          .reduce((x: number, o: Any) => x + n(o[field] ?? o.unpaid), 0);
      const isOther = (id: string) => /^vn-pit-(profit|other|paid)/.test(id);
      const groups: [string, number, (id: string) => boolean][] = [
        ['wage', owed.wage, (id) => id.startsWith('vn-pit-') && !isOther(id)],
        ['other', owed.other, isOther],
        [
          'insurance',
          owed.insurance,
          (id) => id.startsWith('vn-insurance-') && !id.endsWith('received'),
        ],
        ['fee', owed.fee, (id) => id.startsWith('vn-trade-union-')],
      ];
      // All of 3335 due on one day: only the sum counts, and nothing is asked
      // (finance-architect). It has to be exact then.
      const taxes = r.all.filter(
        (o: Any) => o.id.startsWith('vn-pit-') && n(o.unpaid) > 0
      );
      const oneDay =
        new Set(taxes.map((o: Any) => o.date?.used ?? o.id)).size === 1 &&
        Math.abs(
          of((id) => id.startsWith('vn-pit-')) - owed.wage - owed.other
        ) < 0.001;
      // Tax that nobody booked counts as paid, up to its own amount.
      const taxed = of((id) => id.startsWith('vn-pit-'));
      if (strays && taxed + strays < owed.wage + owed.other - 0.001)
        bad = `tax: less than is owed by more than the ${strays} never booked`;
      for (const [what, x, test] of groups) {
        const tax = what === 'wage' || what === 'other';
        if (tax && (oneDay || strays)) continue;
        // Paid before its entry while an older month is open in part: the
        // higher amount holds, the lower one is only near.
        if (what === 'insurance' && aheads && of(test) >= x - 0.001) continue;
        if (of(test, 'unpaidAtMost') < x - 0.001)
          bad = `${what}: less than is owed, ${x}`;
        if (of(test, 'unpaidAtLeast') > x + 0.001)
          bad = `${what}: at least more than is owed, ${x}`;
      }
      // Said only of what was booked after the payment. A month's insurance
      // and fee are booked on its 25th.
      for (const o of r.all)
        for (const s of (o.ask ?? []) as string[]) {
          const [, day] =
            /^The payment of (\S+) .* was made before this/.exec(s) ?? [];
          const [, its] =
            /^vn-(?:ins.*|trade.*)-(\d{4}-\d\d)$/.exec(o.id) ?? [];
          if (day && its && day >= `${its}-25`) bad = `${String(o.id)}: ${s}`;
        }
      // What a payment can have been for something else counts once.
      for (const o of r.all)
        if (
          o.unpaidAtMost !== undefined &&
          (n(o.unpaidAtMost) > n(o.amount) + 0.001 ||
            n(o.unpaidAtMost) < n(o.unpaid) - 0.001)
        )
          bad = `${String(o.id)}: at most ${String(o.unpaidAtMost)}`;
      // Nothing entered since: the next month's first day says the same.
      if (m % 3 === 2) {
        const later = `${month}-28`;
        const last = await read(
          c,
          new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0))
            .toISOString()
            .slice(0, 10)
        );
        const next = await read(
          c,
          new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 1))
            .toISOString()
            .slice(0, 10)
        );
        const sums = (x: typeof r) =>
          groups.map(([, , test]) =>
            ['unpaid', 'unpaidAtLeast'].map((f) =>
              Math.round(
                x.all
                  .filter((o: Any) => test(o.id))
                  .reduce((y: number, o: Any) => y + n(o[f] ?? o.unpaid), 0) * M
              )
            )
          );
        if (JSON.stringify(sums(last)) !== JSON.stringify(sums(next)))
          bad = `another answer on the next day after ${later}`;
      }
      if (r.codes.includes('TAX_PAYMENT_NOT_PLACED')) asked += 1;
      if (!r.ties || r.codes.includes('TAX_ACCOUNT_DIFFERS')) bad = 'the tie';
      const owes = owed.wage + owed.other + owed.insurance + owed.fee;
      if (r.layer + strays < owes - 0.001)
        bad = `more to spend than there is: ${owes}`;
      if (bad)
        t.fail(
          `${seed} ${on(27)} ${bad} ${JSON.stringify(r.open)} ${JSON.stringify(
            owed
          )}\n${said.join('\n')}`
        );
    }
    await closeAll();
  }
  t.ok(days, `${days} days read, ${asked} with a question`);
  t.end();
});

test('410: paid back to staff on all accounts, with little open: said once', async (t) => {
  for (const rest of [0, 0.5]) {
    const c = await company(MONTHLY);
    await wages(c, '2026-07-31', 0, 10, 0, 1);
    await c.entry('2026-07-31', [
      ['3383', 9 - rest],
      ['3384', 1],
      ['1121', rest - 10],
    ]);
    await (
      c.fyo.doc.getNewDoc('Party', { name: 'Named', role: 'Both' }) as Any
    ).sync();
    const back = c.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO('2026-08-05'),
      accounts: [
        ...(
          [
            ['3383', 0.6],
            ['3384', 0.2],
          ] as [string, number][]
        ).map(([a, x]) => ({
          account: c.acc(a),
          debit: c.fyo.pesa(x * M),
          party: 'Named',
        })),
        { account: c.acc('1121'), credit: c.fyo.pesa(0.8 * M) },
      ],
    } as Any) as Any;
    await back.sync();
    await back.submit();
    await wages(c, '2026-08-31', 0, 10, 0, 1);
    const r = await read(c, '2026-09-05');
    t.deepEqual(r.open, [['insurance-2026-08', 9.2 + rest, '2026-09-30']]);
    t.equal(r.by('vn-insurance-2026-08').unpaidAtMost, '10000000.00');
    t.equal(r.by('vn-insurance-2026-08').ask?.length, 1);
    t.ok(r.ties);
    await closeAll();
  }
  t.end();
});
