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
  // Not on the owner's list, and one whose bills' VAT is the company's own.
  for (const [name, fctVatGroup] of [
    ['Second', 'services'],
    ['Exempt', 'notSubject'],
  ])
    await add('Party', {
      name,
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      fctVatGroup,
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
  const post = async (
    date: string,
    rows: Row[],
    link?: string | string[],
    linkedType = 'PurchaseInvoice',
    entryType = 'Journal Entry'
  ) => {
    const doc = await add('JournalEntry', {
      entryType,
      date: dateFromISO(date),
      accounts: rows.map(([code, amount, party]) => ({
        account: c.acc(code),
        ...(party ? { party } : {}),
        [amount > 0 ? 'debit' : 'credit']: fyo.pesa(Math.abs(amount) * T),
      })),
      links: [link ?? []]
        .flat()
        .map((linkedName) => ({ linkedType, linkedName })),
    });
    await doc.submit();
    return doc.name as string;
  };
  /** Withheld from what the contractor is paid, as a return deducts it. */
  const withhold = (date: string, vat = 320, party = 'Contractor') =>
    post(date, [
      ['331', vat * 20, party],
      ['33311', -vat],
      ['1121', -vat * 19],
    ]);
  /** On 1331 by an entry that names nobody. */
  const unnamed = (
    date: string,
    vat = 320,
    from = '6422',
    link?: string,
    linkedType?: string
  ) =>
    post(
      date,
      [
        ['1331', vat],
        [from, -vat],
      ],
      link,
      linkedType
    );
  /** The withheld VAT on 1331, or taken off it again. */
  const book = (date: string, vat = 320, bill?: string) =>
    post(
      date,
      [
        ['1331', vat],
        ['331', -vat, 'Contractor'],
      ],
      bill
    );
  const toCost = (date: string, vat: number, bill?: string) =>
    post(
      date,
      [
        ['6422', vat],
        ['1331', -vat],
      ],
      bill
    );
  const giveBack = async (bill: Any, date: string) => {
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    note.date = dateFromISO(date);
    await note.sync();
    await note.submit();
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
      /** The question that stands with the amount. */
      ask: (id: string) => (of(id)?.ask ?? []).join(' ') as string,
      asks: cal.issues.filter(
        (x: Any) => x.code === 'CONTRACTOR_VAT_ENTRY_UNNAMED'
      ) as Any[],
      ties: cal.ties.find((x: Any) => x.queue === 'vn-vat').ties as boolean,
    };
  };
  await sell('2026-08-06', 300);
  if (own) await buy('2026-08-07', own);
  await sell('2026-10-06', 500);
  return {
    ...c,
    invoice,
    sell,
    buy,
    theirs,
    post,
    withhold,
    unnamed,
    book,
    toCost,
    giveBack,
    calendar,
  };
};

