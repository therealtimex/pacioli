/**
 * A household's bill in dollars, for several items, one of which goes back: the
 * bill and the debit note each round their VAT to a cent. The difference is on
 * the cost of goods sold, and the goods can leave the stock.
 */
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { approvalsPostingGate } from '../postingGate';
import { Any, closeAll, PI, TOKEN } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const RECEIPT = 'PurchaseReceipt';
const RATE = 25500;
type Line = [item: string, quantity: number, price: number, tax?: string];

/** Its documents post as they are submitted: approvals have their own spec. */
async function company(
  method: typeof METHODS[number],
  kind: Parameters<typeof goods>[1] = 'household',
  gate?: Parameters<typeof goods>[2]
) {
  const c = await goods(method, kind, gate);
  await c.fyo.doc
    .getNewDoc('Party', {
      name: 'Ngoài',
      role: 'Supplier',
      currency: 'USD',
      defaultAccount: c.acc('331'),
    })
    .sync();
  const submit = async (schemaName: string, name: string) =>
    (await c.fyo.doc.getDoc(schemaName, name)).submit();
  const bill = async (lines: Line[]) => {
    const receipt = await c.post(
      RECEIPT,
      { party: 'Ngoài', date: day('2026-12-01') },
      lines.map(([item, quantity, price]) => ({
        item,
        quantity,
        location: c.location,
        rate: price * RATE,
      }))
    );
    const fx = { exchangeRate: String(RATE) };
    const { name } = await c.write('draft_invoice_from_receipt', {
      receipt: receipt.name,
      date: '2026-12-03',
      ...fx,
    });
    await c.write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'Ngoài',
      date: '2026-12-03',
      ...fx,
      items: lines.map(([item, quantity, price, tax = VAT]) => ({
        item,
        quantity,
        rate: String(price),
        tax,
      })),
    });
    await submit(PI, name as string);
    return { receipt: receipt.name!, name: name as string };
  };
  const draftNote = async (
    invoice: string,
    lines: [item: string, quantity: number][],
    date = '2026-12-10'
  ) =>
    (
      await c.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice,
        date,
        returnReason: 'Hàng lỗi',
        lines: lines.map(([item, quantity]) => ({ item, quantity })),
      })
    ).name as string;
  const note = async (...of: Parameters<typeof draftNote>) => {
    const name = await draftNote(...of);
    await submit(PI, name);
    return name;
  };
  const back = async (
    receipt: string,
    item: string,
    quantity: number,
    price: number,
    date = '2026-12-11'
  ) => {
    const x = c.fyo.doc.getNewDoc(RECEIPT, {
      party: 'Ngoài',
      date: day(date),
      returnAgainst: receipt,
      returnReason: 'Hàng lỗi',
    });
    await x.append('items', {
      item,
      location: c.location,
      quantity: -quantity,
      rate: price * RATE,
    });
    await x.sync();
    await x.submit();
  };
  const cancel = async (name: string) =>
    (await c.fyo.doc.getDoc(PI, name)).cancel();
  const books = async () => {
    const b = await c.balances('331', '1561', '3389', '632');
    return ['331', '1561', '3389', '632'].map((k) => b[k] ?? 0);
  };
  return { ...c, bill, draftNote, note, back, cancel, books };
}

/** 3 at 2.89 and 1 at 2.68: 1.14 of VAT, and 0.27 for the second alone. */
const small = (a: string, b: string): Line[] => [
  [a, 3, 2.89],
  [b, 1, 2.68],
];

