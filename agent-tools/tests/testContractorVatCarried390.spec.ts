/**
 * Issue 390: VAT withheld for a foreign contractor and still on 33311 isn't
 * the company's own: [22] from the books and the tax calendar leave it out,
 * and both say when an entry that names nobody counts as its payment.
 * Synthetic companies; the cases are the readers' (plan-390).
 */
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { taxCalendar } from '../finance/taxCalendar';
import { setFctTermsByOwner } from '../fctTermsOwner';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { Any, closeAll, make } from './vatCompany287';
import { at, carriedAt, updatedAt } from './vatReturnMoment';

const T = 1000;
type Row = [code: string, amount: number, party?: string];

const company = async () => {
  const c = await make(
    'tt133',
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { fyo } = c;
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Assets',
      details: [{ account: c.acc('1332'), rate: 10 }],
    } as Any)
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Abroad',
      details: [
        { account: c.acc('1331'), rate: 10 },
        { account: c.acc('33311'), rate: -10 },
      ],
    } as Any)
    .sync();
  for (const [name, fctVatGroup] of [
    ['Contractor', 'services'],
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
    tax: string,
    vat: number
  ): Promise<string> => {
    const sale = schemaName === 'SalesInvoice';
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      account: c.acc(sale ? '131' : '331'),
      date: dateFromISO(`2026-${date}`),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: fyo.pesa(vat * 10 * T),
          tax,
          account: c.acc(sale ? '5111' : '6422'),
        },
      ],
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc.name;
  };
  /** By their VAT, in thousands. */
  const buy = (date: string, vat: number, party = 'NCC', tax = 'VAT-10-IN') =>
    invoice('PurchaseInvoice', party, date, tax, vat);
  const sell = (date: string, vat: number, tax = 'VAT-10-OUT') =>
    invoice('SalesInvoice', 'KH', date, tax, vat);
  const post = async (
    date: string,
    rows: Row[],
    link?: [string, string],
    entryType = 'Journal Entry'
  ): Promise<string> => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType,
      date: dateFromISO(`2026-${date}`),
      accounts: rows.map(([code, amount, party]) => ({
        account: code === 'Consulting' ? code : c.acc(code),
        ...(party ? { party } : {}),
        ...(amount > 0
          ? { debit: fyo.pesa(amount * T) }
          : { credit: fyo.pesa(-amount * T) }),
      })),
      ...(link
        ? { links: [{ linkedType: link[0], linkedName: link[1] }] }
        : {}),
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc.name;
  };
  /**
   * Pays an invoice with VAT held until then, which moves it to 33311; below
   * zero, a note paid back, which moves it off.
   */
  const settle = async (
    date: string,
    total: number,
    invoiced: string,
    schemaName = 'SalesInvoice'
  ) => {
    const sale = schemaName === 'SalesInvoice';
    const [bank, party] =
      total > 0 === sale ? ['debit', 'credit'] : ['credit', 'debit'];
    const amount = fyo.pesa(Math.abs(total) * T);
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(`2026-${date}`),
      accounts: [
        {
          account: c.acc(sale ? '131' : '331'),
          party: sale ? 'KH' : 'NCC',
          [party]: amount,
          referenceType: schemaName,
          referenceName: invoiced,
        },
        { account: c.acc('1121'), [bank]: amount },
      ],
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
  };
  /** A debit or credit note for a whole invoice. */
  const giveBack = async (
    date: string,
    invoiced: string,
    schemaName = 'PurchaseInvoice'
  ) => {
    const doc = (await fyo.doc.getDoc(schemaName, invoiced)) as Any;
    const note = withReturnReason(await doc.getReturnDoc()) as Any;
    await note.set('date', dateFromISO(`2026-${date}`));
    await note.sync();
    await note.submit();
    return note.name as string;
  };
  const withhold = (date: string, vat: number, party = 'Contractor') =>
    post(date, [
      ['331', vat, party],
      ['33311', -vat],
    ]);
  /** Takes VAT off 33311; without a link it names nobody. */
  const take = (
    date: string,
    vat: number,
    link?: [string, string],
    credit = '1121'
  ) =>
    post(
      date,
      [
        ['33311', vat],
        [credit, -vat],
      ],
      link
    );
  const save = (names: string[], year = '2026') =>
    fyo.doc
      .getNewDoc('FctReturnChoice', {
        year,
        choice: 'fctContractors',
        value: JSON.stringify(names),
        approverId: 'Owner',
        reason: 'test',
        actionId: 'x',
      } as Any)
      .sync();
  const files = (from: string, months: number, later: Any[] = []) =>
    fyo.doc
      .getNewDoc('TaxFilingChoice', {
        choice: 'vatFrequency',
        value: JSON.stringify([{ from, months }, ...later]),
        approverId: 'Owner',
      } as Any)
      .sync();
  const read = async (period: string, more: Any = {}) =>
    (await invokeAgentTool(fyo, 'get_vat_return', { period, ...more }))
      .result as Any;
  const calendar = async (asOf: string): Promise<Any> =>
    JSON.parse(
      JSON.stringify(
        await taxCalendar(
          { fyo } as Any,
          { horizon: '13weeks', asOf: `2026-${asOf}` } as Any
        )
      )
    );
  return {
    ...c,
    buy,
    sell,
    post,
    withhold,
    giveBack,
    settle,
    take,
    save,
    files,
    read,
    calendar,
  };
};
type Books = Awaited<ReturnType<typeof company>>;

const line22 = (r: Any) => r.indicators.find((i: Any) => i.id === '22');
const thousands = (v: unknown) => Number(v) / T;
const issue = (r: Any, code: string) =>
  r.issues.find((i: Any) => i.code === code);
