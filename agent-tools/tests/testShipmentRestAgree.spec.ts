/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * What is left of a shipment to invoice: the draft's count
 * (models/inventory/uninvoiced.ts), the year's list and the VAT return's say
 * the same of each shipment. The figures were worked out by hand first.
 */
import { uninvoicedOf } from 'models/inventory/uninvoiced';
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { goodsAcrossYearEnd } from '../goodsAcrossYearEnd';
import { salesAcrossPeriods } from '../salesAcrossPeriods';
import { company, SH, SI } from './shipmentRestCompany';
import { closeAll } from './vatCompany287';
import type { Any } from './vatCompany287';

test('three counts, one answer for each shipment', async (t) => {
  const c = await company();
  const rows: {
    what: string;
    shipments: string[];
    left: number[];
    draft: number[];
  }[] = [];
  const row = async (
    what: string,
    left: number[],
    steps: (x: Any) => Promise<string[]>,
    draft = left
  ) =>
    rows.push({ what, left, draft, shipments: await steps(await c.sale({})) });
  const seven =
    (then: (x: Any, s: string) => Promise<unknown>) => async (x: Any) => {
      const s = await x.ship([[7, 1000]]);
      await then(x, s);
      return [s];
    };
  await row(
    '4 of 7',
    [3],
    seven((x, s) => x.invoice(s, [4]))
  );
  await row(
    'one credited and back for the note',
    [3],
    seven(async (x, s) => x.creditBack(await x.invoice(s, [4])))
  );
  await row(
    'one credited, goods stay',
    [3],
    seven(async (x, s) =>
      c.post(SI, await x.credit(await x.invoice(s, [4]), 1))
    )
  );
  await row(
    'two back without a note',
    [1],
    seven(async (x, s) => {
      await x.invoice(s, [4]);
      await x.back(s, 2);
    })
  );
  await row(
    'an invoice cancelled and made anew, for fewer',
    [5],
    seven(async (x, s) => {
      await c.post(SI, await x.invoice(s, [4]), 'cancel');
      await x.invoice(s, [2]);
    })
  );
  let overBilled = '';
  await row('made from an invoice', [0], async (x) => {
    overBilled = await x.own(4);
    return [await x.shipFor(overBilled, 3)];
  });
  // 5 and 3 left; 2 of the second and 2 of the order are invoiced.
  const order = async (x: Any) => {
    const o = await x.order();
    const a = await x.ofOrder(o, 'shipment', 5);
    const b = await x.ofOrder(o, 'shipment', 3);
    const own = await x.invoice(b, [2]);
    return { a, b, own, bill: await x.ofOrder(o, 'invoice', 2) };
  };
  await row('the order’s note took the goods back', [4, 0], async (x) => {
    const { a, b, bill } = await order(x);
    t.equal(await x.creditBack(bill), b, 'from the second shipment');
    return [a, b];
  });
  await row('its note lowered a price, one came back', [3, 0], async (x) => {
    const { a, b, bill } = await order(x);
    await c.post(SI, await x.credit(bill, 1));
    await x.back(b, 1);
    return [a, b];
  });

  await row('both notes: only the order’s took goods', [4, 0], async (x) => {
    const { a, b, own, bill } = await order(x);
    await c.post(SI, await x.credit(own, 1));
    t.equal(await x.creditBack(bill), b, 'from the second shipment');
    return [a, b];
  });

  // Of 5 shipped 3 are kept; 1 and 3 invoiced, 2 credited: 1 is left.
  await row(
    'back for the order, of units with an invoice',
    [1, 0],
    async (x) => {
      const o = await x.order();
      const a = await x.ofOrder(o, 'shipment', 3);
      const b = await x.ofOrder(o, 'shipment', 2);
      await x.invoice(b, [1]);
      const bill = await x.ofOrder(o, 'invoice', 3);
      t.equal(await x.creditBack(bill, 2), b, 'both from the second shipment');
      return [a, b];
    }
  );

  // The same, and one more credited for its price only: still 1.
  await row('and a lower price for another', [1, 0], async (x) => {
    const o = await x.order();
    const a = await x.ofOrder(o, 'shipment', 3);
    const b = await x.ofOrder(o, 'shipment', 2);
    await x.invoice(b, [1]);
    const bill = await x.ofOrder(o, 'invoice', 3);
    t.equal(await x.creditBack(bill, 2), b, 'both from the second shipment');
    await c.post(SI, await x.credit(bill, 1));
    return [a, b];
  });
  // Kept 3 of 7; 2 and 3 invoiced, 2 credited: nothing is left.
  await row('all of one back, half for the order', [0, 0], async (x) => {
    const o = await x.order();
    const a = await x.ofOrder(o, 'shipment', 3);
    const b = await x.ofOrder(o, 'shipment', 4);
    await x.invoice(b, [2]);
    const bill = await x.ofOrder(o, 'invoice', 3);
    await x.back(b, 2);
    t.equal(await x.creditBack(bill, 2), b, 'both from the second shipment');
    return [a, b];
  });

  // Kept 2 of 8; 2 and 3 invoiced, 3 credited: nothing is left.
  await row('goods back on both, one without a note', [0, 0], async (x) => {
    const o = await x.order();
    const a = await x.ofOrder(o, 'shipment', 5);
    const b = await x.ofOrder(o, 'shipment', 3);
    await x.invoice(b, [2]);
    const bill = await x.ofOrder(o, 'invoice', 3);
    t.equal(await x.creditBack(bill, 3), b, 'three from the second shipment');
    await x.back(a, 3);
    return [a, b];
  });

  // The draft's count goes by its shipment, and the order's total asks.
  // 6 of 6 are invoiced: 5 on the first shipment's invoice, 1 on the second's.
  await row(
    'an invoice above its shipment',
    [0, 0],
    async (x) => {
      const o = await x.order();
      const a = await x.ofOrder(o, 'shipment', 3);
      const b = await x.ofOrder(o, 'shipment', 3);
      await x.invoice(b, [1]);
      await x.invoice(a, [5]);
      t.equal(
        (await x.ask(b)).moreThanLeft?.goods[0].left,
        0,
        'the draft asks'
      );
      return [a, b];
    },
    [0, 2]
  );
  // 4 of 6, all on the first's: 2 are left on the second.
  await row(
    'and none of the other',
    [0, 2],
    async (x) => {
      const o = await x.order();
      const a = await x.ofOrder(o, 'shipment', 3);
      const b = await x.ofOrder(o, 'shipment', 3);
      await x.invoice(a, [4]);
      t.equal((await x.ask(b)).moreThanLeft?.goods[0].left, 2, 'and here');
      return [a, b];
    },
    [0, 3]
  );

  const year = (await goodsAcrossYearEnd(c.fyo, '2026-12-31')) as Any;
  const month = (await salesAcrossPeriods(
    c.fyo,
    '2026-12-01',
    '2026-12-31'
  )) as Any;
  // Whole lists: a shipment with nothing left must not be named at all.
  const named = (its: Any[]) =>
    its
      .map((d) => [d.name, d.partly?.goods.map((g: Any) => g.rest) ?? 'all'])
      .sort();
  const expected = rows
    .flatMap(({ shipments, left }) => shipments.map((n, i) => [n, [left[i]]]))
    .filter(([, [n]]) => n)
    .sort();
  t.equal(expected.length, 11);
  t.deepEqual(named(year.notInvoiced.documents), expected, 'the year’s list');
  t.deepEqual(named(month.notInvoiced.shipments), expected, 'the return’s');
  // And no invoice of an order as one whose goods never left.
  t.deepEqual(
    [year.notShipped.documents.map((d: Any) => d.name), year.invoicedLater],
    [[overBilled], undefined],
    'not shipped: one of the four on an invoice of its own'
  );
  t.deepEqual(
    [year.shippedLater, month.invoicedLater, month.deliveredEarlier],
    [undefined, undefined, undefined]
  );
  for (const { what, shipments, draft } of rows)
    for (const [i, name] of shipments.entries()) {
      const doc = await c.fyo.doc.getDoc(SH, name);
      // One made from an invoice is invoiced there: no draft from it.
      if (doc.backReference) continue;
      const { goods } = await uninvoicedOf(c.fyo, {
        ...{ name, date: '2026-12-02', order: doc.order },
      });
      t.deepEqual(
        goods.map((g) => g.left),
        [draft[i]],
        `the draft, ${what}: ${name}`
      );
    }
  await closeAll();
  t.end();
});