for (const method of METHODS) {
  test(`${method}: one item goes back, before or after its note`, async (t) => {
    const c = await company(method);
    const [a, b] = [await c.item(), await c.item()];
    const one = await c.bill(small(a, b));
    t.deepEqual(await c.books(), [-318495, 318495, 0, 0], 'the bill');
    await c.note(one.name, [[b, 1]]);
    t.deepEqual(
      await c.books(),
      [-243270, 318495, -75204, -21],
      'the supplier as on their note, 3389 as the goods are worth'
    );
    await c.back(one.receipt, b, 1, 2.68);
    t.deepEqual(await c.books(), [-243270, 243291, 0, -21], 'they went');
    t.equal(await c.worth(b), 0, 'nothing is left without goods');
    t.ok((await c.tie()).ties, 'stock and 1561');

    const [d, e] = [await c.item(), await c.item()];
    const two = await c.bill(small(d, e));
    await c.back(two.receipt, e, 1, 2.68);
    await c.note(two.name, [[e, 1]]);
    t.deepEqual(await c.books(), [-486540, 486582, 0, -42], 'the same');
  });

  test(`${method}: the other way round nothing stays in stock`, async (t) => {
    const c = await company(method);
    const [a, b] = [await c.item(), await c.item()];
    const { receipt, name } = await c.bill(small(a, b));
    await c.note(name, [[a, 3]]);
    await c.back(receipt, a, 3, 2.89);
    t.equal(await c.worth(a), 0);
    t.deepEqual(await c.books(), [-75225, 75204, 0, 21]);
    // The rest by a note of its own: the two differences meet.
    await c.note(name, [[b, 1]]);
    await c.back(receipt, b, 1, 2.68);
    t.deepEqual(await c.books(), [0, 0, 0, 0], 'all of it is back');
  });

  test(`${method}: a note is cancelled after other goods were sold`, async (t) => {
    const c = await company(method);
    const [a, b] = [await c.item(), await c.item()];
    const { receipt, name } = await c.bill([
      [a, 3, 2.89],
      [b, 5, 2.68],
    ]);
    const no = await c.note(name, [[b, 5]]);
    const cents = (await c.books())[3];
    t.ok(cents, `${cents} of rounding`);
    await c.ship(a, '2026-12-12', 1);
    const before = await c.books();
    await c.cancel(no);
    const after = await c.books();
    t.equal(after[1], before[1], 'the stock stays as it was');
    t.equal(after[3], before[3] - cents, 'the rounding is off the cost');
    t.equal(after[2], 0);
    // Then in two parts, with goods of the other line between them.
    await c.note(name, [[b, 2]], '2026-12-14');
    await c.note(name, [[a, 1]], '2026-12-14');
    await c.back(receipt, a, 1, 2.89, '2026-12-15');
    await c.back(receipt, b, 2, 2.68, '2026-12-15');
    t.equal((await c.books())[2], 0, '3389 is even after each part');
    await c.back(receipt, b, 3, 2.68, '2026-12-16');
    await c.note(name, [[b, 3]], '2026-12-16');
    t.equal(await c.worth(b), 0, 'none of it is left');
    const [supplier, stock, received, cost] = await c.books();
    t.equal(received, 0);
    t.equal(stock + cost, -supplier, 'stock and cost are the bill less notes');
  });

  test(`${method}: the first of two notes is cancelled`, async (t) => {
    const c = await company(method);
    const [a, b] = [await c.item(), await c.item()];
    const { receipt, name } = await c.bill([
      [a, 3, 2.89],
      [b, 5, 3.33],
    ]);
    const worth = await c.worth(b);
    const one = await c.note(name, [[b, 2]]);
    await c.note(name, [[b, 3]]);
    t.equal((await c.books())[2], -worth, 'all of the line');
    await c.cancel(one);
    const open = (await c.books())[2] + (worth * 3) / 5;
    t.ok(Math.abs(open) < 255, `${open}: less than a cent`);
    await c.note(name, [[b, 2]]);
    await c.back(receipt, b, 5, 3.33);
    t.equal((await c.books())[2], 0, 'entered again: 3389 is even');
    t.equal(await c.worth(b), 0);
  });

  test(`${method}: without a default location`, async (t) => {
    const c = await company(method);
    const [a, b] = [await c.item(), await c.item()];
    const { receipt, name } = await c.bill(small(a, b));
    const settings = await c.fyo.doc.getDoc('InventorySettings');
    await settings.setAndSync({ defaultLocation: null });
    const no = await c.note(name, [[b, 1]]);
    const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['location'],
      filters: { referenceName: no },
    })) as Any[];
    t.ok(rows.length && rows.every((r) => r.location === c.location));
    await c.back(receipt, b, 1, 2.68);
    t.deepEqual(await c.books(), [-243270, 243291, 0, -21]);
  });

  test(`${method}: half a đồng, after one was sold`, async (t) => {
    const c = await company(method);
    const a = await c.item();
    const { receipt, name } = await c.bill([[a, 2, 3.07]]);
    t.equal(await c.worth(a), 172125, 'an odd amount for two');
    await c.ship(a, '2026-12-05', 1);
    await c.note(name, [[a, 1]]);
    await c.back(receipt, a, 1, 3.07);
    t.equal(await c.worth(a), 0, 'not a đồng below zero');
    t.equal((await c.books())[2], 0, '3389 is even');
  });

  test(`${method}: decimals, and two VAT rates`, async (t) => {
    const c = await company(method);
    const [a, b, d] = [await c.item(), await c.item(), await c.item()];
    for (const name of [a, b, d])
      await c.fyo.db.update('Item', { name, unit: 'Kg' });
    const { receipt, name } = await c.bill([
      [a, 1.333, 2.89],
      [b, 2.417, 2.68, 'VAT-8-IN'],
      [d, 3.205, 4.13, 'VAT-8-IN'],
    ]);
    for (const [item, quantity, price] of [
      [b, 2.417, 2.68],
      [a, 1.333, 2.89],
      [d, 3.205, 4.13],
    ] as Line[]) {
      await c.note(name, [[item, quantity]]);
      await c.back(receipt, item, quantity, price);
      t.equal(await c.worth(item), 0, 'none is left');
      const [supplier, stock, received, cost] = await c.books();
      t.equal(received, 0, '3389 is even');
      t.equal(Math.round(stock + cost + supplier), 0, 'the bill less notes');
      t.ok(Math.abs(cost) <= 3 * 255 + 9, `${cost}: a few half cents`);
    }
  });
}

