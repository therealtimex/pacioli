/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 253: a posted supplier's bill whose discount the tools would refuse if
 * the bill were cancelled and entered again as it is: said on the request to
 * cancel, by the rules a draft is asked by. Nothing is refused for it, and a
 * bill that can be entered again says nothing. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { company, RECEIPT, refusal } from './billDiscount253';
import { Any, closeAll, PI } from './vatCompany287';
import { METHODS } from './vatGoods287';

type C = Awaited<ReturnType<typeof company>>;
const TEN = { discountPercent: '10' };
const goesOf = async (c: C, name: string) => {
  const { approval } = await c.write('request_approval', {
    ...{ schemaName: PI, name, action: 'cancel' },
  });
  const seen = await c.read('get_approval', { id: approval.id });
  return { asked: approval.discountGoes, read: seen.discountGoes };
};
/** The request to cancel this bill, also once it is cancelled. */
const askedFor = async (c: C, name: string) =>
  (
    (await c.fyo.db.getAllRaw('AgentApproval', {
      filters: { referenceName: name, action: 'cancel' },
    })) as { name: string }[]
  )[0].name;
/** As in a file from elsewhere: posted by the core, then tied to `receipt`. */
async function older(
  c: C,
  item: string,
  quantity: number,
  receipt?: Doc,
  discountPercent = 10
) {
  const bill = c.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    date: new Date('2026-12-08T00:00:00'),
    account: c.acc('331'),
    discountPercent,
  });
  await bill.append('items', {
    ...{ item, quantity, rate: c.fyo.pesa(100000) },
    account: c.acc('3389'),
  });
  await bill.sync();
  await bill.submit();
  if (receipt)
    await c.fyo.db.update(PI, {
      name: bill.name!,
      backReference: receipt.name!,
    });
  return bill.name!;
}
const received = (c: C, item: string, quantity: number, rate = 100000) =>
  c.receive([{ item, quantity, rate }], '2026-12-01');

for (const m of METHODS)
  test(`${m}: as many as came in, or fewer: nothing is said, and it goes in again`, async (t) => {
    const c = await company(m);
    const item = await c.item();
    const receipt = await received(c, item, 10);
    const first = await c.billOf(receipt, '2026-12-08', TEN);
    await c.post(PI, first.name);
    t.deepEqual(await goesOf(c, first.name), {
      asked: undefined,
      read: undefined,
    });
    await ((await c.doc(PI, first.name)) as Any).cancel();
    const again = await c.billOf(receipt, '2026-12-08', TEN);
    await c.post(PI, again.name);
    t.ok((await c.doc(PI, again.name)).submitted, 'the same discount again');
    const few = await older(c, item, 9, await received(c, item, 10));
    t.notOk((await goesOf(c, few)).asked, 'fewer than came in');
    // Two bills for one receipt, each for its half: either goes in again.
    const both = await received(c, item, 10);
    const halves = [
      await older(c, item, 5, both),
      await older(c, item, 5, both),
    ];
    for (const half of halves)
      t.notOk((await goesOf(c, half)).asked, 'one of two halves');
    await ((await c.doc(PI, halves[0])) as Any).cancel();
    const { discountGoes: after } = await c.read('get_approval', {
      id: await askedFor(c, halves[0]),
    });
    t.notOk(after, 'and nothing once it is cancelled');
  });

test('one more than came in, and another item: said, and refused again', async (t) => {
  const c = await company();
  const [item, other] = [await c.item(), await c.item()];
  const receipt = await received(c, item, 10);
  for (const [name, label] of [
    [await older(c, item, 11, receipt), 'one more'],
    [await older(c, other, 10, await received(c, item, 10)), 'another item'],
  ] as const) {
    const { asked, read } = await goesOf(c, name);
    t.equal(asked?.why, 'more', label);
    t.equal(
      asked.note,
      `${name} covers more goods than its receipt. Once it is cancelled, the same discount can't be entered again against that receipt. Tell the Human before you ask for the cancel: their accountant comes first.`
    );
    t.deepEqual(read, asked, 'get_approval');
  }
  // The other bill of the receipt goes, and the words come true.
  for (const b of (await c.fyo.db.getAllRaw(PI, {
    filters: { backReference: receipt.name! },
  })) as { name: string }[])
    await ((await c.doc(PI, b.name)) as Any).cancel();
  const draft = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: receipt.name, date: '2026-12-08' },
  });
  const no = await refusal(() =>
    c.write('update_draft_invoice', {
      ...{ schemaName: PI, name: draft.name, party: 'NCC' },
      date: '2026-12-08',
      items: [{ item, quantity: 11, rate: '100000', tax: 'VAT-10-IN' }],
      ...TEN,
    })
  );
  t.ok(JSON.stringify(no).includes('DISCOUNT_PAST_RECEIPT'), 'refused');
});

