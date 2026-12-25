/**
 * Issue 343: how many units another bill of a receipt can be for, whether its
 * VAT goes on the goods or is deducted; and goods that go back once only.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { billedAgainBy } from 'models/inventory/billedAgain';
import { EVERY_DAY, receiptBilling } from 'models/inventory/receiptBilling';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const said = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
const start = async (method: Any, kind: Any, quantity = 10, billed = 10) => {
  const g = (await goods(method, kind)) as Any;
  const a = (await g.item()) as string;
  const r = (await g.receive(
    [{ item: a, quantity, rate: 100000 }],
    '2026-12-01'
  )) as Doc;
  const bill = (
    billed
      ? await g.billOf(r, '2026-12-02', { [a]: { quantity: billed } })
      : null
  ) as Invoice;
  /** Another bill, as the core posts it. */
  const again = (units: number, date: string, item = a, line: Any = {}) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        backReference: r.name,
      },
      [
        {
          item,
          account: g.acc('3389'),
          rate: 100000,
          tax: VAT,
          quantity: units,
          ...line,
        },
      ]
    ) as Promise<Doc>;
  const draft = () =>
    g.write('draft_invoice_from_receipt', {
      receipt: r.name,
      date: '2026-12-08',
      lineTaxes: [{ line: 1, tax: VAT }],
    });
  return { g, a, r, bill, again, draft };
};
const fresh = (g: Any, name: string) =>
  g.fyo.doc.getDoc('PurchaseInvoice', name, { skipDocumentCache: true });

