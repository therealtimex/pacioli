/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issues 454 and 336 in one month: its first return was off, a further one
 * still is, and then a paper comes for goods from before the change to the
 * deduction method. Both notices speak of the month; an amount is named once.
 * Made-up company and figures, in millions of đồng.
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { parseUnits, ZERO } from '../decimal';
import { laterIssues } from '../vat/filedIssues';
import type { FiledLater } from '../vat/filedLater';
import type { Any, Company } from './vatCompany287';
import { closeAll, make, PI, TOKEN } from './vatCompany287';
import { vatFiledPage } from '../vat/setVatFiled';
import { file } from './vatFiled403';
import { at } from './vatReturnMoment';

const M = 1e6;
const NOV_15 = '2026-11-15T03:00:00.000Z';
/** After the last day for October, the 20th. */
const NOV_23 = '2026-11-23T03:00:00.000Z';
const NOV_25 = '2026-11-25T03:00:00.000Z';
const DEC_15 = '2026-12-15T03:00:00.000Z';
const nameOf = (r: Any) => String(r.draft?.name ?? r.name);

/** Its goods came on these days, as much on each. */
async function bill(c: Company, date: string, vat: number, ...came: string[]) {
  const { name } = await c.write('create_draft_purchase_order', {
    ...{ party: 'NCC', date: came[0] },
    items: [
      {
        ...{ item: 'Hàng', quantity: came.length, tax: 'VAT-10-IN' },
        rate: String(Math.round((vat * 10 * M) / came.length)),
      },
    ],
  });
  await c.write('confirm_order', { order: name });
  const [line] = (await c.fyo.db.getAllRaw('PurchaseOrderItem', {
    fields: ['name'],
    filters: { parent: name },
  })) as Any[];
  for (const day of came) {
    const r = await c.write('draft_receipt_from_order', {
      ...{ order: name, date: day },
      lines: [{ orderItem: line.name, quantity: 1 }],
    });
    await c.post('PurchaseReceipt', nameOf(r));
  }
  const b = await c.write('draft_invoice_from_order', { order: name, date });
  await c.post(PI, nameOf(b));
  return nameOf(b);
}
async function sale(c: Company, date: string, vat: number, went: string) {
  const { name } = await c.write('create_draft_sales_invoice', {
    ...{ party: 'KH', date, deliveredOn: went },
    items: [
      {
        ...{ item: 'Dịch vụ', quantity: 1, tax: 'VAT-10-OUT' },
        rate: String(vat * 10 * M),
      },
    ],
  });
  await c.post('SalesInvoice', name);
  return name as string;
}

interface Case {
  name: string;
  /** October by the books, and as filed twice: below zero a credit. */
  books: number;
  filed: number;
  /** The paper after that: a bill, or a sale. */
  late: { vat: number; way: 'favour' | 'against'; isHalf?: true };
  /** Tax is missing with it or without it. */
  isInterest: boolean;
  line: '37' | '38' | null;
  ends: string;
}
const CASES: Case[] = [
  {
    ...{ name: 'a bill, a credit too high', books: -0.6, filed: -0.9 },
    ...{ late: { vat: 0.6, way: 'favour' }, line: '38' },
    // With it 0.3 less is to pay, without it 0.3 more.
    ...{ ends: 'before you put it in [38].', isInterest: true },
  },
  {
    ...{ name: 'half a bill, a credit too high', books: -0.6, filed: -0.9 },
    ...{ late: { vat: 0.8, way: 'favour', isHalf: true }, line: '38' },
    // 0.5 less, or without its 0.4 still 0.1 less: only without all 0.8 more.
    ...{ ends: 'before you put it in [38].', isInterest: false },
  },
  {
    ...{ name: 'a sale, tax too high', books: 1, filed: 1.3 },
    ...{ late: { vat: 0.4, way: 'against' }, line: null },
    ...{ ends: 'which return is to be corrected', isInterest: true },
  },
  {
    // With it all is right, without it 0.4 less is to pay.
    ...{ name: 'a sale that the return had already', books: 1, filed: 1.4 },
    ...{ late: { vat: 0.4, way: 'against' }, line: null },
    ...{ ends: 'which return is to be corrected', isInterest: false },
  },
];