const LATER = '2026-09-20';
/** To pay for October, with a true credit of 100 unless said otherwise. */
const CASES: [
  what: string,
  due: number,
  run: (c: Book) => Promise<unknown>,
  /** What the calendar asks about, as it counts it. */
  asks?: 'contractors' | 'own'
][] = [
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
      await c.toCost(LATER, 320);
    },
    'contractors',
  ],
  [
    'to cost, in the same month',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.toCost('2026-08-20', 320);
    },
    'contractors',
  ],
  [
    'on the day of the bill',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.toCost('2026-08-05', 320);
    },
    'contractors',
  ],
  [
    'on the first day of the month to pay',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.toCost('2026-10-01', 320);
    },
    'contractors',
  ],
  [
    'to cost before the bill is there: not that bill’s',
    80,
    async (c) => {
      await c.buy('2026-08-02', 320);
      await c.toCost('2026-08-03', 320);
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
      await c.toCost(LATER, 120, bill.name);
    },
  ],
  [
    'more than the bill, with a link: the rest is the company’s own',
    430,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.toCost(LATER, 350, bill.name);
    },
  ],
  [
    'one of two bills, then the other',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.theirs('2026-08-06', 70);
      await c.toCost('2026-09-10', 70);
      await c.toCost(LATER, 320);
    },
    'contractors',
  ],
  [
    'two bills in one entry',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.theirs('2026-08-06', 70);
      await c.toCost(LATER, 390);
    },
    'contractors',
  ],
  [
    'the same amount twice: once is the company’s own',
    430,
    async (c) => {
      await c.theirs('2026-08-05', 30);
      for (const date of ['2026-09-10', LATER]) await c.toCost(date, 30);
    },
    'contractors',
  ],
  [
    'a debit note, then the rest to cost',
    400,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.giveBack(bill, '2026-09-10');
      await c.theirs('2026-09-11', 50);
      await c.toCost(LATER, 50);
    },
    'contractors',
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
      await c.toCost(LATER, 60);
    },
    'own',
  ],
  // The entry says whose it was, and it isn't that bill's (finance-architect).
  [
    'off what an own supplier is owed, just a contractor’s bill’s amount',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      await c.post(LATER, [
        ['331', 60, 'NCC'],
        ['1331', -60],
      ]);
    },
  ],
  [
    'the same, more than the credit',
    500,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['331', 320, 'NCC'],
        ['1331', -320],
      ]);
    },
  ],
  [
    'to cost, with a link to an own bill',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      const own = await c.buy('2026-08-06', 60);
      await c.sell('2026-08-06', 60);
      await c.toCost(LATER, 60, own.name);
    },
  ],
  [
    'off what a contractor with no VAT withheld is owed',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['331', 60, 'Exempt'],
        ['1331', -60],
      ]);
    },
  ],
  [
    'off what another contractor is owed, with no bill',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['331', 60, 'Second'],
        ['1331', -60],
      ]);
    },
  ],
  [
    'the contractor and an own supplier: by their own lines',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post(LATER, [
        ['331', 40, 'Contractor'],
        ['331', 60, 'NCC'],
        ['1331', -100],
      ]);
    },
  ],
  [
    'two contractors, each its own bill',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.invoice('Second', '2026-08-06', 70);
      await c.post(LATER, [
        ['331', 70, 'Second'],
        ['331', 320, 'Contractor'],
        ['1331', -390],
      ]);
    },
  ],
  [
    'a link to the second bill, and no more than it has',
    430,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      const bill = await c.theirs('2026-08-06', 70);
      await c.toCost(LATER, 100, bill.name);
    },
  ],
  [
    'linked to a bill of each: not said how much is whose',
    460,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 60);
      const own = await c.buy('2026-08-06', 70);
      await c.sell('2026-08-06', 70);
      await c.post(
        LATER,
        [
          ['6422', 60],
          ['1331', -60],
        ],
        [bill.name, own.name]
      );
    },
    'own',
  ],
  [
    'withheld VAT booked twice, and once taken back',
    80,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post('2026-08-10', [
        ['331', 6400, 'Contractor'],
        ['1121', -6080],
        ['33311', -320],
      ]);
      for (const date of ['2026-08-11', '2026-08-12'])
        await c.post(date, [
          ['1331', 320],
          ['331', -320, 'Contractor'],
        ]);
      await c.post(LATER, [
        ['331', 320, 'Contractor'],
        ['1331', -320],
      ]);
    },
  ],
  [
    'VAT booked that was never withheld, and taken back',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post('2026-08-11', [
        ['1331', 150],
        ['331', -150, 'Contractor'],
      ]);
      await c.post(LATER, [
        ['331', 150, 'Contractor'],
        ['1331', -150],
      ]);
    },
  ],
  [
    'withheld VAT booked once, then the bill’s taken off',
    80,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post('2026-08-10', [
        ['331', 6400, 'Contractor'],
        ['1121', -6080],
        ['33311', -320],
      ]);
      await c.post('2026-08-11', [
        ['1331', 320],
        ['331', -320, 'Contractor'],
      ]);
      await c.post(LATER, [
        ['331', 320, 'Contractor'],
        ['1331', -320],
      ]);
    },
  ],
  [
    'withheld VAT booked twice, taken back, then the bill’s taken off',
    80,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.post('2026-08-10', [
        ['331', 6400, 'Contractor'],
        ['1121', -6080],
        ['33311', -320],
      ]);
      for (const date of ['2026-08-11', '2026-08-12'])
        await c.post(date, [
          ['1331', 320],
          ['331', -320, 'Contractor'],
        ]);
      for (const date of ['2026-09-10', LATER])
        await c.post(date, [
          ['331', 320, 'Contractor'],
          ['1331', -320],
        ]);
    },
  ],
  [
    'a debit note on one bill, the other bill to cost',
    400,
    async (c) => {
      const first = await c.theirs('2026-08-05', 320);
      const second = await c.theirs('2026-08-06', 70);
      await c.giveBack(second, '2026-09-10');
      await c.toCost(LATER, 320, first.name);
    },
  ],
  [
    'a bill to cost, then its debit note, then the other bill',
    80,
    async (c) => {
      const first = await c.theirs('2026-08-05', 320);
      const second = await c.theirs('2026-08-06', 320);
      await c.buy('2026-08-07', 320);
      await c.toCost('2026-09-08', 320, first.name);
      await c.giveBack(first, '2026-09-10');
      await c.toCost(LATER, 320, second.name);
    },
  ],
  [
    'booked twice, and once taken back with a link to the bill',
    80,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.withhold('2026-09-10');
      await c.book('2026-09-11');
      await c.book('2026-09-12');
      await c.book(LATER, -320, bill.name);
    },
  ],
  [
    'booked in August, withheld in September',
    80,
    async (c) => {
      await c.book('2026-08-06');
      await c.withhold('2026-09-10');
    },
  ],
  [
    'the same, with VAT on the bill too',
    80,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.book('2026-08-06');
      await c.withhold('2026-09-10');
    },
  ],
  [
    'the same, and the bill’s VAT taken off',
    80,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.book('2026-08-06');
      await c.withhold('2026-09-10');
      await c.book(LATER, -320);
    },
  ],
  [
    'booked, and not withheld yet',
    400,
    async (c) => void (await c.book('2026-08-06')),
  ],
  [
    'an opening entry with the contractor on it',
    200,
    async (c) => {
      await c.post(
        '2026-07-31',
        [
          ['1331', 200],
          ['1121', 1000],
          ['331', -900, 'Contractor'],
          ['4111', -300],
        ],
        undefined,
        undefined,
        'Opening Entry'
      );
      await c.theirs('2026-08-05', 320);
      await c.book(LATER, -320);
    },
  ],
  [
    'booked, taken back, booked again',
    80,
    async (c) => {
      await c.book('2026-08-05');
      await c.withhold('2026-08-10');
      await c.book('2026-08-15', -320);
      await c.book('2026-09-05');
    },
  ],
  [
    'withheld, booked and taken back: a return deducts it, not booked',
    80,
    async (c) => {
      await c.withhold('2026-08-10');
      await c.book('2026-08-15');
      await c.book(LATER, -320);
    },
  ],
  [
    'booked for two contractors in one entry, then withheld',
    -40,
    async (c) => {
      await c.post('2026-08-06', [
        ['1331', 440],
        ['331', -320, 'Contractor'],
        ['331', -120, 'Second'],
      ]);
      await c.withhold('2026-09-10');
      await c.withhold('2026-09-11', 120, 'Second');
    },
  ],
  [
    'withheld for two contractors in one entry, then booked',
    -40,
    async (c) => {
      await c.post('2026-08-06', [
        ['331', 6400, 'Contractor'],
        ['331', 2400, 'Second'],
        ['33311', -440],
        ['1121', -8360],
      ]);
      await c.book('2026-09-10');
      await c.post('2026-09-11', [
        ['1331', 120],
        ['331', -120, 'Second'],
      ]);
    },
  ],
  [
    'the company’s own to cost in the month that books it',
    140,
    async (c) => {
      await c.withhold('2026-08-10');
      await c.book('2026-09-05');
      const own = await c.buy('2026-08-07', 1);
      await c.sell('2026-08-07', 1);
      await c.toCost(LATER, 60, own.name);
    },
  ],
  [
    'linked to a bill that comes later',
    400,
    async (c) => {
      const bill = await c.theirs('2026-09-10', 320);
      await c.toCost('2026-09-05', 320, bill.name);
    },
  ],
  [
    'by name, with nothing there',
    450,
    async (c) => void (await c.book('2026-08-06', -50)),
  ],
  [
    'by name, with nothing there, and put back',
    400,
    async (c) => {
      await c.book('2026-08-06', -50);
      await c.book('2026-09-05', 50);
    },
  ],
  [
    'booked and taken back, and nothing withheld',
    400,
    async (c) => {
      await c.book('2026-08-06');
      await c.book(LATER, -320);
    },
  ],
  [
    'the bill and its booking taken off, both with a link to it',
    400,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.book('2026-08-06');
      await c.book('2026-09-10', -320, bill.name);
      await c.book(LATER, -320, bill.name);
    },
  ],
  [
    'booked, withheld later, taken back: not booked',
    80,
    async (c) => {
      await c.book('2026-08-06');
      await c.withhold('2026-08-10');
      await c.book(LATER, -320);
    },
  ],
  [
    'a debit note, then taken off by name with nothing there',
    450,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.giveBack(bill, '2026-09-10');
      await c.book(LATER, -50);
    },
  ],
  // Onto 1331, and nobody says whose.
  [
    'a link to a bill of the company’s own; what was withheld is not booked',
    -240,
    async (c) => {
      const own = await c.buy('2026-08-07', 1);
      await c.sell('2026-08-07', 1);
      await c.withhold('2026-08-10');
      await c.unnamed('2026-09-05', 320, '6422', own.name);
    },
  ],
  [
    'in an opening entry; what was withheld is not booked',
    -240,
    async (c) => {
      await c.post(
        '2026-07-31',
        [
          ['1331', 320],
          ['4111', -320],
        ],
        undefined,
        undefined,
        'Opening Entry'
      );
      await c.withhold('2026-08-10');
    },
  ],
  [
    'booked without a name, then withheld',
    80,
    async (c) => {
      await c.unnamed('2026-08-06');
      await c.withhold('2026-09-10');
    },
    'contractors',
  ],
  [
    'booked without a name, withheld in two halves',
    80,
    async (c) => {
      await c.unnamed('2026-08-06');
      await c.withhold('2026-09-10', 160);
      await c.withhold('2026-09-12', 160);
    },
    'contractors',
  ],
  [
    'withheld, then booked without a name',
    80,
    async (c) => {
      await c.withhold('2026-08-10');
      await c.unnamed('2026-09-05');
    },
    'contractors',
  ],
  [
    'another amount than was withheld, which is not booked',
    30,
    async (c) => {
      await c.withhold('2026-08-10');
      await c.unnamed('2026-09-05', 50);
    },
    'own',
  ],
  [
    'more than was withheld, which is not booked',
    -320,
    async (c) => {
      await c.withhold('2026-08-10');
      await c.unnamed('2026-09-05', 400);
    },
  ],
  [
    'a bill’s VAT, and nothing withheld yet',
    80,
    async (c) => {
      await c.theirs('2026-08-05', 320);
      await c.unnamed('2026-08-06');
    },
    'own',
  ],
  [
    'a link to the entry that withheld it',
    80,
    async (c) => {
      const voucher = await c.withhold('2026-08-10');
      await c.unnamed('2026-09-05', 320, '6422', voucher, 'JournalEntry');
    },
  ],
  [
    'a link to the contractor’s bill',
    80,
    async (c) => {
      const bill = await c.theirs('2026-08-05', 320);
      await c.unnamed('2026-08-06', 320, '6422', bill.name);
      await c.withhold('2026-09-10');
    },
  ],
  [
    'VAT on imports, and what was withheld is not booked',
    -240,
    async (c) => {
      await c.withhold('2026-08-10');
      await c.unnamed('2026-09-05', 320, '33312');
    },
  ],
  // Nobody says: the company's own, if anything speaks for it.
  [
    'a bill’s amount set off against another tax',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      await c.post(LATER, [
        ['3334', 60],
        ['1331', -60],
      ]);
    },
  ],
  [
    'an own bill has the same VAT',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      await c.buy('2026-08-06', 60);
      await c.sell('2026-08-06', 60);
      await c.toCost(LATER, 60);
    },
    'own',
  ],
  [
    'the own bill comes later',
    400,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      await c.toCost(LATER, 60);
      await c.buy('2026-09-25', 60);
      await c.sell('2026-09-25', 60);
    },
    'contractors',
  ],
  [
    'linked to another entry',
    460,
    async (c) => {
      await c.theirs('2026-08-05', 60);
      const other = await c.post('2026-08-06', [
        ['6422', 10],
        ['1121', -10],
      ]);
      await c.post(
        LATER,
        [
          ['6422', 60],
          ['1331', -60],
        ],
        other,
        'JournalEntry'
      );
    },
    'own',
  ],
];