for (const kind of ['tt133', 'household'] as const)
  for (const [label, change, why] of [
    [
      'more units than the note took off',
      async (x: Any, d: Any) =>
        x.g.write('update_draft_invoice', {
          schemaName: 'PurchaseInvoice',
          name: d.name,
          party: 'NCC',
          date: '2026-12-08',
          items: [{ item: x.a, quantity: 7, rate: '100000', tax: VAT }],
        }),
      /bills 7 of .* has 4 left that no bill is for/,
    ],
    [
      'the goods go back',
      async (x: Any) => x.g.sendBack(x.r, x.a, '2026-12-07', 4),
      /bills 4 of .* has 0 left that no bill is for/,
    ],
    [
      'the debit note is cancelled',
      async (x: Any, _d: Any, note: Doc) =>
        (await fresh(x.g, note.name!)).cancel(),
      /bills 4 of .* has 0 left to bill: 10 came in, and 10 are billed by PINV-\d+\. If the quantity isn't what the supplier's bill says, correct it\. If a debit note took goods off an earlier bill, enter that note first\./,
    ],
  ] as const)
    test(`${kind}: the draft of a new bill, then ${label}`, async (t) => {
      const x = await start('FIFO', kind);
      const note = await x.g.noteOf(x.bill, '2026-12-05', { [x.a]: 4 });
      const d = await x.draft();
      await change(x, d, note);
      const before = await x.g.balances('331', '3389', '1561');
      const asked = await said(() =>
        x.g.write('request_approval', {
          schemaName: 'PurchaseInvoice',
          name: d.name,
        })
      );
      t.ok(why.test(asked), `no approval: ${asked}`);
      t.ok(/don't post it for less/.test(asked), 'and what to do');
      t.notOk(
        /draft one for what was received|Discard it/.test(asked),
        'not to discard a bill the supplier did send'
      );
      const posted = await said(async () =>
        (await fresh(x.g, d.name)).submit()
      );
      t.ok(why.test(posted), `nor does the core post it: ${posted}`);
      t.deepEqual(await x.g.balances('331', '3389', '1561'), before);
    });

for (const kind of ['tt133', 'household'] as const)
  test(`${kind}: the debit note is cancelled: entered again, the same draft posts`, async (t) => {
    const x = await start('FIFO', kind);
    const note = await x.g.noteOf(x.bill, '2026-12-05', { [x.a]: 4 });
    const d = await x.draft();
    await (await fresh(x.g, note.name!)).cancel();
    const submit = () => said(async () => (await fresh(x.g, d.name)).submit());
    t.ok(/enter that note first/.test(await submit()));
    await x.g.noteOf(x.bill, '2026-12-06', { [x.a]: 4 });
    t.equal(await submit(), '');
    const now = await x.g.balances('331', '3389');
    t.deepEqual([now['331'], now['3389'] ?? 0], [-1100000, 0]);
  });

test('a return before the bill: those left are still never billed', async (t) => {
  const x = await start('FIFO', 'household', 10, 3);
  await x.g.sendBack(x.r, x.a, '2026-12-03', 4);
  const { never, unbilled } = (
    await receiptBilling(x.g.fyo, x.r.name!, EVERY_DAY)
  ).get(`${x.a}\u0000`)!;
  t.deepEqual([never, unbilled], [3, 3], '10 in, 3 billed, 4 back');
  await x.g.noteOf(x.bill, '2026-12-05', { [x.a]: 2 });
  t.equal(await said(() => x.again(2, '2026-12-06')), '');
  t.deepEqual(
    await x.g.balances('1561', '3389'),
    { '1561': 650000, '3389': -320000 },
    'issue 348: a bill beside the note is for 2 of those'
  );
});

for (const kind of ['tt133', 'household'] as const)
  for (const method of METHODS)
    test(`${kind}, ${method}: billed in parts, some sent back, no debit note`, async (t) => {
      const x = await start(method, kind, 12, 5);
      await x.g.sendBack(x.r, x.a, '2026-12-03', 3);
      await x.again(6, '2026-12-04');
      t.equal(
        await said(() => x.again(1, '2026-12-05')),
        '',
        'the last of the 12: the supplier billed what went back too'
      );
      t.ok(
        /bills 1 of .* has 0 left to bill: 12 came in, and 12 are billed/.test(
          await said(() => x.again(1, '2026-12-06'))
        ),
        'not a 13th'
      );
    });

test('in parts, where VAT is deducted: a note and units never billed', async (t) => {
  const x = await start('FIFO', 'tt133', 10, 6);
  await x.g.noteOf(x.bill, '2026-12-05', { [x.a]: 2 });
  t.ok(
    /bills 7 of .* has 6 left that no bill is for/.test(
      await said(() => x.again(7, '2026-12-06'))
    )
  );
  t.equal(await said(() => x.again(6, '2026-12-06')), '');
  t.equal((await x.g.balances('3389'))['3389'] ?? 0, 0, 'all of it is billed');
});

/** Drafts the goods return of a debit note, and posts it. */
const sendBackFor = async (g: Any, note: Doc) => {
  const d = await g.write('draft_stock_return_for_note', {
    invoiceType: 'PurchaseInvoice',
    note: note.name,
    date: '2026-12-08',
  });
  const [made] = d.drafts as { name: string }[];
  await (await g.fyo.doc.getDoc('PurchaseReceipt', made.name)).submit();
};
const NONE = { tax: null };

for (const method of METHODS) {
  test(`${method}: bills with and without VAT, a note on each: both go back`, async (t) => {
    for (const first of [{}, NONE]) {
      const x = await start(method, 'household', 10, 0);
      const with1 = (await x.again(5, '2026-12-02', x.a, first)) as Invoice;
      const with2 = (await x.again(
        5,
        '2026-12-03',
        x.a,
        first === NONE ? {} : NONE
      )) as Invoice;
      const one = await x.g.noteOf(with1, '2026-12-04', { [x.a]: 2 });
      const two = await x.g.noteOf(with2, '2026-12-05', { [x.a]: 2 });
      t.equal(await said(() => sendBackFor(x.g, one)), '');
      t.equal(await said(() => sendBackFor(x.g, two)), '', 'the other too');
      const now = await x.g.balances('331', '1561', '3389');
      t.deepEqual(
        [now['331'], now['1561'], now['3389'] ?? 0],
        // At average cost 20,000 of a unit's VAT stays on 3389, as before
        // issue 343 (to repair with issue 346).
        method === 'FIFO' ? [-630000, 630000, 0] : [-630000, 610000, 20000]
      );
    }
  });

  test(`${method}: VAT, then a new bill without: its note's goods go back`, async (t) => {
    const x = await start(method, 'household');
    await x.g.noteOf(x.bill, '2026-12-03', { [x.a]: 4 });
    const second = (await x.again(4, '2026-12-04', x.a, NONE)) as Invoice;
    const two = await x.g.noteOf(second, '2026-12-05', { [x.a]: 4 });
    t.equal(await said(() => sendBackFor(x.g, two)), '');
    const now = await x.g.balances('331', '1561', '3389');
    t.deepEqual(
      [now['331'], now['1561'], now['3389'] ?? 0],
      [-660000, 660000, 0]
    );
  });

  test(`${method}: the other units billed after a note: its goods go back`, async (t) => {
    const x = await start(method, 'household', 10, 5);
    const note = await x.g.noteOf(x.bill, '2026-12-03', { [x.a]: 2 });
    await x.again(5, '2026-12-04', x.a, NONE);
    t.equal(await said(() => sendBackFor(x.g, note)), '');
    t.equal((await x.g.balances('3389'))['3389'] ?? 0, 0);
  });

  test(`${method}: a third bill beside one with VAT and one without`, async (t) => {
    const x = await start(method, 'household');
    await x.g.noteOf(x.bill, '2026-12-03', { [x.a]: 4 });
    const second = (await x.again(4, '2026-12-04', x.a, NONE)) as Invoice;
    await x.g.noteOf(second, '2026-12-05', { [x.a]: 4 });
    const why =
      /has bills with VAT or a discount on these goods and bills without/;
    const tool = await said(x.draft);
    t.ok(why.test(tool), tool);
    const core = await said(() => x.again(4, '2026-12-08'));
    t.ok(why.test(core), core);
    // What the refusal says to do, to its end.
    const d = await x.g.write('create_draft_purchase_invoice', {
      party: 'NCC',
      date: '2026-12-08',
      items: [{ item: x.a, quantity: 4, rate: '100000', tax: VAT }],
    });
    t.deepEqual(
      d.vatInCost?.left?.map((l: Any) => [l.kind, l.receipts]),
      [['billed', [x.r.name]]],
      'typed without the receipt: it finds the goods'
    );
    t.ok(
      /don't receive the goods again/.test(d.vatInCost?.message),
      'not twice'
    );
  });
}

test('VAT deducted, a discount on one bill only: both notes go back', async (t) => {
  const x = await start('FIFO', 'tt133', 10, 0);
  const less = { itemDiscountPercent: 10 };
  const one = (await x.again(5, '2026-12-02', x.a, less)) as Invoice;
  const two = (await x.again(5, '2026-12-03')) as Invoice;
  for (const [bill, date] of [
    [one, '2026-12-04'],
    [two, '2026-12-05'],
  ] as const)
    t.equal(
      await said(async () =>
        sendBackFor(x.g, await x.g.noteOf(bill, date, { [x.a]: 2 }))
      ),
      ''
    );
  const now = await x.g.balances('1561', '3389');
  t.deepEqual([now['1561'], now['3389'] ?? 0], [570000, 0]);
});

test('its receipt is cancelled: the draft is still to be discarded', async (t) => {
  const x = await start('FIFO', 'tt133', 10, 0);
  const d = await x.draft();
  await (await x.g.fyo.doc.getDoc('PurchaseReceipt', x.r.name)).cancel();
  const why = await said(() =>
    x.g.write('request_approval', {
      schemaName: 'PurchaseInvoice',
      name: d.name,
    })
  );
  t.ok(
    /which is cancelled.*Discard it \(discard_draft\), or draft one for/.test(
      why
    ),
    why
  );
});

test('two items: each is counted by itself', async (t) => {
  const g = (await goods('FIFO', 'tt133')) as Any;
  const [a, b] = [(await g.item()) as string, (await g.item()) as string];
  const r = (await g.receive(
    [
      { item: a, quantity: 10, rate: 100000 },
      { item: b, quantity: 5, rate: 100000 },
    ],
    '2026-12-01'
  )) as Doc;
  await g.billOf(r, '2026-12-02', { [a]: {} });
  const more = (item: string, quantity: number) =>
    said(() =>
      g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: day('2026-12-03'),
          account: g.acc('331'),
          backReference: r.name,
        },
        [{ item, account: g.acc('3389'), rate: 100000, tax: VAT, quantity }]
      )
    );
  t.ok(/has 0 left to bill/.test(await more(a, 1)), 'the first is billed');
  t.equal(await more(b, 5), '', "the second wasn't yet");
});

