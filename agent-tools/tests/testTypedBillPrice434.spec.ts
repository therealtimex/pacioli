/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 434: a supplier's bill typed in by itself, at another price than goods
 * that came in and have no bill. By the agent's tools, each row in a company of
 * its own supplier. Synthetic (shared rule 9).
 */
import test from 'tape';
import { otherPriceNote } from '../otherPriceNote';
import { make, closeAll, PI, status } from './vatCompany287';

type Any = any;
type Line = [units: number, price: string];
let n = 0;

async function company(kind: 'tt133' | 'household' = 'tt133') {
  const c: Any =
    kind === 'household'
      ? await make(kind, status('taxableIncome'))
      : await make(kind);
  const supplier = async (currency?: string) => {
    const name = `Supplier ${++n}`;
    await c.write('create_party', {
      ...{ name, role: 'Supplier', defaultAccount: c.acc('331') },
      ...(currency ? { currency } : {}),
    });
    return name;
  };
  const receive = async (party: string, lines: Line[], item = 'Hàng') => {
    const { name } = await c.write('create_draft_purchase_receipt', {
      ...{ party, date: '2026-08-01' },
      items: lines.map(([quantity, rate]) => ({
        ...{ item, quantity, rate, location: c.location },
      })),
    });
    await c.post('PurchaseReceipt', name);
    return name as string;
  };
  const type = (party: string, lines: Line[], more: Any = {}) =>
    c.write('create_draft_purchase_invoice', {
      ...{ party, date: '2026-08-06' },
      items: lines.map(([quantity, rate]) => ({
        ...{ item: 'Hàng', quantity, rate, tax: 'VAT-10-IN' },
      })),
      ...more,
    });
  return { c, supplier, receive, type };
}

/** What it names, and whether it sends to a bill made from that receipt. */
const said = (note: Any) =>
  note && {
    amount: note.amount === null ? null : Math.round(Number(note.amount)),
    receipts: [...new Set(note.goods.flatMap((x: Any) => x.receipts))],
    made: /replace this draft with the linked draft/.test(note.words.en),
  };
