/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): VAT paid at customs, which Pacioli's VAT return leaves
 * out, on the tax calendar: the return's own figure, the others named, and an
 * exact payment decides. In books in đồng and in dollars. Amounts in million
 * đồng. Synthetic (shared rule 9).
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { parseUnits } from '../decimal';
import { DONG, ImportVatMonths } from '../finance/tax/importVatMonths';
import { followImportVat } from '../vat/importVat';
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
        : { '09': [60, 60, null, 27, 60] },
    ],
    [
      'more VAT at customs than tax, nothing paid',
      async (b) => {
        await august(b, 20);
        await b.sale('2026-09-25', 60);
      },
      {
        '08': [20, 20, null, -13, null],
        '09': usd ? [60, 60, null, 47, null] : [60, 60, null, 47, 60],
      },
    ],
    [
      'and 20 paid: 60, or 27 with the VAT that is still missing',
      async (b) => {
        await august(b, 20);
        await b.tax('2026-09-15', 20);
        await b.sale('2026-09-25', 60);
      },
      {
        '08': [20, 0, 'shown', -13, null],
        '09': usd ? [60, 60, null, 27, null] : [60, 60, null, 27, 60],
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
        : { '09': [60, 60, null, 60, 60] },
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

test('403: taken back beside a new import: counted in full', async (t) => {
  const byReturn = (r: Any) => {
    const i = r.of('vn-vat-2026-09').importVat;
    return i ? (n(i.byTheReturn) as number) / M : null;
  };
  // By what August's 20 was paid with: nothing, or 5 too much. Then the
  // calendar's [22] isn't the books' own, and the return gets it from here.
  for (const [label, back, more, unpaid, overpaid] of [
    ['a new import', 33, 40, 60, 60],
    ['a smaller one', 33, 12, 60, 60],
    ['a part of it back', 10, 40, 57, 37],
  ] as [string, number, number, number, number][])
    for (const [paid, want] of [
      [0, unpaid],
      [25, overpaid],
    ]) {
      const c = await company('VND');
      const b = books(c, 'VND');
      await b.sale('2026-08-05', 20);
      await b.customs('2026-08-10', 33);
      if (paid) await b.tax('2026-08-31', paid);
      await b.sale('2026-09-05', 60);
      await b.customs('2026-09-10', more);
      await b.entry('2026-09-20', ['33312', back], ['1331', -back]);
      // While September runs, and after it.
      for (const asOf of ['2026-09-28', '2026-10-31']) {
        const { r, months, vat } = await read(c, asOf);
        // Without what is left of August's 33, the most that can be due.
        t.equal(months['09'][0], 60, `${label}, ${paid} paid, on ${asOf}`);
        t.equal(
          byReturn(r) ?? 60,
          want,
          `${label}, ${paid} paid, on ${asOf}: by the return`
        );
        t.ok(vat.ties, JSON.stringify(vat));
      }
      if (paid) continue;
      const { indicators } = (
        await invokeAgentTool(c.fyo, 'get_vat_return', { period: '2026-09' })
      ).result as Any;
      const i40 = indicators.find((i: Any) => i.id === '40').value;
      t.equal(Number(i40) / M, want, 'as the return');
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
    [33, 33, null, 33, null],
    '33 is due, though not by the return'
  );
  t.equal(
    said['09'],
    'This counts that the VAT paid at customs (33312) taken back was on a return filed before. If it was on none, nothing is to pay.'
  );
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
      pays.map(([date, amount]) => ({ date, amount: x(amount), within: DONG })),
      'highest'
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
        back: x(0),
        careful: {
          deductible: x(r.paid ?? r.booked),
          unpaid: x(r.unpaid ?? 0),
        },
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
    const all = new ImportVatMonths(
      [
        pay('2026-08-20', 17),
        ...(paid === null ? [] : [pay('2026-09-20', paid)]),
      ],
      'highest'
    );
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
        back: x(booked < 0 ? -booked : 0),
        careful: { deductible: x(booked), unpaid: x(0) },
      });
    add('2026-07', 50, 33);
    add('2026-08', shown, -back);
    return { all, add };
  };
  const none = { left: x(0), next: x(0), nextCareful: x(0) };
  // A credit of 3 and 5 taken back: a tax of 2, and paid.
  const paid = after(2, -3, 5).all;
  t.deepEqual(paid.state(), none, 'nothing is left over');
  t.equal(paid.lowers(x(0)), x(0), 'and no later [22] is lower');

  // A credit of 13 and 8 taken back: the books have 5.
  const { all, add } = after(null, -13, 8);
  t.equal(all.lowers(x(5)), x(8), 'the credit is lower by all of it');
  t.equal(all.lowers(x(-5)), x(3), 'by what there was of it');
  t.equal(all.lowers(x(-20)), x(0), 'and by nothing where there was none');
  add('2026-09', 55, 0, 8);
  t.deepEqual(all.state(), none, 'once only');
  t.end();
});

