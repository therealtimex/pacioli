/**
 * Issue 298, after the first check: how much of a contractor's bill is VAT on
 * imports, line by line, when some of it is in the cost; what `changes` still
 * says of such bills by the rules of issues 289 and 291; and the tax calendar,
 * which has to say the same as the return. Synthetic companies.
 */
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { taxCalendar } from '../finance/taxCalendar';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { kit } from './notByBankKit';
import { Any, closeAll, make } from './vatCompany287';
import { contractorsAt, updatedAt } from './vatReturnMoment';

const TEMPLATES: [string, [string, number, string?][]][] = [
  [
    'Import',
    [
      ['1331', 10],
      ['33312', -10],
    ],
  ],
  [
    'Import assets',
    [
      ['1332', 8],
      ['33312', -8],
    ],
  ],
  [
    'All in the cost',
    [
      ['6422', 10],
      ['33312', -10],
    ],
  ],
  [
    'Most in the cost',
    [
      ['1331', 2],
      ['6422', 8],
      ['33312', -10],
    ],
  ],
  [
    'Duty and VAT in the cost',
    [
      ['6422', 15],
      ['3333', -5],
      ['33312', -10],
    ],
  ],
  [
    'Abroad',
    [
      ['1331', 10],
      ['33311', -10],
    ],
  ],
  [
    'Abroad in the cost',
    [
      ['6422', 10],
      ['33311', -10],
    ],
  ],
  [
    'Abroad assets',
    [
      ['1332', 10],
      ['33311', -10],
    ],
  ],
  [
    'Owed twice',
    [
      ['1331', 10],
      ['33311', -10],
      ['33312', -5],
    ],
  ],
  ['Assets', [['1332', 10]]],
  ['Held', [['1388', 10, '1331']]],
];

const company = async () => {
  const c = await make(
    'tt133',
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { fyo } = c;
  for (const [name, details] of TEMPLATES)
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: details.map(([code, rate, later]) => ({
          account: c.acc(code),
          rate,
          ...(later ? { payment_account: c.acc(later) } : {}),
        })),
      } as Any)
      .sync();
  for (const [name, fctVatGroup] of [
    ['Contractor', 'services'],
    ['Marked only', 'services'],
    ['Has an office here', 'notSubject'],
  ])
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role: 'Supplier',
        defaultAccount: c.acc('331'),
        foreignContractor: true,
        fctVatGroup,
        fctCitLine: 'services',
        fctPriceIncludesTax: 'includes',
      } as Any)
      .sync();
  const invoice = async (
    schemaName: string,
    party: string,
    date: string,
    lines: [string | null, number][]
  ) => {
    const sale = schemaName === 'SalesInvoice';
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      account: c.acc(sale ? '131' : '331'),
      date: dateFromISO(date),
      items: lines.map(([tax, rate]) => ({
        item: 'Dịch vụ',
        quantity: 1,
        rate: fyo.pesa(rate),
        tax,
        account: c.acc(sale ? '5111' : '6422'),
      })),
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const buy = (party: string, date: string, ...lines: [string, number][]) =>
    invoice('PurchaseInvoice', party, date, lines);
  const sell = (date: string, amount: number) =>
    invoice('SalesInvoice', 'KH', date, [['VAT-10-OUT', amount]]);
  const giveBack = async (bill: Any, date: string) => {
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    note.date = dateFromISO(date);
    await note.sync();
    await note.submit();
    return note;
  };
  const read = async (period: string, more: Any = {}) =>
    (
      await invokeAgentTool(fyo, 'get_vat_return', {
        period,
        carriedForwardIn: '0',
        fctContractors: [{ party: 'Contractor' }],
        ...more,
      })
    ).result as Any;
  return { ...c, buy, sell, giveBack, read };
};
/** The owner's list of contractors, as the VAT return page saves it. */
const saveList = (fyo: Any) =>
  fyo.doc
    .getNewDoc('FctReturnChoice', {
      year: '2026',
      choice: 'fctContractors',
      value: JSON.stringify(['Contractor']),
      approverId: 'Owner',
      reason: 'test',
      actionId: 'x',
    } as Any)
    .sync();
/** VAT returns by the month, from this month on. */
const saveMonthly = (fyo: Any, from: string) =>
  fyo.doc
    .getNewDoc('TaxFilingChoice', {
      choice: 'vatFrequency',
      value: JSON.stringify([{ from, months: 1 }]),
      approverId: 'Owner',
    } as Any)
    .sync();
const calendarOf = async (fyo: Any, args: Any): Promise<Any> =>
  JSON.parse(
    JSON.stringify(
      await taxCalendar({ fyo } as Any, { horizon: '13weeks', ...args } as Any)
    )
  );