test('the approval page says it, and the reports take it', async (t) => {
  const c = await company('FIFO');
  const [a, b] = [await c.item(), await c.item()];
  const { receipt, name } = await c.bill(small(a, b));
  const no = await c.draftNote(name, [[b, 1]]);
  const asked = await c.write('request_approval', {
    schemaName: PI,
    name: no,
  });
  const { payload } = (await handleApprovalsRequest(
    {
      method: 'GET',
      id: asked.approval.id,
      headers: { authorization: `Bearer ${TOKEN}` },
      query: { items: '1', snapshots: '1' },
    } as Any,
    { getFyo: () => c.fyo }
  )) as Any;
  const shown = payload.approval.receiptDiscount;
  t.equal(Number(shown.rounding?.amount), -21, JSON.stringify(shown));
  t.equal(shown.rounding?.currency, 'USD');
  t.notOk(shown.otherLine, 'no other goods changed');
  t.ok(
    payload.approval.posting.some(
      (r: Any) => /^632/.test(r.account) && Number(r.credit) === 21
    ),
    'and it is in the posting that is approved'
  );
  const month = { fromDate: '2026-12-01', toDate: '2026-12-31' };
  const named = async () =>
    JSON.stringify(await c.read('get_period_close_check', month));
  const before = await named();
  t.ok(before.length > 200, 'month end was read');
  await (await c.fyo.doc.getDoc(PI, no)).submit();
  await c.back(receipt, b, 1, 2.68);
  // It has sold nothing: the cost of goods sold is less than nothing.
  t.equal((await c.books())[3], -21);
  const after = await named();
  t.notOk(after.includes('632'), after.slice(0, 1500));
  const profit = await c.read('get_profit_and_loss', {
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  t.ok(JSON.stringify(profit).includes('21'), 'the profit report has it');
  t.ok((await c.tie()).ties, 'stock and 1561');
});

/** Approvals are asked only once `on`: the books before it post freely. */
function switchedGate() {
  const at = { on: false };
  const now = () =>
    (at.on ? approvalsPostingGate : allowAllPostingGateForTests) as Any;
  const gate = {
    ...approvalsPostingGate,
    check: (...x: Any[]) => now().check(...x),
    confirmed: async (...x: Any[]) => at.on && now().confirmed(...x),
  } as Any;
  return { at, gate };
}
const YES = {
  ...{ decision: 'approve', approverId: 'Chủ', approverKind: 'human' },
  reason: 'ok',
} as Any;

/** After a first note for one of `a`, the next has another rounding. */
const uneven = (a: string, b: string): Line[] => [
  [a, 4, 3.33],
  [b, 3, 2.77],
];

for (const method of METHODS)
  test(`${method}: notes for the same goods, asked for together`, async (t) => {
    const { at, gate } = switchedGate();
    const c = await company(method, 'household', gate);
    for (const reversed of [false, true]) {
      at.on = false;
      const was = await c.books();
      const [a, b] = [await c.item(), await c.item()];
      const { name } = await c.bill(uneven(a, b));
      const notes: string[] = [];
      for (let i = 0; i < 2; i++) notes.push(await c.draftNote(name, [[a, 1]]));
      if (reversed) notes.reverse();
      at.on = true;
      const { batch } = await c.write('request_batch_approval', {
        documents: notes.map((n) => ({ schemaName: PI, name: n })),
      });
      await decideBatch(c.fyo, batch.id, YES, TOKEN);
      await c.write('submit_batch', { batchId: batch.id });
      const rounding = (await c.books())[3] - was[3];
      t.ok(Math.abs(rounding) <= 260, `${rounding}: as approved`);
      for (const n of notes)
        t.ok((await c.fyo.doc.getDoc(PI, n)).submitted, `${n} is posted`);
    }

    // Each by itself: the second is worked out after the first.
    at.on = false;
    const [a, b] = [await c.item(), await c.item()];
    const { name } = await c.bill(uneven(a, b));
    const notes = [
      await c.draftNote(name, [[a, 1]]),
      await c.draftNote(name, [[a, 1]]),
    ];
    at.on = true;
    const ask = async (n: string) => {
      const { approval } = await c.write('request_approval', {
        ...{ schemaName: PI, name: n },
      });
      await decideApproval(c.fyo, approval.id, YES, TOKEN);
    };
    const post = (n: string) =>
      c.write('submit_document', { schemaName: PI, name: n }).then(
        () => '',
        (e: Error) => e.message
      );
    for (const n of notes) await ask(n);
    const said: string[] = [];
    for (const n of notes) {
      const no = await post(n);
      if (!no) continue;
      said.push(no);
      await ask(n);
      t.equal(await post(n), '', 'asked for again, it posts');
    }
    t.ok(said.length > 0, 'the rounding of a later one had changed');
    for (const no of said) {
      t.ok(/another return of|other returns of/.test(no), no);
      t.notOk(/Pacioli now/.test(no), 'no update of Pacioli did it');
    }
  });

test('more than rounding is refused as before', async (t) => {
  const c = await company('FIFO');
  const [a, b] = [await c.item(), await c.item()];
  const { receipt, name } = await c.bill(small(a, b));
  // As if the bill's VAT had been 10 cents less: that is no rounding.
  const [row] = (await c.fyo.db.getAllRaw('TaxSummary', {
    fields: ['name', 'amount'],
    filters: { parent: name },
  })) as Any[];
  await c.fyo.db.update('TaxSummary', { name: row.name, amount: '1.04' });
  await c.note(name, [[b, 1]]);
  t.equal((await c.books())[3], 0, 'nothing on the cost of goods sold');
  const no = await c.back(receipt, b, 1, 2.68).then(
    () => null,
    (e: Error) => e.message
  );
  t.ok(no?.includes('less than nothing'), no ?? 'it went');
});

test('its row says so, and later readers leave it out', async (t) => {
  const c = await company('FIFO');
  const [a, b] = [await c.item(), await c.item()];
  const { name } = await c.bill(small(a, b));
  const no = await c.note(name, [[b, 1]]);
  const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['item', 'quantity', 'value', 'lots'],
    filters: { referenceName: no },
  })) as Any[];
  const marked = rows.filter((r) => JSON.parse(r.lots)[0].swap?.cents);
  t.equal(marked.length, 1);
  t.deepEqual(
    [marked[0].item, Number(marked[0].quantity), Number(marked[0].value)],
    [b, 0, 0],
    'no units and no value of its own'
  );
  t.equal(Number(JSON.parse(marked[0].lots)[0].swap.gone[0].amount), -21);
});

test('nothing changes where VAT is deducted', async (t) => {
  const c = await company('FIFO', 'tt133');
  const [a, b] = [await c.item(), await c.item()];
  await c.fyo.db.update('Item', { name: b, unit: 'Kg' });
  const { name } = await c.bill([
    [a, 3, 2.89],
    [b, 1.333, 2.68],
  ]);
  const no = await c.note(name, [[b, 1.333]]);
  const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['lots'],
    filters: { referenceName: no },
  })) as Any[];
  t.notOk(rows.some((r) => String(r.lots).includes('cents')));
  t.equal((await c.books())[3], 0);
});

test('close', closeAll);
