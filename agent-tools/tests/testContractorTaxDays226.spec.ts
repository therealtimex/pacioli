/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 226: the VAT return names when a foreign contractor's VAT was paid to
 * the State. finance-architect's cases. No figure of the return changes.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { Any, closeAll, company, n, Row } from './taxCalendar393Kit';

const M = 1_000_000;
type Line = [code: string, dong: number, party?: string];

async function books() {
  const c = await company('VND');
  for (const name of ['Northwind', 'Southsea'])
    await c.add('Party', {
      name,
      role: 'Supplier',
      currency: 'VND',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    });
  const post = (date: string, lines: Line[], about: string[] = []) =>
    c.entry(
      date,
      lines.map(
        ([code, dong, party]): Row =>
          party ? [code, dong, undefined, party] : [code, dong]
      ),
      {
        links: about.map((linkedName) => ({
          linkedType: 'JournalEntry',
          linkedName,
        })),
      }
    );
  /** Pays the contractor 20,000,000, less 5% VAT and 5% tax. */
  const pay = (date: string, party = 'Northwind') =>
    post(date, [
      ['331', 20 * M, party],
      ['33311', -M],
      ['3334', -M],
      ['1121-01', -18 * M],
    ]);
  /** The tax payment to the State. */
  const tax = (date: string, about: string[], dong = M) =>
    post(
      date,
      [
        ['33311', dong],
        ['1121-01', -dong],
      ],
      about
    );
  const read = async (period: string, parties = ['Northwind']) =>
    (
      await invokeAgentTool(c.fyo, 'get_vat_return', {
        period,
        fctContractors: parties.map((party) => ({ party })),
      })
    ).result as Any;
  const said = async (period: string, parties?: string[]) => {
    const d = (await read(period, parties)).fctInput?.taxDays;
    if (!d) return null;
    const rows = (x?: Any[]) =>
      x?.map((r) => [r.parties.join(), n(r.amount), r.day, r.isRead]);
    return {
      ...(d.unpaid
        ? { unpaid: [d.unpaid.parties.join(), n(d.unpaid.amount)] }
        : {}),
      ...(d.later ? { later: rows(d.later) } : {}),
      ...(d.earlier ? { earlier: rows(d.earlier) } : {}),
    };
  };
  const lines = async (period: string) =>
    Object.fromEntries(
      (await read(period)).indicators.map((i: Any) => [i.id, i.value])
    );
  return { ...c, post, pay, tax, read, said, lines };
}