test('391: a contractor’s VAT taken off 1331 again', async (t) => {
  for (const [what, due, run, asks] of CASES) {
    const c = await company();
    await run(c);
    const cal = await c.calendar();
    t.equal(cal.due('2026-10'), due, what);
    // More off 1331 than the credit: the tie is off by it, as before.
    if (!/more than the credit/.test(what)) t.ok(cal.ties, `${what}: it ties`);
    t.deepEqual(
      [...new Set(cal.asks.map((x) => x.countedAs))],
      asks ? [asks] : [],
      `${what}: ${asks ? 'it asks' : 'nothing to ask'}`
    );
    await closeAll();
  }
});

test('391: after a period that the return refuses, the books count', async (t) => {
  // August by the direct method. What July's return deducted and nobody
  // booked isn't in them: too much to pay, never too little.
  const c = await company(0);
  for (const [method, effectiveFrom] of [
    ['direct', '2026-08-01'],
    ['deduction', '2026-09-01'],
  ])
    await c.set({ vatMethod: { method, effectiveFrom } });
  await c.withhold('2026-07-10');
  const cal = await c.calendar();
  t.deepEqual([cal.due('2026-07'), cal.due('2026-10')], [-320, 500]);
  await closeAll();
});

test('391: a refund counts from the first day of its period', async (t) => {
  // finance-architect's S2. Asked for on September's return, so October's
  // can't take it off, though it is booked in October or later.
  const refund = (
    c: Book,
    date: string,
    amount: number,
    to = '1121',
    party?: string
  ) =>
    c.post(date, [
      [to, amount, party],
      ['1331', -amount],
    ]);
  type Dues = Record<string, number>;
  const cases: [string, Dues, (c: Book) => Promise<unknown>, string?][] = [
    [
      'booked on 5 October',
      { '2026-09': -100, '2026-10': 460, '2026-11': 200 },
      (c) => refund(c, '2026-10-05', 60),
    ],
    [
      'on its last day, into a receivable',
      { '2026-10': 460, '2026-11': 200 },
      (c) => refund(c, '2026-10-31', 60, '1388'),
    ],
    [
      'against another tax',
      { '2026-10': 460, '2026-11': 200 },
      (c) => refund(c, '2026-10-05', 60, '3334'),
    ],
    [
      'on 1 November: a period late, but not lost',
      { '2026-10': 400, '2026-11': 260 },
      (c) => refund(c, '2026-11-01', 60),
    ],
    [
      'half of it in November',
      { '2026-10': 430, '2026-11': 230 },
      async (c) => {
        await refund(c, '2026-10-05', 30);
        await refund(c, '2026-11-05', 30);
      },
    ],
    [
      'in September, as before',
      { '2026-09': -40, '2026-10': 460, '2026-11': 200 },
      (c) => refund(c, '2026-09-20', 60),
    ],
    [
      'in the running month',
      { '2026-10': 400, '2026-11': 200, '2026-12': 60 },
      (c) => refund(c, '2026-12-05', 60),
    ],
    [
      'in the running month, into a receivable',
      { '2026-10': 400, '2026-11': 200, '2026-12': 60 },
      (c) => refund(c, '2026-12-05', 60, '1388'),
    ],
    [
      'a contractor gives VAT back in the running month',
      { '2026-10': 400, '2026-11': 200, '2026-12': 0 },
      async (c) => {
        const bill = await c.theirs('2026-08-05', 320);
        await c.post(
          '2026-12-05',
          [
            ['1121', 60],
            ['1331', -60],
          ],
          bill.name as string
        );
      },
    ],
    [
      'into a month with a credit of its own',
      { '2026-10': 400, '2026-11': -340 },
      async (c) => {
        await c.buy('2026-11-03', 600);
        await refund(c, '2026-11-05', 60);
      },
    ],
    [
      'set off against 33311, no refund',
      { '2026-10': 400, '2026-11': 200 },
      (c) => refund(c, '2026-10-31', 100, '33311'),
    ],
    [
      'set off in the running month',
      { '2026-10': 400, '2026-11': 200, '2026-12': 0 },
      (c) => refund(c, '2026-12-05', 100, '33311'),
    ],
    [
      'a refund and a set-off in one entry',
      { '2026-10': 460, '2026-11': 200 },
      (c) =>
        c.post('2026-10-31', [
          ['1121', 60],
          ['33311', 100],
          ['1331', -160],
        ]),
    ],
    [
      'a contractor gives VAT back: their bill’s',
      { '2026-10': 400, '2026-11': 200 },
      async (c) => {
        const bill = await c.theirs('2026-08-05', 320);
        await c.post(
          '2026-10-05',
          [
            ['1121', 60],
            ['1331', -60],
          ],
          bill.name as string
        );
      },
    ],
  ];
  for (const [what, dues, run] of cases) {
    const c = await company();
    await c.sell('2026-11-06', 200);
    await run(c);
    const cal = await c.calendar();
    t.deepEqual(
      Object.fromEntries(Object.keys(dues).map((k) => [k, cal.due(k)])),
      dues,
      what
    );
    t.ok(cal.ties, `${what}: it ties`);
    if (what === 'booked on 5 October')
      t.match(
        cal.source('2026-10'),
        /; VAT of 60000\.00 that an entry took off 1331 in this period, such as a refund, is no longer in the credit$/
      );
    if (what.startsWith('on 1 November'))
      t.match(cal.source('2026-11'), /, and 60000\.00 of it is to pay$/);
    t.equal(cal.ask('2026-10'), '', `${what}: too small to ask`);
    await closeAll();
  }
});