const line = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value);
const said = (r: Any) =>
  r.issues
    .filter((i: Any) => !i.code.startsWith('FCT_'))
    .map((i: Any) => [i.code, Number(i.vat), ...(i.notes ? ['notes'] : [])]);

/** Of 1331, what no return deducts and [22] is without (issue 391). */
const notDeducted = (r: Any) =>
  Number(r.indicators.find((i: Any) => i.id === '22').contractorVatNotDeducted);

test('298: VAT on imports counts as far as it is on input VAT', async (t) => {
  const c = await company();
  const M = 1000000;
  /** The bill; [24]; what is left out; the bank's half isn't asked here. */
  const cases: [string, [string, number][], number, number][] = [
    ['all in the cost', [['All in the cost', M]], 0, 0],
    ['with import duty', [['Duty and VAT in the cost', M]], 0, 0],
    ['partly in the cost', [['Most in the cost', M]], 20000, 0],
    [
      'all in the cost, beside the seller’s VAT',
      [
        ['All in the cost', M],
        ['VAT-10-IN', M],
      ],
      0,
      100000,
    ],
    [
      'partly in the cost, beside the seller’s VAT',
      [
        ['Most in the cost', M],
        ['VAT-10-IN', M],
      ],
      20000,
      100000,
    ],
    [
      'the same, with amounts that don’t divide',
      [
        ['Most in the cost', 1234567],
        ['VAT-10-IN', 7654321],
      ],
      24691,
      765432,
    ],
    [
      // The import's VAT is what 33312 has, 100,000.4, not half of 200,000.8.
      'an import beside the seller’s VAT, to the đồng',
      [
        ['Import', 1000004],
        ['VAT-10-IN', 1000004],
      ],
      100000,
      100001,
    ],
    [
      'all in the cost, beside an import',
      [
        ['All in the cost', M],
        ['Import', 2 * M],
      ],
      200000,
      0,
    ],
    [
      'partly in the cost, beside VAT held until payment',
      [
        ['Most in the cost', M],
        ['Held', M],
      ],
      20000,
      100000,
    ],
  ];
  let month = 0;
  const next = () => {
    month++;
    return `${2026 + Math.floor((month + 6) / 12)}-${String(
      ((month + 6) % 12) + 1
    ).padStart(2, '0')}`;
  };
  for (const [name, lines, own, left] of cases) {
    const at = next();
    const bill = await c.buy('Contractor', `${at}-05`, ...lines);
    const r = await c.read(at);
    t.equal(line(r, '24'), own, `${name}: [24]`);
    t.deepEqual(
      said(r),
      left ? [['CONTRACTOR_BILL_VAT', left]] : [],
      `${name}: what is said`
    );
    const later = next();
    await c.giveBack(bill, `${later}-05`);
    const back = await c.read(later);
    t.equal(line(back, '24'), 0 - own, `${name}: its debit note`);
    t.deepEqual(
      said(back),
      left ? [['CONTRACTOR_BILL_VAT', left, 'notes']] : [],
      `${name}: said of the note`
    );

    const free = next();
    await c.buy('Has an office here', `${free}-05`, ...lines);
    const kept = await c.read(free);
    t.equal(line(kept, '24'), own + left, `${name}: with no VAT withheld`);
    t.deepEqual(
      said(kept),
      left ? [['CONTRACTOR_OWN_VAT', left]] : [],
      `${name}: said, with no VAT withheld`
    );
  }
});

test('298: a line that owes more than it deducts', async (t) => {
  const c = await company();
  await c.buy('Has an office here', '2026-08-05', ['Owed twice', 1000000]);
  const r = await c.read('2026-08');
  t.equal(line(r, '24'), 100000);
  t.notOk(
    said(r).some(([code]: Any) => code === 'CONTRACTOR_OWN_VAT'),
    'nothing is left that they charge'
  );
});

test('298: [22] is without the seller’s VAT, whatever is in the cost', async (t) => {
  const c = await company();
  await c.buy('Contractor', '2026-07-05', ['VAT-10-IN', 5000000]);
  await c.buy('Contractor', '2026-07-06', ['All in the cost', 3000000]);
  await c.buy(
    'Contractor',
    '2026-07-07',
    ['Most in the cost', 1000000],
    ['VAT-10-IN', 2000000]
  );
  await c.buy('Contractor', '2026-07-08', ['Abroad', 4000000]);
  await c.buy('Contractor', '2026-07-09', ['Import', 6000000]);
  const r = await c.read('2026-08', { carriedForwardIn: undefined });
  t.equal(
    notDeducted(r),
    1100000,
    'and all of what they owe on 33311 themselves (issue 390)'
  );
});

