/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 253, step 1: a bill that was made from a goods receipt takes no
 * discount when it has more goods than the receipt has left to bill; and the
 * way out that the refusal names, to its end. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { decideApproval, documentHash } from '../approvals';
import { C, company, RECEIPT, refusal, typed } from './billDiscount253';
import { Any, closeAll, PI, TOKEN } from './vatCompany287';
import { METHODS, VAT } from './vatGoods287';

const OFF = { discountPercent: '10' };
const CODE = 'DISCOUNT_PAST_RECEIPT';
type Line = [item: string, quantity: number, rate: number];
const rows = (lines: Line[]) =>
  lines.map(([item, quantity, rate]) => ({ item, quantity, rate }));
const change = (c: C, name: string, lines: Line[], more: Any = {}) =>
  c.write('update_draft_invoice', {
    schemaName: PI,
    name,
    party: 'NCC',
    date: '2026-12-08',
    items: rows(lines).map((l) => ({ ...l, rate: String(l.rate), tax: VAT })),
    ...more,
  });
const draftOf = async (c: C, receipt: Doc, more: Any = {}) =>
  (
    await c.write('draft_invoice_from_receipt', {
      receipt: receipt.name,
      date: '2026-12-08',
      ...more,
    })
  ).name as string;
/** Goods sent back before any bill, without a debit note. */
const backOf = async (
  c: C,
  receipt: Doc,
  item: string,
  quantity: number,
  rate = 100000
) => {
  const r = c.fyo.doc.getNewDoc(RECEIPT, {
    party: 'NCC',
    date: new Date('2026-12-05T00:00:00'),
    returnAgainst: receipt.name,
    returnReason: 'Trả lại hàng',
  });
  await r.append('items', {
    item,
    location: c.location,
    quantity: -quantity,
    rate,
  });
  await r.sync();
  await r.submit();
  return r;
};

test('more goods than the receipt has: no discount, in either order', async (t) => {
  const c = await company();
  const [a, b] = [await c.item(), await c.item()];
  const came: Line[] = [
    [a, 2, 90000],
    [a, 1, 80000],
  ];
  const receipt = await c.receive(rows(came), '2026-12-01');
  const name = await draftOf(c, receipt);
  const now = async () => documentHash(await c.doc(PI, name));
  const wide: [string, Line[], string][] = [
    ['a line more', [...came, [a, 2, 60000]], `5 of ${a}, and 3 are left`],
    [
      'more units',
      [
        [a, 2, 90000],
        [a, 3, 80000],
      ],
      `5 of ${a}, and 3 are left`,
    ],
    ['another item', [...came, [b, 2, 60000]], `2 of ${b}, and none is left`],
    [
      'as many, but more at one price',
      [
        [a, 1, 90000],
        [a, 2, 80000],
      ],
      `2 of ${a} at `,
    ],
    [
      'fewer, but one at a new price',
      [
        [a, 1, 90000],
        [a, 1, 85000],
      ],
      'and PREC-1001 has none at that price',
    ],
    ['one new price for all', [[a, 3, 85000]], 'has none at that price'],
  ];
  const noRest = wide.slice(3).map(([what]) => what);
  for (const [what, lines, words] of wide) {
    await change(c, name, lines);
    const plain = await now();
    for (const off of [OFF, { discountAmount: '1000' }]) {
      const no = await refusal(() => change(c, name, lines, off));
      t.equal(no?.code, CODE, `${what}: the lines first`);
      t.ok(no?.message.startsWith(Object.keys(off)[0]), 'at its field');
      t.equal(
        no?.message.includes('When the rest has come in'),
        !noRest.includes(what),
        'a rest will come, or not'
      );
      t.ok(no?.message.includes(words), no?.message);
      t.ok(no?.message.includes('The draft is unchanged.'));
    }
    t.equal(await now(), plain, 'the draft is as it was');
    const { discount } = await change(c, name, came, OFF);
    t.equal(discount.applied, '26000.00', 'just what came in: taken');
    const kept = await now();
    const no = await refusal(() => change(c, name, lines, OFF));
    t.equal(no?.code, CODE, `${what}: the discount first`);
    t.equal(await now(), kept);
  }
});