test('391: withheld in one month and booked in another, counted once', async (t) => {
  // The verifier's: August ends with 100 of the company's own, October owes
  // 500. While October runs, and once it has ended.
  type Run = (c: Awaited<ReturnType<typeof company>>) => Promise<unknown>;
  for (const [what, run, running, ended] of [
    [
      'withheld in August, booked in October',
      async (c) => {
        await c.withhold('2026-08-20');
        await c.book('2026-10-10');
      },
      80,
      80,
    ],
    [
      'half of it booked',
      async (c) => {
        await c.withhold('2026-08-20');
        await c.book('2026-10-10', 160);
      },
      80,
      80,
    ],
    [
      'booked in August, withheld in October',
      async (c) => {
        await c.book('2026-08-20');
        await c.withhold('2026-10-10');
      },
      80,
      80,
    ],
    [
      'a contractor paid every month, booked a month later',
      async (c) => {
        await c.withhold('2026-08-20');
        await c.book('2026-10-10');
        await c.withhold('2026-10-15', 200);
      },
      -120,
      -120,
    ],
    [
      'withheld in October and not booked: as the return, once it has ended',
      async (c) => void (await c.withhold('2026-10-10')),
      400,
      80,
    ],
  ] as [string, Run, number, number][]) {
    const c = await company(400);
    await run(c);
    const now = await c.calendar('2026-10-20');
    t.equal(now.due('2026-10'), running, `${what}: on 20 October`);
    const later = await c.calendar('2026-11-05');
    t.equal(later.due('2026-10'), ended, `${what}: on 5 November`);
    await closeAll();
  }
});