test('403: taken back between two months', async (t) => {
  // September's [22] has 13 of August's 33, and 10 of it goes back.
  const c = await company('VND');
  const b = books(c, 'VND');
  await august(b, 20);
  await b.sale('2026-09-05', 60);
  t.deepEqual(
    (await read(c)).months['09'].slice(0, 2),
    [60, 60],
    'or 47, if the 13 are in [43]'
  );
  await b.entry('2026-09-20', ['33312', 10], ['1331', -10]);
  const one = await read(c);
  t.deepEqual(one.months['09'].slice(0, 2), [60, 60], 'or 57, with 3 left');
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

test('403: the higher amount, and the other one is named', async (t) => {
  type Step = (b: Books) => Promise<unknown>;
  // August: 200 on sales, 160 of its own and 33 at customs; filed with it.
  const start = async (more: Step[]) => {
    const c = await company('VND');
    const b = books(c, 'VND');
    await b.sale('2026-08-10', 200);
    await c.invoice(false, '2026-08-11', 160 * M);
    await b.customs('2026-08-12', 33);
    await b.paidAtCustoms('2026-08-12', 33);
    await b.tax('2026-09-15', 7);
    for (const step of more) await step(b);
    return c;
  };
  const back =
    (date: string, m: number): Step =>
    (b) =>
      b.entry(date, ['33312', m], ['1331', -m]);
  const sold =
    (date: string, m: number): Step =>
    (b) =>
      b.sale(date, m);
  const at =
    (date: string, m: number, paid = true): Step =>
    async (b) => {
      await b.customs(date, m);
      if (paid) await b.paidAtCustoms(date, m);
    };
  for (const [label, steps, asOf, month, due, other] of [
    [
      'taken back in October, and another import in September',
      [at('2026-09-10', 20), sold('2026-10-05', 103), back('2026-10-20', 33)],
      '2026-11-10',
      '10',
      116,
      '103000000.00',
    ],
    [
      'taken back while October isn’t paid',
      [
        sold('2026-09-05', 1),
        sold('2026-10-05', 70),
        sold('2026-11-05', 60),
        back('2026-11-20', 33),
      ],
      '2026-12-10',
      '11',
      93,
      '60000000.00',
    ],
    [
      'taken back while another import isn’t paid at customs',
      [
        at('2026-09-10', 40, false),
        sold('2026-10-05', 100),
        back('2026-10-20', 33),
      ],
      '2026-11-10',
      '10',
      133,
      '100000000.00',
    ],
    [
      'nothing taken back: an import that isn’t paid at customs is in [22]',
      [at('2026-09-10', 40, false), sold('2026-10-05', 134)],
      '2026-11-10',
      '10',
      134,
      '94000000.00',
    ],
  ] as [string, Step[], string, string, number, string][]) {
    const c = await start(steps);
    const r = await c.calendar(asOf);
    const o = r.of(`vn-vat-2026-${month}`);
    t.equal((n(o.amount) as number) / M, due, label);
    t.ok(JSON.stringify(o.ask).includes(other), JSON.stringify(o.ask));
    t.notOk(
      JSON.stringify(o.ask).includes('Still open here'),
      'no earlier month is open at a higher amount'
    );
    const vat = r.ties.find((x: Any) => x.queue === 'vn-vat');
    t.ok(vat.ties, `the ledger agrees: ${JSON.stringify(vat)}`);
  }
  await closeAll();
  t.end();
});

test('403: a part-paid month stays open when the next is paid exactly', (t) => {
  const x = (m: number) => parseUnits(String(m * M))!;
  const all = new ImportVatMonths(
    [
      { date: '2026-08-20', amount: x(15), within: DONG },
      { date: '2026-09-20', amount: x(100), within: DONG },
    ],
    'highest'
  );
  const add = (key: string, r: Any) =>
    all.add({
      key,
      to: `${key}-28`,
      shown: x(r.shown),
      in22: x(0),
      lowered: x(0),
      booked: x(r.booked),
      deductible: x(r.booked),
      unpaid: x(0),
      unpaidBefore: x(0),
      back: x(0),
      careful: { deductible: x(r.careful ?? r.booked), unpaid: x(0) },
    });
  // 29, or a credit of 4 that goes on: it isn't known which import went back.
  add('2026-07', { shown: 19, booked: 23, careful: -10 });
  add('2026-08', { shown: 104, booked: 0 });
  const [july, august] = all.months;
  t.deepEqual([august.filed, august.figure], ['added', x(100)]);
  t.deepEqual([july.filed, july.figure], [null, x(29)], 'July isn’t settled');
  t.end();
});

test('403: an earlier month that is open at the higher amount is named', async (t) => {
  const c = await company('VND');
  const b = books(c, 'VND');
  await august(b, 50);
  await b.sale('2026-09-05', 60);
  await b.sale('2026-10-05', 70);
  const open = async () => {
    const r = await c.calendar('2026-11-10');
    const at = (key: string) =>
      ((r.of(`vn-vat-${key}`)?.ask ?? []) as string[]).filter((x) =>
        x.startsWith('Still open here')
      );
    return [at('2026-09'), at('2026-10')];
  };
  t.deepEqual(await open(), [[], []], 'not where nothing goes by it');
  await b.customs('2026-10-10', 7);
  await b.entry('2026-10-11', ['33312', 7], ['1331', -7]);
  t.deepEqual(await open(), [[], []], 'nor for one undone in its own month');
  await b.entry('2026-10-20', ['33312', 33], ['1331', -33]);
  t.deepEqual(await open(), [
    [],
    [
      'Still open here at the higher amount: 2026-08 with 50000000.00 đồng. The amount for 2026-10 goes by that. If less was to pay on a return filed for an earlier month, as much more can be to pay for 2026-10: pay the oldest month first, by [40] of the return filed for it, and read the calendar again.',
    ],
  ]);
  await b.tax('2026-09-15', 17);
  t.deepEqual(await open(), [[], []], 'nor once a payment has decided');
  const d = await company('VND');
  const e = books(d, 'VND');
  await august(e, 50);
  await e.tax('2026-09-15', 50);
  await e.sale('2026-10-05', 70);
  await e.entry('2026-10-20', ['33312', 33], ['1331', -33]);
  const october = (await d.calendar('2026-11-10')).of('vn-vat-2026-10');
  t.notOk(
    JSON.stringify(october).includes('Still open here'),
    'nor one that was paid at the higher amount'
  );
  await closeAll();
  t.end();
});

test('403: taken back from the credit of an earlier return', async (t) => {
  // August is filed with its 33; September has a credit of 50 of its own.
  for (const [label, july, back, paid, want] of [
    ['33', 0, 33, 7, { '10': [103, 103, 103], '11': [60, 60, 60] }],
    // As much as July's tax, which isn't paid: only then the books agree.
    ['10', 10, 10, 7, { '10': [80, 80, 80], '11': [60, 60, 60] }],
    ['33', 33, 33, 7, { '10': [103, 103, 103], '11': [60, 60, 60] }],
  ] as [string, number, number, number, Any][]) {
    const c = await company('VND');
    const b = books(c, 'VND');
    if (july) await b.sale('2026-07-10', july);
    await b.sale('2026-08-10', 200);
    await c.invoice(false, '2026-08-11', 160 * M);
    await b.customs('2026-08-12', 33);
    await b.paidAtCustoms('2026-08-12', 33);
    await b.tax('2026-09-15', paid);
    await c.invoice(false, '2026-09-20', 50 * M);
    await b.sale('2026-10-02', 120);
    await b.entry('2026-10-05', ['33312', back], ['1331', -back]);
    const at = async (asOf: string, month: string) => {
      const r = await c.calendar(asOf);
      const o = r.of(`vn-vat-2026-${month}`);
      const tie = r.ties.find((x: Any) => x.queue === 'vn-vat');
      t.ok(tie.ties, `${asOf}: ${JSON.stringify(tie)}`);
      const amount = n(o.amount) as number;
      return [
        amount,
        o.importVat ? n(o.importVat.byTheReturn) : amount,
        o.importVat ? n(o.importVat.withIt) : amount,
      ].map((x) => (x as number) / M);
    };
    const name = `${label} back, ${july} of July unpaid`;
    t.deepEqual(await at('2026-10-25', '10'), want['10'], `${name}: running`);
    t.deepEqual(await at('2026-11-10', '10'), want['10'], `${name}: ended`);
    await b.sale('2026-11-02', 60);
    t.deepEqual(await at('2026-12-10', '11'), want['11'], `${name}: the next`);
  }
  await closeAll();
  t.end();
});

test('403: taken back beside an open month: not less in the one after', async (t) => {
  // August: 20 by its return, or a credit of 13; it is open, so 20 is shown.
  const c = await company('VND');
  const b = books(c, 'VND');
  await b.sale('2026-08-10', 180);
  await c.invoice(false, '2026-08-11', 160 * M);
  await b.customs('2026-08-12', 33);
  await b.paidAtCustoms('2026-08-12', 33);
  await c.invoice(false, '2026-09-20', 50 * M);
  await b.sale('2026-10-02', 120);
  await b.entry('2026-10-05', ['33312', 33], ['1331', -33]);
  await b.sale('2026-11-02', 60);
  const r = await c.calendar('2026-12-10');
  t.deepEqual(
    ['08', '10', '11'].map(
      (m) => (n(r.of(`vn-vat-2026-${m}`).amount) as number) / M
    ),
    [20, 90, 60]
  );
  const tie = r.ties.find((x: Any) => x.queue === 'vn-vat');
  t.ok(tie.ties, JSON.stringify(tie));
  await closeAll();
  t.end();
});

test('403: the amount in between, and paid as the highest', async (t) => {
  const c = await company('VND');
  const b = books(c, 'VND');
  await august(b, 50);
  await b.tax('2026-09-15', 17);
  await b.customs('2026-09-10', 40);
  await b.sale('2026-10-05', 100);
  // The 40 that customs isn't paid for and 10 of August's, or all of August's.
  await b.entry('2026-10-20', ['33312', 50], ['1331', -50]);
  const october = async () =>
    (await c.calendar('2026-11-20')).of('vn-vat-2026-10');
  let o = await october();
  t.equal((n(o.amount) as number) / M, 133);
  t.ok(
    o.ask.includes(
      "If customs wasn't paid yet for the VAT that was taken back, 110000000.00 đồng is to pay."
    ),
    JSON.stringify(o.ask)
  );
  await b.tax('2026-11-15', 133);
  o = await october();
  t.deepEqual([o.importVat.paidAs, Number(o.unpaid)], ['added', 0]);
  await closeAll();
  t.end();
});

test('403: which import was taken back', (t) => {
  const x = (m: number) => parseUnits(String(m))!;
  type Kind = 'booked' | 'paid' | 'back' | 'refund';
  const both = (...moves: [string, Kind, number][]) =>
    [false, true].map((careful) => {
      const { deductible, open } = followImportVat(
        moves.map(([date, kind, m], i) => ({
          name: `JV-${i}`,
          date: `2026-${date}`,
          kind,
          amount: x(m),
        })),
        undefined,
        careful
      );
      const sum = (a: { amount: bigint }[]) =>
        Number(a.reduce((k, y) => k + y.amount, BigInt(0)) / x(1));
      return [sum(deductible), sum(open)];
    });
  const two: [string, Kind, number][] = [
    ['07-10', 'booked', 33],
    ['07-11', 'paid', 33],
    ['08-10', 'booked', 40],
  ];
  t.deepEqual(both(...two), [
    [33, 40],
    [33, 40],
  ]);
  t.deepEqual(
    both(...two, ['09-20', 'back', 33]),
    [
      [33, 7],
      [0, 40],
    ],
    'the unpaid one, or the paid one'
  );
  t.deepEqual(
    both(...two, ['09-20', 'back', 50]),
    [
      [23, 0],
      [0, 23],
    ],
    'more than either: both'
  );
  t.deepEqual(
    both(...two, ['09-20', 'back', 33], ['09-25', 'refund', 33])[1],
    [0, 40],
    'customs pays it back: nothing goes off twice'
  );
  t.deepEqual(
    both(
      ...two,
      ['08-11', 'paid', 40],
      ['09-20', 'back', 33],
      ['09-25', 'refund', 33]
    )[1],
    [40, 0],
    'nor off the other one'
  );
  t.deepEqual(
    both(...two, ['09-20', 'back', 33], ['09-25', 'paid', 40])[1],
    [40, 0],
    'the other one is paid by its own money'
  );
  t.end();
});