const clean = (t: test.Test, note: Any) => {
  for (const w of [note.words.en, note.words.vi, note.words.pl]) {
    t.equal(w.split('\n').length, 3);
    t.notOk(/[{}]|undefined|null|\[object/.test(w), 'no placeholder left');
  }
  t.equal(
    /draft_invoice_from_receipt/.test(note.next),
    said(note).made,
    'the agent is told the same'
  );
};

test('which typed bills are asked about', async (t) => {
  const { c, supplier, receive, type } = await company();
  await c.write('update_accounting_settings', {
    ...{ enableDiscounting: true, discountAccount: c.acc('711') },
  });
  const usd = { exchangeRate: '25340' };
  const MADE = true;
  const rows: [
    name: string,
    came: Line[][],
    billed: Line[],
    /** The amount, the goods receipts by number, and `made`. */
    expected: null | [number | null, number[], boolean],
    more?: Any
  ][] = [
    ['the same price', [[[8, '80000']]], [[8, '80000']], null],
    ['dearer', [[[8, '80000']]], [[8, '90000']], [-80000, [0], MADE]],
    ['cheaper', [[[8, '80000']]], [[8, '70000']], [80000, [0], MADE]],
    [
      'two receipts, all of both',
      [[[5, '80000']], [[3, '80000']]],
      [[8, '90000']],
      [-80000, [0, 1], false],
    ],
    [
      'two receipts, each has all of it, at one price',
      [[[8, '80000']], [[8, '80000']]],
      [[8, '90000']],
      [-80000, [0, 1], false],
    ],
    [
      'two receipts, all of both, and one fits',
      [[[4, '80000']], [[4, '90000']]],
      [[8, '90000']],
      [-40000, [0, 1], false],
    ],
    [
      'two receipts, each has all of it, at two prices',
      [[[8, '80000']], [[8, '85000']]],
      [[8, '90000']],
      [null, [0, 1], false],
    ],
    ['fewer than came', [[[8, '80000']]], [[5, '90000']], [-50000, [0], false]],
    ['one more than came', [[[8, '80000']]], [[9, '90000']], null],
    ['nothing came', [], [[8, '90000']], null],
    [
      'as many wait at its price',
      [[[8, '80000']], [[8, '90000']]],
      [[8, '90000']],
      null,
    ],
    [
      'one fewer waits at its price: the other can be its receipt',
      [[[8, '80000']], [[7, '90000']]],
      [[8, '90000']],
      [null, [0, 1], false],
    ],
    [
      'one receipt with two prices, and a part of it billed',
      [
        [
          [5, '80000'],
          [5, '85000'],
        ],
      ],
      [[5, '90000']],
      [null, [0], false],
    ],
    ['in dollars, the same', [[[10, '222739']]], [[10, '8.79']], null, usd],
    ['rounded to tens', [[[10, '222740']]], [[10, '8.79']], null, usd],
    [
      'another rate',
      [[[10, '222387']]],
      [[10, '8.79']],
      [-3516, [0], MADE],
      usd,
    ],
    [
      'a discount, and the goods at the price before it',
      [[[10, '100000']]],
      [[10, '100000']],
      [100000, [0], MADE],
      { discountPercent: '10' },
    ],
    [
      'a discount, and the goods at the price after it',
      [[[10, '90000']]],
      [[10, '100000']],
      null,
      { discountPercent: '10' },
    ],
  ];
  for (const [name, came, billed, expected, more] of rows) {
    const party = await supplier(more === usd ? 'USD' : undefined);
    const names: string[] = [];
    for (const lines of came) names.push(await receive(party, lines));
    const isOff = !!more?.discountPercent;
    const made = await type(party, billed, isOff ? {} : more);
    let { otherPrice } = made;
    if (isOff) {
      // Refused now; a draft from before can have one.
      const doc = await c.fyo.doc.getDoc('PurchaseInvoice', made.name);
      await doc.setAndSync(more);
      otherPrice = await otherPriceNote(doc);
    }
    t.deepEqual(
      said(otherPrice) ?? null,
      expected && {
        amount: expected[0],
        receipts: expected[1].map((i) => names[i]),
        made: expected[2],
      },
      `${name}: ${otherPrice?.words.en ?? 'silent'}`
    );
    if (!otherPrice) continue;
    t.equal(otherPrice.isTyped, true);
    clean(t, otherPrice);
    t.equal(
      /Don’t cancel a receipt just because/.test(otherPrice.words.en),
      more === usd,
      'the rate, on a bill in another currency only'
    );
    t.equal(/includes the discount/.test(otherPrice.words.en), isOff);
  }
  await closeAll();
  t.end();
});

test('a bill with more than its goods receipt has', async (t) => {
  const { c, supplier, receive, type } = await company();
  await c.write('create_item', {
    ...{ name: 'Hộp', for: 'Both', itemType: 'Product', tax: null },
    ...{ incomeAccount: c.acc('5111'), trackItem: true },
  });
  const items = (...more: Any[]) => ({
    items: [{ item: 'Hàng', quantity: 8, rate: '90000' }, ...more].map((l) => ({
      ...l,
      tax: 'VAT-10-IN',
    })),
  });
  for (const [why, line] of [
    ['goods of which nothing came', { item: 'Hộp', quantity: 5, rate: '1000' }],
    ['goods that are free', { item: 'Hộp', quantity: 1, rate: '0' }],
  ] as const) {
    const party = await supplier();
    const receipt = await receive(party, [[8, '80000']]);
    const { otherPrice } = await type(party, [], items(line));
    t.deepEqual(
      said(otherPrice),
      { amount: null, receipts: [receipt], made: false },
      why
    );
    clean(t, otherPrice);
  }
  // Both came, with one goods receipt.
  const party = await supplier();
  const { name } = await c.write('create_draft_purchase_receipt', {
    ...{ party, date: '2026-08-01' },
    items: [
      { item: 'Hàng', quantity: 8, rate: '80000', location: c.location },
      { item: 'Hộp', quantity: 5, rate: '1000', location: c.location },
    ],
  });
  await c.post('PurchaseReceipt', name);
  const both = await type(
    party,
    [],
    items({ item: 'Hộp', quantity: 5, rate: '1000' })
  );
  t.deepEqual(said(both.otherPrice), {
    ...{ amount: -80000, receipts: [name], made: true },
  });
  // Other goods came with that receipt: a linked bill would have them too.
  for (const [rate, made] of [
    ['1000', false],
    ['0', true],
  ] as const) {
    const party = await supplier();
    const { name } = await c.write('create_draft_purchase_receipt', {
      ...{ party, date: '2026-08-01' },
      items: [
        { item: 'Hàng', quantity: 8, rate: '80000', location: c.location },
        { item: 'Hộp', quantity: 5, rate, location: c.location },
      ],
    });
    await c.post('PurchaseReceipt', name);
    const { otherPrice } = await type(party, [[8, '90000']]);
    t.deepEqual(
      said(otherPrice),
      { amount: -80000, receipts: [name], made },
      `the other goods at ${rate}`
    );
    clean(t, otherPrice);
  }
  await closeAll();
  t.end();
});

test('a goods receipt with two prices, a part of it billed', async (t) => {
  const { c, supplier, receive, type } = await company();
  const lines: Line[] = [
    [5, '80000'],
    [5, '85000'],
  ];
  const billPart = async (party: string, receipt: string, rate: string) => {
    const head = { date: '2026-08-02' };
    const made = await c.write('draft_invoice_from_receipt', {
      ...{ receipt, ...head },
    });
    await c.write('update_draft_invoice', {
      ...{ schemaName: PI, name: made.name, party, ...head },
      items: [{ item: 'Hàng', quantity: 5, rate, tax: 'VAT-10-IN' }],
    });
    await c.post(PI, made.name);
  };
  const party = await supplier();
  const receipt = await receive(party, lines);
  await billPart(party, receipt, '80000');
  const { otherPrice } = await type(party, [[5, '90000']]);
  t.deepEqual(said(otherPrice), {
    ...{ amount: -25000, receipts: [receipt], made: true },
  });
  t.equal(Number(otherPrice.goods[0].receiptRate), 85000, 'not the billed one');
  // Billed at a price that it doesn't have: nobody can tell which are left.
  const other = await supplier();
  const second = await receive(other, lines);
  await billPart(other, second, '82000');
  const unknown = (await type(other, [[5, '90000']])).otherPrice;
  t.deepEqual(said(unknown), {
    ...{ amount: null, receipts: [second], made: false },
  });
  t.equal(unknown.goods[0].receiptRate, null);
  t.ok(
    /lists several prices for the item/.test(unknown.words.en),
    unknown.words.en
  );
  clean(t, unknown);
  await closeAll();
  t.end();
});

test('a batch: what it posts before the bill counts', async (t) => {
  const { c, supplier, receive, type } = await company();
  const batchOf = async (...documents: [string, string][]) =>
    (
      await c.write('request_batch_approval', {
        documents: documents.map(([schemaName, name]) => ({
          schemaName,
          name,
        })),
      })
    ).batch.otherPrices ?? [];
  // The goods have their bill in the batch.
  const party = await supplier();
  const receipt = await receive(party, [[8, '80000']]);
  const own = await c.write('draft_invoice_from_receipt', {
    ...{ receipt, date: '2026-08-02' },
  });
  const typed = await type(party, [[8, '90000']]);
  t.ok(typed.otherPrice, 'by itself: asked, as the other is a draft');
  t.deepEqual(await batchOf([PI, own.name], [PI, typed.name]), []);
  // The goods come in the batch: no bill can be made from them yet.
  const other = await supplier();
  const draft = await c.write('create_draft_purchase_receipt', {
    ...{ party: other, date: '2026-08-01' },
    items: [{ item: 'Hàng', quantity: 8, rate: '80000', location: c.location }],
  });
  const bill = await type(other, [[8, '90000']]);
  t.notOk(bill.otherPrice, 'nothing came yet');
  const [note] = await batchOf(
    ['PurchaseReceipt', draft.name],
    [PI, bill.name]
  );
  t.deepEqual(said(note), {
    ...{ amount: -80000, receipts: [draft.name], made: false },
  });
  await closeAll();
  t.end();
});

test('many goods receipts: the first five, and all for the agent', async (t) => {
  const { supplier, receive, type } = await company();
  for (const step of [1000, 0]) {
    const party = await supplier();
    const names: string[] = [];
    for (let i = 0; i < 7; i++)
      names.push(await receive(party, [[2, `${80000 + i * step}`]]));
    const { otherPrice } = await type(party, [[2, '90000']]);
    t.deepEqual(said(otherPrice), {
      ...{ amount: step ? null : -20000, made: false },
      receipts: names.slice(0, 5),
    });
    t.deepEqual(otherPrice.candidates, names);
    t.ok(
      /Additional receipts to check for Hàng — 2\./.test(otherPrice.words.en),
      otherPrice.words.en
    );
    t.ok(/any of the 7 goods receipts in `candidates`/.test(otherPrice.next));
    clean(t, otherPrice);
  }
  await closeAll();
  t.end();
});

test('other bills typed by themselves take goods at their price', async (t) => {
  const { c, supplier, receive, type } = await company();
  for (const isBatch of [false, true])
    for (const [first, rate, isAsked] of [
      ['90000', '80000', false],
      ['91000', '80000', false],
      ['90000', '85000', true],
      ['91000', '85000', true],
    ] as const) {
      const party = await supplier();
      const names = [
        await receive(party, [[8, '80000']]),
        await receive(party, [[8, '90000']]),
      ];
      const earlier = await type(party, [[8, first]]);
      if (!isBatch) await c.post(PI, earlier.name);
      const made = await type(party, [[8, rate]]);
      const note = isBatch
        ? (
            (
              await c.write('request_batch_approval', {
                documents: [earlier, made].map(({ name }) => ({
                  ...{ schemaName: PI, name },
                })),
              })
            ).batch.otherPrices ?? []
          ).find((x: Any) => x.name === made.name)
        : made.otherPrice;
      const why = `${first}, then ${rate}${isBatch ? ', in a batch' : ''}`;
      t.equal(!!note, isAsked, why);
      if (!note) continue;
      const fits = first === '90000';
      t.deepEqual(
        said(note),
        {
          amount: fits ? -40000 : null,
          receipts: fits ? [names[0]] : names,
          made: fits,
        },
        note.words.en
      );
      t.equal(
        /Earlier bills may already cover some of these units of Hàng/.test(
          note.words.en
        ),
        !fits
      );
      clean(t, note);
    }
  await closeAll();
  t.end();
});

test('the way it names clears the account', async (t) => {
  const { c, supplier, receive, type } = await company();
  const party = await supplier();
  const receipt = await receive(party, [[8, '90000']]);
  const typed = await type(party, [[8, '90500']]);
  const { words, next } = typed.otherPrice;
  t.ok(words.en.includes(`covers only goods on ${receipt}`), words.en);
  t.ok(
    next.includes(`make it from ${receipt} with draft_invoice_from_receipt`)
  );
  t.ok(/never make a second bill beside it/.test(next));
  const asked = await c.write('request_approval', {
    ...{ schemaName: PI, name: typed.name },
  });
  t.deepEqual(asked.approval.otherPrice.words, words, 'the approval');

  const other = await supplier();
  await receive(other, [[8, '80000']]);
  const second = await type(other, [[8, '90000']]);
  const { batch } = await c.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: second.name }],
  });
  t.deepEqual(batch.otherPrices[0].words, second.otherPrice.words, 'a batch');
  await closeAll();
  t.end();
});

