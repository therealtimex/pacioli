/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 402: the deduction of a foreign contractor's VAT, booked by an entry of its own:
 * the VAT return counts it, so that nobody books it twice. finance-architect's
 * example: 20,000,000 with the taxes in it, VAT 1,000,000, corporate tax
 * 1,000,000. The same on books in đồng and in dollars, at 25,000.
 */
import test from 'tape';
import { maybeBooked, maybeTwice } from '../contractorVatOff1331';
import { parseUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { Any, closeAll, company, n, Row } from './taxCalendar393Kit';

const M = 1_000_000;
const CODE = 'FCT_VAT_NOT_ON_1331';
type Line = [code: string, dong: number, party?: string];

async function books(currency: string) {
  const c = await company(currency);
  const rate = currency === 'USD' ? 25_000 : 1;
  await c.add('Party', {
    name: 'Northwind',
    role: 'Supplier',
    currency: 'VND',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  const post = async (date: string, lines: Line[], about: string[] = []) => {
    const name = await c.entry(
      date,
      lines.map(
        ([code, dong, party]): Row =>
          party ? [code, dong / rate, undefined, party] : [code, dong / rate]
      ),
      {
        links: about.map((linkedName) => ({
          linkedType: linkedName.startsWith('PINV')
            ? 'PurchaseInvoice'
            : 'JournalEntry',
          linkedName,
        })),
      }
    );
    if (rate > 1) await c.rate(name, String(rate));
    return name;
  };
  /** Pays the contractor `times` 20,000,000, less 5% VAT and 5% tax. */
  const pay = (date: string, times = 1) =>
    post(date, [
      ['331', 20 * M * times, 'Northwind'],
      ['33311', -M * times],
      ['3334', -M * times],
      ['1121-01', -18 * M * times],
    ]);
  const cancel = async (name: string) => {
    await ((await c.fyo.doc.getDoc('JournalEntry', name)) as Any).cancel();
  };
  /** The deduction: off the cost, onto 1331. */
  const book = (
    date: string,
    about: string[],
    dong = M,
    [on, off] = ['1331', '6422']
  ) =>
    post(
      date,
      [
        [on, dong],
        [off, -dong],
      ],
      about
    );
  const notice = async (period: string) => {
    const r = (
      await invokeAgentTool(c.fyo, 'get_vat_return', {
        period,
        fctContractors: [{ party: 'Northwind' }],
      })
    ).result as Any;
    const i = r.issues.find((x: Any) => x.code === CODE);
    return (
      i && {
        inReturn: n(i.inReturn),
        on1331: n(i.on1331),
        ...(i.entries ? { entries: i.entries } : {}),
        ...(i.against33311 ? { against33311: i.against33311 } : {}),
        ...(i.notCounted ? { notCounted: i.notCounted } : {}),
        message: i.message as string,
      }
    );
  };
  /** What [22] of a later period adds for VAT that isn't on 1331. */
  const added = async (period: string) => {
    const { issues } = (
      await invokeAgentTool(c.fyo, 'get_vat_return', {
        period,
        fctContractors: [{ party: 'Northwind' }],
      })
    ).result as Any;
    return n(
      issues.find((x: Any) => x.code === 'CONTRACTOR_VAT_ADDED_TO_22')
        ?.amount ?? 0
    );
  };
  const short = async (period: string) => {
    const i = await notice(period);
    if (!i) return null;
    const { message, ...rest } = i;
    t0(message);
    return rest;
  };
  return { ...c, post, cancel, pay, book, notice, short, added };
}
/** Every notice is a sentence. */
const t0 = (message: string) => {
  if (!/^\[24\] holds .*\.$/.test(message)) throw new Error(message);
};

for (const currency of ['VND', 'USD']) {
  test(`${currency}: booked by an entry linked to the withholding`, async (t) => {
    const c = await books(currency);
    const paid = await c.pay('2026-09-25');
    t.deepEqual(
      await c.short('2026-09'),
      { inReturn: M, on1331: 0 },
      'not booked: said'
    );
    const first = await c.book('2026-09-30', [paid]);
    t.equal(await c.short('2026-09'), null, 'booked: nothing is said');
    if (currency === 'VND')
      t.equal(await c.added('2026-10'), 0, 'nor does October’s [22] add it');
    const second = await c.book('2026-10-05', [paid]);
    t.deepEqual(
      await c.short('2026-09'),
      { inReturn: M, on1331: 2 * M, entries: [first, second] },
      'booked twice: said, with both'
    );
    t.ok(
      /booked twice, and don't book another/.test(
        (await c.notice('2026-09')).message
      )
    );
    await c.book('2026-10-06', [second], -M);
    t.equal(await c.short('2026-09'), null, 'the second one taken back');
  });

  test(`${currency}: what doesn’t book it`, async (t) => {
    const c = await books(currency);
    const paid = await c.pay('2026-09-25');
    const wrong = await c.book('2026-09-28', [paid], M, ['1331', '33311']);
    t.deepEqual(
      await c.short('2026-09'),
      { inReturn: M, on1331: 0, against33311: [wrong] },
      'against 33311: named, and not counted'
    );
    // A bank fee with VAT of its own, on an entry that names the withholding.
    const fee = await c.post(
      '2026-09-29',
      [
        ['6422', 100_000],
        ['1331', 10_000],
        ['1121-01', -110_000],
      ],
      [paid]
    );
    await c.book('2026-09-30', []);
    t.deepEqual(
      await c.short('2026-09'),
      { inReturn: M, on1331: 0, against33311: [wrong], notCounted: [fee] },
      'a fee, or no link'
    );
    const part = await c.book('2026-09-30', [paid], 400_000);
    t.equal((await c.short('2026-09'))?.on1331, 400_000, 'a part');
    const rest = await c.book('2026-11-02', [paid], 600_000);
    t.deepEqual(
      await c.short('2026-09'),
      {
        inReturn: M,
        on1331: M,
        entries: [part, rest],
        against33311: [wrong],
        notCounted: [fee],
      },
      'the rest, a month later: only the wrong entry is left to correct'
    );
  });

  test(`${currency}: two months, and accounts besides 1331 and 6422`, async (t) => {
    const c = await books(currency);
    const sep = await c.pay('2026-09-25');
    const oct = await c.pay('2026-10-25', 2);
    await c.book('2026-10-31', [sep, oct], M);
    t.deepEqual(
      [await c.short('2026-09'), (await c.short('2026-10'))?.on1331],
      [null, 0],
      'the oldest that it names first'
    );
    await c.book('2026-10-31', [oct], 2 * M, ['1332', '2412']);
    t.equal(await c.short('2026-10'), null, 'an asset’s VAT, on 1332');
    const nov = await c.pay('2026-11-10');
    await c.book('2026-11-30', [nov], M, ['1331', '154']);
    t.equal(await c.short('2026-11'), null, 'out of 154');
  });
}

test('booked by an entry linked to the bill', async (t) => {
  const c = await books('VND');
  await c.fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const bill = await c.add(
    'PurchaseInvoice',
    {
      party: 'Northwind',
      account: c.acc('331'),
      date: new Date(2026, 8, 10),
      items: [
        {
          item: 'Tư vấn',
          quantity: 1,
          rate: c.fyo.pesa(40 * M),
          account: c.acc('6422'),
        },
      ],
    },
    true
  );
  const pay = (month: number) =>
    c.add(
      'JournalEntry',
      {
        entryType: 'Journal Entry',
        date: new Date(2026, month - 1, 25),
        accounts: [
          {
            account: c.acc('331'),
            party: 'Northwind',
            debit: c.fyo.pesa(20 * M),
            referenceType: 'PurchaseInvoice',
            referenceName: bill,
          },
          { account: c.acc('33311'), credit: c.fyo.pesa(M) },
          { account: c.acc('3334'), credit: c.fyo.pesa(M) },
          { account: c.acc('1121-01'), credit: c.fyo.pesa(18 * M) },
        ],
      },
      true
    );
  await pay(9);
  const october = await pay(10);
  await c.book('2026-09-30', [bill]);
  t.deepEqual(
    [await c.short('2026-09'), (await c.short('2026-10'))?.on1331],
    [null, 0],
    'the bill was paid in two months: the first one’s'
  );
  t.equal(await c.added('2026-11'), M, 'November’s [22] adds October’s');
  const part = await c.book('2026-10-30', [october], 100_000);
  await c.book('2026-10-30', [part], -100_000);
  await c.post(
    '2026-09-30',
    [
      ['1331', -M],
      ['6422', M],
    ],
    [bill]
  );
  t.deepEqual(
    (await c.notice('2026-09'))?.entries?.includes(part),
    false,
    'September doesn’t name what October’s payment is named by'
  );
  await c.book('2026-09-30', [bill]);
  await c.book('2026-10-31', [bill]);
  t.deepEqual(
    [await c.short('2026-09'), await c.short('2026-10')],
    [null, null],
    'and then the second one’s'
  );
  t.equal(await c.added('2026-11'), 0, 'and [22] adds nothing more');
});

test('core-dev’s chains: an unrelated entry never counts', async (t) => {
  // An own sale by journal, named beside the withholding.
  const a = await books('VND');
  const sale = await a.post('2026-09-05', [
    ['131', 2_200_000, 'Khách'],
    ['5111', -2 * M],
    ['33311', -200_000],
  ]);
  const withheld = await a.pay('2026-09-25');
  await a.book('2026-09-30', [withheld, sale]);
  t.equal(await a.short('2026-09'), null, 'a sale is no withholding');

  // A local agent's VAT bill by journal, linked to the withholding.
  const b = await books('VND');
  const paid = await b.pay('2026-09-25');
  const agent = await b.post(
    '2026-09-28',
    [
      ['6422', 10 * M],
      ['1331', M],
      ['331', -11 * M, 'Nhà cung cấp'],
    ],
    [paid]
  );
  t.deepEqual(
    await b.short('2026-09'),
    { inReturn: M, on1331: 0, notCounted: [agent] },
    'another’s bill isn’t the deduction'
  );
  await b.book('2026-09-30', [paid]);
  t.equal(await b.short('2026-09'), null, 'nor is it booked twice with it');

  // Reclassified on an entry that names the payment of the VAT withheld.
  const c = await books('VND');
  const held = await c.pay('2026-09-25');
  const tax = await c.post(
    '2026-10-10',
    [
      ['33311', M],
      ['1121-01', -M],
    ],
    [held]
  );
  await c.book('2026-10-12', [tax], 5_000);
  t.deepEqual(
    await c.short('2026-09'),
    { inReturn: M, on1331: 0 },
    'nothing is followed through a payment'
  );
});

test('finance-architect’s cases: what else is on the linked entry', async (t) => {
  const named: Line[] = [
    ['1331', M],
    ['331', -M, 'Northwind'],
    ['331', M, 'Northwind'],
    ['6422', -M],
  ];
  for (const currency of ['VND', 'USD']) {
    const a = await books(currency);
    const paid = await a.pay('2026-09-25');
    await a.post('2026-09-30', named, [paid]);
    t.equal(await a.short('2026-09'), null, 'named and linked: counted once');
    const again = await a.post('2026-09-30', named);
    t.equal(
      (await a.short('2026-09'))?.on1331,
      2 * M,
      'and once more without a link: booked twice'
    );
    await a.cancel(again);
    t.equal(await a.short('2026-09'), null, 'until that one is cancelled');

    // The payment names the one of the month before: each has its own.
    const chain = await books(currency);
    const before = await chain.pay('2026-09-25');
    const after = await chain.post(
      '2026-10-25',
      [
        ['331', 20 * M, 'Northwind'],
        ['33311', -M],
        ['3334', -M],
        ['1121-01', -18 * M],
      ],
      [before]
    );
    const its = await chain.book('2026-10-31', [after]);
    t.deepEqual(
      [await chain.short('2026-09'), await chain.short('2026-10')],
      [{ inReturn: M, on1331: 0 }, null],
      `${its} is October’s alone`
    );

    // By the contractor's name alone, in books without any link.
    const plain = await books(currency);
    await plain.pay('2026-09-25');
    await plain.post(
      '2026-09-30',
      named.map(([code, dong, party]): Line => [code, dong * 0.4, party])
    );
    t.deepEqual(
      await plain.short('2026-09'),
      { inReturn: M, on1331: 400_000 },
      'a part, in the currency of the return'
    );
    await plain.post(
      '2026-09-30',
      named.map(([code, dong, party]): Line => [code, dong * 0.6, party])
    );
    t.equal(await plain.short('2026-09'), null, 'and the rest');

    // The same in a later month, which has its own withholding.
    const b = await books(currency);
    const sept = await b.pay('2026-09-25');
    const oct = await b.pay('2026-10-25');
    await b.post('2026-10-05', named, [sept]);
    t.equal(await b.short('2026-09'), null, 'September has it');
    t.deepEqual(
      await b.short('2026-10'),
      { inReturn: M, on1331: 0 },
      'October doesn’t'
    );
    await b.book('2026-10-31', [oct]);
    t.equal(await b.short('2026-10'), null, 'until its own is booked');
  }

  // VAT on imports, linked: it isn't the deduction.
  const c = await books('VND');
  const held = await c.pay('2026-09-25');
  const customs = await c.post(
    '2026-09-26',
    [
      ['1331', M],
      ['33312', -M],
    ],
    [held]
  );
  t.deepEqual(
    await c.short('2026-09'),
    { inReturn: M, on1331: 0, notCounted: [customs] },
    'as large as it, and still not it'
  );
  // Nor does an entry that names only such a one count.
  const loose = await c.book('2026-09-29', [customs]);
  t.deepEqual(
    await c.short('2026-09'),
    { inReturn: M, on1331: 0, notCounted: [customs] },
    `${loose} says nothing of the withholding`
  );
  await c.book('2026-09-30', [held]);
  t.equal(await c.short('2026-09'), null, 'nor twice with it');

  // The tax paid and the deduction in one entry: named, to look at.
  const d = await books('VND');
  const withheld = await d.pay('2026-09-25');
  const both = await d.post(
    '2026-10-10',
    [
      ['33311', M],
      ['1121-01', -M],
      ['1331', M],
      ['6422', -M],
    ],
    [withheld]
  );
  t.deepEqual(await d.short('2026-09'), {
    inReturn: M,
    on1331: 0,
    notCounted: [both],
  });
  t.match(
    (await d.notice('2026-09'))!.message,
    new RegExp(`${both} is linked .* check it before you book another`)
  );

  // Against a payable that names nobody: a bill whose party was left out.
  const f = await books('VND');
  const its = await f.pay('2026-09-25');
  const nobody = await f.post(
    '2026-09-28',
    [
      ['1331', M],
      ['331', -M],
    ],
    [its]
  );
  t.deepEqual(await f.short('2026-09'), {
    inReturn: M,
    on1331: 0,
    notCounted: [nobody],
  });

  // Against 33311, and then right: the wrong one is still named.
  const e = await books('VND');
  const tax = await e.pay('2026-09-25');
  const wrong = await e.post(
    '2026-09-28',
    [
      ['1331', M],
      ['33311', -M],
    ],
    [tax]
  );
  const right = await e.book('2026-09-30', [tax]);
  t.deepEqual(await e.short('2026-09'), {
    inReturn: M,
    on1331: M,
    entries: [right],
    against33311: [wrong],
  });
});

test('one entry for two bills, paid in two months', async (t) => {
  const c = await books('VND');
  const bills: string[] = [];
  for (const month of [9, 10]) {
    const bill = await c.add(
      'PurchaseInvoice',
      {
        party: 'Northwind',
        account: c.acc('331'),
        date: new Date(2026, month - 1, 10),
        items: [
          {
            item: 'Tư vấn',
            quantity: 1,
            rate: c.fyo.pesa(20 * M),
            account: c.acc('6422'),
          },
        ],
      },
      true
    );
    bills.push(bill);
    await c.add(
      'JournalEntry',
      {
        entryType: 'Journal Entry',
        date: new Date(2026, month - 1, 25),
        accounts: [
          {
            account: c.acc('331'),
            party: 'Northwind',
            debit: c.fyo.pesa(20 * M),
            referenceType: 'PurchaseInvoice',
            referenceName: bill,
          },
          { account: c.acc('33311'), credit: c.fyo.pesa(M) },
          { account: c.acc('3334'), credit: c.fyo.pesa(M) },
          { account: c.acc('1121-01'), credit: c.fyo.pesa(18 * M) },
        ],
      },
      true
    );
  }
  await c.book('2026-10-31', bills, 2 * M);
  t.deepEqual(
    [await c.short('2026-09'), await c.short('2026-10')],
    [null, null],
    'each month has its own part'
  );
  const wrong = await c.post(
    '2026-10-31',
    [
      ['1331', M],
      ['33311', -M],
    ],
    [bills[0]]
  );
  t.deepEqual(
    [(await c.short('2026-09'))?.against33311, await c.short('2026-10')],
    [[wrong], null],
    'a wrong entry is named in its month'
  );
  // The company's own sale, set off with the contractor and named as well.
  const sale = await c.post('2026-10-08', [
    ['331', 2_200_000, 'Northwind'],
    ['5111', -2 * M],
    ['33311', -200_000],
  ]);
  await c.book('2026-10-31', [sale, bills[1]], 100_000);
  t.equal(
    (await c.short('2026-10'))?.on1331,
    1_100_000,
    'all of it on what was withheld'
  );
});

test('entries that don’t belong to the month, or are cancelled', async (t) => {
  const c = await books('VND');
  await c.fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const sep = await c.pay('2026-09-25');
  const booked = await c.book('2026-09-30', [sep]);
  const oct = await c.pay('2026-10-25');
  await c.book('2026-10-31', [oct], 300_000);
  t.equal(await c.short('2026-09'), null, 'September is booked');
  const doc = (await c.fyo.doc.getDoc('JournalEntry', booked)) as Any;
  await doc.cancel();
  t.deepEqual(
    await c.short('2026-09'),
    { inReturn: M, on1331: 0 },
    'cancelled: not booked, and October’s entry isn’t named'
  );
  // VAT withheld taken off 33311 again: no deduction booked wrongly.
  await c.post(
    '2026-09-30',
    [
      ['33311', 1_000],
      ['1331', -1_000],
    ],
    [sep]
  );
  t.deepEqual(
    await c.short('2026-09'),
    { inReturn: M, on1331: 0 },
    'a set-off'
  );
});

for (const currency of ['VND', 'USD'])
  test(`${currency}: the withholding books a part itself`, async (t) => {
    const c = await books(currency);
    const paid = await c.post('2026-09-25', [
      ['331', 20 * M, 'Northwind'],
      ['1331', 400_000],
      ['6422', -400_000],
      ['33311', -M],
      ['3334', -M],
      ['1121-01', -18 * M],
    ]);
    t.equal((await c.short('2026-09'))?.on1331, 400_000, 'its own line');
    const next = await c.pay('2026-10-25');
    const rest = await c.book('2026-10-31', [paid, next], 1_600_000);
    t.deepEqual(
      [await c.short('2026-09'), await c.short('2026-10')],
      [null, null],
      'the rest of both months by one entry'
    );
    await c.book('2026-11-02', [paid], 200_000);
    t.deepEqual(
      [(await c.short('2026-09'))?.on1331, typeof rest],
      [1_200_000, 'string'],
      'and more than was withheld'
    );
  });

test('BU: an entry without a link that may be it, or the same VAT again', async (t) => {
  const c = await books('VND');
  const maybe = async (period: string) => {
    const i = (
      (
        await invokeAgentTool(c.fyo, 'get_vat_return', {
          period,
          fctContractors: [{ party: 'Northwind' }],
        })
      ).result as Any
    ).issues.find((x: Any) => x.code === CODE);
    return i
      ? [
          n(i.on1331),
          (i.maybe ?? []).map((x: Any) => [x.entry, n(x.amount), !!x.twice]),
        ]
      : null;
  };
  const paid = await c.pay('2026-09-25');
  t.deepEqual(await maybe('2026-09'), [0, []], 'none yet');
  t.ok(/look first for an entry/.test((await c.notice('2026-09')).message));
  const other = await c.book('2026-09-29', [], 300_000);
  t.deepEqual(await maybe('2026-09'), [0, []], 'another amount isn’t named');
  await c.cancel(other);

  // The company's own purchase, with the same VAT.
  for (const against of ['1121-01', '3388']) {
    const own = await c.post('2026-09-29', [
      ['6422', 10 * M],
      ['1331', M],
      [against, -11 * M],
    ]);
    t.deepEqual(await maybe('2026-09'), [0, []], `not one against ${against}`);
    await c.cancel(own);
  }
  const vatOnly = await c.post('2026-09-29', [
    ['1331', M],
    ['1121-01', -M],
  ]);
  t.deepEqual(await maybe('2026-09'), [0, []], 'nor VAT paid by bank');
  await c.cancel(vatOnly);

  const loose = await c.book('2026-09-30', []);
  t.deepEqual(await maybe('2026-09'), [0, [[loose, M, false]]], 'named');
  let { message } = await c.notice('2026-09');
  t.ok(message.includes(`${loose} put 1000000.00 on 1331`), message);
  t.ok(/may be that deduction.*don't book another/.test(message), message);
  t.notOk(/look first/.test(message), 'nothing left to look for');

  t.notOk(/Not all of these/.test(message), 'one can be it');
  // Two of them, one with a link to something else.
  const rent = await c.post('2026-09-28', [
    ['6422', 3 * M],
    ['1121-01', -3 * M],
  ]);
  const wrong = await c.book('2026-09-30', [rent]);
  t.deepEqual(
    (await maybe('2026-09'))?.[1].map((x: Any) => x[0]).sort(),
    [loose, wrong].sort(),
    'both are named'
  );
  ({ message } = await c.notice('2026-09'));
  t.ok(/Not all of these can be it/.test(message), message);
  t.ok(
    message.includes(
      `${wrong} put 1000000.00 on 1331, but its link names another document: it may be`
    ),
    message
  );
  await c.cancel(wrong);

  const linked = await c.book('2026-09-30', [paid]);
  t.deepEqual(await maybe('2026-09'), [M, [[loose, M, true]]], 'both booked');
  ({ message } = await c.notice('2026-09'));
  t.ok(/may be the same VAT booked twice/.test(message), message);
  await c.cancel(loose);
  t.equal(await maybe('2026-09'), null, 'one cancelled: nothing is said');

  // Dated in the next month, and that month's own.
  const later = await c.book('2026-10-05', []);
  t.deepEqual(await maybe('2026-09'), [M, [[later, M, true]]], 'in October');
  await c.pay('2026-10-25');
  t.equal(await maybe('2026-09'), null, 'it is for October’s payment');
  t.deepEqual(await maybe('2026-10'), [0, [[later, M, false]]], 'said there');
  await c.cancel(linked);
  t.deepEqual(await maybe('2026-09'), [0, [[later, M, false]]], 'or this one');
});

test('CB: twice on 1331, whatever else isn’t booked yet', async (t) => {
  // Both for October's withholding; `other` is another one, never booked.
  const read = async (other: string | null, linkedOn = '2026-10-27') => {
    const c = await books('VND');
    if (other) await c.pay(other);
    const paid = await c.pay('2026-10-25');
    const loose = await c.book('2026-10-26', []);
    const linked = await c.book(linkedOn, [paid]);
    const month = async (period: string) =>
      (
        (
          await invokeAgentTool(c.fyo, 'get_vat_return', {
            period,
            fctContractors: [{ party: 'Northwind' }],
          })
        ).result as Any
      ).issues as Any[];
    const [sep, oct, nov] = await Promise.all(
      ['2026-09', '2026-10', '2026-11'].map(month)
    );
    const named = (issues: Any[]) =>
      (issues.find((x) => x.code === CODE)?.maybe ?? []).map((x: Any) => [
        x.entry === loose ? 'loose' : x.entry === linked ? 'linked' : x.entry,
        !!x.twice,
      ]);
    const unnamed = nov.filter(
      (x) => x.code === 'CONTRACTOR_VAT_ENTRY_UNNAMED'
    );
    return {
      sep: named(sep),
      oct: named(oct),
      nov: unnamed.map((x) => [x.countedAs, !!x.twice]),
      message: unnamed.map((x) => x.message).join(' '),
    };
  };
  const both = [['loose', true]];
  const alone = await read(null);
  t.deepEqual([alone.oct, alone.nov], [both, [['contractors', true]]]);
  t.ok(/may be the same VAT booked twice/.test(alone.message), alone.message);
  t.ok(/don’t draft this one again/.test(alone.message));
  t.ok(
    /withheld later, it isn’t there twice: don’t book another/.test(
      alone.message
    ),
    'nor cancel one that was booked in advance'
  );

  const later = await read('2026-11-20');
  t.deepEqual(
    [later.oct, later.nov],
    [both, [['contractors', true]]],
    'the customer check: a later one isn’t booked, or was in advance'
  );
  const linkedLate = await read(null, '2026-11-05');
  t.deepEqual(
    [linkedLate.oct, linkedLate.nov],
    [both, [['contractors', true]]],
    'the one with the link a month later'
  );
  const before = await read('2026-09-25');
  t.deepEqual(
    [before.sep, before.oct, before.nov],
    [[['loose', false]], [], [['contractors', false]]],
    'an earlier one isn’t: it can be that one, and is asked there'
  );
  t.notOk(/twice/.test(before.message), before.message);
  t.end();
});

test('BU: which entry may be it', (t) => {
  const x = (m: number) => parseUnits(String(m))!;
  const names = (
    missing: number,
    ahead: [party: string, amount: number, date?: string][] = [],
    ask: { date?: string; about?: string[]; amount?: number } = {},
    notOnlyVat: string[] = []
  ) =>
    maybeBooked(
      {
        asks: [
          {
            name: 'JV-1',
            date: '2026-09-30',
            about: ['A'],
            countedAs: 'contractors',
            on: true,
            ...ask,
            amount: x(ask.amount ?? 5),
          },
        ],
        ahead: ahead.map(([party, amount, date]) => ({
          date: date ?? '2026-09-30',
          party,
          amount: x(amount),
        })),
        notOnlyVat: new Set(notOnlyVat),
        withLink: new Set(),
      },
      new Set(['A']),
      '2026-09-01',
      x(missing)
    ).map((m) => [m.entry, !!m.twice]);
  t.deepEqual(names(5), [['JV-1', false]], 'all of what isn’t booked');
  t.deepEqual(names(8), [['JV-1', false]], 'or a part of it');
  t.deepEqual(names(5, [], {}, ['JV-1']), [], 'not a purchase');
  t.deepEqual(names(4), [], 'not when it is more');
  t.deepEqual(names(5, [], { date: '2026-08-31' }), [], 'not an earlier one');
  t.deepEqual(names(5, [], { about: ['B'] }), [], 'not for somebody else');
  t.deepEqual(names(0, [['A', 5]]), [['JV-1', true]], 'more than was withheld');
  t.deepEqual(names(0, [['A', 4]]), [], 'less than the entry');
  t.deepEqual(names(0, [['B', 5]]), [], 'or for somebody else');
  t.deepEqual(
    names(0, [['A', 5]], { date: '2026-10-02' }),
    [['JV-1', true]],
    'a month later, and nothing since'
  );
  t.deepEqual(
    names(
      0,
      [
        ['A', 5],
        ['A', -5, '2026-10-01'],
      ],
      { date: '2026-10-02' }
    ),
    [],
    'but not what was withheld before the entry’s own month ended'
  );
  const twice = (countedAs: 'own' | 'contractors') =>
    maybeTwice(
      {
        name: 'JV-1',
        date: '2026-09-30',
        amount: x(5),
        about: ['A'],
        countedAs,
        on: true,
      },
      [{ date: '2026-09-30', party: 'A', amount: x(6) }]
    );
  t.deepEqual(
    [twice('contractors'), twice('own')],
    [true, false],
    'nor what counts as the company’s own'
  );
  t.end();
});

test('close', closeAll);
