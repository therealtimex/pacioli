/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
/**
 * Issue 353: an accountant's entry that corrects what an invoice's payments
 * moved of its held VAT, linked to that invoice: the VAT return and the next
 * payment both count it, also in one batch, and nothing else counts as one.
 * Synthetic TT133 company, through the agent's tools and approvals.
 */
import {
  heldTaxCorrectionOf,
  heldTaxCorrections,
  heldTaxMovesOf,
} from 'models/baseModels/Invoice/heldTax';
import test from 'tape';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { knexOf } from './dbFailures';
import { closeAll, make, TOKEN } from './vatCompany287';

type Any = any;
const M = 1000000;
const SI = 'SalesInvoice';
const PI = 'PurchaseInvoice';
const JE = 'JournalEntry';
const SIDES = [
  { schemaName: SI, hold: '3388', vat: '33311', party: 'KH', sign: 1 },
  { schemaName: PI, hold: '1388', vat: '1331', party: 'NCC', sign: -1 },
];
type Side = typeof SIDES[number];

async function company({ schemaName, hold, vat, party, sign }: Side) {
  const c: Any = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  await c.write('update_accounting_settings', { enablePartialPayment: true });
  for (const [name, rate, to] of [
    ['Held5', 5, c.acc(vat)],
    ['Less10', -10, null],
    ['More10', 10, null],
  ])
    await c.fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [
          {
            account: c.acc(hold),
            rate,
            ...(to ? { payment_account: to } : {}),
          },
        ],
      })
      .sync();
  await c.write('create_item', {
    name: 'Thu hộ',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  // So that there is VAT to carry forward, and [22] says what is in it.
  const july = await c.bill({
    date: '2026-07-05',
    items: [
      { item: 'Dịch vụ', quantity: 1, rate: '1000000000', tax: 'VAT-10-IN' },
    ],
  });
  await c.post(PI, july.name);

  /** 1,000,000 of VAT held; the charge is on `on`. */
  const invoice = async (on: number, tax = 'Less10', date = '2026-08-05') => {
    const d = await c.write(
      schemaName === SI
        ? 'create_draft_sales_invoice'
        : 'create_draft_purchase_invoice',
      {
        party,
        date,
        items: [
          { item: 'Dịch vụ', quantity: 1, rate: `${20 * M}`, tax: 'Held5' },
          { item: 'Thu hộ', quantity: 1, rate: `${on}`, tax },
        ],
      }
    );
    const name = (d.name ?? d.invoice.name) as string;
    await c.post(schemaName, name);
    return name;
  };
  const owed = async (name: string) =>
    Math.abs(Number((await c.doc(schemaName, name)).outstandingAmount.float));
  const draftPay = async (name: string, amount?: number, date = '2026-08-20') =>
    (
      await c.write('create_draft_payment', {
        invoiceType: schemaName,
        invoice: name,
        amount: String(amount ?? (await owed(name))),
        date,
        cashAccount: c.acc('1111'),
        paymentMethod: 'Cash',
      })
    ).payment.name as string;
  const pay = async (...args: Parameters<typeof draftPay>) => {
    const p = await draftPay(...args);
    await c.post('Payment', p);
    return p;
  };
  /** Moves `amount` to the VAT account, as a payment does. */
  const draftEntry = async (
    amount: number,
    links: [string, string][],
    other?: string
  ) => {
    const to = amount * sign;
    const line = (code: string, credit: number) => ({
      account: c.acc(code),
      ...(credit > 0 ? { credit: `${credit}` } : { debit: `${-credit}` }),
    });
    return (
      await c.write('create_draft_journal_entry', {
        date: '2026-08-25',
        userRemark: 'Test',
        lines: other
          ? [line(vat, to), line(hold, -to), line(other, 7), line('6422', -7)]
          : [line(vat, to), line(hold, -to)],
        ...(links.length
          ? {
              links: links.map(([type, name]) => ({
                schemaName: type,
                name,
              })),
            }
          : {}),
      })
    ).name as string;
  };
  const enter = async (...args: Parameters<typeof draftEntry>) => {
    const name = await draftEntry(...args);
    await c.post(JE, name);
    return name;
  };
  const batch = async (...documents: [string, string][]) => {
    const { batch: b } = await c.write('request_batch_approval', {
      documents: documents.map(([type, name]) => ({ schemaName: type, name })),
    });
    await decideBatch(
      c.fyo,
      b.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
    return (await c.write('submit_batch', { batchId: b.id })) as Any;
  };
  /** On the VAT account from sales or bills with held VAT, and next month's [22]. */
  const state = async () => {
    const [on] = Object.values(await c.balances(vat)) as number[];
    const r = await c.read('get_vat_return', { period: '2026-09' });
    const at = r.indicators.find((i: Any) => i.id === '22').value;
    return [
      (schemaName === PI ? on - 100 * M : -on) || 0,
      (Number(at) - 100 * M) * -sign || 0,
    ];
  };
  /** The return's [22] as `state` says it, and whether it ties to the ledger. */
  const vatIn = async (period: string) => {
    const r = await c.read('get_vat_return', { period });
    const at = r.indicators.find((i: Any) => i.id === '22').value;
    return [(Number(at) - 100 * M) * -sign || 0, r.ledger.ties];
  };
  /** A credit note for `part` of it, on 10 September. */
  const giveBack = async (name: string, part: number) => {
    const note = await (await c.doc(schemaName, name)).getReturnDoc();
    await note.set('date', new Date('2026-09-10T00:00:00'));
    await note.set('returnReason', 'Test');
    for (const item of note.items) await item.set('quantity', -part);
    await note.sync();
    await c.post(schemaName, note.name);
    return note.name as string;
  };
  /** What the month's check names: moved, right, and the entry instead. */
  const reminded = async (month = '08', last = '31') => {
    const r = await c.read('get_period_close_check', {
      fromDate: `2026-${month}-01`,
      toDate: `2026-${month}-${last}`,
    });
    const code = (account: string) => account.split(' ')[0];
    const paid = (r.heldTaxWrong?.invoices ?? []).filter(
      (x: Any) => x.kind === 'paid'
    );
    return paid.map((x: Any) => [
      x.name,
      Number(x.moved),
      Number(x.right),
      `${code(x.debit)} to ${code(x.credit)} ${Number(x.amount)}`,
    ]);
  };
  /** What August's return says about bills that hold VAT. */
  const told = async () => {
    const r = await c.read('get_vat_return', { period: '2026-08' });
    return r.issues
      .filter((i: Any) => i.code.startsWith('BILLS_VAT_'))
      .map((i: Any) => [i.code, i.documents, Number(i.vat)]);
  };
  const counted = async () =>
    (await heldTaxCorrections(c.fyo)).map((x) => x.name);
  return {
    c,
    invoice,
    pay,
    draftPay,
    draftEntry,
    enter,
    batch,
    state,
    vatIn,
    giveBack,
    counted,
    reminded,
    told,
  };
}

/**
 * A payment as versions before the correction posted it: its tax rows changed
 * to `moved`, in the books too.
 */
async function asBefore(c: Any, side: Side, payment: string, moved: number) {
  const rows = (await c.fyo.db.getAllRaw('TaxSummary', {
    fields: ['name', 'amount'],
    filters: { parent: payment, parentSchemaName: 'Payment' },
  })) as Any[];
  const knex = (await knexOf(c.fyo)) as Any;
  for (const r of rows)
    await knex('TaxSummary')
      .where({ name: r.name })
      .update({
        amount: String(moved),
      });
  for (const [code, col] of side.sign > 0
    ? [
        [side.vat, 'credit'],
        [side.hold, 'debit'],
      ]
    : [
        [side.vat, 'debit'],
        [side.hold, 'credit'],
      ])
    await knex('AccountingLedgerEntry')
      .where({ referenceName: payment, account: c.acc(code) })
      .update({ [col]: String(moved) });
}

for (const side of SIDES)
  test(`353: a correcting entry, ${side.schemaName}`, async (t) => {
    const co = await company(side);
    const { c, invoice, pay, enter, state, counted, reminded, told } = co;
    const bill = side.schemaName === PI;
    const tooMuch = (name: string) => [
      name,
      1666667,
      M,
      side.sign > 0 ? '33311 to 3388 666667' : '1388 to 1331 666667',
    ];
    const link = (name: string): [string, string] => [side.schemaName, name];

    const name = await invoice(9999994);
    const first = await pay(name);
    t.deepEqual(await state(), [M, M], 'paid: the VAT, and [22] has it once');
    t.deepEqual(await reminded(), [], 'nothing to say');
    await asBefore(c, side, first, 1666667);
    t.deepEqual(await reminded(), [tooMuch(name)], 'the check names it');
    t.deepEqual(
      await told(),
      bill ? [['BILLS_VAT_MOVED_WRONG', [name], M]] : [],
      'the return doesn’t say that a paid bill waits for its payment'
    );
    t.deepEqual(await state(), [1666667, M], 'as before the correction');

    const plain = await enter(-666667, []);
    t.deepEqual(await counted(), [], 'an entry without a link isn’t counted');
    t.deepEqual(await state(), [M, 333333], 'and [22] is wrong after it');
    await c.post(JE, plain, 'cancel');

    const entry = await enter(-666667, [link(name)]);
    t.deepEqual(await counted(), [entry], 'a linked one is');
    t.deepEqual(await reminded(), [], 'the check has nothing more to say');
    t.deepEqual(await told(), [], 'nor has the return');
    t.deepEqual(await state(), [M, M], 'the books and [22] are right');
    await c.post('Payment', first, 'cancel');
    const second = await pay(name);
    t.deepEqual(
      await state(),
      [M, M],
      'the payment entered again takes the rest, not all of it'
    );
    await c.post(JE, entry, 'cancel');
    t.deepEqual(await reminded(), [tooMuch(name)], 'named again');
    t.deepEqual(
      await state(),
      [1666667, M],
      'the entry cancelled: what the payment moved stays'
    );
    await c.post('Payment', second, 'cancel');
    await pay(name);
    t.deepEqual(await state(), [M, M], 'and entered again, it is right');
  });

test('353: what doesn’t count as a correcting entry', async (t) => {
  const side = SIDES[0];
  const { invoice, pay, enter, giveBack, counted } = await company(side);
  const link = (name: string): [string, string] => [SI, name];
  const a = await invoice(10 * M);
  const b = await invoice(10 * M);
  await enter(1000, [link(a), link(b)]);
  await enter(1000, [link(a)], '711');
  t.deepEqual(
    await counted(),
    [],
    'two invoices, or lines on other accounts beside them'
  );

  const paid = await pay(b);
  const both = await enter(1000, [link(b), ['Payment', paid]]);
  t.deepEqual(await counted(), [both], 'a link to the payment too is fine');

  const back = await giveBack(b, 1);
  t.deepEqual(await counted(), [both], 'also with a credit note');
  await enter(1000, [link(back)]);
  t.deepEqual(await counted(), [both], 'but none for the credit note itself');
});

for (const side of SIDES)
  test(`353: an entry and a credit note, ${side.schemaName}`, async (t) => {
    for (const [part, left] of [
      [1, 0],
      [0.4, 600000],
    ])
      for (const noteFirst of [false, true]) {
        const { c, invoice, pay, enter, giveBack, vatIn } = await company(side);
        const name = await invoice(10 * M);
        await asBefore(c, side, await pay(name), 0);
        if (noteFirst) await giveBack(name, part);
        await enter(M, [[side.schemaName, name]]);
        if (!noteFirst) await giveBack(name, part);
        t.deepEqual(
          [await vatIn('2026-09'), await vatIn('2026-10')],
          [
            [M, true],
            [left, true],
          ],
          `${part * 100}% back, ${noteFirst ? 'before' : 'after'} the entry`
        );
      }
  });

test('353: an entry, a credit note, then the rest is paid', async (t) => {
  for (const side of SIDES) {
    const { c, invoice, pay, enter, giveBack, vatIn, state } = await company(
      side
    );
    const name = await invoice(10 * M);
    await asBefore(c, side, await pay(name, 5 * M), 0);
    await enter(166667, [[side.schemaName, name]]);
    await giveBack(name, 0.4);
    await pay(name);
    t.equal((await state())[0], 600000, 'the ledger: 60% of the VAT');
    t.deepEqual(await vatIn('2026-10'), [600000, true], 'and [22]');
  }
});

test('353: paid wrongly in the month after the bill', async (t) => {
  const side = SIDES[1];
  const { c, invoice, pay, reminded, told } = await company(side);
  const august = await invoice(10 * M);
  await asBefore(c, side, await pay(august, undefined, '2026-09-10'), 0);
  const wrong = (name: string) => [name, 0, M, `1331 to 1388 ${M}`];
  t.deepEqual(await reminded('09', '30'), [wrong(august)], 'September: named');
  t.deepEqual(
    await told(),
    [['BILLS_VAT_HELD', [august], M]],
    'August’s return: it waited for its payment then'
  );
  const later = await invoice(10 * M, 'Less10', '2026-09-05');
  await asBefore(c, side, await pay(later, undefined, '2026-09-10'), 0);
  t.notOk(
    (await reminded()).some(([name]: string[]) => name === later),
    'a bill of September isn’t August’s to check'
  );
  t.deepEqual(await reminded('09', '30'), [wrong(august), wrong(later)]);
});

for (const side of SIDES)
  test(`353: an invoice with an entry cancelled, ${side.schemaName}`, async (t) => {
    const co = await company(side);
    const { c, invoice, pay, enter, counted, state, reminded, told } = co;
    const { schemaName } = side;
    const error = async (tool: string, more: Any) =>
      await c.write(tool, { schemaName, ...more }).then(
        () => null,
        (e: Any) => e
      );
    const refused = async (name: string) => {
      const asked = await error('request_approval', { name, action: 'cancel' });
      const core = await error('cancel_document', { name });
      return (
        asked &&
        core && [asked.details.reason, core.code, core.details, core.message]
      );
    };
    const name = await invoice(9999994);
    const payment = await pay(name);
    await asBefore(c, side, payment, 1666667);
    const entry = await enter(-666667, [[schemaName, name]]);
    await c.post('Payment', payment, 'cancel');
    const no = await refused(name);
    t.deepEqual(
      [no?.[0], no?.[1], no?.[2].coreCode, no?.[2].field],
      [
        'INVOICE_HELD_TAX_CORRECTED',
        'CONFLICT',
        'INVOICE_HELD_TAX_CORRECTED',
        'name',
      ],
      'while the entry stands: not approved, and the core refuses it as well'
    );
    t.ok(
      no?.[3].includes(`${entry} corrects its tax`) &&
        no[3].includes('Cancel that entry first'),
      no?.[3]
    );
    const back = await enter(666667, [[schemaName, name]]);
    t.deepEqual(await counted(), [entry, back], 'reversed by a linked one');
    await c.post(schemaName, name, 'cancel');
    t.deepEqual(await state(), [0, 0], 'then it can be, and nothing is left');

    // An entry linked to it after that, and the invoice deleted.
    await enter(1000, [[schemaName, name]]);
    t.deepEqual(await counted(), [], 'a cancelled invoice has none');
    await (await c.doc(schemaName, name)).delete();
    t.notOk(await c.fyo.db.exists(schemaName, name), 'gone');
    t.deepEqual(await counted(), []);
    t.deepEqual(await reminded(), [], 'the month’s check still opens');
    t.deepEqual(await told(), [], 'and so does the return');
    t.equal((await state())[0], 1000, 'the ledger has the entry');

    const other = await invoice(9999994);
    const wrong = await enter(1000, [[schemaName, other]]);
    t.ok(await refused(other));
    await c.post(JE, wrong, 'cancel');
    await c.post(schemaName, other, 'cancel');
    t.pass('the entry cancelled first: the invoice can be');
  });

test('353: a line that settles an invoice corrects nothing', async (t) => {
  const { c, invoice } = await company(SIDES[0]);
  const sale = (await c.doc(SI, await invoice(10 * M))) as Any;
  const moves = await heldTaxMovesOf(c.fyo, sale);
  const lines = (more: Any) => [
    { account: c.acc('33311'), credit: `${M}`, debit: '0' },
    { account: c.acc('3388'), credit: '0', debit: `${M}`, ...more },
  ];
  const is = (more: Any) =>
    !!heldTaxCorrectionOf(c.fyo, SI, moves, lines(more));
  t.deepEqual(
    [
      is({}),
      is({ referenceType: SI, referenceName: sale.name }),
      is({ heldTaxOf: sale.name }),
    ],
    [true, false, false]
  );
});

test('353: an entry before the payment, on an ordinary sale', async (t) => {
  const side = SIDES[0];
  const { invoice, pay, enter, state, reminded } = await company(side);
  const name = await invoice(10 * M, 'More10');
  await enter(300000, [[SI, name]]);
  t.deepEqual(await state(), [300000, M], '[22] has the sale’s VAT once');
  await pay(name);
  t.deepEqual(await state(), [M, M], 'the payment moves the rest');
  t.deepEqual(await reminded(), [], 'nothing to say');
  await enter(M, [[SI, name]]);
  t.deepEqual(
    await reminded(),
    [[name, 2 * M, M, `33311 to 3388 ${M}`]],
    'a second time by an entry: named, though the payment was right'
  );
});

test('353: the entry and the last payment in one batch', async (t) => {
  for (const side of SIDES) {
    const co = await company(side);
    const name = await co.invoice(9999994);
    const entry = await co.draftEntry(300000, [[side.schemaName, name]]);
    const payment = await co.draftPay(name);
    const out = await co.batch([JE, entry], ['Payment', payment]);
    t.equal(out.posted, 2, 'both post under the one approval');
    t.deepEqual(await co.state(), [M, M], 'the payment moves the rest');
  }
});

test('353: in one batch, an entry with lines on other accounts', async (t) => {
  const co = await company(SIDES[0]);
  const name = await co.invoice(9999994);
  const entry = await co.draftEntry(300000, [[SI, name]], '711');
  const payment = await co.draftPay(name);
  await co.batch([JE, entry], ['Payment', payment]);
  t.deepEqual(
    await co.state(),
    [M + 300000, M + 300000],
    'isn’t counted: the payment moves all of it'
  );
});

test('353: what the month’s check can’t say, it doesn’t', async (t) => {
  const side = SIDES[0];
  const { c, invoice, pay, reminded } = await company(side);
  const plain = await invoice(10 * M, 'More10');
  await asBefore(c, side, await pay(plain), 900000);
  // Issue 420: also where the split was right, for whatever reason.
  const wrong = [plain, 900000, M];
  const names = async () => (await reminded()).map((x: Any) => x.slice(0, 3));
  t.deepEqual(await names(), [wrong], 'less than its VAT was moved');

  const [one, other] = [await invoice(9999994), await invoice(9999994)];
  const paid = await pay(one);
  await asBefore(c, side, paid, 1666667);
  t.equal((await reminded()).length, 2, 'named');
  // As a payment of both from before issue 229, which names neither.
  const knex = (await knexOf(c.fyo)) as Any;
  await knex('TaxSummary')
    .where({ parent: paid })
    .update({ heldTaxOf: null, heldTaxOfType: null });
  const [row] = await knex('PaymentFor').where({ parent: paid });
  await knex('PaymentFor').insert({
    ...row,
    name: `${row.name as string}-2`,
    idx: 1,
    referenceName: other,
  });
  t.deepEqual(await names(), [wrong], 'how much was this sale’s isn’t known');
  const { heldTaxWrong } = await c.read('get_period_close_check', {
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.deepEqual(
    heldTaxWrong.invoices
      .filter((x: Any) => x.kind === 'unknown')
      .map((x: Any) => x.name),
    [other],
    'the one that isn’t paid in full: Pacioli can’t tell'
  );
  await knex('PaymentFor').where({ referenceName: other }).del();
});

test('420: a bill in two payments that each moved its whole VAT', async (t) => {
  const side = SIDES.find((s) => s.schemaName === PI)!;
  const { c, invoice, pay, reminded, told, vatIn } = await company(side);
  const name = await invoice(10 * M, 'More10');
  const lines = async () => {
    const r = await c.read('get_vat_return', { period: '2026-08' });
    return ['24', '25'].map((id) =>
      Number(r.indicators.find((i: Any) => i.id === id).value)
    );
  };
  const once = await lines();
  t.ok(once[0] > 0, once.join());
  const parts = [await pay(name, 5 * M), await pay(name)];
  t.deepEqual(await lines(), once);
  const [next] = await vatIn('2026-09');
  for (const part of parts) await asBefore(c, side, part, M);
  t.deepEqual(await lines(), once, '[24] and [25] have it once');
  t.equal((await vatIn('2026-09'))[0], next, 'and so has the next [22]');
  t.deepEqual(await told(), [['BILLS_VAT_MOVED_WRONG', [name], M]]);
  t.deepEqual(await reminded(), [[name, 2 * M, M, `1388 to 1331 ${M}`]]);

  // One that is still open isn't among them: its last payment puts it right.
  const open = await invoice(10 * M, 'More10');
  await asBefore(c, side, await pay(open, 5 * M), 1.5 * M);
  t.deepEqual(
    (await told()).sort(),
    [
      ['BILLS_VAT_HELD', [open], M],
      ['BILLS_VAT_MOVED_WRONG', [name], M],
    ],
    'the return says of it that its VAT waits'
  );
});

test('420: an entry for each line of the list, approved together', async (t) => {
  const side = SIDES[0];
  const { c, invoice, pay, draftEntry, batch, reminded, counted } =
    await company(side);
  const names = [await invoice(9999994), await invoice(9999994)];
  for (const name of names) await asBefore(c, side, await pay(name), 1666667);
  t.equal((await reminded()).length, 2);
  const drafts: string[] = [];
  for (const name of names)
    drafts.push(await draftEntry(-666667, [[side.schemaName, name]]));
  t.equal((await reminded()).length, 2, 'a draft changes nothing');
  await batch(...drafts.map((name): [string, string] => [JE, name]));
  t.deepEqual((await counted()).sort(), [...drafts].sort());
  t.deepEqual(await reminded(), [], 'the list is empty');
});

test('353: in one batch, the payment first', async (t) => {
  const co = await company(SIDES[0]);
  const name = await co.invoice(9999994);
  const payment = await co.draftPay(name);
  const entry = await co.draftEntry(300000, [[SI, name]]);
  await co.batch(['Payment', payment], [JE, entry]);
  t.deepEqual(
    await co.state(),
    [M + 300000, M],
    'the payment moves all of it, as posted alone, and the entry adds to it'
  );
  t.deepEqual(
    (await co.reminded()).map((x: Any) => x.slice(0, 3)),
    [[name, M + 300000, M]],
    'the month’s check names it'
  );
});

test('353: an approval that waits while the correction posts', async (t) => {
  const side = SIDES[0];
  const { c, invoice, draftPay, enter, state } = await company(side);
  const name = await invoice(10 * M, 'More10');
  const payment = await draftPay(name);
  const asked = await c.write('request_approval', {
    schemaName: 'Payment',
    name: payment,
  });
  await decideApproval(
    c.fyo,
    asked.approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  await enter(300000, [[SI, name]]);
  const refused = await c
    .write('submit_document', { schemaName: 'Payment', name: payment })
    .then(
      () => null,
      (e: Any) => e.code
    );
  t.equal(refused, 'APPROVAL_STALE', 'what was approved isn’t what would post');
  t.deepEqual(await state(), [300000, M], 'nothing posted');
  await c.post('Payment', payment);
  t.deepEqual(await state(), [M, M], 'asked again, it moves the rest');
});

test('353: a last payment that takes VAT back', async (t) => {
  for (const side of SIDES) {
    const { c, invoice, pay, draftPay, state } = await company(side);
    const name = await invoice(9999994);
    await asBefore(c, side, await pay(name, 27 * M), 1500001);
    const last = await draftPay(name);
    const asked = await c.write('request_approval', {
      schemaName: 'Payment',
      name: last,
    });
    const seen = JSON.stringify(
      await c.read('get_approval', { id: asked.approval.id })
    );
    t.ok(/500001|500,001/.test(seen), 'the approval has the amount');
    await c.post('Payment', last);
    t.deepEqual(await state(), [M, M], 'it posts, and the VAT is right');
  }
});

test('353: a sale in US dollars', async (t) => {
  const { c, enter, state, counted } = await company(SIDES[0]);
  await c.write('create_party', {
    name: 'KH USD',
    role: 'Customer',
    currency: 'USD',
  });
  const sale = async () => {
    const d = await c.write('create_draft_sales_invoice', {
      party: 'KH USD',
      receivableAccount: c.acc('131'),
      date: '2026-08-05',
      exchangeRate: '25000',
      items: [
        { item: 'Dịch vụ', quantity: 1, rate: '800', tax: 'Held5' },
        { item: 'Thu hộ', quantity: 1, rate: '390', tax: 'Less10' },
      ],
    });
    await c.post(SI, d.name);
    return d.name as string;
  };
  const settle = async (invoice: string) => {
    const { journalEntry } = await c.write('create_draft_payment', {
      invoiceType: SI,
      invoice,
      amount: '1191.00',
      exchangeRate: '25000',
      date: '2026-08-20',
      cashAccount: c.acc('1111'),
      paymentMethod: 'Cash',
    });
    await c.post(JE, journalEntry.name);
  };
  await settle(await sale());
  t.deepEqual(await state(), [M, M], '40 dollars of VAT, not 1');
  const second = await sale();
  const entry = await enter(300000, [[SI, second]]);
  t.deepEqual(await counted(), [entry], 'the entry in đồng counts');
  await settle(second);
  t.deepEqual(await state(), [2 * M, 2 * M], 'the settlement moves the rest');
});

test('close', closeAll);