test('298: what `changes` says of such bills', async (t) => {
  const c = await company();
  const { fyo } = c;
  const first = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-02-01'),
    accounts: [
      { account: c.acc('6422'), debit: fyo.pesa(1) },
      { account: c.acc('1111'), credit: fyo.pesa(1) },
    ],
  } as Any) as Any;
  await first.sync();
  await first.submit();
  await updatedAt(fyo);
  await contractorsAt(fyo);
  const M = 1000000;
  type Said = {
    /** [23] and [24], before and now. */
    v23?: [number, number];
    v24?: [number, number];
    causes: [string, number?][];
    effect: string | null;
  } | null;
  const cases: [[string, number][], Said][] = [
    [
      [['Import assets', M]],
      {
        v24: [0, 80000],
        causes: [['inputVat', 80000], ['reverseCharge']],
        effect: 'carried',
      },
    ],
    [
      [
        ['VAT-10-IN', M],
        ['Import assets', 2 * M],
      ],
      {
        v24: [0, 160000],
        causes: [['inputVat', 160000]],
        effect: 'carried',
      },
    ],
    [
      [['Assets', M]],
      {
        v23: [1100000, 1000000],
        causes: [['contractorVat']],
        effect: null,
      },
    ],
    [
      [['Held', M]],
      {
        v23: [1100000, 1000000],
        causes: [['contractorVat']],
        effect: null,
      },
    ],
    [
      [['Abroad', M]],
      { v23: [900000, 1000000], causes: [['reverseCharge']], effect: null },
    ],
    [
      [
        ['VAT-10-IN', M],
        ['Import', 2 * M],
      ],
      { v23: [2800000, 3000000], causes: [['reverseCharge']], effect: null },
    ],
    [
      [
        ['Assets', M],
        ['Import assets', 2 * M],
      ],
      {
        v23: [3100000, 3000000],
        v24: [0, 160000],
        causes: [['inputVat', 160000], ['contractorVat'], ['reverseCharge']],
        effect: 'carried',
      },
    ],
    [[['VAT-10-IN', M]], null],
    [[['Abroad assets', M]], null],
    [
      [
        ['Import assets', M],
        ['Abroad', 2 * M],
      ],
      {
        v23: [2800000, 3000000],
        v24: [0, 80000],
        causes: [['inputVat', 80000], ['reverseCharge']],
        effect: 'carried',
      },
    ],
    [
      [['All in the cost', M]],
      { v23: [1000000, 1100000], causes: [['reverseCharge']], effect: null },
    ],
  ];
  for (const [lines, want] of cases) {
    const bill = await c.buy('Contractor', '2026-08-05', ...lines);
    const { changes = null } = await c.read('2026-08');
    const name = lines.map(([tax]) => tax).join(' and ');
    const was = (id: string) => {
      const l = changes?.lines.find((x: Any) => x.id === id);
      return l ? [Number(l.before), Number(l.now)] : undefined;
    };
    t.deepEqual(
      changes && {
        v23: was('23'),
        v24: was('24'),
        causes: changes.causes.map((x: Any) => [
          x.why,
          ...(x.vat ? [Number(x.vat)] : []),
        ]),
        effect: changes.effect,
      },
      want && { v23: undefined, v24: undefined, ...want },
      name
    );
    if (changes) {
      t.ok(
        changes.causes.every((x: Any) => x.documents[0] === bill.name),
        `${name}: each cause names the bill`
      );
      t.notOk(
        /has changed: \./.test(changes.message),
        `${name}: with a reason`
      );
    }
    await bill.cancel();
  }
});

test('298: `changes` doesn’t name a bill whose value is the same', async (t) => {
  const c = await company();
  // The VAT held was in its value, the VAT on the import wasn't.
  await c.buy(
    'Contractor',
    '2026-08-05',
    ['Held', 1000000],
    ['Import', 1000000]
  );
  const own = await c.buy('NCC', '2026-08-06', ['Held', 3000000]);
  await updatedAt(c.fyo);
  const { changes } = await c.read('2026-08');
  t.deepEqual(
    changes.causes.map((x: Any) => [x.why, x.documents]),
    [['inputVat', [own.name]]]
  );
});