/** [22]; what it leaves out; and the entries that count as contractors' VAT. */
const carried = (r: Any) => {
  const { value, contractorVatLeftOut } = line22(r);
  const unnamed = issue(r, 'CONTRACTOR_TAX_PAYMENT_UNNAMED');
  return [
    thousands(value),
    contractorVatLeftOut === undefined ? 0 : thousands(contractorVatLeftOut),
    ...(unnamed ? [unnamed.entries, thousands(unnamed.amount)] : []),
  ];
};
const voucher = (name: string): [string, string] => ['JournalEntry', name];

test('390: [22] from the books, by how the VAT was paid', async (t) => {
  const cases: [string, (c: Books) => Promise<[string, unknown[]][]>][] = [
    [
      'the issue’s: withheld in July, paid with a link in August',
      async (c) => {
        await c.buy('07-05', 710);
        const v = await c.withhold('07-20', 320);
        await c.take('08-10', 320, voucher(v));
        return [
          ['2026-08', [710, 320]],
          ['2026-09', [710, 0]],
        ];
      },
    ],
    [
      'paid by an entry that names nobody',
      async (c) => {
        await c.buy('07-05', 710);
        await c.withhold('07-20', 320);
        const paid = await c.take('08-10', 320);
        return [
          ['2026-08', [710, 320]],
          ['2026-09', [710, 0, [paid], 320]],
        ];
      },
    ],
    [
      'the company’s own VAT, paid in the ordinary way',
      async (c) => {
        await c.sell('07-05', 500);
        await c.withhold('07-20', 320);
        await c.take('08-20', 500);
        await c.buy('08-25', 700);
        return [['2026-09', [700, 320]]];
      },
    ],
    [
      'paid before the voucher',
      async (c) => {
        await c.buy('07-05', 710);
        const paid = await c.take('08-03', 320);
        await c.withhold('08-05', 320);
        return [['2026-09', [710, 0, [paid], 320]]];
      },
    ],
    [
      'not from the bank: an employee paid it',
      async (c) => {
        await c.buy('07-05', 710);
        await c.withhold('07-20', 320);
        const paid = await c.take('08-10', 320, undefined, '3388');
        return [['2026-09', [710, 0, [paid], 320]]];
      },
    ],
    [
      'one slip for both, linked to the voucher',
      async (c) => {
        await c.sell('07-05', 500);
        const v = await c.withhold('07-20', 320);
        await c.take('08-15', 820, voucher(v));
        await c.buy('08-20', 700);
        await c.withhold('08-25', 40);
        const paid = await c.take('09-10', 40);
        return [
          ['2026-09', [700, 40]],
          ['2026-10', [700, 0, [paid], 40]],
        ];
      },
    ],
    [
      'own VAT paid two months late, after a credit',
      async (c) => {
        await c.sell('07-05', 500);
        await c.buy('08-05', 700);
        await c.withhold('08-20', 320);
        await c.take('09-20', 500);
        return [['2026-10', [700, 320]]];
      },
    ],
    [
      'set off against 1331 with VAT withheld still open',
      async (c) => {
        await c.sell('07-05', 500);
        await c.buy('07-06', 710);
        await c.withhold('07-20', 320);
        await c.take('07-31', 500, undefined, '1331');
        return [['2026-08', [210, 320]]];
      },
    ],
    [
      'more paid than withheld: no credit for [22]',
      async (c) => {
        await c.buy('07-05', 710);
        const v = await c.withhold('07-20', 320);
        await c.take('08-10', 350, voucher(v));
        return [['2026-09', [710, -30]]];
      },
    ],
    [
      'no VAT withheld: their bill counts once it is paid, beside another’s',
      async (c) => {
        await c.buy('07-05', 710);
        const bill = await c.buy('07-06', 100, 'Has an office here', 'Abroad');
        await c.withhold('07-20', 320);
        await c.take('08-10', 100, ['PurchaseInvoice', bill]);
        return [
          ['2026-08', [710, 320]],
          ['2026-09', [810, 320]],
        ];
      },
    ],
    [
      'but a voucher that withheld VAT for them stays theirs',
      async (c) => {
        await c.buy('07-05', 710);
        await c.withhold('07-20', 320, 'Has an office here');
        return [['2026-08', [710, 320]]];
      },
    ],
  ];
  for (const [name, make] of cases) {
    const c = await company();
    for (const [period, expected] of await make(c))
      t.deepEqual(
        carried(await c.read(period)),
        expected,
        `${name}: ${period}`
      );
  }
});

test('390: by the filing period, not the month', async (t) => {
  const c = await company();
  await c.sell('07-05', 500);
  await c.withhold('08-01', 320);
  const paid = await c.take('08-10', 320);
  await c.buy('09-05', 600);
  // July isn't due yet for a company that files by quarter.
  const expected = [100, 0, [paid], 320];
  t.deepEqual(carried(await c.read('2026-Q4')), expected, 'as asked');
  await c.files('2026-07', 3);
  t.deepEqual(carried(await c.read('2026-Q4')), expected, 'as saved');
  t.deepEqual(
    carried(await c.read('2026-10')),
    expected,
    'also when a month is asked for'
  );
});

