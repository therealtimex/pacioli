/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/restrict-template-expressions */
/**
 * Issues 336 and 450: a bill or a sale entered after the return for its month
 * was filed, for goods from before the change to the deduction method. The next
 * return names its VAT for [38] or [37], and says there too that, as we read
 * the law, it belongs on neither. Made-up company and figures (shared rule 9).
 */
import test from 'tape';
import type { Any, Company } from './vatCompany287';
import { handleApprovalsRequest } from '../approverHttp';
import { closeAll, make, PI, TOKEN } from './vatCompany287';
import { file, fileSaid } from './vatFiled403';
import { at } from './vatReturnMoment';

const SI = 'SalesInvoice';
const M = 1e6;
const nameOf = (r: Any) => String(r.draft?.name ?? r.name);

/** Direct from July, deducting from 1 October 2026. */
async function changed() {
  const c = await make('tt133');
  for (const [method, effectiveFrom] of [
    ['direct', '2026-07-01'],
    ['deduction', '2026-10-01'],
  ])
    await c.set({ vatMethod: { method, effectiveFrom } });
  return c;
}
/** A bill of 0.3 million of VAT for each unit, its goods by day. */
async function bill(c: Company, date: string, came: [string, number][]) {
  const units = came.reduce((n, [, q]) => n + q, 0);
  const o = await c.write('create_draft_purchase_order', {
    ...{ party: 'NCC', date: came[0][0] },
    items: [
      { item: 'Hàng', quantity: units, rate: '3000000', tax: 'VAT-10-IN' },
    ],
  });
  const order = nameOf(o);
  await c.write('confirm_order', { order });
  for (const [day, quantity] of came) {
    const [line] = (await c.fyo.db.getAllRaw('PurchaseOrderItem', {
      fields: ['name'],
      filters: { parent: order },
    })) as Any[];
    const r = await c.write('draft_receipt_from_order', {
      ...{ order, date: day },
      lines: [{ orderItem: line.name, quantity }],
    });
    await c.post('PurchaseReceipt', nameOf(r));
  }
  const b = nameOf(await c.write('draft_invoice_from_order', { order, date }));
  await c.post(PI, b);
  return b;
}
async function sale(c: Company, date: string, vat: number, more: Any = {}) {
  const { name } = await c.write('create_draft_sales_invoice', {
    ...{ party: 'KH', date },
    items: [
      {
        ...{ item: 'Dịch vụ', quantity: 1, tax: 'VAT-10-OUT' },
        rate: String(vat * 10 * M),
      },
    ],
    ...more,
  });
  await c.post(SI, name);
  return name as string;
}
const NOV_15 = '2026-11-15T03:00:00.000Z';
const NOV_25 = '2026-11-25T03:00:00.000Z';
const DEC_15 = '2026-12-15T03:00:00.000Z';
const JAN_5 = '2027-01-05T03:00:00.000Z';
const filed = (
  c: Company,
  period: string,
  f: Record<string, number>,
  on: string,
  /** `fileSaid`: with what the owner says that [38] was for. */
  as = file
) =>
  at(on, async () => {
    const all = { '37': 0, '38': 0, '40': 0, '43': 0, ...f };
    const r = await as(c as Any, period, all, { filedOn: on.slice(0, 10) });
    if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
  });
/** What the return says of October, its amounts by line, and its figures. */
const read = (c: Company, period = '2026-11', on = DEC_15) =>
  at(on, async () => {
    const r = await c.read('get_vat_return', { period });
    const issue = r.issues.find((i: Any) => i.code === 'FILED_LATER');
    return {
      words: String(issue?.message ?? ''),
      say: issue?.say ?? [],
      its: issue?.periods?.[0]?.beforeChange ?? [],
      named: (r.namedFor ?? []).map((x: Any) => [
        x.line,
        ...x.amounts.map((a: Any) => Number(a.amount) / M),
      ]),
      figures: ['22', '37', '38', '40', '43'].map((id) =>
        Number(r.indicators.find((i: Any) => i.id === id)?.value ?? 0)
      ),
    };
  });
/** As the VAT return page sends it: this bill's VAT can't be deducted. */
async function cannot(c: Company, name: string) {
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        vatAnswered: {
          period: '2026-11',
          places: [
            {
              ...{ of: `${PI}/${name}`, period: '2026-10' },
              ...{ way: 'favour', at: 'cannot' },
            },
          ],
        },
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'test',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
}
const times = (text: string, part: string) => text.split(part).length - 1;
const LAW_BILL = 'it can’t be deducted on any return.';
const LAW_SALE = 'these sales belong on your last 04/GTGT';

