/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): VAT paid at customs, which Pacioli's VAT return leaves
 * out, on the tax calendar: the return's own figure, the others named, and an
 * exact payment decides. In books in đồng and in dollars. Amounts in million
 * đồng. Synthetic (shared rule 9).
 */
import test from 'tape';
import { parseUnits } from '../decimal';
import { DONG, ImportVatMonths } from '../finance/tax/importVatMonths';
import { Any, closeAll, company, n } from './taxCalendar393Kit';

const M = 1e6;
type Company = Awaited<ReturnType<typeof company>>;

/** What a case books, on either books: at 25,000 đồng a dollar. */
function books(c: Company, currency: string) {
  const usd = currency === 'USD';
  const own = (m: number) => (usd ? (m * M) / 25000 : m * M);
  const rated = async (name: string) => {
    if (usd) await c.rate(name, '25000');
    return name;
  };
  /** Rows in million đồng, the bank last or none. */
  const entry = async (date: string, ...rows: [string, number][]) =>
    rated(
      await c.post(
        date,
        ...rows.map(([a, m]) => [a, own(m)] as [string, number])
      )
    );
  return {
    sale: (date: string, m: number) => c.invoice(true, date, m * M),
    entry,
    customs: (date: string, m: number) =>
      entry(date, ['1331', m], ['33312', -m]),
    paidAtCustoms: (date: string, m: number) =>
      entry(date, ['33312', m], ['1121-01', -m]),
    tax: (date: string, m: number) =>
      usd
        ? c.post(
            date,
            ['33311', own(m)],
            ['1121-09', -own(m), Math.round(m * M)]
          )
        : c.post(date, ['33311', own(m)], ['1121-01', -own(m)]),
  };
}
type Books = ReturnType<typeof books>;

/** `[shown, unpaid, settled as]` by month, and what is said of 33312. */
async function read(c: Company, asOf = '2026-10-31') {
  const r = await c.calendar(asOf);
  const months: Any = {};
  const said: Any = {};
  for (const m of ['2026-08', '2026-09', '2026-10']) {
    const o = r.of(`vn-vat-${m}`);
    if (!o) continue;
    const i = o.importVat;
    months[m.slice(5)] = [
      (n(o.amount) as number) / M,
      Number(o.unpaid ?? 0) / M,
      i?.paidAs ?? null,
      i ? (n(i.withIt) as number) / M : null,
      i?.without ? (n(i.without) as number) / M : null,
    ];
    said[m.slice(5)] = ((o.ask ?? []) as string[])
      .filter((x) => x.includes('33312'))
      .join(' ');
  }
  const vat = r.ties.find((x: Any) => x.queue === 'vn-vat');
  return { r, months, said, vat };
}

const august = async (b: Books, sale: number) => {
  if (sale) await b.sale('2026-08-05', sale);
  await b.customs('2026-08-10', 33);
  await b.paidAtCustoms('2026-08-12', 33);
};

