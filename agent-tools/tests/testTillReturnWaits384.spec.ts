/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: the till paid a return back at what was charged, and a version up
 * to 0.4.57 changed the sale's line before the return had posted. It waits for
 * the line, which the owner puts back, and posts as it is. Synthetic.
 */
import test from 'tape';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { waitsForLines } from 'models/baseModels/Invoice/returnOfMoved';
import { handleApprovalsRequest } from '../approverHttp';
import { recordReturn } from '../till/tillWrites';
import { handleViewRequest } from '../viewHttp';
import { Any, shop, TOKEN } from './tillPrices325';

const c = shop(__filename);
const { fyo } = c;

const row = async (invoice: string) =>
  (
    (await fyo.db.getAllRaw('SalesInvoiceItem', {
      fields: ['name', 'rate', 'itemDiscountPercent'],
      filters: { parent: invoice },
    })) as Any[]
  )[0];
/** As those versions wrote it when the goods moved. */
async function change(invoice: string, value: Any) {
  await fyo.db.update('SalesInvoiceItem', {
    name: (await row(invoice)).name,
    ...value,
  });
  fyo.doc.removeFromCache('SalesInvoice', invoice);
}
const back = async (session: string, sale: string, item: string, n = 1) => {
  const { sale: made } = (await recordReturn(fyo, session, {
    idempotencyKey: c.key(),
    draftedBy: 'Mai',
    returnAgainst: sale,
    lines: [{ item, quantity: n }],
    refundMethod: 'Cash',
  })) as Any;
  const [paid] = await stateOf(made.invoice);
  c.drawer.add(paid as number);
  return made.invoice as string;
};
const stateOf = async (name: string) => {
  const [doc] = (await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['grandTotal', 'submitted'],
    filters: { name },
  })) as Any[];
  return [Number(doc.grandTotal), !!Number(doc.submitted)];
};
const putBack = async (name: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'POST',
        id: 'put-lines-back',
        action: undefined,
        body: {
          invoices: [{ schemaName: 'SalesInvoice', name }],
          reason: 'as approved',
          approverId: 'Mai',
          approverKind: 'human',
        },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.invoices[0].why;
const listed = async (name: string) =>
  (await c.tool('list_changed_invoices', {})).invoices.find(
    (i: Any) => i.name === name
  );
const closing = (session: string) =>
  c.till([session, 'close'], {
    idempotencyKey: c.key(),
    closingCount: [{ denomination: '1000', count: c.drawer.get() / 1000 }],
    closedBy: 'Mai',
  });
/** A posted sale of four, at 100,000 each less `percent`. */
async function sold(percent = 0) {
  const item = await c.item();
  if (percent) await c.rule(item, 'percentage', String(percent));
  const session = await c.open();
  const sale = await c.sell(session, [[item, 4]]);
  const batch = await c.close(session);
  await c.decide(batch);
  await c.post(batch);
  return { item, sale };
}

test('setup', async () => {
  await c.setup();
});

for (const { name, percent, value, one } of [
  { name: 'a price', percent: 0, value: { rate: 55000 }, one: 100000 },
  { name: 'a price up', percent: 0, value: { rate: 120000 }, one: 100000 },
  {
    name: 'a discount',
    percent: 10,
    value: { itemDiscountPercent: 50 },
    one: 90000,
  },
])
  test(`${name}: the open session closes once the line is back`, async (t) => {
    const { item, sale } = await sold(percent);
    const was = await row(sale);
    const session = await c.open();
    const paid = await back(session, sale, item);
    t.deepEqual(await stateOf(paid), [-one, false], 'paid back as charged');
    await change(sale, value);
    const shown = (await handleViewRequest(
      {
        method: 'GET',
        route: 'till-return-source',
        params: {},
        query: { session, invoice: sale },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any;
    t.equal(
      Number(shown.payload.source.lines[0].rate),
      100000,
      'the return screen shows the price it was sold at'
    );

    const { status, payload } = await closing(session);
    t.equal(status, 409);
    t.equal(payload.code, 'SESSION_RETURN_WAITS', 'not that it is wrong');
    t.match(payload.error, /gave back the right amount/);
    t.match(payload.error, /page Changed invoices.*close the session/);
    t.doesNotMatch(payload.error, /iscard|more than was paid/);
    t.deepEqual(
      [payload.details.invoice, payload.details.returnAgainst],
      [paid, sale]
    );
    const page = await c.sessionOf(session);
    t.notOk(page.heldPointsReturns, 'its page asks nobody to discard it');

    t.equal((await listed(sale)).canPutBack, true, 'the owner can');
    t.equal(await putBack(sale), null);
    t.deepEqual(await row(sale), was, 'the line is as approved');
    const batch = await c.close(session);
    await c.decide(batch);
    await c.post(batch);
    t.deepEqual(await stateOf(paid), [-one, true], 'posted as it was paid');

    const next = await c.open();
    const rest = await back(next, sale, item, 3);
    const last = await c.close(next);
    await c.decide(last);
    await c.post(last);
    t.deepEqual(await stateOf(rest), [-3 * one, true], 'and the rest');
  });

test('a session that was closed, or approved, before the update', async (t) => {
  for (const approved of [false, true]) {
    const { item, sale } = await sold();
    const session = await c.open();
    const paid = await back(session, sale, item);
    const batch = await c.close(session);
    if (approved) await c.decide(batch);
    await change(sale, { rate: 55000 });
    const its = (await fyo.doc.getDoc('SalesInvoice', paid, {
      skipDocumentCache: true,
    })) as Invoice;
    t.ok(await waitsForLines(its), 'it waits for the line');
    its.items![0].quantity = -2;
    t.equal(
      await waitsForLines(its),
      null,
      'with other goods it is not the one that was paid'
    );
    fyo.doc.removeFromCache('SalesInvoice', paid);
    const page = await c.pageOf(batch);
    t.notOk(page.till?.heldReturns, 'the batch is not one to reject');
    const said = page.returnNotes?.find((n: Any) => n.name === paid);
    if (!approved) {
      t.match(said?.words.en, /paid the right amount.*can't post yet/);
      t.match(said?.words.vi, /đã hoàn đúng số tiền.*trang Hóa đơn bị thay/);
      t.match(said?.words.pl, /w prawidłowej kwocie.*„Zmienione faktury”/);
    }
    if (approved) {
      const stopped = JSON.stringify(await c.post(batch));
      t.match(stopped, /gave back the right amount/, 'posting says why');
    } else {
      const { status, payload } = await c.decide(batch);
      t.notEqual(status, 200);
      const words = JSON.stringify(payload);
      t.match(words, /once the line is back, approve the batch/);
      t.doesNotMatch(words, /reject the batch/);
    }
    t.deepEqual(await stateOf(paid), [-100000, false]);
    t.equal(await putBack(sale), null);
    if (!approved) t.equal((await c.decide(batch)).status, 200);
    await c.post(batch);
    t.deepEqual(await stateOf(paid), [-100000, true], 'then it posts');
  }
});

/** While `run` runs, `sale` posted without an approval, as far as is known. */
async function asBefore<T>(sale: string, run: () => Promise<T>): Promise<T> {
  const read = fyo.db.getAllRaw.bind(fyo.db);
  fyo.db.getAllRaw = (schemaName, options) =>
    /^AgentApproval/.test(schemaName) &&
    options?.filters?.referenceName === sale
      ? Promise.resolve([])
      : read(schemaName, options);
  try {
    return await run();
  } finally {
    fyo.db.getAllRaw = read;
  }
}

test('after a wrong one, a part and then the rest', async (t) => {
  const { item, sale } = await sold(10);
  let notes: Any[] = [];
  const give = async (n: number) => {
    const session = await c.open();
    const paid = await back(session, sale, item, n);
    const batch = await c.close(session);
    notes = (await c.pageOf(batch)).returnNotes ?? [];
    await c.decide(batch);
    await c.post(batch);
    return stateOf(paid);
  };
  await change(sale, { itemDiscountPercent: 50 });
  const wrong = await asBefore(sale, () => give(1));
  t.deepEqual(wrong, [-50000, true], 'paid by the changed line');
  t.equal(await putBack(sale), null);
  t.deepEqual(await give(1), [-90000, true], 'a part, as it was sold');
  t.deepEqual(notes, [], 'nothing to say of it');
  t.deepEqual(await give(2), [-220000, true], 'the rest makes up for it');
  t.match(
    notes[0]?.words.en,
    /gave back .* too little .*This return makes up for it: it gives back 220,000 instead of 180,000/,
    'and the batch says so'
  );
});

test('a second one, paid by the changed line, still comes first', async (t) => {
  const { item, sale } = await sold();
  const session = await c.open();
  await back(session, sale, item);
  const wrong = await back(session, sale, item);
  await change(sale, { rate: 55000 });
  await change(wrong, { rate: 55000 });
  const its = await listed(sale);
  t.deepEqual([its.canPutBack, its.why], [false, 'tillOpen']);
  t.equal(await putBack(sale), 'tillOpen');
  t.equal(Number((await row(sale)).rate), 55000, 'nothing is written');
  // By what is stored of the return, not by what it is loaded with.
  await change(wrong, { rate: 100000 });
  t.equal((await listed(sale)).canPutBack, true, 'with none left it can');
});

test('cleanup', async () => {
  await c.cleanup();
});