async function monthOf(x: Case, isBefore: boolean) {
  const c = await make('tt133');
  for (const [method, effectiveFrom] of [
    ['direct', '2026-07-01'],
    ['deduction', '2026-10-01'],
  ])
    await c.set({ vatMethod: { method, effectiveFrom } });
  if (x.books < 0) await bill(c, '2026-10-20', -x.books, '2026-10-19');
  else await sale(c, '2026-10-20', x.books, '2026-10-20');
  const figures = {
    ...{ '37': 0, '38': 0 },
    ...{ '40': Math.max(x.filed, 0), '43': Math.max(-x.filed, 0) },
  };
  for (const [kind, on] of [
    ['first', NOV_15],
    ['supplementary', NOV_23],
  ])
    await at(on, async () => {
      const r = await file(c as Any, '2026-10', figures, {
        ...{ kind, filedOn: on.slice(0, 10) },
        ...(kind === 'first' ? {} : { record: await recordOf(c) }),
      });
      if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
    });
  const day = isBefore ? '2026-09-26' : '2026-10-04';
  const paper = await at(NOV_25, () =>
    x.late.way === 'favour'
      ? bill(
          ...([c, '2026-10-05', x.late.vat, day] as const),
          ...(x.late.isHalf ? ['2026-10-05'] : [])
        )
      : sale(c, '2026-10-05', x.late.vat, day)
  );
  return { c, paper, ...(await said(c)) };
}
/** What November's return says of October. */
async function said(c: Company, period = '2026-11') {
  const r = await at(DEC_15, () => c.read('get_vat_return', { period }));
  const issue = r.issues.find((i: Any) => i.code === 'FILED_LATER');
  return {
    words: String(issue?.message),
    month: issue?.periods.find((p: Any) => p.period === '2026-10'),
    namedFor: r.namedFor,
  };
}
async function recordOf(c: Company): Promise<number> {
  const [row] = (await c.fyo.db.getAllRaw('VatReturnFiling', {
    fields: ['name'],
    filters: { period: '2026-10' },
  })) as { name: string }[];
  return Number(row.name);
}
const times = (text: string, part: string) => text.split(part).length - 1;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

for (const x of CASES)
  test(`454 beside 336: ${x.name}`, async (t) => {
    const plain = await monthOf(x, false);
    const { words, month, namedFor } = await monthOf(x, true);
    t.notOk(/direct method/.test(plain.words), 'the control: goods after it');
    const amount = `${x.late.vat * M}.00`;
    t.equal(month[x.late.way], amount, 'the late paper');
    // By hand: what was filed twice, less October's books with that paper.
    const way = x.late.way === 'favour' ? 1 : -1;
    const left = x.filed - (x.books - way * x.late.vat);
    const { difference } = month.notNamed;
    const { left: said } = plain.month.notNamed;
    t.ok(near(Number(difference) / M, x.filed - x.books), 'the first mistake');
    t.ok(near(Number(said) / M, left), `what is left in all: ${said}`);
    t.ok(
      near((way * x.late.vat * M + Number(difference)) / M, left),
      'both together are all that is left'
    );

    const old = words.indexOf('while you were on the direct method');
    t.ok(old > 0, words);
    t.equal(times(words, 'while you were on the direct method'), 1, 'once');
    t.ok(words.indexOf(amount) < old, 'after the amount');
    t.ok(old < words.indexOf('Entered or cancelled since'), 'before its list');
    t.ok(
      words.indexOf(x.ends) > old &&
        words.indexOf(x.ends) < words.indexOf('Not in the amounts here'),
      `before the other notice: ${x.ends}`
    );
    t.deepEqual(namedFor, plain.namedFor, 'named for the lines as without it');
    t.deepEqual(
      (namedFor ?? []).map((n: Any) => [
        n.line,
        n.amounts.map((a: Any) => a.amount),
      ]),
      x.line ? [[x.line, [amount]]] : [],
      'and once'
    );
    t.ok(TOTAL.test(plain.words), 'the control: the total is said');
    t.ok(words.includes(DEPENDS), 'why there is no total');
    t.notOk(plain.words.includes(DEPENDS), 'the control: only then');
    t.notOk(TOTAL.test(words), 'not with a paper that may not count');
    t.deepEqual(month.notNamed, { difference }, 'nor beside the words');
    t.equal(difference, plain.month.notNamed.difference, 'the same difference');
    t.ok(/Compare the return filed last/.test(words), 'compare stays');
    t.equal(/interest runs for each day/.test(words), x.isInterest, 'interest');
  });

/** After the amounts, or first of all (issue 444). */
const TOTAL = /Counting it|As the books are today/;
const DEPENDS =
  'How much is to pay in all for 2026-10 depends on what your accountant says about the documents from before 2026-10-01.';
