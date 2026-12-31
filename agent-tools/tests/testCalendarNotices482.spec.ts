/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 482: the tax calendar, the cash forecast and the owner's packs say what
 * the VAT return's page names, and change no figure. Made-up companies.
 */
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { file } from './vatFiled403';
import { closeAll, make, TOKEN } from './vatCompany287';
import { at } from './vatReturnMoment';

type Any = any;
const NOW = '2027-01-12T03:00:00.000Z';
const TODAY = '2027-01-12';
const MILLION = 1_000_000;
const by = (months: 1 | 3) => ({
  taxFilingFrequency: { stretches: [{ from: '2026-07', months }] },
});
const method = (m: 'direct' | 'deduction', effectiveFrom: string) => ({
  vatMethod: { method: m, effectiveFrom },
});

async function sale(c: Any, date: string, millions: number, more: Any = {}) {
  const { name } = await c.write('create_draft_sales_invoice', {
    ...{ party: 'KH', date },
    items: [
      {
        ...{ item: 'Dịch vụ', quantity: 1, tax: 'VAT-10-OUT' },
        rate: String(millions * MILLION),
      },
    ],
    ...more,
  });
  await c.post('SalesInvoice', name);
  return name as string;
}
/** Goods for 10 million and 1 million of VAT. */
async function goods(c: Any, came: string, billed: string) {
  const { name } = await c.write('create_draft_purchase_receipt', {
    ...{ party: 'NCC', date: came },
    items: [
      {
        ...{ item: 'Hàng', quantity: 10, location: c.location },
        rate: String(MILLION),
      },
    ],
  });
  await c.post('PurchaseReceipt', name);
  const draft = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: name, date: billed },
  });
  const bill = String(draft.draft?.name ?? draft.name);
  const doc = await c.doc('PurchaseInvoice', bill);
  if (!doc.taxes?.length) {
    await doc.items[0].set('tax', 'VAT-10-IN');
    await doc.sync();
  }
  await c.post('PurchaseInvoice', bill);
  return bill;
}
/** The company's own template: 10% VAT and a charge of 5%. */
async function ownTemplate(c: Any) {
  const like = (
    (await c.fyo.db.getAllRaw('Account', {
      fields: ['name', 'parentAccount', 'accountNumber'],
    })) as Any[]
  ).find((a) => a.accountNumber === '3388');
  await c.fyo.doc
    .getNewDoc('Account', {
      ...{ name: 'Thu hộ', rootType: 'Liability', isGroup: false },
      parentAccount: like.parentAccount,
    })
    .sync();
  await c.fyo.doc
    .getNewDoc('Tax', {
      name: 'Own',
      details: [
        { account: c.acc('33311'), rate: 10 },
        { account: 'Thu hộ', rate: 5 },
      ],
    })
    .sync();
}
async function posted(
  c: Any,
  day: string,
  millions: number,
  tax: string,
  isBill = false
) {
  const [schemaName, party, account] = isBill
    ? ['PurchaseInvoice', 'NCC', '331']
    : ['SalesInvoice', 'KH', '131'];
  const doc = c.fyo.doc.getNewDoc(schemaName, {
    ...{ party, account: c.acc(account), date: new Date(day) },
    items: [
      {
        ...{ item: 'Dịch vụ', quantity: 1, tax },
        rate: c.fyo.pesa(millions * MILLION),
      },
    ],
  });
  await doc.sync();
  await doc.submit();
  return doc.name as string;
}
const states = async (c: Any, period: string, in37: string) =>
  handleApprovalsRequest(
    {
      ...{ method: 'POST', action: 'settings', query: {} },
      body: {
        vatLines: { period, lines: { '37': in37, '38': null } },
        ...{ approverId: 'Chủ', approverKind: 'human', reason: 'test' },
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  );

/** One period in every place that shows it. */
async function read(c: Any, period: string, asOf = TODAY) {
  const cal = await c.read('get_tax_calendar', { asOf, horizon: '13weeks' });
  const its = (o: Any) => String(o.label).startsWith(`VAT ${period}`);
  const row = [...cal.obligations, ...cal.credits].find(its);
  const fc = await c.read('get_cash_forecast', {
    ...{ asOf, horizon: '13weeks', tax: true },
  });
  const inRow = [
    ...fc.rows.flatMap((r: Any) => r.payments.items),
    ...fc.overdue.items,
    ...fc.beyondHorizon.items,
  ].find((l: Any) => l.obligation === row?.id);
  const beside = fc.tax.toReview?.find((x: Any) => x.obligation === row?.id);
  const brief = await c.read('get_owner_brief', { asOf });
  return {
    ...{ cal, row },
    words: String(row?.toReview?.words.en ?? ''),
    forecast: ((inRow ?? beside)?.ask ?? []).join(' ') as string,
    beside,
    due: brief.lines
      .filter((l: Any) => /^tax\.(due|review)\[/.test(l.id))
      .map((l: Any) => l.sentence.en)
      .join(' | ') as string,
    notes: brief.unknowns.filter((u: Any) =>
      String(u.source?.path).endsWith('toReview.words')
    ) as Any[],
  };
}

interface Case {
  name: string;
  /** The amount in the calendar: as before this issue. */
  amount: string;
  says: RegExp;
  /** The day of a change of method that is near. */
  change?: string;
  begin: (isQuarter: boolean) => Promise<{ c: Any; doc: string }>;
}
const start = (isQuarter: boolean) => (isQuarter ? '2026-10-01' : '2026-12-01');
const before = (isQuarter: boolean) =>
  isQuarter ? '2026-09-28' : '2026-11-28';
const CASES: Case[] = [
  {
    name: 'goods of before the deduction method (450)',
    amount: '1000000.00',
    says: /the return counts 1,000,000 đồng of VAT for goods that came before the change to the deduction method/,
    change: 'in',
    begin: async (q) => {
      const c = await make('tt133', {
        ...method('direct', '2026-07-01'),
        ...by(q ? 3 : 1),
      });
      await c.set(method('deduction', start(q)));
      await sale(c, '2026-12-20', 20);
      return { c, doc: await goods(c, before(q), '2026-12-05') };
    },
  },
  {
    name: 'more VAT on such goods than on the sales: a credit',
    amount: '-600000.00',
    says: /the return counts 1,000,000 đồng of VAT/,
    change: 'in',
    begin: async (q) => {
      const c = await make('tt133', {
        ...method('direct', '2026-07-01'),
        ...by(q ? 3 : 1),
      });
      await c.set(method('deduction', start(q)));
      await sale(c, '2026-12-20', 4);
      return { c, doc: await goods(c, before(q), '2026-12-05') };
    },
  },
  {
    name: 'a template of its own (299)',
    amount: '300000.00',
    says: /1,000,000 đồng of VAT isn’t on this return\. The tax template doesn’t show which line the sale belongs on\./,
    begin: async (q) => {
      const c = await make('tt133', by(q ? 3 : 1), false);
      await ownTemplate(c);
      const doc = await posted(c, '2026-12-10', 10, 'Own');
      await posted(c, '2026-12-11', 3, 'VAT-10-OUT');
      return { c, doc };
    },
  },
  {
    name: 'delivered before the direct method (336)',
    amount: '500000.00',
    says: /200,000 đồng of VAT isn’t on this return\. The sale was delivered before the change to the direct method/,
    change: 'after',
    begin: async (q) => {
      const c = await make('tt133', {
        ...method('direct', '2027-01-01'),
        ...by(q ? 3 : 1),
      });
      await sale(c, '2026-12-10', 5);
      const doc = await sale(c, '2027-01-04', 2, { deliveredOn: '2026-12-30' });
      return { c, doc };
    },
  },
  {
    name: 'only that sale, and nothing to pay (336)',
    amount: '0.00',
    says: /200,000 đồng of VAT isn’t on this return/,
    change: 'after',
    begin: async (q) => {
      const c = await make('tt133', {
        ...method('direct', '2027-01-01'),
        ...by(q ? 3 : 1),
      });
      const doc = await sale(c, '2027-01-04', 2, { deliveredOn: '2026-12-30' });
      return { c, doc };
    },
  },
  {
    name: 'delivered before the deduction method (336)',
    amount: '700000.00',
    says: /200,000 đồng of VAT is on this return, but the sale was delivered while the company was on the direct method/,
    change: 'in',
    begin: async (q) => {
      const c = await make('tt133', {
        ...method('direct', '2026-07-01'),
        ...by(q ? 3 : 1),
      });
      await c.set(method('deduction', start(q)));
      const doc = await sale(c, '2026-12-05', 2, { deliveredOn: before(q) });
      await sale(c, '2026-12-20', 5);
      return { c, doc };
    },
  },
];
const OPENING =
  /^Check this estimate before filing or paying\. The VAT return for \S+ flags items/;
const CLOSING =
  /These amounts are shown for checking\. They may differ from the change in \[40\]\./;

for (const x of CASES)
  for (const isQuarter of [true, false])
    test(`${x.name}, ${
      isQuarter ? 'by the quarter' : 'by the month'
    }`, async (t) => {
      const period = isQuarter ? '2026-Q4' : '2026-12';
      await at<void>(NOW, async () => {
        const { c, doc } = await x.begin(isQuarter);
        const r = await read(c, period);
        t.equal(r.row?.amount, x.amount, 'no figure changes');
        t.deepEqual(r.row.toReview.documents, [doc], 'the document is named');
        t.equal(r.row.toReview.flags, true);
        t.match(r.words, OPENING);
        t.match(r.words, x.says);
        t.match(r.words, CLOSING);
        t.ok(r.words.includes(doc), 'by its name');
        t.equal(
          /The VAT method changed on/.test(r.words),
          !!x.change,
          'near a change of method, what the return can miss'
        );
        const ask = r.row.ask.join(' ');
        t.ok(ask.includes(r.words), 'the agent reads the same');
        t.ok(r.forecast.includes(r.words), 'and beside the forecast’s tax');
        t.equal(!!r.beside, Number(x.amount) <= 0, 'in no row: by itself');
        // A credit goes on into January, which still runs.
        const isCredit = Number(x.amount) < 0;
        t.equal(r.notes.length, isCredit ? 2 : 1, 'once in the owner’s brief');
        const board = await c.read('get_board_summary', { month: '2026-12' });
        t.ok(
          board.lines.some(
            (l: Any) =>
              /^tax\.(due|review)\[/.test(l.id) &&
              /before (filing or )?paying/.test(l.sentence.en)
          ),
          'and in the board’s summary'
        );
        if (isCredit)
          t.match(
            r.notes.map((u: Any) => u.sentence.en).join(' '),
            /flags items that could change the credit brought into this period/
          );
        const note = r.notes.find((u: Any) => u.sentence.en.includes(r.words));
        t.ok(note, 'with the same words');
        t.ok(note?.sentence.vi.includes(r.row.toReview.words.vi));
        if (Number(x.amount) > 0)
          t.match(r.due, /Check it before paying/, 'and at its line');
        else
          t.ok(
            r.due.includes('check the VAT return before filing or paying') &&
              r.due.includes(doc),
            'or by a line of its own'
          );
        if (x.amount === '0.00')
          t.equal(r.row.status, 'toCheck', 'not called paid');
      });
      await closeAll();
      t.end();
    });

test('[37] stated for a month of what is now a quarter (455)', async (t) => {
  await at<void>(NOW, async () => {
    const c = await make('tt133', by(1));
    await sale(c, '2026-12-20', 5);
    t.equal(((await states(c, '2026-12', '50000')) as Any).status, 200);
    await c.set({
      taxFilingFrequency: {
        stretches: [
          { from: '2026-07', months: 1 },
          { from: '2026-10', months: 3 },
        ],
      },
    });
    const r = await read(c, '2026-Q4');
    t.equal(r.row.amount, '500000.00');
    t.match(
      r.words,
      /50,000 đồng was stated in \[37\] for 2026-12\. It isn’t in \[37\] of this return\./
    );
    t.notOk(/The VAT method changed/.test(r.words), 'no change of method');
    t.ok(r.forecast.includes(r.words));
    t.equal(r.notes.length, 1);
  });
  await closeAll();
  t.end();
});

test('nothing to name: nothing is said', async (t) => {
  await at<void>(NOW, async () => {
    const c = await make('tt133', by(3));
    await sale(c, '2026-12-10', 5);
    const r = await read(c, '2026-Q4');
    t.equal(r.row.amount, '500000.00');
    t.equal(r.row.toReview, undefined);
    t.equal(r.row.ask, undefined);
    t.equal(r.notes.length, 0);
    t.notOk(/Check it/.test(r.due));
  });
  await closeAll();
  t.end();
});

test('a change of method near, and no notice', async (t) => {
  await at<void>(NOW, async () => {
    const c = await make('tt133', {
      ...method('direct', '2027-01-01'),
      ...by(1),
    });
    await sale(c, '2026-09-10', 1);
    await sale(c, '2026-12-10', 5);
    const r = await read(c, '2026-12');
    t.equal(r.row.amount, '500000.00');
    t.equal(
      r.words,
      'The VAT method changed on 1 Jan 2027. Check till sales and sales without VAT around that date yourself. The return can miss them.'
    );
    t.equal(r.row.toReview.flags, false);
    t.equal(r.row.status, 'unpaid');
    t.notOk(/Check it before paying/.test(r.due), 'nothing is flagged');
    t.equal(r.notes.length, 1, 'it is said all the same');
    const sept = await read(c, '2026-09');
    t.equal(sept.row.toReview, undefined, 'not months before it');
  });
  await closeAll();
  t.end();
});

test('a credit that goes on, and one that doesn’t', async (t) => {
  await at<void>('2027-01-12T03:00:00.000Z', async () => {
    const c = await make('tt133', {
      ...method('direct', '2026-07-01'),
      ...by(1),
    });
    await c.set(method('deduction', '2026-10-01'));
    await goods(c, '2026-09-28', '2026-10-05');
    await sale(c, '2026-10-20', 4);
    await sale(c, '2026-11-20', 3);
    await sale(c, '2026-12-20', 20);
    const [oct, nov, dec] = [
      await read(c, '2026-10'),
      await read(c, '2026-11'),
      await read(c, '2026-12'),
    ];
    t.equal(oct.row.amount, '-600000.00');
    t.match(oct.words, /the return counts 1,000,000 đồng/);
    t.equal(nov.row.amount, '-300000.00');
    t.match(
      nov.words,
      /^The VAT return for 2026-10 flags items that could change the credit brought into this period/
    );
    t.equal(nov.row.toReview.onlyBefore, '2026-10');
    t.match(
      nov.due,
      /check the VAT return for 2026-10 first\. It can change the credit/
    );
    t.equal(dec.row.amount, '1700000.00');
    t.match(dec.words, /^The VAT return for 2026-11 flags items/);
    // January still runs: December's return has tax to pay either way.
    t.notOk(dec.cal.credits.some((o: Any) => /2027-01/.test(o.label)));
  });
  await closeAll();
  t.end();
});

test('a credit from the books has the VAT of a sale left out', async (t) => {
  await at<void>(NOW, async () => {
    const c = await make('tt133', by(1), false);
    await ownTemplate(c);
    await posted(c, '2026-10-05', 10, 'VAT-10-IN', true);
    const doc = await posted(c, '2026-10-20', 4, 'Own');
    await posted(c, '2026-11-20', 3, 'VAT-10-OUT');
    const oct = await read(c, '2026-10');
    t.equal(oct.row.amount, '-1000000.00', 'the return leaves the sale out');
    t.deepEqual(oct.row.toReview.documents, [doc]);
    const nov = await read(c, '2026-11');
    t.equal(nov.row.amount, '-300000.00', 'the books don’t');
    t.equal(nov.row.toReview, undefined, 'so nothing goes on');
  });
  await closeAll();
  t.end();
});

test('while the period still runs', async (t) => {
  await at<void>('2026-12-28T03:00:00.000Z', async () => {
    const c = await make('tt133', {
      ...method('direct', '2026-07-01'),
      ...by(3),
    });
    await c.set(method('deduction', '2026-10-01'));
    await sale(c, '2026-12-20', 20);
    const doc = await goods(c, '2026-09-28', '2026-12-05');
    const r = await read(c, '2026-Q4', '2026-12-28');
    t.equal(r.row.label, 'VAT 2026-Q4 so far');
    t.equal(r.row.amount, '1000000.00');
    t.deepEqual(r.row.toReview.documents, [doc]);
    t.match(r.words, OPENING);
  });
  await closeAll();
  t.end();
});

test('recorded as filed: what was filed stands', async (t) => {
  await at<void>(NOW, async () => {
    const c = await make('tt133', {
      ...method('direct', '2026-07-01'),
      ...by(3),
    });
    await c.set(method('deduction', '2026-10-01'));
    await sale(c, '2026-12-20', 20);
    const doc = await goods(c, '2026-09-28', '2026-12-05');
    // The accountant took the bill's VAT off [25].
    const did = await file(
      c as Any,
      '2026-Q4',
      { '40': 2, '43': 0 },
      { filedOn: '2027-01-10' }
    );
    t.equal(did.status, 200, String(did.payload?.error ?? ''));
    const r = await read(c, '2026-Q4');
    t.equal(r.row.amount, '2000000.00');
    t.equal(r.row.toReview, undefined);
    const ask = (r.row.ask ?? []).join(' ');
    t.ok(ask.includes(doc), 'the difference names the bill as a reason');
    t.match(ask, /Your accountant may have treated .* differently/);
    t.match(ask, /check how that document was treated/);
    t.notOk(/nothing recorded here says why/.test(ask));
  });
  await closeAll();
  t.end();
});

test('two bills can be the reason, up to their VAT', async (t) => {
  for (const [filed, isReason] of [
    [3, true],
    [3.5, false],
  ] as const) {
    await at<void>(NOW, async () => {
      const c = await make('tt133', {
        ...method('direct', '2026-07-01'),
        ...by(3),
      });
      await c.set(method('deduction', '2026-10-01'));
      await sale(c, '2026-12-20', 30);
      const docs = [
        await goods(c, '2026-09-28', '2026-12-05'),
        await goods(c, '2026-09-29', '2026-12-06'),
      ];
      const did = await file(
        c as Any,
        '2026-Q4',
        { '40': filed, '43': 0 },
        { filedOn: '2027-01-10' }
      );
      t.equal(did.status, 200, String(did.payload?.error ?? ''));
      const ask = ((await read(c, '2026-Q4')).row.ask ?? []).join(' ');
      t.equal(
        docs.every((d) => ask.includes(d)) &&
          ask.includes('check how the listed documents were treated'),
        isReason,
        `${filed} million filed`
      );
      t.equal(/nothing recorded here says why/.test(ask), !isReason);
    });
    await closeAll();
  }
  t.end();
});

test('a day that the books don’t know', async (t) => {
  await at<void>(NOW, async () => {
    const bought = await make(
      'tt133',
      { ...method('direct', '2026-07-01'), ...by(1) },
      false
    );
    await bought.set(method('deduction', '2026-12-01'));
    const bill = await posted(bought, '2026-12-05', 10, 'VAT-10-IN', true);
    await posted(bought, '2026-12-20', 20, 'VAT-10-OUT');
    const r = await read(bought, '2026-12');
    t.equal(r.row.amount, '1000000.00');
    t.ok(
      r.words.includes(
        `${bill} · VAT 1,000,000 đồng. The invoice date is shortly after the switch to the deduction method on 1 Dec 2026. The books don’t show when the goods arrived or the services were completed. Check the delivery or service records.`
      ),
      r.words
    );
    const sold = await make(
      'tt133',
      { ...method('direct', '2027-01-01'), ...by(1) },
      false
    );
    await posted(sold, '2026-12-10', 5, 'VAT-10-OUT');
    const late = await posted(sold, '2027-01-04', 2, 'VAT-10-OUT');
    const s = await read(sold, '2026-12');
    t.equal(s.row.amount, '500000.00');
    t.ok(
      s.words.includes(
        `${late}: 200,000 đồng of VAT, invoiced soon after the change to the direct method`
      ),
      s.words
    );
  });
  await closeAll();
  t.end();
});