test('298: the tax calendar says what the return does', async (t) => {
  const c = await company();
  const { fyo } = c;
  const calendar = async (asOf: string) => {
    const r = await calendarOf(fyo, { asOf, vatFrequency: 'monthly' });
    const tie = r.ties.find((x: Any) => x.queue === 'vn-vat');
    const periods = (r.notByBank?.periods ?? []) as Any[];
    return {
      last43: r.obligations.some((o: Any) => /carriedForwardIn/.test(o.source)),
      off: periods
        .map((x: Any) => [x.period, Number(x.off)])
        .filter(([, vat]) => vat),
      vat: Object.fromEntries(
        r.obligations
          .filter((o: Any) => /^vn-vat-\d/.test(o.id))
          .map((o: Any) => [o.id.slice(7), Number(o.amount)])
      ),
      unpaid: Number(tie.unpaid),
      tie: [Number(tie.difference), tie.ties, Number(tie.contractorVat ?? 0)],
    };
  };
  const k = kit(c);
  /** A bill of five million and its VAT, and the cash for it. */
  const inCash = async (party: string, month: string) => {
    const { name } = await c.buy(party, `${month}-05`, ['VAT-10-IN', 5000000]);
    await k.entry(`${month}-10`, [
      {
        account: c.acc('331'),
        party,
        debit: '5500000',
        against: k.against(name as string),
      },
      { account: c.acc('1111'), credit: '5500000' },
    ]);
  };
  for (const month of ['08', '09']) {
    await c.sell(`2026-${month}-04`, 9000000);
    await c.buy('Contractor', `2026-${month}-06`, ['Import', 1000000]);
    await c.buy('Contractor', `2026-${month}-05`, ['VAT-10-IN', 5000000]);
    // Not on the owner's list, but marked: in use with those who are.
    await c.buy('Marked only', `2026-${month}-05`, ['VAT-10-IN', 1000000]);
    await inCash('Has an office here', `2026-${month}`);
  }
  // No list saved: the return leaves nothing out, and neither does this.
  const none = await calendar('2026-10-01');
  t.deepEqual(
    [none.unpaid, none.tie],
    [-600000, [0, true, 0]],
    'with no contractor in use'
  );
  t.notOk(none.last43, 'and the return is read as before');
  await saveList(fyo);
  const each = 900000 - 100000 - 500000;
  const off = ['2026-08', '2026-09'].map((period) => [period, 500000]);
  t.equal(
    line(await c.read('2026-09', { fctContractors: undefined }), '40'),
    each,
    'the return'
  );
  t.deepEqual(
    await calendar('2026-09-20'),
    {
      last43: false,
      off,
      vat: { '2026-08': each, '2026-09': each },
      unpaid: 2 * each,
      tie: [0, true, 1200000],
    },
    'while the month runs'
  );
  t.deepEqual(
    await calendar('2026-10-01'),
    {
      last43: true,
      off,
      vat: { '2026-08': each, '2026-09': each },
      unpaid: 2 * each,
      tie: [0, true, 1200000],
    },
    'and once it has ended'
  );
  // [22] is the last [43], as while the month ran; the books' would be
  // October's 3,000,000 too much.
  await c.buy('Contractor', '2026-10-05', ['VAT-10-IN', 30000000]);
  await c.buy('NCC', '2026-10-06', ['VAT-10-IN', 7000000]);
  await c.sell('2026-11-04', 40000000);
  // October's credit is inside November's figure.
  const after = {
    '2026-08': each,
    '2026-09': each,
    '2026-11': 3300000,
  };
  for (const asOf of ['2026-11-20', '2026-12-01']) {
    const { vat, tie } = await calendar(asOf);
    t.deepEqual(
      { vat, tie },
      { vat: after, tie: [0, true, 4200000] },
      `with a credit carried forward, on ${asOf}`
    );
  }
  // Not deducted, so cash can't lose it: the return's bank list, here too.
  await inCash('Contractor', '2026-11');
  t.deepEqual((await calendar('2026-12-01')).off, off, 'the bank list');
});