test('391: what is taken off on a period’s first day is in that period', async (t) => {
  const c = await company();
  await c.theirs('2026-08-05', 320);
  await c.toCost('2026-10-01', 320);
  const cal = await c.calendar('2026-10-20');
  t.equal(cal.due('2026-10'), 400);
  t.match(cal.source('2026-10'), /less \[22\] \(100000\.00\)/);
  await closeAll();
});

test('391: a refund that a second entry takes back', async (t) => {
  for (const [what, back, due] of [
    ['the next day', [['2026-10-06', '1121', 60]], 400],
    ['of another amount', [['2026-10-06', '1121', 50]], 460],
    ['from another account: import VAT', [['2026-10-06', '33312', 60]], 460],
    ['before it: another entry', [['2026-10-02', '1121', 60]], 460],
    [
      'twice: the second is another entry',
      [
        ['2026-10-06', '1121', 60],
        ['2026-10-07', '1121', 60],
      ],
      400,
    ],
  ] as [string, [string, string, number][], number][]) {
    const c = await company(400);
    await c.post('2026-10-05', [
      ['1121', 60],
      ['1331', -60],
    ]);
    for (const [date, code, vat] of back)
      await c.post(date, [
        ['1331', vat],
        [code, -vat],
      ]);
    t.equal((await c.calendar('2026-11-05')).due('2026-10'), due, what);
    await closeAll();
  }
  // In a later month it can't take back what October's return went without.
  const c = await company(400);
  await c.post('2026-10-05', [
    ['1121', 60],
    ['1331', -60],
  ]);
  await c.post('2026-11-05', [
    ['1331', 60],
    ['1121', -60],
  ]);
  await c.sell('2026-11-06', 100);
  const cal = await c.calendar('2026-12-10');
  t.equal(cal.due('2026-10'), 460, 'a month later: October as before');
  t.equal(cal.due('2026-11'), 100, 'and November’s return doesn’t read it');
  await closeAll();
  const two = await company(400);
  for (const vat of [60, 100])
    await two.post('2026-10-05', [
      ['1121', vat],
      ['1331', -vat],
    ]);
  for (const day of ['2026-10-06', '2026-10-07'])
    await two.post(day, [
      ['1331', 60],
      ['1121', -60],
    ]);
  t.equal(
    (await two.calendar('2026-11-05')).due('2026-10'),
    500,
    'each is taken back once'
  );
  await closeAll();
});