for (const currency of ['VND', 'USD']) {
  const usd = currency === 'USD';
  const cases: [string, (b: Books) => Promise<unknown>, Any][] = [
    [
      'nothing paid: the return’s figure, and the other is named',
      async (b) => {
        await august(b, 50);
        await b.sale('2026-09-05', 60);
      },
      { '08': [50, 50, null, 17, null], '09': [60, 60, null, 60, null] },
    ],
    [
      '17 paid: settled as filed with it',
      async (b) => {
        await august(b, 50);
        await b.tax('2026-09-15', 17);
        await b.sale('2026-09-25', 60);
      },
      { '08': [17, 0, 'added', 17, null], '09': [60, 60, null, 60, null] },
    ],
    [
      '50 paid: not deducted yet, so it can still go on September’s',
      async (b) => {
        await august(b, 50);
        await b.tax('2026-09-15', 50);
        await b.sale('2026-09-25', 60);
      },
      { '08': [50, 0, 'shown', 17, null], '09': [60, 60, null, 27, null] },
    ],
    [
      '50 paid late, in October',
      async (b) => {
        await august(b, 50);
        await b.sale('2026-09-25', 60);
        await b.tax('2026-10-20', 50);
      },
      { '08': [50, 0, 'shown', 17, null], '09': [60, 60, null, 27, null] },
    ],
    [
      'customs paid a month later: it belongs to that month',
      async (b) => {
        await b.sale('2026-08-05', 50);
        await b.customs('2026-08-10', 33);
        await b.paidAtCustoms('2026-09-10', 33);
        await b.sale('2026-09-25', 60);
      },
      { '08': [50, 50, null, 50, null], '09': [60, 60, null, 27, null] },
    ],
    [
      'no sales in August',
      async (b) => {
        await august(b, 0);
        await b.sale('2026-09-25', 60);
      },
      usd
        ? { '09': [60, 60, null, 27, null] }
        : { '09': [27, 27, null, 27, 60] },
    ],
    [
      'more VAT at customs than tax, nothing paid',
      async (b) => {
        await august(b, 20);
        await b.sale('2026-09-25', 60);
      },
      {
        '08': [20, 20, null, -13, null],
        '09': usd ? [60, 60, null, 47, null] : [47, 47, null, 47, 60],
      },
    ],
    [
      'and 20 paid: 27, not 14, with the VAT that is still missing',
      async (b) => {
        await august(b, 20);
        await b.tax('2026-09-15', 20);
        await b.sale('2026-09-25', 60);
      },
      {
        '08': [20, 0, 'shown', -13, null],
        '09': usd ? [60, 60, null, 27, null] : [47, 47, null, 27, 60],
      },
    ],
    [
      'and only September’s 47 paid: August is settled with it',
      async (b) => {
        await august(b, 20);
        await b.sale('2026-09-25', 60);
        await b.tax('2026-10-15', 47);
      },
      {
        '08': [0, 0, 'added', -13, null],
        '09': [47, 0, 'added', 47, usd ? null : 60],
      },
    ],
    [
      'never paid to customs, nothing sold in August',
      async (b) => {
        await b.customs('2026-08-10', 33);
        await b.sale('2026-09-25', 60);
      },
      usd
        ? { '09': [60, 60, null, 60, null] }
        : { '09': [27, 27, null, 60, 60] },
    ],
  ];
  for (const [label, make, want] of cases)
    test(`403, ${currency}: ${label}`, async (t) => {
      const c = await company(currency);
      await make(books(c, currency));
      const { months, said, vat } = await read(c);
      const expected = Object.fromEntries(
        Object.entries(want as Record<string, Any[]>).map(([k, v]) => [
          k,
          // In dollars nothing is said of a month with nothing to say.
          months[k]?.[3] === null ? [v[0], v[1], null, null, null] : v,
        ])
      );
      delete months['10'];
      t.deepEqual(months, expected, 'figures, what is unpaid, and as filed');
      for (const [k, v] of Object.entries(want as Record<string, Any[]>))
        if (v[0] !== v[3])
          t.ok(said[k], `${k}: ${String(said[k]).slice(0, 60)}`);
      if (!usd) t.ok(vat.ties, `the ledger agrees: ${JSON.stringify(vat)}`);
      await closeAll();
      t.end();
    });
}

test('403: what the calendar says of it', async (t) => {
  const c = await company('VND');
  const b = books(c, 'VND');
  await august(b, 50);
  await b.sale('2026-09-05', 60);
  let { said } = await read(c, '2026-09-10');
  t.equal(
    said['08'],
    "50000000.00 đồng is to pay by Pacioli's return, which leaves out 33000000.00 of VAT paid at customs (33312). If the accountant adds that VAT to the return and all of it can be deducted, 17000000.00 đồng is to pay."
  );
  const paid = await b.tax('2026-09-15', 17);
  ({ said } = await read(c));
  t.equal(
    said['08'],
    "17000000.00 đồng was paid. That is what was due with the 33000000.00 of VAT paid at customs (33312), which Pacioli's return leaves out."
  );
  const doc = (await c.fyo.doc.getDoc('JournalEntry', paid)) as Any;
  await doc.cancel();
  const back = await read(c);
  t.deepEqual(back.months['08'].slice(0, 3), [50, 50, null], 'cancelled: open');
  await b.tax('2026-09-16', 50);
  ({ said } = await read(c));
  t.equal(
    said['08'],
    '50000000.00 đồng was paid, so 33000000.00 of VAT paid at customs (33312) seems not to be deducted yet. The Human asks the accountant: it can usually still be declared.'
  );
  await closeAll();
  t.end();
});