test('made from the receipt instead: the price is compared there', async (t) => {
  const { c, supplier, receive, type } = await company();
  const party = await supplier();
  const receipt = await receive(party, [[8, '80000']]);
  const typed = await type(party, [[8, '90000']]);
  await c.discard(typed.name);
  const made = await c.write('draft_invoice_from_receipt', {
    ...{ receipt, date: '2026-08-06' },
  });
  t.notOk(made.otherPrice, 'at the receipt’s price');
  const put = await c.write('update_draft_invoice', {
    ...{ schemaName: PI, name: made.name, party, date: '2026-08-06' },
    items: [{ item: 'Hàng', quantity: 8, rate: '90000', tax: 'VAT-10-IN' }],
  });
  t.equal(Number(put.otherPrice.amount), -80000);
  t.notOk(put.otherPrice.isTyped, 'a fact now, not a question');
  await closeAll();
  t.end();
});

test('a billed receipt, and a bill typed for its goods again', async (t) => {
  const { c, supplier, receive, type } = await company();
  const party = await supplier();
  const first = await receive(party, [[8, '90000']]);
  const own = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: first, date: '2026-08-02' },
  });
  await c.post(PI, own.name);
  const again = await type(party, [[8, '90000']]);
  t.notOk(again.otherPrice, 'no goods without a bill: not this question');
  const second = await receive(party, [[8, '80000']]);
  const asked = (await type(party, [[8, '90000']])).otherPrice;
  t.deepEqual(asked.goods[0].receipts, [second], 'only the one that waits');
  t.ok(
    /^.*Check the supplier’s invoice, quantities, prices/m.test(asked.words.en)
  );
  t.ok(/separate purchase/.test(asked.words.en));
  await closeAll();
  t.end();
});

test('VAT not deducted: asked once, in the notice on the VAT', async (t) => {
  const { supplier, receive, type } = await company('household');
  const party = await supplier();
  await receive(party, [[8, '80000']]);
  const typed = await type(party, [[8, '90000']]);
  t.notOk(typed.otherPrice);
  t.equal(typed.vatInCost.left[0].kind, 'cameIn');
  await closeAll();
  t.end();
});