test('226: withheld in October, paid on 12 November', async (t) => {
  const c = await books();
  const paid = await c.pay('2026-10-20');
  t.deepEqual(
    await c.said('2026-10'),
    { unpaid: ['Northwind', M] },
    'not paid by the books: said on October’s return'
  );
  t.match(
    (await c.read('2026-10')).fctInput.taxDays.message,
    /files without it and deducts it on the return for the period in which it is paid/,
    'the way out, to its end'
  );
  const before = await c.lines('2026-10');
  await c.tax('2026-11-12', [paid]);
  const row = [['Northwind', M, '2026-11-12', false]];
  t.deepEqual(await c.said('2026-10'), { later: row }, 'the day of payment');
  t.deepEqual(await c.said('2026-11'), { earlier: row }, 'and in November');
  t.equal(await c.said('2026-12'), null, 'December: nothing');
  t.equal(await c.said('2026-Q4'), null, 'the same quarter: nothing');
  t.deepEqual(await c.lines('2026-10'), before, 'October’s figures stay');
  t.equal(n(before['24']), M, 'and have the VAT');
  const { message } = (await c.read('2026-11')).fctInput.taxDays;
  t.match(message, /filed with it.*don't add it here, or it is deducted twice/);
  t.match(message, /filed without it, it isn't deducted yet/, 'the other half');
  t.match(message, /No figure is changed\.$/);
  await closeAll();
  t.end();
});

test('226: the figures without VAT that isn’t paid', async (t) => {
  for (const [sales, v40, v43] of [
    [0, 0, 0],
    [30, 3 * M, 0],
    [5, 0.5 * M, 0],
  ]) {
    const c = await books();
    if (sales) await c.invoice(true, '2026-10-05', sales * M * 0.1);
    await c.pay('2026-10-20');
    const { fctInput, indicators } = await c.read('2026-10');
    const { without } = fctInput.taxDays.unpaid;
    t.deepEqual(
      [without['24'], without['25'], without['40'], without['43']].map(n),
      [0, 0, v40, v43],
      `sales of ${sales} million`
    );
    const now = (id: string): number =>
      Number(n(indicators.find((i: Any) => i.id === id).value ?? 0));
    t.equal(
      Number(v40) - Number(v43) - (now('40') - now('43')),
      M,
      'more to pay, or less credit, by the VAT'
    );
    await closeAll();
  }
  t.end();
});

test('226: in two parts, before it was recorded, and in one month', async (t) => {
  const c = await books();
  const paid = await c.pay('2026-10-20');
  await c.tax('2026-11-12', [paid], 400_000);
  t.deepEqual(await c.said('2026-10'), {
    unpaid: ['Northwind', 600_000],
    later: [['Northwind', 400_000, '2026-11-12', false]],
  });
  await c.tax('2026-12-15', [paid], 600_000);
  t.deepEqual(await c.said('2026-10'), {
    later: [
      ['Northwind', 400_000, '2026-11-12', false],
      ['Northwind', 600_000, '2026-12-15', false],
    ],
  });
  t.deepEqual(await c.said('2026-12'), {
    earlier: [['Northwind', 600_000, '2026-12-15', false]],
  });
  await closeAll();
  const d = await books();
  const same = await d.pay('2026-10-05');
  await d.tax('2026-10-15', [same]);
  t.equal(await d.said('2026-10'), null, 'paid in the month: nothing');
  await closeAll();
  t.end();
});

test('226: a payment goes to the contractor that it names', async (t) => {
  const c = await books();
  const both = ['Northwind', 'Southsea'];
  await c.pay('2026-10-10');
  const second = await c.pay('2026-10-20', 'Southsea');
  await c.tax('2026-11-12', [second]);
  t.deepEqual(await c.said('2026-10', both), {
    unpaid: ['Northwind', M],
    later: [['Southsea', M, '2026-11-12', false]],
  });
  await closeAll();
  t.end();
});

test('226: a payment that names nobody', async (t) => {
  const c = await books();
  await c.pay('2026-10-20');
  await c.tax('2026-11-12', []);
  t.deepEqual(
    await c.said('2026-10'),
    { later: [['Northwind', M, '2026-11-12', true]] },
    'theirs as Pacioli reads the books'
  );
  t.match(
    (await c.read('2026-10')).fctInput.taxDays.message,
    /names no contractor.*link the contractor/
  );
  await closeAll();
  t.end();
});

/** The contractor is paid in full; the tax is withheld by an entry later. */
const paidFirst = async (c: Awaited<ReturnType<typeof books>>) => {
  const paid = await c.post('2026-10-20', [
    ['331', 18 * M, 'Northwind'],
    ['1121-01', -18 * M],
  ]);
  const withhold = (date: string) =>
    c.post(
      date,
      [
        ['331', 2 * M, 'Northwind'],
        ['33311', -M],
        ['3334', -M],
      ],
      [paid]
    );
  return withhold;
};

test('226: withheld in the books only later', async (t) => {
  // The return shares the VAT by what was settled in each month: 900,000 and
  // 100,000. Which part was paid when can't be told.
  const c = await books();
  const withhold = await paidFirst(c);
  t.deepEqual(
    await c.said('2026-10'),
    { unpaid: ['Northwind', 900_000] },
    'no entry yet: not paid'
  );
  const entry = await withhold('2026-11-05');
  t.equal(await c.said('2026-10'), null, 'withheld in November: not told');
  t.equal(await c.said('2026-11'), null, 'nor on November’s');
  await c.tax('2026-11-12', [entry]);
  t.equal(await c.said('2026-10'), null, 'paid: never “not paid”');
  t.equal(await c.said('2026-11'), null);
  await closeAll();
  t.end();
});

test('226: paid ahead, taken back, and with the company’s own VAT', async (t) => {
  let c = await books();
  await c.tax('2026-10-15', []);
  await c.pay('2026-11-20');
  t.equal(await c.said('2026-10'), null, 'ahead: nothing on October’s');
  t.equal(await c.said('2026-11'), null, 'nor on November’s');
  await closeAll();

  c = await books();
  const wrong = await c.pay('2026-10-20');
  await c.post(
    '2026-10-22',
    [
      ['331', -20 * M, 'Northwind'],
      ['33311', M],
      ['3334', M],
      ['1121-01', 18 * M],
    ],
    [wrong]
  );
  t.deepEqual(
    await c.said('2026-10'),
    { unpaid: ['Northwind', M] },
    'taken back by an entry: the return still has it, and nobody paid it'
  );
  await c.pay('2026-12-10');
  await c.tax('2026-12-20', []);
  t.equal(
    await c.said('2026-12'),
    null,
    'and December’s payment isn’t taken for it'
  );
  await closeAll();

  // 1,500,000 in one entry that names the contractor: 500,000 of it is the
  // company's own, so it doesn't pay December's.
  c = await books();
  await c.invoice(true, '2026-10-05', 1.5 * M);
  const first = await c.pay('2026-10-20');
  await c.tax('2026-11-19', [first], 1.5 * M);
  await c.pay('2026-12-10');
  t.deepEqual(await c.said('2026-10'), {
    later: [['Northwind', M, '2026-11-19', false]],
  });
  t.deepEqual(await c.said('2026-12'), { unpaid: ['Northwind', M] });
  await closeAll();
  t.end();
});

test('226: a contractor paid, and no entry withholds the tax', async (t) => {
  const c = await books();
  await c.post('2026-10-20', [
    ['331', 20 * M, 'Northwind'],
    ['1121-01', -20 * M],
  ]);
  const vat = n((await c.read('2026-10')).fctInput?.vat24 ?? 0);
  t.deepEqual(
    await c.said('2026-10'),
    vat ? { unpaid: ['Northwind', vat] } : null,
    `${vat} on the return`
  );
  await closeAll();
  t.end();
});

test('226: a payment goes to the entry that it is linked to', async (t) => {
  let c = await books();
  await c.pay('2026-10-20');
  const november = await c.pay('2026-11-20');
  await c.tax('2026-12-12', [november]);
  const row = [['Northwind', M, '2026-12-12', false]];
  t.deepEqual(await c.said('2026-10'), { unpaid: ['Northwind', M] });
  t.deepEqual(await c.said('2026-11'), { later: row });
  t.deepEqual(await c.said('2026-12'), { earlier: row });
  await closeAll();

  // One that names nobody, before it, pays the other one.
  c = await books();
  const first = await c.pay('2026-10-20');
  await c.pay('2026-11-20');
  await c.tax('2026-12-05', []);
  await c.tax('2026-12-12', [first]);
  t.deepEqual(await c.said('2026-10'), {
    later: [['Northwind', M, '2026-12-12', false]],
  });
  t.deepEqual(await c.said('2026-11'), {
    later: [['Northwind', M, '2026-12-05', true]],
  });
  await closeAll();
  t.end();
});

test('226: named by a line of theirs, without a link', async (t) => {
  const c = await books();
  const both = ['Northwind', 'Southsea'];
  await c.pay('2026-10-10');
  await c.pay('2026-10-20', 'Southsea');
  await c.post('2026-11-12', [
    ['33311', M],
    ['331', 5 * M, 'Southsea'],
    ['1121-01', -6 * M],
  ]);
  t.deepEqual(await c.said('2026-10', both), {
    unpaid: ['Northwind', M],
    later: [['Southsea', M, '2026-11-12', false]],
  });
  await closeAll();
  t.end();
});