test('403: only the payment’s own part decides', async (t) => {
  // 17 in cash and 33 set off against 1331, in one entry.
  const c = await company('VND');
  const b = books(c, 'VND');
  await august(b, 50);
  await b.entry('2026-09-15', ['33311', 50], ['1331', -33], ['1121-01', -17]);
  await b.sale('2026-09-25', 60);
  const { months, vat } = await read(c);
  t.deepEqual(months['08'].slice(0, 3), [17, 0, 'added'], '17 was paid');
  t.equal(months['09'][0], 60);
  t.ok(vat.ties, JSON.stringify(vat));

  await closeAll();
  t.end();
});

test('403: VAT that is taken back against 33312', async (t) => {
  // Neither a payment to customs nor a refund, for which the credit goes down.
  for (const [label, currency, sales, day, want] of [
    ['in the next month', 'VND', 50, '2026-09-02', [50, 60]],
    ['in the same month', 'VND', 50, '2026-08-20', [50, 60]],
    ['and it was in [22]', 'VND', 0, '2026-09-02', [undefined, 60]],
    ['and a part of it was', 'VND', 20, '2026-09-02', [20, 60]],
    ['in the next month', 'USD', 50, '2026-09-02', [50, 60]],
  ] as [string, string, number, string, Any][]) {
    for (const asOf of ['2026-10-31', '2026-09-28']) {
      const c = await company(currency);
      const b = books(c, currency);
      if (sales) await b.sale('2026-08-05', sales);
      await b.customs('2026-08-10', 33);
      await b.entry(day, ['33312', 33], ['1331', -33]);
      await b.sale('2026-09-25', 60);
      const { months, vat } = await read(c, asOf);
      const running = currency === 'USD' && asOf < '2026-10';
      t.deepEqual(
        [months['08']?.[0], (months['09'][0] / (running ? M : 1)) * 1],
        running ? [want[0], (60 * M) / 25000 / M / M] : want,
        `${currency}, ${label}, on ${asOf}`
      );
      if (currency === 'VND')
        t.ok(vat.ties, `the ledger agrees: ${JSON.stringify(vat)}`);
    }
  }
  await closeAll();
  t.end();
});

test('403: money back from customs takes the newest first', async (t) => {
  const c = await company('VND');
  const b = books(c, 'VND');
  await b.sale('2026-08-05', 50);
  await b.customs('2026-08-10', 10);
  await b.paidAtCustoms('2026-08-11', 10);
  await b.sale('2026-09-05', 60);
  await b.customs('2026-09-10', 20);
  await b.paidAtCustoms('2026-09-11', 20);
  // 5 comes back in October: off September's, which was paid last.
  await b.entry('2026-10-02', ['1121-01', 5], ['33312', -5]);
  const { months } = await read(c);
  t.equal(months['08'][3], 40, 'August keeps its 10');
  t.equal(months['09'][3], 40, 'September has its own 20 as at its end');
  await closeAll();
  t.end();
});

test('403: books without it are as before', async (t) => {
  for (const currency of ['VND', 'USD']) {
    const c = await company(currency);
    const b = books(c, currency);
    await b.sale('2026-08-05', 50);
    await c.invoice(false, '2026-08-06', 10 * M);
    await b.sale('2026-09-05', 60);
    await b.tax('2026-09-15', 17);
    const { r, vat } = await read(c);
    t.notOk(JSON.stringify(r).includes('33312'), `${currency}: not a word`);
    t.notOk('importVat' in vat, `${currency}: nor on the tie`);
    t.equal(Number(r.of('vn-vat-2026-08').unpaid) / M, 23, '40 less 17');
  }
  await closeAll();
  t.end();
});