test('391: a refund beyond the credit, paid with the period’s VAT', async (t) => {
  const c = await company(400);
  await c.post('2026-10-05', [
    ['1121', 160],
    ['1331', -160],
  ]);
  await c.post('2026-11-15', [
    ['33311', 560],
    ['1121', -560],
  ]);
  await c.buy('2026-11-16', 300);
  await c.sell('2026-12-02', 500);
  const cal = await c.calendar('2026-12-10');
  t.equal(cal.due('2026-10'), 560, '500, and 60 that the credit lacks');
  t.equal(cal.due('2026-11'), -300);
  t.equal(cal.due('2026-12'), 200, 'the 60 were due, so not paid beyond it');
  await closeAll();
});

test('391: the questions, at their edges', async (t) => {
  // 300 million only in the credit into the month that still runs.
  const c = await company(299 + 300_000);
  await c.buy('2026-09-05', 1);
  t.match(
    (await c.calendar('2026-10-20')).ask('2026-10'),
    /^The credit carried forward, 300000000\.00, is counted here\./,
    'the running month’s own credit'
  );
  await closeAll();
  // After a period the return refuses, the credit is the books' again.
  const d = await company(400);
  for (const [method, effectiveFrom] of [
    ['direct', '2026-10-01'],
    ['deduction', '2026-11-01'],
  ])
    await d.set({ vatMethod: { method, effectiveFrom } });
  await d.theirs('2026-08-05', 320);
  await d.toCost('2026-08-20', 60);
  await d.sell('2026-09-06', 900);
  await d.sell('2026-11-06', 200);
  const cal = await d.calendar('2026-12-10');
  t.match(cal.ask('2026-09'), /^Whose VAT did/);
  t.match(cal.ask('2026-11'), /^Whose VAT did/, 'asked again');
  await closeAll();
});