test('what the receipt has, less of it, or a service too: taken', async (t) => {
  // At first in, first out, less of it isn't: testBillDiscountPrices253.
  const c = await company('MovingAverage');
  const a = await c.item();
  const receipt = await c.receive(
    rows([
      [a, 2, 90000],
      [a, 1, 80000],
    ]),
    '2026-12-01'
  );
  const name = await draftOf(c, receipt);
  const fits: Line[][] = [
    [[a, 2, 90000]],
    [
      [a, 1, 80000],
      [a, 2, 90000],
    ],
    [
      [a, 2, 90000],
      [a, 1, 80000],
      ['Dịch vụ', 1, 50000],
    ],
  ];
  for (const lines of fits)
    t.ok((await change(c, name, lines, OFF)).discount, JSON.stringify(lines));
  // Another price is a difference in price, as without a discount, where the
  // goods came in at one price.
  const b = await c.item();
  const one = await c.receive(rows([[b, 3, 90000]]), '2026-12-01');
  const same = await draftOf(c, one);
  t.ok((await change(c, same, [[b, 3, 85000]], OFF)).discount);
  // Typed, so with no receipt behind it.
  t.ok(
    (await typed(c, [{ item: a, quantity: 9, rate: '1', tax: VAT }], OFF))
      .discount
  );
});

