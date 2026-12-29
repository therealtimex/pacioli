/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 435: VAT that is still unpaid takes nothing off [22] of a later return.
 * October has 500 to pay, November ends with 900 to carry on, and December's
 * [22] is that 900 by the form, whatever was paid. Worked out by hand;
 * synthetic companies, amounts in thousands.
 */
import test from 'tape';
import { MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { at, on1331At, unpaidAt, waitsAt } from './vatReturnMoment';
import { Company, Rows, start, thousand } from './vatUnpaid435';

/** October 500 to pay; November 1,200 less 300. */
async function autumn(c: Company) {
  const october = await c.sale('2026-10-05', 500);
  await c.bill('2026-11-05', 1200);
  const november = await c.sale('2026-11-06', 300);
  return { october, november };
}

/** [22] of a period; what is said: added, too low, or nothing. */
async function shown(c: Company, period = '2026-12') {
  const r = await c.read(period);
  return [
    r.of('22'),
    r.added
      ? ['added', thousand(r.added.before), thousand(r.added.amount)]
      : r.low
      ? ['low', thousand(r.low.amount)]
      : null,
  ];
}

test('the rows of the table: 900, however much of October is paid', async (t) => {
  const rows: [string, (c: Company) => Promise<unknown>, unknown][] = [
    ['paid in time', (c) => c.pay('2026-11-18', 500), [900, null]],
    ['not paid', () => Promise.resolve(), [900, ['added', 400, 500]]],
    ['half', (c) => c.pay('2026-11-18', 250), [900, ['added', 650, 250]]],
    ['later', (c) => c.pay('2026-12-05', 500), [900, ['added', 400, 500]]],
    [
      'September overpaid by 200, October not paid',
      async (c) => {
        await c.sale('2026-09-05', 300);
        await c.pay('2026-10-18', 500);
      },
      [900, ['added', 600, 300]],
    ],
    [
      'September not paid either',
      (c) => c.sale('2026-09-05', 300),
      [900, ['added', 100, 800]],
    ],
    [
      'a credit from before the books: 200 left to pay',
      (c) =>
        c.entry('2026-09-30', [
          ['1331', 300],
          ['4111', -300],
        ]),
      [900, ['added', 700, 200]],
    ],
    [
      'set off against 1331 in December: no credit of November pays it',
      (c) =>
        c.entry('2026-12-01', [
          ['33311', 500],
          ['1331', -500],
        ]),
      [900, ['added', 400, 500]],
    ],
    // The books are 250 below zero then, and all of that comes back too.
    [
      'August had 650 to pay as well',
      (c) => c.sale('2026-08-05', 650),
      [900, ['added', 0, 1150]],
    ],
    // Too much paid is a limit of its own, and stays as it was.
    ['paid 200 too much', (c) => c.pay('2026-11-18', 700), [1100, null]],
  ];
  for (const [what, act, want] of rows) {
    const c = await start();
    await autumn(c);
    await act(c);
    t.deepEqual(await shown(c), want, what);
  }
  t.end();
});

test('what the books can’t prove stays as it was, and is named', async (t) => {
  // Tax owed from before the books is on no list; nor is a refund.
  for (const [what, rows, want] of [
    [
      'owed from before',
      [
        ['4111', 200],
        ['33311', -200],
      ],
      [200, ['low', 700]],
    ],
    [
      'VAT of sales entered by hand',
      [
        ['131', 100],
        ['33311', -100],
      ],
      [300, ['low', 600]],
    ],
  ] as [string, Rows, unknown][]) {
    const c = await start();
    await autumn(c);
    await c.entry('2026-10-01', rows);
    t.deepEqual(await shown(c), want, what);
  }
  // Owed in a month that ended in credit: 600 less October's 500 is 100 to
  // carry on, and the books have 100 to pay then. So 1,000 is right, not 900.
  const credit = await start();
  await credit.bill('2026-09-05', 600);
  await credit.entry('2026-09-01', [
    ['4111', 200],
    ['33311', -200],
  ]);
  await autumn(credit);
  t.deepEqual(await shown(credit), [800, ['low', 100]], 'owed, then a credit');
  // Moved to cost in October, which ended in credit: the books say 150 to pay.
  const cost = await start();
  await cost.bill('2026-10-05', 100);
  await cost.sale('2026-10-06', 50);
  await cost.entry('2026-10-15', [
    ['6422', 200],
    ['1331', -200],
  ]);
  await cost.bill('2026-11-05', 1200);
  await cost.sale('2026-11-06', 300);
  t.deepEqual(await shown(cost), [750, ['low', 150]], 'moved to cost');
  // June's return is on the form before: what it carried on isn't known.
  const june = await start();
  await june.sale('2026-06-05', 500);
  await june.bill('2026-11-05', 900);
  t.deepEqual(await shown(june), [400, ['low', 500]], 'unpaid since June');
  // By hand on 1331 in November: no return has it.
  const c = await start();
  await autumn(c);
  await c.entry('2026-11-09', [
    ['1331', 50],
    ['1121', -50],
  ]);
  t.deepEqual(await shown(c), [450, ['low', 500]], 'input VAT by hand');
  t.end();
});

test('a sale cancelled since', async (t) => {
  const c = await start();
  const { october } = await autumn(c);
  await october.cancel();
  t.deepEqual(await shown(c), [900, null], 'nothing is unpaid any more');
  const two = await start();
  await autumn(two);
  const more = await two.sale('2026-10-09', 150);
  t.deepEqual(await shown(two), [900, ['added', 250, 650]]);
  await more.cancel();
  t.deepEqual(await shown(two), [900, ['added', 400, 500]]);
  // November's: its return without it, as for a company that has paid.
  const three = await start();
  const { november } = await autumn(three);
  await november.cancel();
  t.deepEqual(await shown(three), [1200, ['added', 700, 500]]);
  // October ends in credit without this one: nothing is unpaid any more.
  const four = await start();
  await four.bill('2026-10-04', 100);
  const big = await four.sale('2026-10-05', 600);
  await four.bill('2026-11-05', 1200);
  await four.sale('2026-11-06', 300);
  t.deepEqual(await shown(four), [900, ['added', 400, 500]]);
  await big.cancel();
  t.deepEqual(await shown(four), [1000, null]);
  t.end();
});

test('a refund booked in the period goes off the whole credit', async (t) => {
  for (const [amount, want] of [
    [100, 800],
    [600, 300],
  ]) {
    const c = await start();
    await autumn(c);
    await c.entry('2026-12-10', [
      ['1121', amount],
      ['1331', -amount],
    ]);
    t.equal((await shown(c))[0], want, `${amount} paid back`);
  }
  // In a period of before the refund's own rule, that one's notice says what
  // [22] was and is: as it was, with the unpaid VAT named beside it.
  const old = await start();
  await autumn(old);
  await old.entry('2026-12-10', [
    ['1121', 100],
    ['1331', -100],
  ]);
  await on1331At(old.fyo);
  await waitsAt(old.fyo);
  t.deepEqual(await shown(old), [300, ['low', 500]]);
  t.end();
});

test('the periods after it, and those with tax to pay', async (t) => {
  const c = await start();
  await c.sale('2026-10-05', 500);
  t.deepEqual(await shown(c, '2026-11'), [0, null], 'November: no credit');
  const both = await start();
  await both.sale('2026-10-05', 500);
  await both.sale('2026-11-05', 100);
  t.deepEqual(await shown(both), [0, null], 'October and November to pay');
  await c.bill('2026-11-05', 1200);
  await c.sale('2026-11-06', 300);
  await c.sale('2026-12-06', 100);
  t.deepEqual(await shown(c, '2027-01'), [800, ['added', 300, 500]]);
  await c.sale('2027-01-06', 1000);
  t.deepEqual(await shown(c, '2027-02'), [0, null], 'January had 200 to pay');
  const r = await c.read('2026-12');
  t.equal(r.of('43'), 800, 'and it goes on in [43]');
  t.match(
    r.added.message,
    /into \[38\] of the return for the period in which it is found/
  );
  t.equal(
    (await c.read('2026-12', { carriedForwardIn: '750000' })).of('22'),
    750,
    'a stated [43] counts'
  );
  t.end();
});

test('by the quarter', async (t) => {
  const c = await start({
    ...MONTHLY,
    taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
  });
  await c.sale('2026-08-05', 500);
  await c.bill('2026-11-05', 1200);
  await c.sale('2026-12-06', 300);
  t.deepEqual(await shown(c, '2026-Q4'), [0, null]);
  t.deepEqual(await shown(c, '2027-Q1'), [900, ['added', 400, 500]]);
  t.end();
});

test('recorded returns: they win, or they have to fit', async (t) => {
  const c = await start();
  await autumn(c);
  await c.filed('2026-11', { '40': 0, '43': 0.9 });
  t.deepEqual(await shown(c), [900, null], 'the one before: its [43]');
  t.deepEqual(await shown(c, '2027-01'), [900, ['added', 400, 500]]);
  const other = await start();
  await autumn(other);
  await other.filed('2026-11', { '40': 0, '43': 0.7 });
  t.deepEqual(await shown(other), [700, null]);
  t.deepEqual(
    await shown(other, '2027-01'),
    [400, ['low', 500]],
    'filed with another credit: not told by the books'
  );
  t.end();
});

test('the period with tax to pay, recorded with another end', async (t) => {
  const c = await start();
  await autumn(c);
  await c.filed('2026-10', { '40': 0, '43': 0.05 });
  t.deepEqual(await shown(c), [400, ['low', 500]], 'it carried 50 on');
  const earlier = await start();
  await autumn(earlier);
  await earlier.sale('2026-08-05', 10);
  await earlier.filed('2026-08', { '40': 0, '43': 0.7 });
  t.deepEqual(await shown(earlier), [390, ['low', 510]], 'so did October');
  t.end();
});

test('a return that an earlier version showed too low', async (t) => {
  // December ended before the update: it can have been filed with 400.
  const c = await start();
  await autumn(c);
  await unpaidAt(c.fyo, '2027-01-10T03:00:00.000Z');
  t.deepEqual(await shown(c), [900, ['added', 400, 500]], 'December itself');
  t.deepEqual(await shown(c, '2027-01'), [400, ['low', 500]], 'then January');
  const { low } = await c.read('2027-01');
  t.deepEqual(
    [low.period, thousand(low.by), thousand(low.now)],
    ['2026-12', 500, 900]
  );
  t.match(low.message, /records the return for the period just before/);
  await at('2027-01-20T03:00:00.000Z', () =>
    c.filed('2026-12', { '40': 0, '43': 0.4 })
  );
  t.deepEqual(await shown(c, '2027-01'), [400, null], 'filed so');
  // Recorded as it should be, that is no question any more.
  const right = await start();
  await autumn(right);
  await unpaidAt(right.fyo, '2027-01-10T03:00:00.000Z');
  await at('2027-01-20T03:00:00.000Z', () =>
    right.filed('2026-12', { '40': 0, '43': 0.9 })
  );
  t.deepEqual(await shown(right, '2027-02'), [900, ['added', 400, 500]]);
  // November recorded after the update: December was shown low before.
  const later = await start();
  await autumn(later);
  await unpaidAt(later.fyo, '2027-01-10T03:00:00.000Z');
  const file = (moment: string) =>
    at(moment, () => later.filed('2026-11', { '40': 0, '43': 0.9 }));
  await file('2027-01-20T03:00:00.000Z');
  t.deepEqual(await shown(later, '2027-01'), [400, ['low', 500]]);
  await unpaidAt(later.fyo, '2027-01-21T03:00:00.000Z');
  t.deepEqual(
    await shown(later, '2027-01'),
    [900, ['added', 400, 500]],
    'recorded before it, December was shown with 900'
  );
  t.end();
});

test('the return where it began is named, by the record', async (t) => {
  // October has 500 to pay, unpaid; November 900 to carry on; December 50 less.
  const file = (c: Company, period: string, on: number, more: Any = {}) =>
    at('2027-03-10T03:00:00.000Z', () =>
      c.filed(period, { '40': 0, '43': on }, more)
    );
  const own = async (on?: number) => {
    const c = await start();
    await autumn(c);
    await c.sale('2026-12-05', 50);
    await unpaidAt(c.fyo);
    if (on !== undefined) await file(c, '2026-12', on);
    return c;
  };
  const says = async (c: Company, period: string) => {
    const { issues } = await c.read(period);
    return issues.map((i: Any) => i.code as string);
  };
  const OLDER = 'FILED_WITH_OLDER_22';
  const none = await (await own()).read('2026-12');
  t.equal(none.added.recorded, undefined, 'nothing recorded: as before');
  t.match(none.added.message, /If a return was filed with such a lower/);

  const c = await own(0.35);
  const { added } = await c.read('2026-12');
  t.deepEqual(
    [added.recorded.as, added.recorded.filed[43], added.recorded.now[43]].map(
      String
    ),
    ['before', '350000.00', '850000.00'],
    'its own page: filed so'
  );
  t.match(added.message, /recorded this return as filed, with 0.* and 350000/);
  t.doesNotMatch(added.message, /If a return was filed/);
  t.match(added.message, /into \[38\] .* only there: \[22\] isn't raised/);
  const DIFFERS = 'FILED_DIFFERS';
  const asks = async (c: Company) => {
    const { obligations, credits } = await c.calendar('2027-02-05');
    const its = [...obligations, ...credits].filter((o: Any) =>
      /vat-2026-12/.test(o.id)
    );
    t.equal(its.length, 1, 'December in the calendar');
    return its[0].ask ?? [];
  };
  // Whoever "corrects" that record to the right figure has the 500 twice.
  t.notOk((await says(c, '2026-12')).includes(DIFFERS), 'that is why');
  t.deepEqual(await asks(c), [], 'nor in the calendar');
  const named = (issues: Any[]) =>
    issues
      .filter((i) => i.code === OLDER)
      .map((i) => [i.period, i.before, i.now, i.reasons[0].why].join(' '));
  const want = ['2026-12 400000.00 900000.00 unpaidOwn'];
  const january = await c.read('2027-01');
  t.equal(january.of('22'), 0.35 * 1000, 'the record gives [22]');
  t.deepEqual(named(january.issues), want, 'and the next page says why');
  t.match(
    january.issues[0].message,
    /took off 500000\.00 of VAT .*still unpaid/
  );
  t.deepEqual(named((await c.calendar('2027-02-05')).issues), want);
  await file(c, '2027-01', 0.35);
  t.deepEqual(named((await c.read('2027-02')).issues), want, 'a month later');
  // Paid since: what was filed doesn't change by it.
  await c.pay('2027-01-15', 500);
  t.deepEqual(named((await c.read('2027-02')).issues), want, 'paid since');
  // Put right by a supplementary return.
  const more = { kind: 'supplementary', record: 1, filedOn: '2027-03-01' };
  await file(c, '2026-12', 0.85, more);
  t.deepEqual(named((await c.read('2027-02')).issues), [], 'supplementary');
  // The 500 go into [38], so [22] mustn't have them as well.
  const after = await c.read('2027-01');
  t.equal(after.of('22'), 350, '[22] stays as first filed');

  const right = await own(0.85);
  for (const period of ['2026-12', '2027-01']) {
    const codes = await says(right, period);
    for (const code of [
      ...['UNPAID_VAT_IN_22', 'UNPAID_VAT_NOT_IN_22'],
      ...[OLDER, 'FILED_22_NOT_BOOKS'],
    ])
      t.notOk(codes.includes(code), `filed right: ${period} without ${code}`);
  }
  const other = await (await own(0.6)).read('2026-12');
  t.equal(other.added.recorded, undefined, 'another figure: not from this');
  const mistyped = await own(0.6);
  t.ok((await says(mistyped, '2026-12')).includes(DIFFERS), 'and is asked');
  t.match((await asks(mistyped)).join(' '), /mistyped/, 'in the calendar too');
  // A file that no earlier version had: nobody was shown the lower one.
  const fresh = await start();
  await autumn(fresh);
  await file(fresh, '2026-12', 0.4);
  t.notOk((await says(fresh, '2027-01')).includes(OLDER), 'a new file');
  t.end();
});

test('the tax calendar has the same credit', async (t) => {
  const c = await start();
  await autumn(c);
  await c.sale('2026-12-06', 1000);
  const { obligations } = await c.calendar('2027-01-05');
  const row = (of: string) =>
    obligations.find((o: Any) => o.id === `vn-vat-${of}`);
  t.equal(thousand(row('2026-12').amount), (await c.read('2026-12')).of('40'));
  t.equal(thousand(row('2026-12').amount), 100);
  t.equal(thousand(row('2026-10').unpaid), 500, 'October is still to pay');
  t.end();
});

test('added since: a return recorded as filed says which [22] it had', async (t) => {
  // September's 500 isn't paid; October carries 900 on. Shown up to then: 400.
  const own = async (net?: number) => {
    const c = await start();
    await c.sale('2026-09-05', 500);
    await c.bill('2026-10-05', 900);
    await c.sale('2026-11-05', 100);
    await unpaidAt(c.fyo);
    if (net) await c.filed('2026-11', { '40': 0, '43': net / 1000 });
    return c.read('2026-11');
  };
  const none = await own();
  t.equal(none.of('22'), 900, 'as October left it');
  t.ok(none.added, 'not recorded: what was shown before is said');
  t.notOk((await own(800)).added, 'filed with 900: nothing to say');
  t.ok((await own(300)).added, 'filed with 400: still said');
  t.end();
});

test('close', closeAll);