test('more than the whole order has left: asked at every step', async (t) => {
  const c = await company();
  const units = (d: Any): number => d.items[0].quantity;
  const read = async (id: string) => {
    const authorization = `Bearer ${process.env.PACIOLI_APPROVER_TOKEN ?? ''}`;
    const r = (await handleApprovalsRequest(
      { method: 'GET', id, query: {}, headers: { authorization } } as Any,
      { getFyo: () => c.fyo }
    )) as Any;
    return r.payload.approval;
  };
  // 3 and 2 shipped; 2 invoiced from the first, 2 from the order.
  const start = async () => {
    const x = await c.sale({});
    const o = await x.order();
    const a = await x.ofOrder(o, 'shipment', 3);
    const b = await x.ofOrder(o, 'shipment', 2);
    const own = await x.invoice(a, [2]);
    await x.ofOrder(o, 'invoice', 2);
    return { x, a, b, own, o };
  };
  const { x, a, b, own, o } = await start();
  t.equal(await x.creditBack(own), b, 'one of the first’s, from the latest');
  // 4 were kept and 3 are invoiced: 1 is left.
  const one = await x.ask(a);
  t.deepEqual([units(one), one.moreThanLeft], [1, undefined], 'just that one');
  const { approval } = await c.write('request_approval', {
    ...{ schemaName: SI, name: one.name },
  });
  t.equal((await read(approval.id)).moreThanLeft, undefined, 'nor there');

  // The same unit again, while the first draft waits.
  const two = await x.ask(b);
  t.deepEqual(two.moreThanLeft?.goods, [{ item: x.item, units: 1, left: 0 }]);
  t.equal(two.moreThanLeft?.order, o);
  t.ok(
    two.moreThanLeft?.words.en.startsWith(
      `The whole order ${o} has less left to invoice than is on this invoice: 1 ${x.item} here, 0 left. That is by all`
    ),
    two.moreThanLeft?.words.en
  );
  // It posts first: the approval that was asked before says so now.
  await c.post(SI, two.name);
  const late = await read(approval.id);
  t.deepEqual(late.moreThanLeft?.goods, [{ item: x.item, units: 1, left: 0 }]);
  t.ok(late.moreThanLeft?.todo.vi.includes('trả tiền hai lần'));

  // Raised by the agent: its answer says so. Nothing came back: 1 is left.
  const y = await start();
  const both = await y.x.ask(y.b);
  t.deepEqual(both.moreThanLeft?.goods, [
    { item: y.x.item, units: 2, left: 1 },
  ]);
  const change = async (quantity: number) => {
    const { items } = both as { items: Any[] };
    return c.write('update_draft_invoice', {
      ...{ schemaName: SI, name: both.name },
      ...{ party: y.x.party, date: '2026-12-20' },
      items: [{ item: items[0].item, quantity, rate: '1000', tax: null }],
    });
  };
  t.equal((await change(1)).moreThanLeft, undefined);
  t.equal((await change(2)).moreThanLeft?.goods[0].left, 1);

  // A batch says it for each of its invoices.
  const { batch } = await c.write('request_batch_approval', {
    documents: [{ schemaName: SI, name: both.name }],
  });
  const { moreThanLefts } = batch;
  t.deepEqual(
    moreThanLefts?.map((n: Any) => [n.name, n.goods[0].units, n.goods[0].left]),
    [[both.name, 2, 1]]
  );

  // A credit note that no return names: too many only if it was for a price.
  const p = await c.sale({});
  const q = await p.order();
  const s1 = await p.ofOrder(q, 'shipment', 3);
  const s2 = await p.ofOrder(q, 'shipment', 2);
  const bill = await p.ofOrder(q, 'invoice', 3);
  const note = await p.credit(bill, 1);
  await c.post(SI, note);
  await p.back(s1, 1);
  const last = await p.ask(s2);
  t.deepEqual(last.moreThanLeft?.goods, [
    { item: p.item, units: 2, left: 1, notes: [note] },
  ]);
  t.ok(
    /^Is this credit for goods that came back: SINV-\d+\? If it only/.test(
      String(last.moreThanLeft?.words.en)
    )
  );

  // 3 and 3 shipped, too many on the first's invoice, and a credit note without
  // goods back: the second's draft has its 3. The lists have what is left if
  // the note corrected the quantity; it may have been for a price.
  for (const [billed, credited, left, asked] of [
    [5, 2, 3, [{ units: 3, left: 1, undoing: true }]],
    [4, 1, 3, [{ units: 3, left: 2, undoing: true }]],
    [5, 3, 3, [{ units: 3, left: 1, undoing: true }]],
    [5, 1, 2, [{ units: 3, left: 2, undoing: false }]],
    [5, 0, 1, [{ units: 3, left: 1, undoing: false }]],
    [3, 1, 3, undefined],
  ] as const) {
    const what = `${billed} invoiced, ${credited} credited`;
    const v = await c.sale({});
    const w = await v.order();
    const [s3, s4] = [
      await v.ofOrder(w, 'shipment', 3),
      await v.ofOrder(w, 'shipment', 3),
    ];
    const bill3 = await v.invoice(s3, [billed]);
    const note3 = credited ? await v.credit(bill3, credited) : '';
    if (note3) await c.post(SI, note3);
    const year = (await goodsAcrossYearEnd(c.fyo, '2026-12-31'))!;
    const listed = year.notInvoiced?.documents.find((d) => d.name === s4);
    t.equal(listed?.partly?.goods[0].rest ?? 3, left, `${what}: the list`);
    const its = await v.ask(s4);
    t.deepEqual(
      its.moreThanLeft?.goods,
      asked?.map((g) => ({
        ...{ item: v.item, units: g.units, left: g.left },
        ...(g.undoing ? { undoing: [note3] } : {}),
      })),
      `${what}: the draft`
    );
    if (asked?.[0].undoing)
      t.ok(
        /^Were too many units invoiced, and did this credit take them off: SINV-\d+\? If it only/.test(
          String(its.moreThanLeft?.words.en)
        ),
        what
      );
    await c.write('discard_draft', { schemaName: SI, name: its.name });
  }

  // One of each kind: two questions, each with its own note.
  const k = await c.sale({});
  const m = await k.order();
  const s5 = await k.ofOrder(m, 'shipment', 3);
  const s6 = await k.ofOrder(m, 'shipment', 4);
  const more = await k.invoice(s5, [5]);
  const fromOrder = await k.ofOrder(m, 'invoice', 1);
  const [n1, n2] = [await k.credit(more, 2), await k.credit(fromOrder, 1)];
  await c.post(SI, n1);
  await c.post(SI, n2);
  await k.back(s6, 1);
  // 6 kept, 6 invoiced: 3 with both notes, 2 without n2's unit, 1 without n1's.
  const twice = await k.ask(s6);
  t.deepEqual(
    [units(twice), twice.moreThanLeft?.goods],
    [
      3,
      [
        { item: k.item, units: 3, left: 2, notes: [n2] },
        { item: k.item, units: 3, left: 1, undoing: [n1] },
      ],
    ]
  );

  // An order without anything else, and a sale without an order: silent.
  const z = await c.sale({});
  const all = await z.ask(await z.ofOrder(await z.order(), 'shipment', 3));
  t.deepEqual([units(all), all.moreThanLeft], [3, undefined]);
  const w = await c.sale({});
  const s = await w.ship([[7, 1000]]);
  await w.invoice(s, [4]);
  t.equal((await w.ask(s)).moreThanLeft, undefined);
  await closeAll();
  t.end();
});
