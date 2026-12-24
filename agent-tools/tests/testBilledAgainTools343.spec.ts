/**
 * Issue 343: a supplier's new bill after a debit note, with the agent's tool
 * and the approval; and the discount per unit of a receipt with two bills.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  EVERY_DAY,
  postedAt,
  receiptBilling,
} from 'models/inventory/receiptBilling';
import { receiptDiscountPerUnit } from 'models/inventory/receiptDiscount';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { handleApprovalsRequest } from '../approverHttp';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { goods, METHODS, VAT } from './vatGoods287';

const approvalPage = async (g: Any, id: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        headers: { authorization: `Bearer ${TOKEN}` },
        query: { items: '1', snapshots: '1' },
      } as Any,
      { getFyo: () => g.fyo }
    )) as Any
  ).payload.approval;
const said = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
const start = async (
  method: Any,
  kind: 'household' | 'tt133' = 'household',
  line: Any = {}
) => {
  const g = (await goods(method, kind)) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const bill = (await g.billOf(r, '2026-12-02', { [a]: line })) as Invoice;
  const draft = (more: Any = {}) =>
    g.write('draft_invoice_from_receipt', {
      receipt: r.name,
      date: '2026-12-08',
      lineTaxes: [{ line: 1, tax: VAT }],
      ...more,
    });
  return { g, a, r, bill, draft };
};

for (const kind of ['household', 'tt133'] as const)
  test(`${kind}: the tool drafts what the note took off, and the approval says so`, async (t) => {
    const { g, a, r, bill, draft } = await start('FIFO', kind);
    t.ok(
      /is invoiced already by PINV-\d+$/.test(await said(() => draft())),
      'nothing to bill again: refused as before'
    );
    await g.ship(a, '2026-12-03', 10);
    const note = await g.noteOf(bill, '2026-12-05', { [a]: 4 });
    const d = await draft({ invoiceSeries: '1C26TAA', invoiceNumber: '77' });
    t.deepEqual(
      (d.items ?? d.lines).map((l: Any) => [l.item, Number(l.quantity)]),
      [[a, 4]]
    );
    const { billedAgain } = d;
    t.deepEqual(
      { ...billedAgain, words: undefined },
      {
        receipt: r.name,
        units: [{ item: a, quantity: 4 }],
        notes: [note.name],
        before: [],
        words: undefined,
      }
    );
    t.equal(
      billedAgain.words.en,
      `Billed again from ${r.name!}: 4 × ${a}. Debit notes that took these units off: ${
        note.name
      }.`
    );
    for (const lang of ['en', 'vi', 'pl'])
      t.notOk(/[{}]/.test(billedAgain.words[lang]), `${lang}: filled`);
    t.ok(/\(draft\)/.test(await said(() => draft())), 'one draft at a time');
    const asked = await g.write('request_approval', {
      schemaName: 'PurchaseInvoice',
      name: d.name,
    });
    const page = await approvalPage(g, (asked.approval ?? asked).id);
    t.deepEqual(page.billedAgain, billedAgain, 'its approval');
    t.notOk(
      JSON.stringify(page.snapshot).includes('billedAgain'),
      'not in what is signed'
    );
    const second = (await g.fyo.doc.getDoc('PurchaseInvoice', d.name)) as Any;
    await second.submit();
    t.equal(
      (await g.balances('3389'))['3389'] ?? 0,
      0,
      'nothing stays on goods received, not yet invoiced'
    );
    await g.ties(t, kind);
    const last = await g.noteOf(second, '2026-12-10', { [a]: 1 });
    const third = await draft({ date: '2026-12-12' });
    t.deepEqual(third.billedAgain.notes, [note.name, last.name]);
    t.deepEqual(third.billedAgain.before, [second.name]);
    t.ok(
      third.billedAgain.words.en.endsWith(
        `Billed again before: ${second.name}.`
      )
    );
  });

test("goods still in stock: the approval doesn't say they went back", async (t) => {
  for (const [kind, line, amount] of [
    ['household', {}, '-40000'],
    ['tt133', { itemDiscountPercent: 10 }, '40000'],
  ] as const) {
    const { g, a, r, bill } = await start('FIFO', kind, line);
    await g.noteOf(bill, '2026-12-05', { [a]: 4 });
    const second = await g.billOf(r, '2026-12-08', { [a]: line });
    const { receiptDiscount } = await withReceiptDiscount(g.fyo, {
      schemaName: 'PurchaseInvoice',
      name: second.name,
    });
    t.deepEqual(
      receiptDiscount?.rows.map((x) => [
        Number(x.inStock),
        Number(x.sold),
        x.back,
        Number(x.cleared),
      ]),
      [[0, 0, undefined, Number(amount)]],
      kind
    );
  }
});

test('a receipt billed in part: the rest, also beside a note; a draft note: refused, saying what to do', async (t) => {
  const part = await start('FIFO', 'household', { quantity: 6 });
  const rest = await part.draft();
  t.deepEqual(
    (rest.items ?? rest.lines).map((l: Any) => Number(l.quantity)),
    [4],
    'issue 346: the units no bill is for'
  );
  t.notOk(rest.billedAgain, 'none of them is billed again');
  const both = await start('FIFO', 'household', { quantity: 6 });
  await both.g.noteOf(both.bill, '2026-12-05', { [both.a]: 2 });
  const open348 = await both.draft();
  t.deepEqual(
    (open348.items ?? open348.lines).map((l: Any) => Number(l.quantity)),
    [6],
    'issue 348: 4 never billed, and the 2 the note took off'
  );
  const x = await start('FIFO');
  await x.g.noteOf(x.bill, '2026-12-05', { [x.a]: 4 });
  const open = (await x.bill.getReturnDoc()) as Invoice;
  await open.set('returnReason', 'mẫu');
  await open.sync();
  t.ok(
    new RegExp(`discard the draft debit note ${open.name!}`).test(
      await said(() => x.draft())
    )
  );

  // The only note is the draft: nothing can be billed before it is posted.
  const only = await start('FIFO');
  const first = (await only.bill.getReturnDoc()) as Invoice;
  await first.set('returnReason', 'mẫu');
  await first.sync();
  t.match(
    await said(() => only.draft()),
    new RegExp(
      `is invoiced already by ${only.bill
        .name!}\\. Post or discard the draft debit note ${first.name!} first`
    )
  );
});

for (const method of METHODS) {
  test(`${method}: two bills with a discount, and goods sent back after them`, async (t) => {
    const x = await start(method, 'tt133', { itemDiscountPercent: 10 });
    const { g, a, r, bill } = x;
    await g.noteOf(bill, '2026-12-05', { [a]: 4 });
    const second = await g.billOf(r, '2026-12-08', {
      [a]: { itemDiscountPercent: 20 },
    });
    t.equal(await g.worth(a), 860000, '6 at 90,000 and 4 at 80,000');
    const per = await receiptDiscountPerUnit(g.fyo, r.name!, EVERY_DAY);
    t.equal(per.get(`${a}\u0000`)!.float, 14000, '140,000 on 10, not on 14');
    await g.sendBack(r, a, '2026-12-10', 10);
    t.equal(await g.worth(a), 0, 'all sent back: nothing left on none');
    await g.ties(t, 'all sent back');
    t.ok(second.name);
  });

  test(`${method}: a first bill with nothing on the goods, a new one with a discount`, async (t) => {
    for (const [sold, worth, cost] of [
      [0, 960000, 0],
      [10, 0, 960000],
      [8, 180000, 780000],
    ]) {
      const { g, a, r, bill } = await start(method, 'tt133');
      if (sold) await g.ship(a, '2026-12-03', sold);
      await g.noteOf(bill, '2026-12-05', { [a]: 4 });
      const part = said(() =>
        g.billOf(r, '2026-12-08', {
          [a]: { itemDiscountPercent: 10, quantity: 3 },
        })
      );
      if (sold === 8)
        t.ok(
          /Bill all 4 only if the supplier's bill is for 4\./.test(await part)
        );
      else {
        t.equal(await part, '', `${sold} sold: 3 of the 4`);
        continue;
      }
      const all = await start(method, 'tt133');
      await all.g.ship(all.a, '2026-12-03', sold);
      await all.g.noteOf(all.bill, '2026-12-05', { [all.a]: 4 });
      await all.g.billOf(all.r, '2026-12-08', {
        [all.a]: { itemDiscountPercent: 10 },
      });
      t.equal(await all.g.worth(all.a), worth);
      t.deepEqual(await all.g.balances('632', '3389'), {
        '632': cost,
        '3389': 0,
      });
    }
  });

  test(`${method}: a later bill changes nothing that is read of a return`, async (t) => {
    const x = await start(method, 'tt133', { itemDiscountPercent: 10 });
    const { g, a, r, bill } = x;
    await g.noteOf(bill, '2026-12-05', { [a]: 4 });
    const back = await g.sendBack(r, a, '2026-12-20', 1);
    const read = async (without?: string) => {
      const at = (await postedAt(g.fyo, [back.name])).get(back.name)!;
      const s = (
        await receiptBilling(g.fyo, r.name!, EVERY_DAY, {
          schemaName: 'PurchaseInvoice',
          name: without ?? '',
        })
      ).get(`${a}\u0000`)!;
      const per = await receiptDiscountPerUnit(
        g.fyo,
        r.name!,
        '2026-12-20',
        at
      );
      return {
        per: per.get(`${a}\u0000`)!.float,
        unbilled: s.unbilled,
        noted: s.noted,
        off: s.notedOff.float,
        atNet: s.atNet,
        posted: await g.gl(back),
      };
    };
    const before = await read();
    t.equal(before.per, 10000);
    const second = await g.billOf(r, '2026-12-15', {
      [a]: { itemDiscountPercent: 20 },
    });
    t.deepEqual(await read(second.name!), before);
    await g.ties(t, 'the second bill');
  });
}

/** What the refusals say to do: the bill, typed without the receipt. */
const typed = (g: Any, items: Any[]) =>
  g.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: '2026-12-08',
    invoiceSeries: '1C26TAA',
    invoiceNumber: '77',
    items: items.map((i) => ({ tax: VAT, ...i })),
  });