for (const kind of ['tt133', 'household'] as const)
  for (const order of ['the old note first', 'the new note first'])
    test(`${kind}: two notes for the same goods, ${order}: they go back once`, async (t) => {
      const x = await start('FIFO', kind);
      const one = await x.g.noteOf(x.bill, '2026-12-03', { [x.a]: 4 });
      const second = (await x.again(4, '2026-12-04')) as Invoice;
      const two = await x.g.noteOf(second, '2026-12-05', { [x.a]: 4 });
      const back = (note: Doc) => sendBackFor(x.g, note);
      const [first, then] =
        order === 'the old note first' ? [one, two] : [two, one];
      t.equal(await said(() => back(first)), '', 'the first posts');
      t.equal(await x.g.worth(x.a), kind === 'tt133' ? 600000 : 660000);
      const why = await said(() => back(then));
      t.ok(/don't go back for|returned already/.test(why), why);
      t.equal(await x.g.worth(x.a), kind === 'tt133' ? 600000 : 660000);
    });

/** Two items received and billed in one, `lines` of the receipt. */
const received = async (lines: (a: string, b: string) => Any[]) => {
  const g = (await goods('FIFO', 'household')) as Any;
  const [a, b] = [(await g.item()) as string, (await g.item()) as string];
  const r = (await g.receive(lines(a, b), '2026-12-01')) as Doc;
  const draft = () =>
    g.write('draft_invoice_from_receipt', {
      receipt: r.name,
      date: '2026-12-08',
      lineTaxes: [{ line: 1, tax: VAT }],
    });
  const bill = (item: string, quantity: number, date: string) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        backReference: r.name,
      },
      [{ item, account: g.acc('3389'), rate: 100000, tax: VAT, quantity }]
    ) as Promise<Doc>;
  return { g, a, b, r, draft, bill };
};