test('298: the calendar, with such a bill from before its first month', async (t) => {
  // The frequency is saved from August, so July is before the first month.
  const calendar = async (
    c: Any,
    asOf: string,
    figures: [string, number][],
    contractorVat: number,
    name: string
  ) => {
    const r = await calendarOf(c.fyo, { asOf });
    t.deepEqual(
      Object.fromEntries(
        [...r.obligations, ...r.credits]
          .filter((o: Any) => o.kind === 'VAT')
          .map((o: Any) => [o.id.replace('vn-vat-', ''), Number(o.amount)])
      ),
      Object.fromEntries(figures),
      `${name}: each month its own, on ${asOf}`
    );
    // What isn't seen is said, in the opening and the month still running.
    for (const o of r.obligations as Any[])
      if (o.kind === 'VAT' && /leaves out/.test(o.source))
        t.ok(
          /if an entry has taken a part of it off 1331 again without naming the contractor or the bill, this is too high by that part/.test(
            o.source
          ),
          `${name}: ${o.id}`
        );
    const tie = r.ties.find((x: Any) => x.queue === 'vn-vat');
    t.deepEqual(
      [Number(tie.difference), tie.ties, Number(tie.contractorVat)],
      [0, true, contractorVat],
      `${name}: the tie, on ${asOf}`
    );
  };

  const owed = await company();
  await saveList(owed.fyo);
  await owed.sell('2026-07-04', 2000000);
  await owed.buy('Contractor', '2026-07-05', ['VAT-10-IN', 5000000]);
  await owed.buy('Contractor', '2026-07-06', ['Abroad', 3000000]);
  // VAT withheld for the contractor, then paid in part and corrected in part:
  // foreign contractor tax, and none of it is in the opening.
  const entry = async (
    date: string,
    amount: number,
    debit: string,
    credit: string,
    withheld?: string
  ) => {
    const doc = owed.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: [
        {
          account: owed.acc(debit),
          ...(debit === '331' ? { party: 'Contractor' } : {}),
          debit: owed.fyo.pesa(amount),
        },
        { account: owed.acc(credit), credit: owed.fyo.pesa(amount) },
      ],
      ...(withheld
        ? { links: [{ linkedType: 'JournalEntry', linkedName: withheld }] }
        : {}),
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  };
  const withheld = await entry('2026-07-20', 50000, '331', '33311');
  await entry('2026-07-28', 30000, '33311', '1121', withheld);
  await entry('2026-07-29', 5000, '33311', '711', withheld);
  for (const month of ['08', '09']) {
    await owed.sell(`2026-${month}-04`, 9000000);
    // On 1331 and on 33311: the books' [22] has nothing more of it.
    await owed.buy('Contractor', `2026-${month}-06`, ['Abroad', 3000000]);
  }
  await saveMonthly(owed.fyo, '2026-08');
  // July's return deducts the 50,000 withheld, which nobody booked (issue 391).
  const opening: [string, number] = ['opening', 150000];
  const august: [string, number] = ['2026-08', 900000];
  // All on 1331: 33311 has the services' as foreign contractor tax.
  await calendar(owed, '2026-08-20', [opening, august], 1050000, 'owed');
  t.deepEqual(
    (await calendarOf(owed.fyo, { asOf: '2026-08-20' })).obligations
      .filter((o: Any) => /too high by that part/.test(o.source))
      .map((o: Any) => o.id),
    ['vn-vat-2026-08', 'vn-vat-opening'],
    'both say what they can’t see'
  );
  for (const asOf of ['2026-09-20', '2026-10-01'])
    await calendar(
      owed,
      asOf,
      [opening, august, ['2026-09', 900000]],
      1350000,
      'owed'
    );

  const credit = await company();
  await saveList(credit.fyo);
  await credit.buy('NCC', '2026-07-04', ['VAT-10-IN', 4000000]);
  await credit.buy('Contractor', '2026-07-05', ['VAT-10-IN', 5000000]);
  await credit.buy('Contractor', '2026-07-06', ['Abroad', 3000000]);
  await credit.sell('2026-08-04', 9000000);
  await credit.buy('Contractor', '2026-08-06', ['Abroad in the cost', 1000000]);
  await credit.sell('2026-09-04', 1000000);
  await saveMonthly(credit.fyo, '2026-08');
  await calendar(credit, '2026-08-20', [['2026-08', 500000]], 800000, 'credit');
  for (const asOf of ['2026-09-20', '2026-10-01'])
    await calendar(
      credit,
      asOf,
      [
        ['2026-08', 500000],
        ['2026-09', 100000],
      ],
      800000,
      'credit'
    );
  const own = await credit.read('2026-08', {
    carriedForwardIn: undefined,
    fctContractors: undefined,
  });
  t.equal(notDeducted(own), 800000, 'the return’s own [22] is without it');
  // A contractor for whom no VAT is withheld: what their bill puts on 33311
  // is no part of the VAT left out, so the books' [22] keeps it.
  const august22 = async () => {
    const { obligations } = await calendarOf(credit.fyo, {
      asOf: '2026-08-20',
    });
    return obligations
      .filter((o: Any) => o.id === 'vn-vat-2026-08')
      .map((o: Any) => Number(o.amount));
  };
  t.deepEqual(await august22(), [500000]);
  await credit.buy('Has an office here', '2026-07-07', ['Abroad', 1000000]);
  t.deepEqual(await august22(), [500000], 'as before that bill');
});

test('298: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