const post = async (g: Any, name: string) => {
  const doc = await g.fyo.doc.getDoc('PurchaseInvoice', name, {
    skipDocumentCache: true,
  });
  await doc.submit();
};
const leftIn = (d: Any) =>
  (d.vatInCost?.left ?? []).map((l: Any) => [l.kind, l.receipts, l.amount]);

test("refused from the receipt, then entered without it: the goods don't come in twice", async (t) => {
  for (const [label, noted, again, why] of [
    ['two prices', 2, 4, /don't all have the same VAT or discount/],
  ] as const) {
    const g = (await goods('FIFO', 'household')) as Any;
    const a = (await g.item()) as string;
    const r = (await g.receive(
      [
        { item: a, quantity: 5, rate: 100000 },
        { item: a, quantity: 5, rate: 120000 },
      ],
      '2026-12-01'
    )) as Doc;
    const bill = await g.billOf(r, '2026-12-02', { [a]: {} });
    await g.ship(a, '2026-12-03', 7);
    await g.noteOf(bill, '2026-12-05', { [a]: noted });
    const refused = await said(async () => {
      const d = await g.write('draft_invoice_from_receipt', {
        receipt: r.name,
        date: '2026-12-08',
        lineTaxes: [{ line: 1, tax: VAT }],
      });
      await g.write('update_draft_invoice', {
        schemaName: 'PurchaseInvoice',
        name: d.name,
        party: 'NCC',
        date: '2026-12-08',
        items: [{ item: a, quantity: again, rate: '100000', tax: VAT }],
      });
      try {
        await post(g, d.name as string);
      } finally {
        await g.write('discard_draft', {
          schemaName: 'PurchaseInvoice',
          name: d.name,
        });
      }
    });
    t.ok(why.test(refused), `${label}: ${refused}`);
    t.ok(/don't receive the goods again/.test(refused), label);
    const d = await typed(g, [{ item: a, quantity: again, rate: '100000' }]);
    t.deepEqual(leftIn(d), [['billed', [r.name], null]], label);
    t.ok(/don't receive the goods again/.test(d.vatInCost.message), label);
    t.notOk(/no receipt is known/.test(d.vatInCost.message), label);
    const [stock, open] = await g
      .balances('1561', '3389')
      .then((b: Any) => [b['1561'], b['3389']]);
    await post(g, d.name as string);
    const now = await g.balances('1561', '3389');
    t.deepEqual(
      [now['1561'] - stock, now['3389'] - open],
      [0, again * 110000],
      `${label}: with its VAT on 3389, for the accountant`
    );
  }
});

test('a receipt with nothing left to bill: the next delivery is received as ever', async (t) => {
  const { g, a, r, bill } = await start('FIFO');
  const next = () => typed(g, [{ item: a, quantity: 4, rate: '100000' }]);
  const first = await next();
  t.deepEqual(leftIn(first), [['notReceived', [], null]], 'all billed');
  await g.write('discard_draft', {
    schemaName: 'PurchaseInvoice',
    name: first.name,
  });
  await g.noteOf(bill, '2026-12-05', { [a]: 4 });
  await g.sendBack(r, a, '2026-12-06', 4);
  t.deepEqual(leftIn(await next()), [['notReceived', [], null]], 'sent back');
});

test("a receipt made from its bill: the new bill clears by itself, and the goods don't come in twice", async (t) => {
  for (const [rate, stays] of [
    ['100000', 0],
    ['110000', 55000],
  ] as const) {
    const g = (await goods('FIFO', 'household')) as Any;
    const a = (await g.item()) as string;
    const first = await typed(g, [{ item: a, quantity: 10, rate: '100000' }]);
    await post(g, first.name as string);
    const x = await g.write('draft_receipt_from_invoice', {
      invoice: first.name,
      date: '2026-12-08',
    });
    const r = await g.fyo.doc.getDoc('PurchaseReceipt', x.name);
    await r.submit();
    const next = async () => {
      const d = await g.write('create_draft_purchase_invoice', {
        party: 'NCC',
        date: '2026-12-12',
        invoiceSeries: '1C26TAA',
        invoiceNumber: '78',
        items: [{ item: a, quantity: 5, rate, tax: VAT }],
      });
      return d;
    };
    const none = await next();
    t.deepEqual(leftIn(none), [['notReceived', [], null]], 'no note yet');
    await g.write('discard_draft', {
      schemaName: 'PurchaseInvoice',
      name: none.name,
    });
    await g.ship(a, '2026-12-09', 7);
    const bill = await g.fyo.doc.getDoc('PurchaseInvoice', first.name);
    await g.noteOf(bill, '2026-12-10', { [a]: 5 });
    const d = await next();
    t.deepEqual(leftIn(d), [['noted', [r.name], null]]);
    t.equal(d.vatInCost.left[0].units, 5);
    t.ok(/don't receive the goods again/.test(d.vatInCost.message));
    t.notOk(/no receipt is known/.test(d.vatInCost.message));
    await post(g, d.name as string);
    t.deepEqual(
      await g.balances('632', '1561', '3389'),
      { 632: 770000, 1561: 330000, 3389: stays },
      `at ${rate}: posted`
    );
  }
});

test('billed again at another price: the amount that stays, and no advice to cancel the receipt', async (t) => {
  for (const method of METHODS)
    for (const [sold, rate, stays] of [
      [0, 110000, 55000],
      [7, 110000, 75000],
      [10, 110000, 105000],
      [0, 90000, -55000],
    ] as const) {
      const { g, a, r, bill, draft } = await start(method);
      if (sold) await g.ship(a, '2026-12-03', sold);
      await g.noteOf(bill, '2026-12-05', { [a]: 5 });
      const made = await draft();
      const d = await g.write('update_draft_invoice', {
        schemaName: 'PurchaseInvoice',
        name: made.name,
        party: 'NCC',
        date: '2026-12-08',
        items: [{ item: a, quantity: 5, rate: String(rate), tax: VAT }],
      });
      const label = `${method}, ${sold} sold, at ${rate}`;
      t.deepEqual(
        leftIn(d).map((l: Any) => [l[0], l[1], Number(l[2])]),
        [['priceAgain', [r.name], stays]],
        label
      );
      t.ok(/don't cancel the receipt/.test(d.vatInCost.message), label);
      t.notOk(/receive the goods again/.test(d.vatInCost.message), label);
      await post(g, d.name as string);
      t.equal((await g.balances('3389'))['3389'], stays, `${label}: posted`);
    }
});

test('close', closeAll);