test('an item the receipt has at two prices is refused, with what to do', async (t) => {
  const x = await received((a) => [
    { item: a, quantity: 5, rate: 100000 },
    { item: a, quantity: 5, rate: 120000 },
  ]);
  const bill = await x.g.billOf(x.r, '2026-12-02', { [x.a]: {} });
  await x.g.noteOf(bill, '2026-12-05', { [x.a]: 2 });
  const why = await said(x.draft);
  t.ok(/has it at more than one price/.test(why), why);
  t.ok(/don't receive the goods again/i.test(why));
});

test('two items: the draft has what can be billed of each', async (t) => {
  const x = await received((a, b) => [
    { item: b, quantity: 5, rate: 100000 },
    { item: a, quantity: 10, rate: 100000 },
  ]);
  const bill = await x.g.billOf(x.r, '2026-12-02', {
    [x.a]: {},
    [x.b]: { quantity: 3 },
  });
  await x.g.noteOf(bill, '2026-12-05', { [x.a]: 4 });
  const d = await x.draft();
  t.deepEqual(
    (d.items ?? d.lines).map((l: Any) => [l.item, Number(l.quantity)]),
    [
      [x.b, 2],
      [x.a, 4],
    ],
    'issue 346: with the units no bill was for'
  );
  t.notOk(d.notBilled);
  await x.g.write('discard_draft', {
    schemaName: 'PurchaseInvoice',
    name: d.name,
  });
  await x.g.noteOf(bill, '2026-12-06', { [x.b]: 1 });
  const both = await x.draft();
  t.deepEqual(
    (both.items ?? both.lines).map((l: Any) => [l.item, Number(l.quantity)]),
    [
      [x.b, 3],
      [x.a, 4],
    ],
    'issue 348: and those a note took off'
  );
});

test('an item that a new bill can’t be for is left out, and the draft says it', async (t) => {
  const x = await received((a, b) => [
    { item: b, quantity: 5, rate: 100000 },
    { item: b, quantity: 5, rate: 120000 },
    { item: a, quantity: 10, rate: 100000 },
  ]);
  const bill = await x.g.billOf(x.r, '2026-12-02', { [x.a]: {}, [x.b]: {} });
  await x.g.noteOf(bill, '2026-12-05', { [x.a]: 4, [x.b]: 2 });
  const d = await x.draft();
  t.deepEqual(
    (d.items ?? d.lines).map((l: Any) => l.item),
    [x.a],
    'no empty line'
  );
  t.equal(d.notBilled?.length, 1, 'and it says what it left out');
  t.ok(
    /^.*: PINV-\d+ took some of it off a bill, and .* has it at more than/.test(
      String(d.notBilled?.[0])
    ) && String(d.notBilled?.[0]).startsWith(`${x.b}: `),
    d.notBilled?.[0]
  );
});

test("another item's debit note doesn't change how this one is counted", async (t) => {
  const x = await received((a, b) => [
    { item: a, quantity: 10, rate: 100000 },
    { item: b, quantity: 12, rate: 100000 },
  ]);
  const one = (await x.bill(x.a, 10, '2026-12-02')) as Invoice;
  await x.bill(x.b, 5, '2026-12-02');
  await x.g.sendBack(x.r, x.b, '2026-12-03', 3);
  await x.g.noteOf(one, '2026-12-04', { [x.a]: 4 });
  await x.bill(x.b, 6, '2026-12-05');
  t.equal(await said(() => x.bill(x.b, 1, '2026-12-06')), '', 'the 12th');
  t.ok(
    /has 0 left to bill/.test(await said(() => x.bill(x.b, 1, '2026-12-07')))
  );
});

test("a note's cancel waits only for later bills of its goods", async (t) => {
  const x = await received((a, b) => [
    { item: a, quantity: 10, rate: 100000 },
    { item: b, quantity: 5, rate: 100000 },
  ]);
  const one = (await x.bill(x.a, 6, '2026-12-02')) as Invoice;
  await x.bill(x.a, 4, '2026-12-03');
  const note = await x.g.noteOf(one, '2026-12-05', { [x.a]: 2 });
  await x.bill(x.b, 5, '2026-12-06');
  t.equal(
    await said(async () => (await fresh(x.g, note.name!)).cancel()),
    '',
    'one before the note, and one of other goods'
  );
});

test('a bill names the notes and bills before it, not those after', async (t) => {
  const x = await start('FIFO', 'household');
  const one = await x.g.noteOf(x.bill, '2026-12-03', { [x.a]: 4 });
  const second = (await x.again(4, '2026-12-04')) as Invoice;
  const two = await x.g.noteOf(second, '2026-12-05', { [x.a]: 3 });
  const third = (await x.again(3, '2026-12-06')) as Invoice;
  const names = async (d: Doc) => {
    const got = await billedAgainBy(await fresh(x.g, d.name!));
    return [got?.notes, got?.before];
  };
  t.deepEqual(await names(second), [[one.name], []]);
  t.deepEqual(await names(third), [[one.name, two.name], [second.name]]);
});

test('close', closeAll);
