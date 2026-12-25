/**
 * Issue 391: the VAT of a contractor's bill that no return deducts is taken
 * off the tax calendar's credit, but no longer once an entry has taken it off
 * 1331. An entry about the company's own VAT is never taken for that. Made-up
 * companies, amounts in thousands of đồng.
 */
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { taxCalendar } from '../finance/taxCalendar';
import { dateFromISO } from '../money';
import { Any, closeAll, make } from './vatCompany287';

const T = 1000;
type Row = [code: string, amount: number, party?: string];
type Book = Awaited<ReturnType<typeof company>>;

/** By month from `from`; August: sold 300, bought `own`. */
const company = async (own = 400, from = '2026-07', months = 1) => {
  const c = await make(
    'tt133',
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { fyo } = c;
  const add = async (schemaName: string, values: Any) => {
    const doc = fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  await add('Party', {
    name: 'Contractor',
    role: 'Supplier',
    defaultAccount: c.acc('331'),
    foreignContractor: true,
    fctVatGroup: 'services',
    fctCitLine: 'services',
    fctPriceIncludesTax: 'includes',
  });
  await add('FctReturnChoice', {
    year: '2026',
    choice: 'fctContractors',
    value: JSON.stringify(['Contractor']),
    approverId: 'Owner',
    reason: 'test',
    actionId: 'x',
  });
  await add('TaxFilingChoice', {
    choice: 'vatFrequency',
    value: JSON.stringify([{ from, months }]),
    approverId: 'Owner',
  });
  const invoice = async (party: string, date: string, vat: number) => {
    const sale = party === 'KH';
    const doc = await add(sale ? 'SalesInvoice' : 'PurchaseInvoice', {
      party,
      account: c.acc(sale ? '131' : '331'),
      date: dateFromISO(date),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: fyo.pesa(vat * 10 * T),
          tax: sale ? 'VAT-10-OUT' : 'VAT-10-IN',
          account: c.acc(sale ? '5111' : '6422'),
        },
      ],
    });
    await doc.submit();
    return doc;
  };
  const sell = (date: string, vat: number) => invoice('KH', date, vat);
  const buy = (date: string, vat: number) => invoice('NCC', date, vat);
  const theirs = (date: string, vat: number) =>
    invoice('Contractor', date, vat);
  const post = async (date: string, rows: Row[], bill?: string) => {
    const doc = await add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: rows.map(([code, amount, party]) => ({
        account: c.acc(code),
        ...(party ? { party } : {}),
        [amount > 0 ? 'debit' : 'credit']: fyo.pesa(Math.abs(amount) * T),
      })),
      ...(bill
        ? { links: [{ linkedType: 'PurchaseInvoice', linkedName: bill }] }
        : {}),
    });
    await doc.submit();
  };
  const calendar = async (asOf = '2026-12-10') => {
    const cal = JSON.parse(
      JSON.stringify(
        await taxCalendar({ fyo } as Any, { horizon: '13weeks', asOf } as Any)
      )
    );
    const items = [...cal.obligations, ...cal.credits].filter(
      (o: Any) => o.queue === 'vn-vat'
    );
    const of = (id: string) =>
      items.find((o: Any) => o.id === `vn-vat-${id}`) as Any;
    return {
      due: (id: string) => Number(of(id)?.amount ?? 0) / T,
      source: (id: string) => String(of(id)?.source ?? ''),
      ties: cal.ties.find((x: Any) => x.queue === 'vn-vat').ties as boolean,
    };
  };
  await sell('2026-08-06', 300);
  if (own) await buy('2026-08-07', own);
  await sell('2026-10-06', 500);
  return { ...c, sell, buy, theirs, post, calendar };
};