test('goods gone since the draft: no request, no approval, no posting', async (t) => {
  const c = await company();
  const a = await c.item();
  const words = `10 of ${a}, and 8 are left, as 2 went back. Ask the Human`;
  const back = (receipt: Doc) => backOf(c, receipt, a, 2);
  const drafted = async () => {
    const receipt = await c.receive(rows([[a, 10, 100000]]), '2026-12-01');
    const { name } = await c.billOf(receipt, '2026-12-08', OFF);
    return { receipt, name };
  };
  const ask = (name: string) =>
    c.write('request_approval', { schemaName: PI, name });

  const first = await drafted();
  await back(first.receipt);
  const no = await refusal(() => ask(first.name));
  t.ok(no?.message.includes(words), no?.message);

  const second = await drafted();
  await ask(second.name);
  await back(second.receipt);
  const late = await refusal(() => c.post(PI, second.name));
  t.ok(late?.message.includes(words), late?.message);
  t.notOk((await c.doc(PI, second.name)).submitted);

  // Asked before, and gone before the owner decides; then before it posts.
  const decide = (id: string) =>
    decideApproval(
      c.fyo,
      id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
  const third = await drafted();
  const asked = await ask(third.name);
  await back(third.receipt);
  const undecided = await refusal(() => decide(asked.approval.id));
  t.ok(undecided?.message.includes(words), undecided?.message);

  const fourth = await drafted();
  await decide((await ask(fourth.name)).approval.id);
  await back(fourth.receipt);
  const unposted = await refusal(() =>
    c.write('submit_document', { schemaName: PI, name: fourth.name })
  );
  t.ok(unposted?.message.includes(words), unposted?.message);
  t.notOk((await c.doc(PI, fourth.name)).submitted);
});

test('a discount on a line, as in a draft from Frappe Books', async (t) => {
  const c = await company();
  const a = await c.item();
  for (const quantity of [5, 6]) {
    const receipt = await c.receive(rows([[a, 5, 100000]]), '2026-12-01');
    const name = await draftOf(c, receipt);
    const bill = (await c.doc(PI, name)) as Invoice;
    await bill.items![0].set('quantity', quantity);
    await bill.items![0].set('itemDiscountPercent', 10);
    await bill.sync();
    const no = await refusal(() => c.post(PI, name));
    if (quantity === 5) t.equal(no, null, 'as many as came in');
    else t.ok(no?.message.includes(`6 of ${a}, and 5 are left`), no?.message);
  }
});

test('what went back before, is billed already, or both and more', async (t) => {
  const c = await company();
  const a = await c.item();
  const receipt = await c.receive(rows([[a, 10, 100000]]), '2026-12-01');
  const name = await draftOf(c, receipt);
  const why = async (quantity: number, of = name) =>
    (await refusal(() => change(c, of, [[a, quantity, 100000]], OFF)))
      ?.message ?? '';
  const goodsBack = await backOf(c, receipt, a, 2);
  t.ok(
    (await why(9)).includes('the owner asks the accountant how to enter it')
  );
  const more = await why(12);
  t.ok(more.includes('When the rest has come in'), more);
  t.ok(more.includes("What went back or is billed already isn't part"), more);

  // The invoice for all 10, and a credit note for the 2.
  const all = await why(10);
  t.ok(all.includes('An invoice for only 8 of'), all);
  t.ok(all.includes('and a credit note for 2 of'), all);
  await goodsBack.cancel();
  await change(c, name, [[a, 10, 100000]], OFF);
  await c.post(PI, name);
  await c.backWithNote(name, a, 2);
  const both = await c.books();
  t.deepEqual(both, {
    331: -792000,
    1331: 72000,
    1561: 720000,
    3389: 0,
    632: 0,
    711: 0,
  });

  // Another receipt, the invoice for the 8 alone; then a second bill of it.
  const other = await c.receive(rows([[a, 10, 100000]]), '2026-12-01');
  await backOf(c, other, a, 2);
  const eight = await draftOf(c, other);
  await change(c, eight, [[a, 5, 100000]], OFF);
  await c.post(PI, eight);
  const rest = await draftOf(c, other);
  const billed = await why(4, rest);
  t.ok(
    billed.includes(`3 are left, as 2 went back and 5 are billed by ${eight}`),
    billed
  );
  t.ok(
    billed.includes(`Those of ${other.name}: bill only what it has`),
    billed
  );
  t.ok(billed.includes("What went back isn't left to bill"), billed);
  await change(c, rest, [[a, 3, 100000]], OFF);
  await c.post(PI, rest);
  t.deepEqual(
    await c.books(),
    Object.fromEntries(Object.entries(both).map(([k, v]) => [k, v * 2]))
  );

  // The invoice for all 10, and 2 new ones for those that went back.
  const third = await c.receive(rows([[a, 10, 100000]]), '2026-12-01');
  await backOf(c, third, a, 2);
  const kept = await draftOf(c, third);
  t.ok((await why(10, kept)).includes('When the others are in'));
  const number = { invoiceSeries: '1C26TAA', invoiceNumber: '78' };
  await change(c, kept, [[a, 8, 100000]], { ...OFF, ...number });
  await c.post(PI, kept);
  const news = await c.receive(rows([[a, 2, 100000]]), '2026-12-10');
  const two = await draftOf(c, news);
  await change(c, two, [[a, 2, 100000]], {
    ...OFF,
    ...number,
    partOfInvoice: true,
  });
  await c.post(PI, two);
  const end = await c.books();
  t.deepEqual(
    [end[331], end[1561], end[3389]],
    [-792000 * 2 - 990000, 720000 * 2 + 900000, 0]
  );
  await c.ties(t, 'the stock');

  // Nothing left of it, and a bill for some or for all.
  const fourth = await c.receive(rows([[a, 10, 100000]]), '2026-12-01');
  const none = await draftOf(c, fourth);
  await backOf(c, fourth, a, 10);
  const some = await why(4, none);
  t.ok(
    some.endsWith(
      '10 went back. The owner asks the accountant how to enter it. The draft is unchanged.'
    ),
    some
  );
  t.ok((await why(10, none)).includes('make it from their goods receipt'));
});

test('a receipt with the VAT in its prices', async (t) => {
  // The receipt's prices have the VAT in them, the bill's not.
  const h = await company('FIFO', 'household');
  const b = await h.item();
  const came = await h.receive(
    rows([
      [b, 2, 99000],
      [b, 1, 88000],
    ]),
    '2026-12-01'
  );
  const name = await draftOf(h, came);
  const net: Line[] = [
    [b, 2, 90000],
    [b, 1, 80000],
  ];
  // Its VAT is that of the price after the discount, so it fits neither way.
  const no = await refusal(() => change(h, name, net, OFF));
  t.equal(no?.code, CODE);
  t.ok(no?.message.includes('before the discount and without VAT'));

  // Its way out: the goods received at the invoice's prices without VAT.
  const again = await h.receive(
    rows([
      [b, 2, 90000],
      [b, 1, 80000],
    ]),
    '2026-12-02'
  );
  const right = await draftOf(h, again);
  await change(h, right, net, OFF);
  const before = (await h.books())[3389];
  await h.post(PI, right);
  // Only the first receipt's goods stay there.
  t.deepEqual([before, (await h.books())[3389]], [-546000, -286000]);
});

test('as many at other prices: the receipt corrected; one gone at its price', async (t) => {
  const c = await company();
  const a = await c.item();
  const bill: Line[] = [
    [a, 1, 90000],
    [a, 2, 80000],
  ];
  const wrong = await c.receive(
    rows([
      [a, 2, 90000],
      [a, 1, 80000],
    ]),
    '2026-12-01'
  );
  const first = await draftOf(c, wrong);
  const no = await refusal(() => change(c, first, bill, OFF));
  t.ok(no?.message.includes('and 1 is left at that price'), no?.message);
  t.ok(no?.message.includes('Check both against the supplier'), no?.message);
  await c.write('discard_draft', { schemaName: PI, name: first });
  await wrong.cancel();
  const right = await c.receive(rows(bill), '2026-12-01');
  const name = await draftOf(c, right);
  await change(c, name, bill, OFF);
  await c.post(PI, name);
  const books = await c.books();
  t.deepEqual([books[1561], books[3389]], [225000, 0]);

  const b = await c.item();
  const five = await c.receive(
    rows([
      [b, 3, 90000],
      [b, 2, 80000],
    ]),
    '2026-12-01'
  );
  const last = await draftOf(c, five);
  await backOf(c, five, b, 1, 80000);
  const gone = await refusal(() =>
    change(
      c,
      last,
      [
        [b, 1, 90000],
        [b, 2, 80000],
      ],
      OFF
    )
  );
  t.ok(gone?.message.includes('and 1 is left at that price'), gone?.message);
});

for (const m of METHODS)
  test(`${m}: the way out, to its end`, async (t) => {
    const c = await company(m);
    const a = await c.item();
    const number = { invoiceSeries: '1C26TAA', invoiceNumber: '77' };
    const receipt = await c.receive(
      rows([
        [a, 2, 90000],
        [a, 1, 80000],
      ]),
      '2026-12-01'
    );
    const one = await draftOf(c, receipt);
    await change(
      c,
      one,
      [
        [a, 2, 90000],
        [a, 1, 80000],
      ],
      { ...OFF, ...number }
    );
    await c.post(PI, one);
    const rest = await c.receive(rows([[a, 2, 60000]]), '2026-12-09');
    const two = await draftOf(c, rest);
    await change(c, two, [[a, 2, 60000]], {
      ...OFF,
      ...number,
      partOfInvoice: true,
    });
    await c.post(PI, two);
    const all = 260000 + 120000;
    t.deepEqual(await c.books(), {
      331: -all * 0.99,
      1331: all * 0.09,
      1561: all * 0.9,
      3389: 0,
      632: 0,
      711: 0,
    });
    // One of each goes back, at its own price less its discount.
    for (const [bill, line, price] of [
      [one, 2, 80000],
      [two, 1, 60000],
    ] as [string, number, number][]) {
      const before = await c.books();
      const note = await c.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice: bill,
        date: '2026-12-15',
        returnReason: 'Trả lại hàng',
        lines: [{ item: a, line, quantity: 1 }],
      });
      await c.post(PI, note.name);
      const { drafts } = await c.write('draft_stock_return_for_note', {
        invoiceType: PI,
        note: note.name,
        date: '2026-12-15',
      });
      for (const d of drafts) await c.post(RECEIPT, d.name);
      const after = await c.books();
      t.equal(before[1561] - after[1561], price * 0.9, `${price} less 10%`);
      t.equal(after[3389], 0);
    }
    await c.ties(t, 'the stock');
  });

test('close', closeAll);