test('336: a bill entered late, for goods from before the change', async (t) => {
  const c = await changed();
  await bill(c, '2026-10-20', [['2026-10-19', 2]]);
  await filed(c, '2026-10', { '43': 0.6 }, NOV_15);
  const plain = await at(NOV_25, () =>
    bill(c, '2026-10-05', [['2026-10-04', 1]])
  );
  const none = await read(c);
  t.deepEqual(none.its, [], 'goods after the change: nothing more');
  t.notOk(none.words.includes('direct method'), none.words);
  const old = await at(NOV_25, () =>
    bill(c, '2026-10-05', [['2026-09-26', 2]])
  );
  const r = await read(c);
  t.deepEqual(r.its, [
    { way: 'favour', since: '2026-10-01', documents: [old], vat: '600000.00' },
  ]);
  t.ok(
    r.words.includes(
      `600000.00 of this VAT is on bills for goods or services that came before 2026-10-01, while you were on the direct method: ${old}. As we read the law, ${LAW_BILL} Ask your accountant before you put it in [38]. If they say that it can’t be deducted, two things are to do: `
    ),
    r.words
  );
  t.ok(
    r.words.indexOf(LAW_BILL) < r.words.indexOf('Entered or cancelled since'),
    'before the list of documents'
  );
  t.deepEqual(r.named, [['38', 0.9]], 'named as before, both of them');
  t.deepEqual(r.figures, none.figures, 'no figure changes');
  // The owner says that it can't be deducted: neither is said any more.
  await at(DEC_15, () => cannot(c, old));
  const answered = await read(c);
  t.deepEqual([answered.its, answered.named], [[], [['38', 0.3]]]);
  await filed(c, '2026-11', { '38': 0.3, '43': 0.9 }, DEC_15);
  const december = await read(c, '2026-12', JAN_5);
  t.deepEqual([december.its, december.named], [[], []], december.words);
  t.ok(plain !== old);
  await closeAll();
  t.end();
});

test('336: only a part of its goods came before the change', async (t) => {
  for (const isSaid of [false, true]) {
    const c = await changed();
    await bill(c, '2026-10-20', [['2026-10-19', 2]]);
    await filed(c, '2026-10', { '43': 0.6 }, NOV_15);
    await at(NOV_25, () =>
      bill(c, '2026-10-15', [
        ['2026-09-26', 1],
        ['2026-10-12', 2],
      ])
    );
    const r = await read(c);
    t.deepEqual(
      r.its.map((x: Any) => x.vat),
      ['300000.00']
    );
    t.deepEqual(r.named, [['38', 0.9]]);
    // November has 0.5 of its 0.9.
    await filed(
      c,
      '2026-11',
      { '38': 0.5, '43': 1.1 },
      DEC_15,
      isSaid ? (fileSaid as typeof file) : file
    );
    const { its, words } = await read(c, '2026-12', JAN_5);
    // Said to be for this bill, nobody knows for which of its goods.
    t.deepEqual(
      its.map((x: Any) => x.vat),
      [isSaid ? undefined : '300000.00'],
      words
    );
    t.equal(words.includes('Some of this VAT is on bills'), isSaid, words);
    t.equal(
      words.includes('before you put it in [38].'),
      isSaid,
      'an open question names no line'
    );
    t.equal(times(words, LAW_BILL), 1, 'once, however many reasons');
    await closeAll();
  }
  t.end();
});

test('336: a sale entered late, delivered before the change', async (t) => {
  for (const isCredit of [true, false]) {
    const c = await changed();
    if (isCredit) await bill(c, '2026-10-20', [['2026-10-19', 2]]);
    else await sale(c, '2026-10-20', 1);
    await filed(c, '2026-10', isCredit ? { '43': 0.6 } : { '40': 1 }, NOV_15);
    const old = await at(NOV_25, () =>
      sale(c, '2026-10-05', 0.4, { deliveredOn: '2026-09-26' })
    );
    const r = await read(c);
    t.deepEqual(r.its, [
      {
        way: 'against',
        since: '2026-10-01',
        documents: [old],
        vat: '400000.00',
      },
    ]);
    t.ok(r.words.includes(`on sales delivered before 2026-10-01`), r.words);
    t.equal(times(r.words, LAW_SALE), 1);
    // With tax to pay it goes on a supplementary return, on no line of this.
    t.ok(
      r.words.includes(
        'Ask your accountant soon which return is to be corrected: the one for 2026-10, or your last 04/GTGT. Change nothing yourself before that'
      ),
      'also where it is on no line of this return'
    );
    t.notOk(r.words.includes('before you put it in'), 'left out, it is owed');
    t.deepEqual(r.named, isCredit ? [['37', 0.4]] : []);
    await closeAll();
  }
  t.end();
});

test('336: each way by itself, and a note is neither', async (t) => {
  const c = await changed();
  await bill(c, '2026-10-20', [['2026-10-19', 2]]);
  const first = await sale(c, '2026-10-02', 0.2, { deliveredOn: '2026-09-28' });
  await filed(c, '2026-10', { '43': 0.4 }, NOV_15);
  await at(NOV_25, async () => {
    const note = await c.write('create_draft_credit_note', {
      ...{ invoiceType: SI, invoice: first, date: '2026-10-25' },
      ...{ returnReason: 'trả lại' },
      lines: [{ item: 'Dịch vụ', quantity: 1 }],
    });
    await c.post(SI, note.name);
  });
  const noted = await read(c);
  t.deepEqual(noted.its, [], 'a credit note is no bill');
  t.deepEqual(noted.named, [['38', 0.2]]);
  await at(NOV_25, () => bill(c, '2026-10-05', [['2026-09-26', 1]]));
  await at(NOV_25, () =>
    sale(c, '2026-10-05', 0.1, { deliveredOn: '2026-09-26' })
  );
  const r = await read(c);
  t.deepEqual(
    r.its.map((x: Any) => [x.way, x.vat]),
    [
      ['favour', '300000.00'],
      ['against', '100000.00'],
    ]
  );
  t.deepEqual([times(r.words, LAW_BILL), times(r.words, LAW_SALE)], [1, 1]);
  t.ok(
    r.words.includes('before you put it in [38].') &&
      r.words.includes('which return is to be corrected'),
    r.words
  );
  await closeAll();
  t.end();
});