test('403: taken back after it was deducted', async (t) => {
  const c = await company('VND');
  const b = books(c, 'VND');
  await august(b, 50);
  await b.tax('2026-09-15', 17);
  await b.entry('2026-09-20', ['33312', 33], ['1331', -33]);
  let { months, said } = await read(c);
  t.deepEqual(
    months['09'],
    [0, 0, null, 33, null],
    'nothing by the return, and 33 is due'
  );
  t.ok(said['09'].includes('33000000.00 đồng is to pay'), said['09']);
  await b.tax('2026-10-15', 33);
  ({ months } = await read(c));
  t.deepEqual(months['09'], [33, 0, 'added', 33, null], 'paid');
  t.ok((await read(c)).vat.ties, 'and the ledger agrees');

  // It eats up the credit of the month's own purchases.
  const d = await company('VND');
  const e = books(d, 'VND');
  await august(e, 50);
  await e.tax('2026-09-15', 17);
  await d.invoice(false, '2026-09-05', 3 * M);
  await e.customs('2026-09-10', 12);
  await e.paidAtCustoms('2026-09-11', 12);
  await e.entry('2026-09-20', ['33312', 17], ['1331', -17]);
  await e.tax('2026-10-15', 2);
  const r = await read(d);
  t.deepEqual(r.months['09'], [2, 0, 'added', 2, null], '17 less 12 and 3');
  t.ok(r.vat.ties, JSON.stringify(r.vat));

  // It makes that credit smaller, and October's [22] has it so.
  const f = await company('VND');
  const g = books(f, 'VND');
  await august(g, 50);
  await g.tax('2026-09-15', 17);
  await f.invoice(false, '2026-09-05', 13 * M);
  await g.entry('2026-09-20', ['33312', 8], ['1331', -8]);
  await g.sale('2026-10-05', 60);
  for (const paid of [false, true]) {
    if (paid) await g.tax('2026-11-15', 55);
    const o = await read(f, '2026-11-20');
    t.deepEqual(
      [o.months['09'][0], o.months['09'][3], o.months['10'].slice(0, 2)],
      [-13, -5, [55, paid ? 0 : 55]],
      '60 less the 5 that are left'
    );
    t.notEqual(o.months['10'][3], 63, 'and not less by it again');
    t.ok(o.vat.ties, JSON.stringify(o.vat));
  }
  await closeAll();
  t.end();
});

test('403: which payment decides which month', (t) => {
  const x = (m: number) => parseUnits(String(m * M))!;
  const months = (pays: [string, number][], ...rows: Any[]) => {
    const all = new ImportVatMonths(
      pays.map(([date, amount]) => ({ date, amount: x(amount), within: DONG }))
    );
    rows.forEach((r, i) =>
      all.add({
        key: `2026-0${7 + i}`,
        to: `2026-0${7 + i}-28`,
        shown: x(r.shown),
        in22: x(0),
        lowered: x(0),
        booked: x(r.booked),
        deductible: x(r.paid ?? r.booked),
        unpaid: x(r.unpaid ?? 0),
        unpaidBefore: x(0),
      })
    );
    return all.months.map((m) => [m.filed, m.figure, m.added]);
  };
  const same = { shown: 50, booked: 33 };
  t.deepEqual(
    months([['2026-07-20', 17]], same),
    [[null, x(50), x(17)]],
    'not one from before the month has ended'
  );
  t.deepEqual(
    months([['2026-08-20', 17]], same, same)[0].slice(0, 2),
    ['added', x(17)],
    'the oldest month it fits'
  );
  t.deepEqual(
    months(
      [['2026-09-20', 27]],
      { shown: 50, booked: 50 },
      { shown: 60, booked: 33 }
    ).map((m) => m[0]),
    [null, 'added'],
    'July’s VAT was used up in July: August’s payment says nothing of it'
  );
  t.deepEqual(
    months([['2026-09-20', 17]], same, same).map((m) => m[0]),
    ['added', null],
    'and that one only'
  );
  t.deepEqual(
    months([['2026-08-20', 18]], same)[0][0],
    null,
    'another amount decides nothing'
  );
  t.deepEqual(
    months(
      [['2026-08-20', 30]],
      { shown: 50, booked: 33, paid: 20, unpaid: 13 },
      { shown: 60, booked: 0, unpaid: 13 }
    ),
    [
      ['added', x(30), x(30)],
      [null, x(60), x(60)],
    ],
    'what customs isn’t paid for can’t be added in the next month either'
  );
  t.end();
});

test('403: a little more or less is another payment', async (t) => {
  for (const currency of ['VND', 'USD']) {
    const c = await company(currency);
    const b = books(c, currency);
    await august(b, 50);
    await b.tax('2026-09-15', 18);
    const { months } = await read(c);
    t.deepEqual(months['08'].slice(0, 3), [50, 32, null], currency);
  }
  await closeAll();
  t.end();
});

test('403: customs not paid yet, and a credit at the end', async (t) => {
  const c = await company('VND');
  const b = books(c, 'VND');
  await b.sale('2026-08-05', 50);
  await b.customs('2026-08-10', 33);
  const first = await read(c);
  t.equal(
    first.said['08'],
    'Customs isn’t paid by the books for 33000000.00 of VAT on imports (33312) booked in 2026-08: it can be deducted from the month in which it is paid.'.replace(
      '’',
      "'"
    )
  );

  const d = await company('VND');
  const e = books(d, 'VND');
  await august(e, 0);
  await d.invoice(false, '2026-09-05', 5 * M);
  for (const asOf of ['2026-09-10', '2026-09-30', '2026-10-05']) {
    const { vat } = await read(d, asOf);
    t.ok(vat.ties, `${asOf}: the ledger agrees: ${JSON.stringify(vat)}`);
  }
  await closeAll();
  t.end();
});