test('391: a refund beside a contractor’s bill that is on 1331', async (t) => {
  // The calendar states [22] here, so the return doesn't count the refund.
  for (const day of ['2026-10-01', '2026-10-05', '2026-10-31']) {
    const c = await company();
    await c.theirs('2026-08-05', 320);
    const own = await c.buy('2026-08-07', 1);
    await c.sell('2026-08-07', 1);
    await c.post(
      day,
      [
        ['1121', 60],
        ['1331', -60],
      ],
      own.name
    );
    t.equal((await c.calendar()).due('2026-10'), 460, day);
    await closeAll();
  }
});

test('391: a refund by quarter, and by a named contractor', async (t) => {
  const c = await company(400, '2026-07', 3);
  await c.post('2026-10-05', [
    ['1121', 60],
    ['1331', -60],
  ]);
  const cal = await c.calendar('2027-01-10');
  t.deepEqual([cal.due('2026-Q3'), cal.due('2026-Q4')], [-100, 460]);
  t.ok(cal.ties);
  await closeAll();
  const d = await company();
  await d.withhold('2026-08-10');
  await d.book('2026-08-11');
  await d.post('2026-10-05', [
    ['1388', 320, 'Contractor'],
    ['1331', -320],
  ]);
  t.equal(
    (await d.calendar()).due('2026-10'),
    80,
    'theirs again: the return deducts it all the same'
  );
  await closeAll();
});

test('391: a refund asked for and not booked yet', async (t) => {
  // The law's limit: 300 million not deducted yet (amounts in thousands).
  const big = 300_000;
  const c = await company(300 + big);
  t.equal(
    (await c.calendar('2026-10-31')).ask('2026-10'),
    'The credit carried forward, 300000000.00, is counted here. Has the company asked for a VAT refund on an earlier return ([42]) that wasn’t booked on 1331 before 2026-11-01? Then it is still in that credit, and the credit is lower or tax is to pay: up to 300000000.00.',
    'the credit covers all'
  );
  t.match(
    (await c.calendar()).ask('2026-12'),
    /^The credit carried forward, 299500000\.00, is counted here\./,
    'with the credit as it is now'
  );
  t.equal((await c.calendar()).ask('2026-10'), '', 'not on an earlier one');
  t.equal((await c.calendar()).ask('2026-08'), '', 'no credit before August');
  t.equal((await c.calendar()).ask('2026-09'), '', 'asked once');
  await c.sell('2026-11-06', big);
  const cal = await c.calendar();
  t.equal(cal.due('2026-11'), 500);
  t.equal(
    cal.ask('2026-11'),
    'The credit carried forward, 299500000.00, is taken off here. Has the company asked for a VAT refund on an earlier return ([42]) that wasn’t booked on 1331 before 2026-12-01? Then it is still in that credit, and more is to pay: up to 299500000.00.',
    'less is left, but it was 300 million'
  );
  t.equal(cal.ask('2026-10'), '', 'a credit that went on');
  t.match(
    (await c.calendar('2026-11-20')).ask('2026-11'),
    /is taken off here.*before 2026-12-01/,
    'in the running month too'
  );
  await closeAll();
  const both = await company(300 + big);
  await both.theirs('2026-08-05', 320);
  await both.toCost('2026-09-20', 320);
  await both.sell('2026-10-07', big);
  t.match(
    (await both.calendar()).ask('2026-10'),
    /^Whose VAT did JV-.* The credit carried forward, 300000000\.00, is taken off here\./,
    'beside the question whose VAT it was'
  );
  await closeAll();
  const less = await company(299 + big);
  await less.sell('2026-10-07', big);
  t.equal((await less.calendar()).ask('2026-10'), '', 'under the limit');
  await closeAll();
  const owes = await company(0);
  t.equal((await owes.calendar()).ask('2026-10'), '', 'no credit, no question');
  await closeAll();
});