test('no receipt, a cancelled one, or goods that went back: said in other words', async (t) => {
  const c = await company();
  const item = await c.item();
  const cancelled = await received(c, item, 10);
  await ((await c.doc(RECEIPT, cancelled.name!)) as Any).cancel();
  const back = await received(c, item, 10);
  const returned = c.fyo.doc.getNewDoc(RECEIPT, {
    party: 'NCC',
    date: new Date('2026-12-05T00:00:00'),
    returnAgainst: back.name,
    returnReason: 'Trả lại hàng',
  });
  await returned.append('items', {
    ...{ item, location: c.location, quantity: -3, rate: 100000 },
  });
  await returned.sync();
  await returned.submit();
  for (const [name, label] of [
    [await older(c, item, 10), 'typed by itself'],
    [await older(c, item, 10, cancelled), 'its receipt is cancelled'],
    [await older(c, item, 10, back), 'some went back'],
  ] as const) {
    const { asked } = await goesOf(c, name);
    t.equal(asked?.why, 'refused', label);
    t.match(asked.note, /has a discount before tax\. Once it is cancelled, /);
    await ((await c.doc(PI, name)) as Any).cancel();
  }
  // The words come true, each in its own way.
  const lines = [{ item, quantity: 10, rate: '100000', tax: 'VAT-10-IN' }];
  const as = { party: 'NCC', date: '2026-12-08', items: lines, ...TEN };
  const typed = await refusal(() =>
    c.write('create_draft_purchase_invoice', as)
  );
  t.match(JSON.stringify(typed), /wasn't made from their goods receipt/);
  const gone = await refusal(() =>
    c.write('draft_invoice_from_receipt', {
      ...{ receipt: cancelled.name, date: '2026-12-08' },
    })
  );
  t.match(JSON.stringify(gone), /cancelled/, 'no bill from that receipt');
  const draft = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: back.name, date: '2026-12-08' },
  });
  const all = await refusal(() =>
    c.write('update_draft_invoice', {
      ...{ schemaName: PI, name: draft.name, ...as },
    })
  );
  t.match(JSON.stringify(all), /DISCOUNT_PAST_RECEIPT/, 'all ten of them');
});

test('goods with batches: said, as no tool enters that discount', async (t) => {
  const c = await company();
  const settings = await c.fyo.doc.getDoc('InventorySettings');
  await settings.setAndSync({ enableBatches: true });
  const item = await c.item();
  await ((await c.doc('Item', item)) as Any).setAndSync({ hasBatch: true });
  await c.fyo.doc.getNewDoc('Batch', { name: 'L1', item }).sync();
  const receipt = await c.receive(
    [{ item, quantity: 10, rate: 100000, batch: 'L1' } as Any],
    '2026-12-01'
  );
  // As many as came in, from its receipt, with the discount of an older file.
  const draftOf = async () =>
    (
      await c.write('draft_invoice_from_receipt', {
        ...{ receipt: receipt.name, date: '2026-12-08' },
      })
    ).name as string;
  const name = await draftOf();
  const bill = (await c.doc(PI, name)) as Any;
  await bill.set('discountPercent', 10);
  await bill.sync();
  await bill.submit();
  const { asked, read } = await goesOf(c, name);
  t.equal(asked?.why, 'refused');
  t.deepEqual(read, asked, 'get_approval');
  await ((await c.doc(PI, name)) as Any).cancel();
  const again = await draftOf();
  const line = { item, quantity: 10, rate: '100000', tax: 'VAT-10-IN' };
  for (const by of [{}, { batch: 'L1' }]) {
    const no = await refusal(() =>
      c.write('update_draft_invoice', {
        ...{ schemaName: PI, name: again, party: 'NCC', date: '2026-12-08' },
        ...{ items: [{ ...line, ...by }], ...TEN },
      })
    );
    t.ok(no, `refused ${'batch' in by ? 'with' : 'without'} the batch`);
  }
});

test('in dollars, an item at two prices on its receipt: said, and refused again', async (t) => {
  const c = await company();
  const FX = 25500;
  const item = await c.item();
  await c.fyo.doc
    .getNewDoc('Party', {
      ...{ name: 'Ngoài', role: 'Supplier', currency: 'USD' },
      defaultAccount: c.acc('331'),
    })
    .sync();
  const receipt = await c.made(
    RECEIPT,
    { party: 'Ngoài', date: new Date('2026-12-01T00:00:00') },
    [
      [2, 4.5],
      [1, 4],
    ].map(([quantity, rate]) => ({
      ...{ item, quantity, rate: rate * FX, location: c.location },
    }))
  );
  const draftOf = async () =>
    (
      await c.write('draft_invoice_from_receipt', {
        ...{ receipt: receipt.name, date: '2026-12-08' },
        exchangeRate: String(FX),
      })
    ).name as string;
  const name = await draftOf();
  const bill = (await c.doc(PI, name)) as Any;
  await bill.set('discountPercent', 10);
  await bill.sync();
  await bill.submit();
  t.equal((await goesOf(c, name)).asked?.why, 'refused');
  await ((await c.doc(PI, name)) as Any).cancel();
  const again = await draftOf();
  const no = await refusal(() =>
    c.write('update_draft_invoice', {
      ...{ schemaName: PI, name: again, party: 'Ngoài', date: '2026-12-08' },
      items: [
        { item, quantity: 2, rate: '4.5', tax: 'VAT-10-IN' },
        { item, quantity: 1, rate: '4', tax: 'VAT-10-IN' },
      ],
      ...{ exchangeRate: String(FX), ...TEN },
    })
  );
  t.equal(no?.code, 'DISCOUNT_PAST_RECEIPT', no?.message);
});

test('a service, or a bill without a discount: nothing', async (t) => {
  const c = await company();
  const item = await c.item();
  const receipt = await received(c, item, 10);
  const plain = await c.billOf(receipt, '2026-12-08', {});
  await c.post(PI, plain.name);
  t.notOk((await goesOf(c, plain.name)).asked, 'no discount');
  const gone = await received(c, item, 10);
  await ((await c.doc(RECEIPT, gone.name!)) as Any).cancel();
  const without = await older(c, item, 10, gone, 0);
  t.notOk((await goesOf(c, without)).asked, 'nor with its receipt cancelled');
  const service = c.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    date: new Date('2026-12-08T00:00:00'),
    account: c.acc('331'),
    discountPercent: 10,
  });
  await service.append('items', {
    ...{ item: 'Dịch vụ', quantity: 1, rate: c.fyo.pesa(1000000) },
    account: c.acc('6422'),
  });
  await service.sync();
  await service.submit();
  t.notOk((await goesOf(c, service.name!)).asked, 'a service');
});

test('close', closeAll);