test('390: a contractor at any time', async (t) => {
  const c = await company();
  await c.buy('07-05', 710);
  await c.withhold('07-20', 320);
  const off = () =>
    setFctTermsByOwner(
      c.fyo,
      { party: 'Contractor', foreignContractor: false } as Any,
      { approverId: 'Owner', approverKind: 'human', reason: 'test' } as Any
    );
  await off();
  t.deepEqual(
    carried(await c.read('2026-08')),
    [710, 320],
    'the mark taken off later changes no past figure'
  );
  const d = await company();
  const party = (await d.fyo.doc.getDoc('Party', 'Contractor')) as Any;
  await d.buy('07-05', 710);
  await d.withhold('07-20', 320);
  await d.save(['Contractor']);
  await d.save([]);
  await party.setAndSync({ foreignContractor: false });
  t.deepEqual(carried(await d.read('2026-08')), [710, 320], 'nor off the list');
  const e = await company();
  await e.fyo.doc
    .getNewDoc('Party', {
      name: 'Named only',
      role: 'Supplier',
      defaultAccount: e.acc('331'),
    } as Any)
    .sync();
  await e.buy('07-05', 710);
  await e.withhold('07-20', 320, 'Named only');
  t.deepEqual(carried(await e.read('2026-08')), [390, 0], 'no contractor');
  t.deepEqual(
    carried(
      await e.read('2026-08', {
        fctContractors: [
          {
            party: 'Named only',
            vatGroup: 'services',
            citLine: 'services',
            priceIncludesTax: true,
          },
        ],
      })
    ),
    // Issue 391: and July's return deducts it, though nobody booked it.
    [1030, 320],
    'named by the caller'
  );
});