test('391: the words for VAT put on 1331', async (t) => {
  const c = await company();
  await c.withhold('2026-08-10');
  await c.unnamed('2026-09-05');
  await c.unnamed('2026-09-06', 50);
  await c.withhold('2026-09-10', 70);
  const cal = await c.calendar();
  t.match(
    cal.ask('2026-10'),
    /Whose VAT did JV-\S+ put on 1331 on 2026-09-05, 320000\.00\? It is counted as the VAT withheld for Contractor, as the amount is the same\. If it was the company’s own, less is to pay: up to 320000\.00\./
  );
  t.match(
    cal.ask('2026-10'),
    /put on 1331 on 2026-09-06, 50000\.00\? It is counted as the company’s own\. If it was VAT withheld for a foreign contractor \(Contractor\), more is to pay: up to 50000\.00\./
  );
  t.deepEqual(
    cal.asks.map((x) => [x.countedAs, Number(x.amount) / T]),
    [
      ['contractors', 320],
      ['own', 50],
    ],
    'both in the list'
  );
  t.match(cal.asks[0].message, /shown here is too high by it\./);
  t.match(cal.asks[1].message, /shown here is too low by it\./);
  await closeAll();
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
  await c.toCost(LATER, 320);
  const gone = await c.calendar();
  t.notOk(/1331 still holds/.test(gone.source('2026-10')), 'not any more');
  t.match(
    gone.ask('2026-10'),
    /^Whose VAT did JV-\S+ take off 1331 on 2026-09-20, 320000\.00\? It is counted as the VAT on PINV-\S+, as the amount is the same\. If it was the company’s own, more is to pay: up to 320000\.00\.$/
  );
  t.equal(gone.ask('2026-09'), '', 'nor before it');
  t.deepEqual(
    gone.asks.map((x) => [x.entries.length, x.countedAs, Number(x.amount) / T]),
    [[1, 'contractors', 320]]
  );
  t.match(gone.asks[0].message, /too low by it\. The next such entry should/);
  t.match(gone.source('2026-09'), /1331 still holds/, 'but in September');
  const running = await c.calendar('2026-09-25');
  t.equal(running.due('2026-09'), -100, 'the month it runs in');
  t.match(running.ask('2026-09'), /^Whose VAT did/);
  t.equal(
    (await c.calendar('2026-09-15')).asks.length,
    0,
    'not before its day'
  );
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
  t.match(after.ask('opening'), /^Whose VAT did/);
  t.equal(after.ask('2026-10'), '', 'the opening takes it up');
  t.notOk(/leaves out/.test(after.source('opening')), 'none left on 1331');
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

test('391: the question stands with each amount it can change', async (t) => {
  const c = await company();
  await c.theirs('2026-08-05', 320);
  await c.toCost('2026-08-20', 60);
  await c.sell('2026-11-06', 200);
  const cal = await c.calendar('2026-12-10');
  t.equal(cal.ask('2026-08'), '', 'August’s own return doesn’t read it');
  t.equal(cal.due('2026-09'), -40);
  t.match(
    cal.ask('2026-09'),
    /It is counted as the company’s own\. If it was VAT on a foreign contractor’s bill \(PINV-\S+\), less is to pay: up to 60000\.00\.$/,
    'a credit has it'
  );
  t.equal(cal.due('2026-10'), 460);
  t.match(cal.ask('2026-10'), /^Whose VAT did/, 'and the period to pay');
  t.equal(cal.due('2026-11'), 200);
  t.equal(cal.ask('2026-11'), '', 'which takes it up');

  const { cashForecast } = await import('../finance/forecast');
  const text = JSON.stringify(
    await cashForecast(
      { fyo: c.fyo } as Any,
      { horizon: '13weeks', asOf: '2026-11-01', tax: true } as Any
    )
  );
  t.ok(
    /"obligation":"vn-vat-2026-10",(?:(?!"obligation").)*"ask":\["Whose VAT did/.test(
      text
    ),
    'the forecast too'
  );
  await closeAll();

  // More than there is to pay: the next period can have it as well.
  const small = await company();
  await small.theirs('2026-08-05', 700);
  await small.sell('2026-09-06', 50);
  await small.post('2026-08-20', [
    ['6422', 90],
    ['1331', -90],
  ]);
  const more = await small.calendar();
  t.equal(more.due('2026-09'), 40);
  t.match(more.ask('2026-09'), /^Whose VAT did/);
  t.match(more.ask('2026-10'), /^Whose VAT did/, 'what is left of it');
  await closeAll();
});
