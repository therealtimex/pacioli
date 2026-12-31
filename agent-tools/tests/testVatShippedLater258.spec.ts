/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issues 258 and 462: Month end of the period in which the 8 % rate ended (and
 * fuel's relief) names the sales dated by then whose goods left after it, also
 * those whose shipment was posted before Pacioli said anything. No figure and
 * nothing else in the answer changes. Synthetic companies; every name and
 * figure is made up (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { Any, closeAll, Company, group, make } from './vatCompany287';

const [EIGHT, TEN, NONE] = ['VAT-8-OUT', 'VAT-10-OUT', 'VAT-KKKNT-OUT'];
const [SI, SH] = ['SalesInvoice', 'Shipment'];
const [DEC, JAN] = ['2026-12-30', '2027-01-04'];
const method = (value: string, effectiveFrom = '2026-01-01') => ({
  vatMethod: { method: value, effectiveFrom },
});
const december = () => pinClock('2026-12-30T10:00:00+07:00');
const january = () => pinClock('2027-01-05T10:00:00+07:00');
const MONTH = { fromDate: '2026-12-01', toDate: '2026-12-31' };
const line = (tax: string | null, quantity = 2, item = 'Hàng') => ({
  ...{ item, quantity, tax, rate: '1000000' },
});

async function stocked(type: string | null = null, setup: Any = {}, set?: Any) {
  december();
  const c = await make(type, set, true, setup);
  await c.write('create_item', {
    ...{ name: 'Kệ', for: 'Both', itemType: 'Product', trackItem: true },
    ...{ incomeAccount: c.acc('5111'), tax: null },
  });
  const r = await c.write('create_draft_purchase_receipt', {
    ...{ party: 'NCC', date: '2026-12-01' },
    items: ['Hàng', 'Kệ'].map((item) => ({
      ...{ item, quantity: 500, rate: '600000', location: c.location },
    })),
  });
  await c.post('PurchaseReceipt', r.name);
  return c;
}
/** A sale typed by hand, posted. */
async function sale(c: Company, items: Any[], date = DEC) {
  const { name } = await c.write('create_draft_sales_invoice', {
    ...{ party: 'KH', date, items },
  });
  await c.post(SI, name);
  return name as string;
}
async function ship(c: Company, invoice: string, date = JAN, more: Any = {}) {
  const { name } = await c.write('draft_shipment_from_invoice', {
    ...{ invoice, date, location: c.location },
    ...more,
  });
  await c.post(SH, name);
  return name as string;
}
/** An order with its invoice posted; the shipments come from the order. */
async function ordered(c: Company, items: Any[]) {
  const so = await c.write('create_draft_sales_order', {
    ...{ party: 'KH', date: '2026-12-20', items },
  });
  await c.write('confirm_order', { order: so.name });
  const { draft } = await c.write('draft_invoice_from_order', {
    ...{ order: so.name, date: '2026-12-31' },
  });
  await c.post(SI, draft.name);
  const ids = so.progress.lines.map((l: Any) => l.orderItem as string);
  const send = async (date: string, quantity: number, at = 0) => {
    const r = await c.write('draft_shipment_from_order', {
      ...{ order: so.name, date, location: c.location },
      lines: [{ orderItem: ids[at], quantity }],
    });
    await c.post(SH, r.draft.name);
    return r.draft.name as string;
  };
  return { invoice: draft.name as string, send };
}
async function credit(c: Company, invoice: string, quantity: number, on = JAN) {
  const { name } = await c.write('create_draft_credit_note', {
    ...{ invoiceType: SI, invoice, date: on, returnReason: 'sai thuế' },
    lines: [{ item: 'Hàng', quantity }],
  });
  await c.post(SI, name);
  return name as string;
}
/** The goods of a credit note come back, too; against which shipments. */
async function back(c: Company, note: string) {
  const { drafts } = await c.write('draft_stock_return_for_note', {
    ...{ invoiceType: SI, note },
  });
  const against: string[] = [];
  for (const { name } of drafts) {
    await c.post(SH, name);
    const doc = await c.fyo.doc.getDoc(SH, name);
    against.push(String(doc.returnAgainst));
  }
  return against;
}
const monthEnd = (c: Company, period: Any = MONTH) =>
  c.read('get_period_close_check', period);
const LATER = ['vatCutShippedLater', 'fuelShippedLater'] as const;
const named = async (c: Company, period: Any = MONTH) => {
  const r = await monthEnd(c, period);
  return LATER.map((k) => r[k]?.invoices.map((x: Any) => x.name) ?? null);
};

test('December’s Month end names them, by hand and by an order', async (t) => {
  const c = await stocked();
  const cut = await sale(c, [line(TEN), line(EIGHT, 2, 'Kệ')]);
  const fuel = await sale(c, [line(NONE)]);
  const ten = await sale(c, [line(TEN)]);
  const inTime = await sale(c, [line(EIGHT)]);
  const waits = await sale(c, [line(EIGHT)]);
  const parts = await ordered(c, [line(EIGHT, 5)]);
  await ship(c, inTime, '2026-12-31');
  await parts.send(DEC, 2);
  const before = await monthEnd(c);
  for (const k of LATER) t.notOk(k in before, `${k}: absent with none`);

  january();
  const s1 = await ship(c, cut);
  const s2 = await ship(c, fuel);
  await ship(c, ten);
  const [s3, s4] = [await parts.send(JAN, 1), await parts.send(JAN, 2)];
  const after = await monthEnd(c);
  const its = after.vatCutShippedLater;
  t.deepEqual(
    [its.count, its.invoices],
    [
      2,
      [
        { name: cut, lines: [2], shipments: [s1] },
        { name: parts.invoice, lines: [1], shipments: [s3, s4] },
      ],
    ],
    `not ${ten} at 10%, ${inTime} in time, or ${waits} without a shipment`
  );
  t.deepEqual(after.fuelShippedLater.invoices, [
    { name: fuel, lines: [1], shipments: [s2] },
  ]);
  t.equal(
    its.lines[0].en,
    `${cut} (30/12/2026), KH: 8% VAT on line 2, Kệ. Left on 04/01/2027 (${s1}).`
  );
  t.equal(
    its.lines[1].en,
    `${parts.invoice} (31/12/2026), KH: 8% VAT on line 1, Hàng (part shipped by 31/12/2026). Left on 04/01/2027 (${s3}), 04/01/2027 (${s4}).`
  );
  t.equal(
    after.fuelShippedLater.lines[0].vi,
    `${fuel} (30/12/2026), KH: không có thuế GTGT ở dòng 1, Hàng. Xuất ngày 04/01/2027 (${s2}).`
  );
  // Nobody has said how it pays VAT: that comes before any 10 %.
  const dated = /These invoices are dated on or before 31\/12\/2026\./;
  const maybeTen =
    /For goods transferred after 31\/12\/2026, 10% may apply unless relief is extended\./;
  const inOrder = (words: Any, ...parts: RegExp[]) => {
    const said = (words.en as string).split('\n');
    t.equal(said.length, parts.length, 'its paragraphs');
    parts.forEach((p, i) => t.match(said[i], p));
  };
  const asked =
    /^Do you pay VAT on revenue\? .* only for the deduction method\.$/;
  const show =
    /^Show this list to your accountant .* Is the VAT wrong on an invoice already issued\?/;
  inOrder(
    its.words,
    asked,
    /^The 8% rate ended on 31\/12\/2026 \(.+\)\. These invoices/,
    show
  );
  t.match(its.words.en, maybeTen);
  inOrder(
    after.fuelShippedLater.words,
    /^Pacioli can’t tell: is any of this petrol, .* aviation fuel\?$/,
    asked,
    /^Check when the buyer .* After that day it is normally 10%/,
    dated,
    /^If none is fuel/,
    show
  );
  t.equal(after.ready, before.ready, 'a reminder: nothing is held up');
  t.deepEqual(after.trialBalance, before.trialBalance);
  t.equal(before.ready, true);

  t.deepEqual(
    await named(c, { fromDate: '2026-10-01', toDate: '2026-12-31' }),
    [[cut, parts.invoice], [fuel]],
    'the quarter too'
  );
  for (const [fromDate, toDate] of [
    ['2026-11-01', '2026-11-30'],
    ['2027-01-01', '2027-01-31'],
  ])
    t.deepEqual(await named(c, { fromDate, toDate }), [null, null], toDate);
  t.end();
});

test('a company on the deduction method isn’t asked how it pays', async (t) => {
  const c = await stocked('tt133', {}, method('deduction'));
  const [a, b] = [await sale(c, [line(EIGHT)]), await sale(c, [line(NONE)])];
  january();
  await ship(c, a);
  await ship(c, b);
  t.deepEqual(await named(c), [[a], [b]]);
  const r = await monthEnd(c);
  for (const k of LATER) {
    t.notOk(/pay VAT on revenue/.test(r[k].words.en), k);
    t.match(r[k].words.en, /10% may apply/, k);
  }
  t.end();
});

test('put right, cancelled or sent back', async (t) => {
  const c = await stocked();
  const all = await sale(c, [line(EIGHT, 3)]);
  const one = await sale(c, [line(EIGHT, 3)]);
  const undone = await sale(c, [line(EIGHT)]);
  const oil = await sale(c, [line(NONE, 3)]);
  january();
  for (const x of [all, one, oil]) await ship(c, x);
  const gone = await ship(c, undone);
  t.deepEqual(await named(c), [[all, one, undone], [oil]]);
  await c.post(SH, gone, 'cancel');
  t.deepEqual(await named(c), [[all, one], [oil]], 'its shipment is cancelled');
  const again = await ship(c, undone);
  const { vatCutShippedLater: its } = await monthEnd(c);
  t.deepEqual(
    its.invoices[2],
    { name: undone, lines: [1], shipments: [again] },
    'sent again: without the cancelled one'
  );
  await c.post(SH, again, 'cancel');
  await credit(c, all, 3);
  await credit(c, one, 1);
  await credit(c, oil, 3);
  t.deepEqual(await named(c), [[one], null], 'credited in full: put right');
  t.end();
});

for (const [tax, at] of [
  [EIGHT, 0],
  [NONE, 1],
] as const)
  test(`${tax}: goods that came back don't hide January's`, async (t) => {
    const c = await stocked();
    const some = await ordered(c, [line(tax, 10)]);
    const none = await ordered(c, [line(tax, 10)]);
    const late = await ordered(c, [line(tax, 10)]);
    const kept = await ordered(c, [line(tax, 10)]);
    for (const o of [some, none, late, kept]) await o.send(DEC, 6);
    for (const o of [some, none])
      await back(c, await credit(c, o.invoice, 4, '2026-12-31'));
    january();
    await some.send(JAN, 4);
    const ofJanuary = await late.send(JAN, 4);
    await kept.send(JAN, 4);
    const its = async () => (await named(c))[at];
    t.deepEqual(
      await its(),
      [some.invoice, late.invoice, kept.invoice],
      'December’s goods came back; nothing left later where the rest waits'
    );
    await credit(c, kept.invoice, 4);
    t.deepEqual(
      await its(),
      [some.invoice, late.invoice],
      'January’s part credited, nothing came back: put right'
    );
    const against = await back(c, await credit(c, late.invoice, 4));
    t.deepEqual(
      await its(),
      against.includes(ofJanuary)
        ? [some.invoice]
        : [some.invoice, late.invoice],
      `came back from ${against.join(', ')}; January's is ${ofJanuary}`
    );
    t.end();
  });

test('whatever the financial year, and only where it applies', async (t) => {
  const march = await stocked(null, {
    ...{ fiscalYearStart: '2026-04-01', fiscalYearEnd: '2027-03-31' },
  });
  const [a, b] = [
    await sale(march, [line(EIGHT)]),
    await sale(march, [line(NONE)]),
  ];
  january();
  await ship(march, a);
  await ship(march, b);
  const r = await monthEnd(march);
  t.notOk(r.goodsAcrossYearEnd, 'no year ends in December');
  t.deepEqual(await named(march), [[a], [b]]);

  // On its revenue: fuel isn't asked about there, as on the shipment.
  const micro = await stocked('micro', {}, group(1));
  const x = await sale(micro, [line(null)]);
  january();
  await ship(micro, x);
  t.deepEqual(await named(micro), [null, null]);
  december();
  const y = await sale(micro, [line(EIGHT)]);
  january();
  await ship(micro, y);
  const { words } = (await monthEnd(micro)).vatCutShippedLater;
  t.match(words.en, /^You pay VAT on revenue\. Ask your accountant whether/);
  for (const w of Object.values(words))
    t.notOk(/10 ?%/.test(String(w)), 'never 10% to a company on its revenue');
  t.end();
});

test('an extension of the rate that follows on: nothing to say', async (t) => {
  const c = await stocked();
  const x = await sale(c, [line(EIGHT)]);
  january();
  await ship(c, x);
  t.deepEqual(await named(c), [[x], null]);
  await c.set({
    vatCutExtensions: {
      cuts: [
        {
          ...{ from: '2027-01-01', through: '2027-06-30' },
          basis: 'Nghị quyết mẫu 999/2027/QH16',
        },
      ],
    },
  });
  t.deepEqual(await named(c), [null, null]);
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