test('390: what the return says', async (t) => {
  const c = await company();
  await at('2026-07-06T03:00:00.000Z', () => c.buy('07-05', 710));
  await c.withhold('07-20', 320);
  const paid = await c.take('08-10', 200);
  const WAS = 'CONTRACTOR_TAX_WAS_IN_22';
  const UNNAMED = 'CONTRACTOR_TAX_PAYMENT_UNNAMED';
  await carriedAt(c.fyo);
  const august = await c.read('2026-08');
  const was = issue(august, WAS);
  t.deepEqual([was.before, was.now].map(thousands), [390, 710]);
  t.match(
    was.message,
    /0\.4\.58 and earlier .* took off 320000\.00 of VAT withheld .* not yet paid\./
  );
  t.match(was.message, /the first such period first/);
  t.match(
    was.message,
    /as first filed .*supplementary return has been filed since/
  );
  t.notOk(august.changes, 'and no invoice is blamed for it');
  t.notOk(issue(august, UNNAMED), 'the payment came later');
  const september = await c.read('2026-09');
  const unnamed = issue(september, UNNAMED);
  t.deepEqual([unnamed.entries, thousands(unnamed.amount)], [[paid], 200]);
  t.match(unnamed.message, /the tax payment slip says which tax it was/);
  t.match(unnamed.message, /The entries themselves don't need to change/);
  t.deepEqual(
    [
      issue(september, WAS).before,
      issue(september, WAS).now,
      line22(september).value,
    ].map(thousands),
    [590, 710, 710]
  );
  const stated = await c.read('2026-09', { carriedForwardIn: '700000' });
  t.notOk(issue(stated, WAS) || issue(stated, UNNAMED), 'not when stated');
  t.equal(thousands(line22(stated).fromLedger), 710, 'the books’ beside it');
  t.doesNotMatch(line22(september).caveat, /but no entry put on 1331/);
  t.match(line22(september).caveat, /beyond what was due/);
  await carriedAt(c.fyo, '2026-08-15T05:00:00.000Z');
  t.ok(issue(await c.read('2026-08'), WAS), 'updated in August: August');
  t.notOk(issue(await c.read('2026-09'), WAS), 'nor in a period begun since');

  const d = await company();
  await d.buy('07-05', 710);
  await d.withhold('07-20', 320);
  await d.take('08-01', 320);
  await d.buy('08-05', 80, 'NCC', 'Assets');
  t.notOk(issue(await d.read('2026-08'), WAS), 'not in a new file');
  await carriedAt(d.fyo);
  await updatedAt(d.fyo);
  const first = await d.read('2026-08');
  t.deepEqual(carried(first), [710, 320], 'paid on the period’s first day');
  t.ok(first.changes, 'an invoice changed August by issue 291’s rules');
  t.deepEqual(
    [
      first.changes.carriedForwardChanged,
      first.changes.lines.some((l: Any) => l.id === '22'),
    ],
    [undefined, false],
    'but it isn’t blamed for [22]'
  );
  // Issue 391: nor for what is withheld and not on 1331.
  const added = await company();
  await added.save(['Contractor']);
  await added.withhold('07-20', 320);
  await added.buy('08-05', 80, 'NCC', 'Assets');
  await updatedAt(added.fyo);
  const august391 = await added.read('2026-08');
  t.deepEqual(
    [
      carried(august391)[0],
      august391.changes.lines.some((l: Any) => l.id === '22'),
    ],
    [320, false],
    'nor for VAT that nobody booked'
  );

  const owes = await company();
  await owes.sell('07-05', 900);
  await owes.withhold('07-20', 320);
  const both = await owes.take('08-10', 1000);
  await carriedAt(owes.fyo);
  const r = await owes.read('2026-08');
  t.deepEqual(carried(r), [0, 320], 'a company that owes VAT carries nothing');
  t.notOk(issue(r, WAS), 'so nothing was lower');
  t.deepEqual(
    carried(await owes.read('2026-09')),
    [0, 220, [both], 100],
    'and 100 of 1,000 was the contractor’s'
  );
  await owes.sell('08-25', 500);
  t.deepEqual(
    carried(await owes.read('2026-09')),
    [0, 220],
    'nothing to say where [22] is 0 either way'
  );
});

test('390: the calendar and the return are one', async (t) => {
  const unpaid = (r: Any, queue: string) =>
    r.obligations
      .filter((o: Any) => o.queue === queue)
      .reduce((n: number, o: Any) => n + thousands(o.unpaid), 0);
  /** Own and contractors' VAT still to pay, and what is paid too much. */
  const open = (r: Any) => [
    unpaid(r, 'vn-vat'),
    unpaid(r, 'vn-fct'),
    r.overpaid.reduce((n: number, o: Any) => n + thousands(o.amount), 0),
  ];
  const own = (r: Any) =>
    Object.fromEntries(
      [...r.obligations, ...r.credits]
        .filter((o: Any) => o.kind === 'VAT')
        .map((o: Any) => [o.id.replace('vn-vat-', ''), thousands(o.amount)])
    );
  const even = (r: Any, name: string) =>
    t.deepEqual(
      r.ties
        .filter((x: Any) => /^vn-(vat|fct)$/.test(x.queue))
        .filter((x: Any) => !x.ties || Number(x.difference)),
      [],
      `${name}: the ties hold`
    );
  // core-dev's: a bill with as much on 1331 as on 33311, paid or not.
  for (const paid of [true, false]) {
    const c = await company();
    await c.save(['Contractor']);
    const bill = await c.buy('08-05', 10, 'Contractor', 'Abroad');
    if (paid) await c.take('08-20', 10, ['PurchaseInvoice', bill]);
    await c.sell('09-05', 100);
    await c.sell('10-05', 50);
    await c.files('2026-09', 1);
    const name = paid ? 'paid' : 'not paid';
    for (const [asOf, expected] of [
      ['09-20', { '2026-09': 100 }],
      ['10-01', { '2026-09': 100 }],
      ['10-20', { '2026-09': 100, '2026-10': 50 }],
      ['11-01', { '2026-09': 100, '2026-10': 50 }],
    ] as const) {
      const r = await c.calendar(asOf);
      t.deepEqual(own(r), expected, `${name}, on ${asOf}`);
      even(r, `${name}, on ${asOf}`);
    }
  }
  // The issue's, by how it was paid; August sells for 1,320 of VAT. July's
  // return deducts the 320 (issue 391), so its [43] is 1,030.
  for (const [name, pay, open] of [
    ['open', null, 320],
    ['named', 'link', 0],
    ['unnamed', 'none', 0],
    ['not from the bank', 'employee', 0],
  ] as const) {
    const c = await company();
    await c.save(['Contractor']);
    await c.buy('07-05', 710);
    const v = await c.withhold('07-20', 320);
    if (pay)
      await c.take(
        '08-10',
        320,
        pay === 'link' ? voucher(v) : undefined,
        pay === 'employee' ? '3388' : '1121'
      );
    await c.sell('08-15', 1320);
    await c.sell('09-15', 200);
    await c.files('2026-08', 1);
    const back = thousands(
      (await c.read('2026-08')).indicators.find((i: Any) => i.id === '40').value
    );
    t.equal(back, 290, `${name}: the return`);
    for (const [asOf, expected] of [
      ['08-20', { '2026-08': 290 }],
      ['09-01', { '2026-08': 290 }],
      ['09-20', { '2026-08': 290, '2026-09': 200 }],
    ] as const) {
      const r = await c.calendar(asOf);
      t.deepEqual(own(r), expected, `${name}, on ${asOf}`);
      even(r, `${name}, on ${asOf}`);
      const fct = r.obligations.filter((o: Any) => o.queue === 'vn-fct');
      t.equal(
        fct.reduce((n: number, o: Any) => n + thousands(o.unpaid), 0),
        open,
        `${name}, on ${asOf}: the contractor’s still open`
      );
      const said = issue(r, 'FCT_VAT_PAYMENT_UNNAMED');
      t.deepEqual(
        said ? [said.countedAs, thousands(said.amount)] : null,
        pay === 'none' || pay === 'employee' ? ['contractors', 320] : null,
        `${name}, on ${asOf}: said`
      );
      if (said)
        t.match(
          said.message,
          /Ask the owner what the tax payment slip says\. If it was the company’s own VAT, that VAT is paid already.*don’t tell the owner to pay it again/,
          `${name}, on ${asOf}: not to be paid twice`
        );
    }
  }
  // An entry that isn't a payment is a correction, once: also in a month that
  // is still running, the contractor's by a link and the company's own.
  for (const linked of [true, false]) {
    const d = await company();
    await d.files('2026-08', 1);
    const v = await d.withhold('08-02', 320);
    if (linked) await d.take('08-10', 320, voucher(v), '3388');
    else {
      await d.sell('07-05', 100);
      await d.take('08-10', 100, undefined, '3388');
    }
    await d.sell('08-15', 1000);
    for (const asOf of ['08-20', '09-01']) {
      const name = `${linked ? 'theirs' : 'own'} corrected, on ${asOf}`;
      const r = await d.calendar(asOf);
      t.equal(own(r)['2026-08'], 1000, name);
      even(r, name);
    }
  }
  // core-dev: paid in July, withheld in August. A return for August that reads
  // only up to July would have it as the company's own, paid too much.
  const early = await company();
  await early.files('2026-07', 1);
  await early.buy('07-05', 710);
  const ahead = await early.take('07-20', 320);
  await early.withhold('08-10', 320);
  await early.sell('08-15', 1000);
  await carriedAt(early.fyo);
  const august = await early.read('2026-08');
  t.deepEqual(
    carried(august),
    [710, -320, [ahead], 320],
    'paid before the voucher, over the period’s start: the return'
  );
  const was = issue(august, 'CONTRACTOR_TAX_WAS_IN_22');
  t.deepEqual(
    [was?.higher, thousands(was?.before), thousands(was?.now)],
    [true, 1030, 710],
    'it was higher before'
  );
  t.match(
    String(was?.message),
    /beyond what was withheld by then.*with the higher figure, too little VAT/,
    'and says so'
  );
  // Never withheld at all: more was paid for them than the voucher says.
  const over = await company();
  await over.buy('07-05', 710);
  await over.take('07-28', 320, voucher(await over.withhold('07-20', 100)));
  await carriedAt(over.fyo);
  const most = issue(await over.read('2026-08'), 'CONTRACTOR_TAX_WAS_IN_22');
  t.deepEqual(
    [most?.higher, thousands(most?.before), thousands(most?.now)],
    [true, 930, 710],
    'paid too much for them: higher before as well'
  );
  for (const asOf of ['08-20', '09-10']) {
    const r = await early.calendar(asOf);
    t.equal(own(r)['2026-08'], 290, `and the calendar on ${asOf}`);
    even(r, `paid before the voucher, on ${asOf}`);
  }
  // On a day before the voucher the calendar doesn't know of it: its own [22]
  // goes to the return, which does.
  const late = await company();
  await late.files('2026-07', 1);
  await late.buy('07-05', 710);
  await late.take('07-20', 320);
  await late.sell('08-15', 1000);
  await late.withhold('09-20', 320);
  even(await late.calendar('09-10'), 'before a voucher of a later day');
  const eve = await late.calendar('09-19');
  even(eve, 'the day before the voucher');
  t.notOk(
    issue(eve, 'FCT_VAT_PAYMENT_UNNAMED'),
    'that day it isn’t known as a contractor’s'
  );
  // Months before the first saved stretch go by its kind, not by what is asked:
  // July's own VAT isn't due before the quarter ends.
  const quarters = await company();
  await quarters.files('2026-10', 3);
  await quarters.sell('07-05', 500);
  await quarters.withhold('08-01', 320);
  const inQuarter = await quarters.take('08-10', 320);
  await quarters.buy('08-25', 600);
  t.deepEqual(
    carried(await quarters.read('2026-09')),
    [100, 0, [inQuarter], 320],
    'before the first saved period'
  );
  // By quarter until June, by month since: July's own VAT was due in August.
  const changed = await company();
  await changed.files('2026-01', 3, [{ from: '2026-07', months: 1 }]);
  await changed.sell('07-05', 500);
  await changed.withhold('08-01', 320);
  await changed.take('08-10', 320);
  await changed.buy('08-25', 600);
  t.deepEqual(
    carried(await changed.read('2026-09')),
    // Issue 435: 180 of July's own 500 is unpaid, and takes nothing off.
    [600, 320],
    'each month by its own saved period'
  );
  // Issue 435: July's own 500 is unpaid. Whose the payment was changes no
  // credit, so nothing says that [22] is too low by it.
  const unnamed = await company();
  await unnamed.files('2026-07', 1);
  await unnamed.sell('07-05', 500);
  await unnamed.withhold('07-06', 320);
  await unnamed.take('07-20', 320);
  await unnamed.buy('08-25', 900);
  const whole = await unnamed.read('2026-09');
  t.equal(carried(whole)[0], 900, 'the whole credit');
  t.notOk(issue(whole, 'CONTRACTOR_TAX_PAYMENT_UNNAMED'), 'and no more');
  // A debit note of their bill pays nothing, though July's own VAT is due.
  const taken = await company();
  await taken.sell('07-05', 500);
  const theirBill = await taken.buy('07-20', 100, 'Contractor', 'Abroad');
  await taken.take('08-01', 100, ['PurchaseInvoice', theirBill]);
  await taken.giveBack('08-10', theirBill);
  t.equal(
    carried(await taken.read('2026-09'))[1],
    -100,
    'a debit note only takes its own bill back'
  );
  // The verifier's: a bill of theirs with VAT on 1331, which the return leaves
  // out. July's own VAT is paid as the return says it.
  for (const linked of [false, true]) {
    const name = `their bill on 1331, ${linked ? 'paid' : 'not paid'}`;
    const c = await company();
    await c.save(['Contractor']);
    await c.files('2026-07', 1);
    await c.sell('07-05', 500);
    await c.buy('07-06', 200, 'Contractor');
    const v = await c.withhold('08-05', 320);
    if (linked) await c.take('08-15', 320, voucher(v));
    await c.take('08-20', 500);
    if (linked) await c.withhold('08-24', 150);
    const r = await c.calendar('08-25');
    t.deepEqual(open(r), [0, linked ? 150 : 320, 0], name);
    t.notOk(
      issue(r, 'FCT_VAT_PAYMENT_UNNAMED')?.countedAs === 'contractors',
      `${name}: none of it is the contractor’s`
    );
    even(r, name);
    // Issue 391: without the 200, and with what August's return deducts.
    t.deepEqual(
      carried(await c.read('2026-09')),
      [linked ? 470 : 320, linked ? 150 : 320],
      `${name}: the return`
    );
  }
  // With no contractor in use that VAT is deducted, so 300 was due in July.
  const none = await company();
  await none.files('2026-07', 1);
  await none.sell('07-05', 500);
  await none.buy('07-06', 200, 'Contractor');
  await none.withhold('08-05', 320);
  await none.take('08-20', 300);
  const both = await none.take('08-21', 320);
  t.deepEqual(
    carried(await none.read('2026-09')),
    [0, 0, [both], 320],
    'none in use: their bill is deducted'
  );
  // Taken off 1331 again, or set off: it still makes nothing due.
  for (const [name, rows, pay, [left, counted]] of [
    [
      'taken off',
      [
        ['6422', 200],
        ['1331', -200],
      ],
      500,
      [0, 320],
    ],
    [
      'set off',
      [
        ['33311', 200],
        ['1331', -200],
      ],
      300,
      [200, 120],
    ],
  ] as [string, Row[], number, number[]][]) {
    // August's [43]: 320 withheld, whatever is still to pay for July.
    const c = await company();
    await c.save(['Contractor']);
    await c.files('2026-07', 1);
    await c.sell('07-05', 500);
    await c.buy('07-06', 200, 'Contractor');
    await c.post('07-31', rows);
    await c.withhold('08-05', 320);
    await c.take('08-20', pay);
    const theirs = await c.take('08-21', 320);
    t.deepEqual(
      carried(await c.read('2026-09')),
      [320, left, [theirs], counted],
      `${name}: [22] isn’t too high`
    );
  }
  // The verifier's: set off at the month's end by both balances. The calendar
  // and the return ask for 200, which are paid; nobody is asked twice.
  for (const setOff of [300, 500])
    for (const linked of [false, true]) {
      const name = `${setOff} set off${linked ? ', theirs paid by name' : ''}`;
      const c = await company();
      await c.save(['Contractor']);
      await c.files('2026-07', 1);
      await c.sell('07-05', 500);
      await c.buy('07-06', 300);
      await c.buy('07-07', 200, 'Contractor');
      await c.post('07-31', [
        ['33311', setOff],
        ['1331', -setOff],
      ]);
      const first = await c.withhold('08-05', 320);
      if (linked) await c.take('08-18', 320, voucher(first));
      t.deepEqual(own(await c.calendar('08-19')), { '2026-07': 200 }, name);
      await c.take('08-20', 200);
      const paid = await c.calendar('08-25');
      t.deepEqual(
        open(paid),
        [0, linked ? 0 : 320, 0],
        `${name}: July is paid, on 25 August`
      );
      t.notOk(
        paid.issues.some(
          (x: Any) =>
            x.code === 'FCT_VAT_PAYMENT_UNNAMED' && x.countedAs !== 'own'
        ),
        `${name}: none of it was the contractor’s`
      );
      if (linked) await c.withhold('09-10', 150);
      const r = await c.read('2026-10');
      t.deepEqual(
        carried(r),
        // Issue 391: 200 less of theirs on 1331, and what August deducts.
        [linked ? 470 : 320, linked ? 150 : 320],
        `${name}: [22], and the return says the same of the entries`
      );
      t.deepEqual(
        open(await c.calendar('09-25')),
        [0, linked ? 150 : 320, 0],
        `${name}: on 25 September`
      );
    }
  // What is set off is the VAT that the return deducts, first.
  const some = await company();
  await some.save(['Contractor']);
  await some.files('2026-07', 1);
  await some.sell('07-05', 500);
  await some.buy('07-06', 200, 'Contractor');
  await some.buy('07-07', 300);
  await some.post('07-31', [
    ['33311', 300],
    ['1331', -300],
  ]);
  await some.withhold('08-05', 320);
  await some.take('08-20', 200);
  t.deepEqual(
    carried(await some.read('2026-09')),
    [320, 320],
    'set off as the return has it: 200 was due'
  );

  // The verifier's: an opening entry by hand says of nothing whose it was.
  for (const party of ['Contractor', 'NCC']) {
    const c = await company();
    await c.files('2026-07', 1);
    await c.post(
      '06-30',
      [
        ['1331', 700],
        ['1121', 9000],
        ['33311', -500],
        ['331', -2000, party],
        ['4111', -7200],
      ],
      undefined,
      'Opening Entry'
    );
    await c.sell('07-05', 1000);
    const r = await c.read('2026-07');
    t.deepEqual(carried(r), [200, 0], `opening entry with ${party}: [22]`);
    const cal = await c.calendar('08-01');
    t.deepEqual(open(cal), [800, 0, 0], `opening entry with ${party}`);
    even(cal, `opening entry with ${party}`);
  }
  // What it debits goes by what was due, as in any other entry.
  const debit = await company();
  await debit.buy('06-29', 10);
  await debit.withhold('06-30', 320);
  await debit.post(
    '06-30',
    [
      ['33311', 50],
      ['4111', -50],
    ],
    undefined,
    'Opening Entry'
  );
  t.deepEqual(
    carried(await debit.read('2026-07')).slice(0, 2),
    [10, 270],
    'an opening entry with VAT paid'
  );
  // finance-architect's: 320 withheld is off 33311 again, 1331 holds 710.
  type Off = (b: Books) => Promise<unknown>;
  const cases: [string, Off][] = [
    ['written off', (b) => b.take('07-20', 320, undefined, '711')],
    [
      'given back to the contractor but for 20',
      (b) =>
        b.post('07-20', [
          ['33311', 320],
          ['331', -300, 'Contractor'],
          ['711', -20],
        ]),
    ],
    [
      'paid in one line with a customer’s refund',
      (b) =>
        b.post('07-20', [
          ['33311', 320],
          ['131', 50, 'KH'],
          ['1121', -370],
        ]),
    ],
    [
      'paid before the books began',
      (b) =>
        b.post(
          '06-30',
          [
            ['33311', 320],
            ['4111', -320],
          ],
          undefined,
          'Opening Entry'
        ),
    ],
  ];
  for (const [name, off] of cases) {
    const b = await company();
    await b.files('2026-07', 1);
    await b.buy('07-05', 710);
    await b.withhold('07-10', 320);
    await off(b);
    t.deepEqual(
      carried(await b.read('2026-08')).slice(0, 2),
      [710, 0],
      `${name}: [22]`
    );
    const cal = await b.calendar('08-10');
    t.deepEqual(open(cal), [0, 0, 0], name);
    even(cal, name);
  }
  // A sale taken back is the company's own.
  const undone = await company();
  await undone.files('2026-07', 1);
  await undone.buy('07-05', 610);
  await undone.withhold('07-10', 320);
  await undone.post('07-20', [
    ['5111', 1000],
    ['33311', 100],
    ['131', -1100, 'KH'],
  ]);
  t.deepEqual(
    carried(await undone.read('2026-08')),
    [710, 320],
    'a sale taken back pays nobody'
  );
  // A receivable credited is no sale: here it pays what they are owed.
  const against = await company();
  await against.buy('07-05', 710);
  await against.post('07-10', [
    ['331', 1000, 'Contractor'],
    ['33311', -320],
    ['131', -680, 'KH'],
  ]);
  t.deepEqual(
    carried(await against.read('2026-08')),
    [710, 320],
    'set off against a customer’s debt'
  );
  // Revenue on an account of the company's own, without a number.
  const unnumbered = await company();
  await unnumbered.fyo.doc
    .getNewDoc('Account', {
      name: 'Consulting',
      rootType: 'Income',
      accountType: 'Income Account',
      parentAccount: unnumbered.acc('511'),
    } as Any)
    .sync();
  await unnumbered.withhold('07-10', 320);
  await unnumbered.post('07-20', [
    ['1121', 1100],
    ['Consulting', -1000],
    ['33311', -100],
    ['6422', 90],
    ['331', -90, 'Contractor'],
  ]);
  t.deepEqual(
    carried(await unnumbered.read('2026-08')),
    [0, 320],
    'revenue on an account under 511'
  );
  // Each year's bills go by the contractors saved for that year.
  const years = await company();
  await years.save([]);
  await years.save(['Contractor'], '2027');
  await years.files('2026-07', 1);
  await years.sell('07-05', 500);
  await years.buy('07-06', 200, 'Contractor');
  await years.withhold('08-05', 320);
  await years.take('08-20', 500);
  t.deepEqual(
    carried(await years.read('2027-02')).slice(0, 2),
    [0, 120],
    'the bill of 2026 was deducted'
  );
  // Other sales beside a contractor's cost.
  for (const [name, rows] of [
    [
      'billed before it is earned',
      [
        ['1121', 1100],
        ['3387', -1000],
      ],
    ],
    [
      'other income',
      [
        ['1121', 1100],
        ['711', -1000],
      ],
    ],
    ['only its VAT billed', [['131', 100, 'KH']]],
  ] as [string, Row[]][]) {
    const b = await company();
    await b.save(['Contractor']);
    await b.withhold('07-10', 320);
    await b.post('07-20', [
      ...rows,
      ['33311', -100],
      ['6422', 90],
      ['331', -90, 'Contractor'],
    ]);
    // July's return deducts the 320; 100 of own VAT isn't paid.
    t.deepEqual(carried(await b.read('2026-08')), [220, 320], name);
  }
  // core-dev's: their tax paid twice is no credit of the company's.
  const twice = await company();
  await twice.files('2026-07', 1);
  const once = await twice.withhold('07-10', 320);
  await twice.take('07-12', 320);
  await twice.take('07-20', 320, voucher(once));
  t.equal(
    thousands(line22(await twice.read('2026-08')).value),
    0,
    'paid twice: nothing in [22]'
  );
  const paidTwice = await twice.calendar('08-10');
  t.deepEqual(open(paidTwice), [0, 0, 320], 'paid twice: overpaid');
  even(paidTwice, 'paid twice');
  // One that records a sale has the company's own VAT.
  const mixed = await company();
  await mixed.save(['Contractor']);
  await mixed.files('2026-07', 1);
  await mixed.withhold('07-10', 320);
  const sale = await mixed.post('07-20', [
    ['131', 1100, 'KH'],
    ['5111', -1000],
    ['33311', -100],
    ['6422', 90],
    ['331', -90, 'Contractor'],
  ]);
  t.deepEqual(
    carried(await mixed.read('2026-08')),
    [220, 320],
    'a sale beside a contractor’s cost: only what was withheld'
  );
  const { differences } = (await mixed.read('2026-07')).ledger;
  t.deepEqual(
    differences.map((d: Any) => d.name),
    [sale],
    'the return names it as a difference, not as VAT withheld'
  );
  const running = await mixed.calendar('07-25');
  t.deepEqual(open(running), [100, 320, 0], 'and the calendar as own VAT');
  even(running, 'a sale beside a contractor’s cost');

  // The verifier's: own VAT paid within its month, then theirs by name.
  const within = await company();
  await within.files('2026-07', 1);
  await within.sell('07-05', 500);
  const held = await within.withhold('07-10', 320);
  await within.take('07-15', 100);
  await within.take('07-20', 320, voucher(held));
  await within.buy('07-25', 320);
  await within.take('08-20', 80);
  const after = await within.calendar('08-25');
  t.deepEqual(open(after), [0, 0, 0], 'a payment by name takes the guess back');
  even(after, 'a payment by name');

  // One entry sets off and is paid by an employee.
  const employee = await company();
  await employee.files('2026-07', 1);
  await employee.sell('08-05', 1000);
  await employee.buy('08-06', 200);
  await employee.post('08-10', [
    ['33311', 500],
    ['1331', -200],
    ['3388', -300],
  ]);
  for (const asOf of ['08-20', '09-01']) {
    const r = await employee.calendar(asOf);
    t.deepEqual(open(r), [500, 0, 0], `800, and 300 of it paid, on ${asOf}`);
    even(r, `set off and paid in one entry, on ${asOf}`);
  }

  // Own VAT was due first, so the contractor's shows as unpaid.
  const guess = await company();
  await guess.files('2026-07', 1);
  await guess.sell('07-05', 320);
  await guess.withhold('07-20', 320);
  const unsaid = await guess.take('08-10', 320);
  const guessed = issue(
    await guess.calendar('08-20'),
    'FCT_VAT_PAYMENT_UNNAMED'
  );
  t.deepEqual(
    [guessed?.countedAs, guessed?.entries],
    ['own', [unsaid]],
    'counted as the company’s own'
  );
  t.match(
    String(guessed?.message),
    /Ask the owner what the tax payment slip says\. If one of them paid a contractor’s VAT, that tax is paid already.*don’t tell the owner to pay it again/,
    'nor is the contractor’s to be paid twice'
  );
  t.match(
    String(guessed?.message),
    /The company’s own VAT, of up to 320000\.00, is then still owed, though it shows as paid/,
    'issue 410: and the other debt is named'
  );
  // A bill with no VAT withheld, from before the first month: what the company
  // owes itself on it is on 1331 too, and no return deducts it yet.
  const e = await company();
  await e.save(['Contractor']);
  await e.buy('07-05', 710);
  await e.buy('07-06', 100, 'Has an office here', 'Abroad');
  await e.sell('08-15', 1000);
  await e.files('2026-08', 1);
  for (const asOf of ['08-20', '09-01']) {
    const r = await e.calendar(asOf);
    t.deepEqual(own(r), { '2026-08': 290 }, `their own bill, on ${asOf}`);
    even(r, `their own bill, on ${asOf}`);
  }
  // The same, with less credit than it owes: that isn't own VAT before August.
  const less = await company();
  await less.buy('07-06', 100, 'Has an office here', 'Abroad');
  await less.sell('07-10', 50);
  await less.sell('08-15', 1000);
  await less.files('2026-08', 1);
  const small = await less.calendar('08-20');
  t.deepEqual(open(small), [1000, 100, 0], 'their own bill, and less credit');
  even(small, 'their own bill, and less credit');
  // VAT held until a sale is paid is due by the sale's date, once; and moving
  // it is no payment.
  const later = await company();
  await later.fyo.doc
    .getNewDoc('Tax', {
      name: 'Held',
      details: [
        {
          account: later.acc('3388'),
          payment_account: later.acc('33311'),
          rate: 10,
        },
      ],
    } as Any)
    .sync();
  await later.files('2026-07', 1);
  await later.sell('07-05', 500, 'Held');
  const returned = await later.sell('07-06', 200, 'Held');
  await later.withhold('08-05', 320);
  await later.settle('08-10', 2200, returned);
  await later.take('08-20', 700);
  t.deepEqual(open(await later.calendar('08-25')), [0, 320, 0], 'held VAT');
  const note = await later.giveBack('08-26', returned, 'SalesInvoice');
  await later.settle('08-27', -2200, note);
  t.deepEqual(
    carried(await later.read('2026-09')),
    [200, 320],
    'held VAT moved off 33311 is no payment'
  );
  const moved = await later.calendar('08-28');
  t.deepEqual(open(moved), [0, 320, 0], 'nor in the calendar');
  even(moved, 'held VAT moved off 33311');
  // Nor is it on a bill that owes the VAT itself.
  const owing = await company();
  await owing.fyo.doc
    .getNewDoc('Tax', {
      name: 'Abroad, held',
      details: [
        { account: owing.acc('1331'), rate: 10 },
        {
          account: owing.acc('3388'),
          payment_account: owing.acc('33311'),
          rate: -10,
        },
      ],
    } as Any)
    .sync();
  await owing.files('2026-07', 1);
  await owing.sell('07-05', 500);
  const abroad = await owing.buy('07-07', 100, 'NCC', 'Abroad, held');
  await owing.withhold('08-05', 320);
  await owing.settle('08-11', 1000, abroad, 'PurchaseInvoice');
  await owing.take('08-20', 500);
  const back = await owing.giveBack('08-26', abroad);
  await owing.settle('08-27', -1000, back, 'PurchaseInvoice');
  t.deepEqual(
    carried(await owing.read('2026-09')),
    [0, 320],
    'held VAT of a bill, moved off 33311'
  );
  // A contractor on another line than a payable names nobody.
  const aside = await company();
  await aside.files('2026-07', 1);
  await aside.sell('07-05', 500);
  await aside.withhold('08-05', 320);
  await aside.post('08-20', [
    ['33311', 500],
    ['1388', 10, 'Contractor'],
    ['1121', -510],
  ]);
  t.deepEqual(
    carried(await aside.read('2026-09')),
    [0, 320],
    'lent to the contractor beside the company’s own VAT'
  );
  // Withheld and paid before the calendar's twelve months.
  const old = await company();
  await old.files('2026-07', 1);
  await old.buy('07-05', 710);
  await old.withhold('07-20', 320);
  await old.take('08-10', 320);
  const nextYear = JSON.parse(
    JSON.stringify(
      await taxCalendar(
        { fyo: old.fyo } as Any,
        { horizon: '13weeks', asOf: '2027-09-10' } as Any
      )
    )
  );
  t.notOk(
    nextYear.obligations.some((o: Any) => o.queue === 'vn-fct'),
    'a contractor’s VAT paid without a name isn’t open a year later'
  );
  even(nextYear, 'a year later');
  // One slip for both: each queue gets its part.
  const c = await company();
  await c.files('2026-07', 1);
  await c.sell('07-05', 500);
  const v = await c.withhold('07-20', 320);
  const slip = await c.take('08-15', 820, voucher(v));
  await c.sell('08-16', 60);
  const r = await c.calendar('09-02');
  t.deepEqual(own(r), { '2026-07': 500, '2026-08': 60 });
  even(r, 'one slip');
  const july = r.obligations.find((o: Any) => o.id === 'vn-vat-2026-07');
  t.deepEqual(
    [july.status, july.payments.map((p: Any) => [p.name, thousands(p.amount)])],
    ['paid', [[slip, 500]]],
    'July’s own VAT is paid by it'
  );
});

test('390: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});

test('391: withheld VAT that a return deducted, and nobody booked on 1331', async (t) => {
  for (const booked of [null, '08-20', '09-10']) {
    const c = await company();
    await c.save(['Contractor']);
    await c.files('2026-07', 1);
    // 5% of what they are paid, so the return deducts all of it.
    await c.post('08-05', [
      ['331', 6400, 'Contractor'],
      ['33311', -320],
      ['1121', -6080],
    ]);
    if (booked)
      await c.post(booked, [
        ['1331', 320],
        ['6422', -320],
      ]);
    await c.sell('10-01', 500);
    for (const asOf of ['10-10', '11-10']) {
      const october = (await c.calendar(asOf)).obligations.find(
        (o: Any) => o.id === 'vn-vat-2026-10'
      );
      t.equal(
        Number(october.unpaid) / T,
        180,
        `${booked ? `booked on ${booked}` : 'not booked'}: once, on ${asOf}`
      );
    }
  }
  await closeAll();
  t.end();
});