const LATER = '2026-09-20';
/** To pay for October, with a true credit of 100 unless said otherwise. */
const CASES: [what: string, due: number, run: (c: Book) => Promise<void>][] = [
  ['no bill of a contractor', 400, async () => undefined],
  [
    'the bill is still on 1331',
    400,
    async (c) => void (await c.theirs('2026-08-05', 320)),
  ],
  [
    'to cost, a month later (the verifier)',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['6422', 320],
        ['1331', -320],
      ]);
    },
  ],
  [
    'to cost, in the same month',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post('2026-08-20', [
        ['6422', 320],
        ['1331', -320],
      ]);
    },
  ],
  [
    'to cost before the bill is there: not that bill’s',
    80,
    async (c) => {
      await c.buy('2026-08-02', 320);
      await c.post('2026-08-03', [
        ['6422', 320],
        ['1331', -320],
      ]);
      await c.buy('2026-08-04', 320);
      await c.theirs('2026-08-05', 320);
    },
  ],
  [
    'off what the contractor is owed, a part',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['331', 120, 'Contractor'],
        ['1331', -120],
      ]);
    },
  ],
  [
    'to cost, a part, with a link to the bill',
    400,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.post(
        LATER,
        [
          ['6422', 120],
          ['1331', -120],
        ],
        bill.name
      );
    },
  ],
  [
    'more than the bill, with a link: the rest is the company’s own',
    430,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.post(
        LATER,
        [
          ['6422', 350],
          ['1331', -350],
        ],
        bill.name
      );
    },
  ],
  [
    'one of two bills, then the other',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.theirs('2026-08-06', 70);
      await c.post('2026-09-10', [
        ['6422', 70],
        ['1331', -70],
      ]);
      await c.post(LATER, [
        ['6422', 320],
        ['1331', -320],
      ]);
    },
  ],
  [
    'two bills in one entry',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.theirs('2026-08-06', 70);
      await c.post(LATER, [
        ['6422', 390],
        ['1331', -390],
      ]);
    },
  ],
  [
    'the same amount twice: once is the company’s own',
    430,
    async (c) => {
      await c.theirs('2026-08-05', 30);
      for (const date of ['2026-09-10', LATER])
        await c.post(date, [
          ['6422', 30],
          ['1331', -30],
        ]);
    },
  ],
  [
    'a debit note, then the rest to cost',
    400,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      const note = withReturnReason(await bill.getReturnDoc()) as Any;
      note.date = dateFromISO('2026-09-10');
      await note.sync();
      await note.submit();
      await c.theirs('2026-09-11', 50);
      await c.post(LATER, [
        ['6422', 50],
        ['1331', -50],
      ]);
    },
  ],
  // The company's own VAT: the credit goes down.
  [
    'a refund of 60 into the bank, the bill still there',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['1121', 60],
        ['1331', -60],
      ]);
    },
  ],
  [
    'a refund of just the bill’s amount',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      await c.post(LATER, [
        ['1121', 60],
        ['1331', -60],
      ]);
    },
  ],
  [
    'the same, first as a receivable',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      await c.post(LATER, [
        ['1388', 60],
        ['1331', -60],
      ]);
    },
  ],
  [
    'own VAT of 60 to cost, the bill still there',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['6422', 60],
        ['1331', -60],
      ]);
    },
  ],
];

test('391: a contractor’s VAT taken off 1331 again', async (t) => {
  for (const [what, due, run] of CASES) {
    const c = await company();
    await run(c);
    const cal = await c.calendar();
    t.equal(cal.due('2026-10'), due, what);
    t.ok(cal.ties, `${what}: it ties`);
    await closeAll();
  }
});

test('391: what is set off against 33311 is asked for all the same', async (t) => {
  const c = await company(0);
  await c.theirs('2026-08-05', 300);
  await c.post('2026-08-31', [
    ['33311', 300],
    ['1331', -300],
  ]);
  const cal = await c.calendar();
  t.equal(cal.due('2026-08'), 300, 'the return doesn’t deduct it');
  t.equal(cal.due('2026-10'), 500, 'nor is it a credit later');
  await closeAll();
});

test('391: the words, the opening and the running month', async (t) => {
  const c = await company();
  await c.theirs('2026-08-05', 320);
  const still = await c.calendar();
  t.match(still.source('2026-10'), /1331 still holds VAT on foreign contract/);
  t.match(still.source('2026-10'), /without naming the contractor or the bill/);
  await c.post(LATER, [
    ['6422', 320],
    ['1331', -320],
  ]);
  const gone = await c.calendar();
  t.notOk(/1331 still holds/.test(gone.source('2026-10')), 'not any more');
  t.match(gone.source('2026-09'), /1331 still holds/, 'but in September');
  const running = await c.calendar('2026-09-25');
  t.equal(running.due('2026-09'), -100, 'the month it runs in');
  t.ok(running.ties);
  await closeAll();

  const opening = await company(0, '2026-10');
  await opening.theirs('2026-08-05', 320);
  t.equal((await opening.calendar()).due('opening'), 300, 'before the first');
  await opening.post(LATER, [
    ['6422', 320],
    ['1331', -320],
  ]);
  const after = await opening.calendar();
  t.equal(after.due('opening'), 300, 'the same with the entry');
  t.notOk(/contractors’ bills/.test(after.source('opening')), 'and no words');
  t.equal(after.due('2026-10'), 500);
  t.ok(after.ties);
  await closeAll();

  const quarter = await company(400, '2026-07', 3);
  await quarter.theirs('2026-08-05', 320);
  await quarter.post('2026-10-20', [
    ['6422', 320],
    ['1331', -320],
  ]);
  const byQuarter = await quarter.calendar('2027-01-10');
  t.equal(byQuarter.due('2026-Q3'), -100);
  t.equal(byQuarter.due('2026-Q4'), 400, 'by quarter');
  t.ok(byQuarter.ties);
  await closeAll();
});