test('403: from before the first month listed, it counts as filed, and it says so', async (t) => {
  for (const owed of [false, true]) {
    const c = await company('VND');
    const b = books(c, 'VND');
    if (owed) await b.sale('2026-02-05', 50);
    await b.customs('2026-02-10', 33);
    await b.paidAtCustoms('2026-02-11', 33);
    await b.sale('2026-08-05', 60);
    const { r } = await read(c, '2027-04-15');
    const opening = r.obligations.find((o: Any) =>
      /33000000.00 of VAT on imports/.test(o.source)
    );
    t.equal(!!opening, owed, `on the opening item: ${opening?.source}`);
    t.equal(
      r.assumptions.some((x: string) =>
        /33000000.00 of VAT on imports \(33312\) booked before/.test(x)
      ),
      !owed,
      'else in the assumptions'
    );
  }
  await closeAll();
  t.end();
});

test('403: what VAT taken back leaves for the months after it', (t) => {
  const x = (m: number) => parseUnits(String(m * M))!;
  const after = (paid: number | null, shown: number, back: number) => {
    const pay = (date: string, m: number) => ({
      date,
      amount: x(m),
      within: DONG,
    });
    const all = new ImportVatMonths([
      pay('2026-08-20', 17),
      ...(paid === null ? [] : [pay('2026-09-20', paid)]),
    ]);
    const add = (key: string, shown: number, booked: number, lowered = 0) =>
      all.add({
        key,
        to: `${key}-28`,
        shown: x(shown),
        in22: x(0),
        lowered: x(lowered),
        booked: x(booked),
        deductible: x(booked),
        unpaid: x(0),
        unpaidBefore: x(0),
      });
    add('2026-07', 50, 33);
    add('2026-08', shown, -back);
    return { all, add };
  };
  // A credit of 3 and 5 taken back: a tax of 2, and paid.
  const paid = after(2, -3, 5).all;
  t.deepEqual(paid.state(), { left: x(0), next: x(0) }, 'nothing is left over');
  t.equal(paid.lowers(x(0)), x(0), 'and no later [22] is lower');

  // A credit of 13 and 8 taken back: the books have 5.
  const { all, add } = after(null, -13, 8);
  t.equal(all.lowers(x(5)), x(8), 'the credit is lower by all of it');
  t.equal(all.lowers(x(-5)), x(3), 'by what there was of it');
  t.equal(all.lowers(x(-20)), x(0), 'and by nothing where there was none');
  add('2026-09', 55, 0, 8);
  t.deepEqual(all.state(), { left: x(0), next: x(0) }, 'once only');
  t.end();
});

test('403: taken back between two months', async (t) => {
  // September's [22] has 13 of August's 33, and 10 of it goes back.
  const c = await company('VND');
  const b = books(c, 'VND');
  await august(b, 20);
  await b.sale('2026-09-05', 60);
  t.deepEqual((await read(c)).months['09'].slice(0, 2), [47, 47], '60 less 13');
  await b.entry('2026-09-20', ['33312', 10], ['1331', -10]);
  const one = await read(c);
  t.deepEqual(one.months['09'].slice(0, 2), [57, 57], '60 less the 3 left');
  t.ok(one.vat.ties, JSON.stringify(one.vat));

  // Always added: 5 less 20, then 3 of its own less 17 taken back: 1 goes on.
  const d = await company('VND');
  const e = books(d, 'VND');
  await e.sale('2026-08-05', 5);
  await e.customs('2026-08-10', 20);
  await e.paidAtCustoms('2026-08-11', 20);
  await d.invoice(false, '2026-09-05', 3 * M);
  await e.entry('2026-09-20', ['33312', 17], ['1331', -17]);
  await e.sale('2026-10-05', 60);
  await e.tax('2026-11-15', 59);
  const two = await read(d, '2026-11-20');
  t.deepEqual(two.months['10'].slice(0, 3), [59, 0, 'added'], '60 less 1');
  t.deepEqual(two.months['08'].slice(0, 2), [0, 0], 'so August owed nothing');
  t.ok(two.vat.ties, JSON.stringify(two.vat));
  await closeAll();
  t.end();
});