test('454 beside 336: two papers, each page, and the answer', async (t) => {
  const { c, paper } = await monthOf(CASES[0], true);
  // One more, from after the change: 0.2 of VAT.
  await at(NOV_25, () => bill(c, '2026-10-06', 0.2, '2026-10-04'));
  const both = await said(c);
  t.equal(both.month.favour, '800000.00', 'both are named');
  t.ok(both.words.includes(`600000.00 of this VAT is on bills`), 'one is said');
  const own = await said(c, '2026-10');
  const calendar = JSON.stringify(
    await at(DEC_15, () =>
      c.read('get_tax_calendar', { asOf: '2026-12-15', horizon: '13weeks' })
    )
  );
  t.ok(own.words.includes(DEPENDS), 'October’s own page says it too');
  const all = { November: both.words, October: own.words, calendar };
  for (const [where, words] of Object.entries(all)) {
    t.notOk(TOTAL.test(words), `${where}: no total`);
    if (/Not in the amounts here/.test(words))
      t.ok(words.includes(DEPENDS), `${where}: and why`);
  }
  t.ok(both.words.includes(DEPENDS), 'November says it');
  // Issue 455: the page that it sends the owner to does ask it.
  const CHOOSE = 'be deducted” for these bills on the ';
  const asks = (period: string, day: string) =>
    at(day, async () => {
      const page = (await vatFiledPage(c.fyo, period)) as Any;
      return JSON.stringify(page.now?.canBe ?? '').includes(paper);
    });
  for (const words of [both.words, own.words])
    t.ok(words.includes(`${CHOOSE}page of the VAT return for 2026-11,`), words);
  t.ok(await asks('2026-11', DEC_15), 'November’s page asks it');
  t.notOk(await asks('2026-10', DEC_15), 'October’s own doesn’t');
  const early = await at(NOV_25, () =>
    c.read('get_vat_return', { period: '2026-10' })
  );
  t.ok(
    JSON.stringify(early.issues).includes(`${CHOOSE}VAT return page, and`),
    'none asks it yet'
  );

  const r = (await at(DEC_15, () =>
    handleApprovalsRequest(
      {
        ...{ method: 'POST', action: 'settings', query: {} },
        body: {
          vatAnswered: {
            period: '2026-11',
            places: [
              {
                ...{ of: `${PI}/${paper}`, period: '2026-10' },
                ...{ way: 'favour', at: 'cannot' },
              },
            ],
          },
          ...{ approverId: 'Chủ', approverKind: 'human', reason: 'test' },
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )
  )) as Any;
  t.equal(r.status, 200, JSON.stringify(r.payload));
  const after = await said(c);
  // 0.9 filed as a credit, 0.6 and 0.2 by the books without that bill.
  t.equal(after.month.notNamed.left, '-100000.00', 'the total is back');
  t.ok(
    /As the books are today, 100000\.00 more VAT is to pay in all/.test(
      after.words
    )
  );
  t.ok(/interest runs for each day/.test(after.words), 'with interest');
  t.notOk(after.words.includes(DEPENDS), 'and nothing depends on it');
  // With November recorded, December's page is the next that asks.
  await at(DEC_15, async () => {
    const filed = { '37': 0, '38': 0, '40': 0, '43': 0.9 };
    const more = { filedOn: '2026-12-15' };
    const { status } = await file(c as Any, '2026-11', filed, more);
    t.equal(status, 200);
  });
  const third = await at('2026-12-20T03:00:00.000Z', () =>
    bill(c, '2026-10-07', 0.1, '2026-09-27')
  );
  const JAN_5 = '2027-01-05T03:00:00.000Z';
  const r5 = await at(JAN_5, () =>
    c.read('get_vat_return', { period: '2026-10' })
  );
  t.ok(
    JSON.stringify(r5.issues).includes(
      `${CHOOSE}page of the VAT return for 2026-12,`
    ),
    'December is named'
  );
  const december = await at(
    JAN_5,
    async () => (await vatFiledPage(c.fyo, '2026-12')) as Any
  );
  t.ok(JSON.stringify(december.now?.canBe ?? '').includes(third), 'and asks');
});

test('454 beside 336: how much of it is from before isn’t known', (t) => {
  const u = (n: number) => parseUnits(n) ?? ZERO;
  const month = (vat?: number, left: number | null = 900) =>
    laterIssues([
      {
        ...{ period: '2026-10', favour: u(600), against: ZERO, other: ZERO },
        ...{ waiting: ZERO, documents: ['PINV-1'], lines: [], items: [] },
        v43: { first: ZERO, last: ZERO },
        causes: [{ kind: 'entered', way: 'favour', amount: u(600) }],
        part: {
          ...{ amount: u(300), isKept: true, others: [] },
          ...(left === null ? {} : { left: u(left) }),
        },
        beforeChange: [
          {
            ...{ way: 'favour', since: '2026-10-01', documents: ['PINV-1'] },
            ...(vat === undefined ? {} : { vat: u(vat) }),
          },
        ],
      } as unknown as FiledLater,
    ])[0].message;
  t.notOk(/interest runs/.test(month(600)), 'known: 300 less in any case');
  t.ok(/interest runs/.test(month()), 'not known: said, to be safe');
  t.ok(/Compare the return filed last/.test(month()));
  t.ok(/interest runs/.test(month(200, null)), 'also for a small part');
  const none = month(600, null);
  t.ok(/interest runs/.test(none), 'a further return changed [43]: said too');
  t.notOk(none.includes(DEPENDS), 'there is no total there anyway');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
