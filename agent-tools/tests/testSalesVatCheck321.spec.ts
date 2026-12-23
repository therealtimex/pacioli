/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 321 (task dm1): the posted sales with VAT of a company that pays it
 * as a percentage of revenue. The list names them, a till session as one
 * row, and becomes empty by each way out: cancelled and made again, a credit
 * note, the accountant's linked entry. It changes nothing by itself.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { setPeriodLock } from 'models/closing/periodLock';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { closeSession, recordSale } from '../till/tillWrites';
import { handleViewRequest } from '../viewHttp';
import {
  Any,
  closeAll,
  Company,
  group,
  JE,
  make,
  TOKEN,
} from './vatCompany287';

// "This year" and "an earlier year" go by today; the sales here are of 2026.
const IN_2026 = '2026-12-14T10:00:00+07:00';
const IN_2027 = '2027-01-02T10:00:00+07:00';
pinClock(IN_2026);

const SI = 'SalesInvoice';
const S = { item: 'Dịch vụ', quantity: 1, rate: '1000000', tax: 'VAT-10-OUT' };
const direct = (effectiveFrom = '2026-01-01') => ({
  vatMethod: { method: 'direct', effectiveFrom },
});
const sold = async (c: Company, more: Any = {}) => {
  const d = await c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2026-08-05',
    items: [S],
    ...more,
  });
  await c.post(SI, d.name);
  return String(d.name);
};
const entry = async (
  c: Company,
  debit: string,
  credit: string,
  amount: string,
  links: Any[] = [],
  date = '2026-09-05'
) => {
  const d = await c.write('create_draft_journal_entry', {
    date,
    lines: [
      { account: c.acc(debit), debit: amount },
      { account: c.acc(credit), credit: amount },
    ],
    ...(links.length ? { links } : {}),
  });
  await c.post(JE, d.name);
  return String(d.name);
};
const check = (c: Company) => c.read('get_sales_vat_check');
const short = (r: Any) => r.rows.map((x: Any) => [x.name, Number(x.amount)]);

test('#321 list: what is posted, once the owner says how VAT is paid', async (t) => {
  const c = await make('tt133');
  const july = await sold(c, { date: '2026-07-31' });
  const aug = await sold(c, { date: '2026-08-01' });
  await sold(c, { items: [{ ...S, tax: 'VAT-0-OUT' }] });
  await sold(c, { items: [{ ...S, tax: null }] });
  t.deepEqual(short(await check(c)), [], 'no method saved');
  await c.set(direct('2026-08-01'));
  const r = await check(c);
  t.deepEqual(short(r), [[aug, 100000]], `not ${july}`);
  t.equal(r.total, '100000.00');
  t.ok(r.steps.first.startsWith('Ask the owner first'));
  t.ok(r.steps.again && r.steps.entry && r.steps.ownVat);
  t.notOk(r.steps.issued || r.steps.earlierYear || r.steps.items);

  const g = await make('micro', group(2));
  const s = await sold(g);
  t.deepEqual(short(await check(g)), [[s, 100000]], 'tax group 2');
  t.end();
});

test('#321 list: cancelled and recorded again, it is off the list', async (t) => {
  const c = await make('tt133', direct());
  const name = await sold(c);
  await c.post(SI, name, 'cancel');
  await sold(c, { items: [{ ...S, rate: '1100000', tax: null }] });
  t.deepEqual(short(await check(c)), []);
  t.deepEqual(await c.balances('3331', '131', '511'), {
    '3331': 0,
    '131': 1100000,
    '511': -1100000,
  });
  t.end();
});

test('#321 list: a credit note and a linked entry take it off, each other entry doesn’t', async (t) => {
  const c = await make('tt133', direct());
  const back = await sold(c);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: back,
    date: '2026-08-20',
    returnReason: 'Trả lại',
  });
  await c.post(SI, note.name);
  const one = await sold(c, { date: '2026-08-06' });
  const two = await sold(c, { date: '2026-08-07' });
  t.deepEqual(short(await check(c)), [
    [one, 100000],
    [two, 100000],
  ]);

  await entry(c, '33311', '5113', '100000');
  t.equal((await check(c)).rows.length, 2, 'not linked: it stays');
  await entry(c, '5113', '33311', '11000', [{ schemaName: SI, name: one }]);
  t.equal((await check(c)).total, '200000.00', 'the company’s own VAT');
  const part = await entry(c, '33311', '5113', '40000', [
    { schemaName: SI, name: one },
  ]);
  t.deepEqual(short(await check(c)), [
    [one, 60000],
    [two, 100000],
  ]);
  await entry(c, '5113', '33311', '40000', [{ schemaName: JE, name: part }]);
  t.equal((await check(c)).total, '200000.00', 'an entry undone by another');
  await entry(c, '33311', '5113', '200000', [
    { schemaName: SI, name: one },
    { schemaName: SI, name: two },
  ]);
  const none = await check(c);
  t.deepEqual([none.rows, none.steps], [[], undefined], 'empty at last');
  t.end();
});

test('#321 list: a closed month, a year ended, a VAT invoice already given', async (t) => {
  const c = await make('tt133', {
    vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' },
  });
  const a = await sold(c);
  const given = await sold(c, { date: '2026-09-02' });
  await c.fyo.db.update(SI, { name: given, invoiceNumber: '00000123' } as Any);
  await setPeriodLock(c.fyo, {
    lockDate: '2026-08-31',
    approverId: 'Chủ',
    approverKind: 'human',
    reason: 'test',
  } as Any);
  const r = await check(c);
  t.deepEqual(
    r.rows.map((x: Any) => [x.name, x.closed, x.issued, x.earlierYear]),
    [
      [a, true, null, false],
      [given, false, '00000123', false],
    ]
  );
  t.notOk(r.steps.again, 'one is closed, the other has an invoice');
  t.ok(r.steps.issued.includes('Draft no entry'));

  pinClock(IN_2027);
  const later = await check(c);
  pinClock(IN_2026);
  t.deepEqual(
    later.rows.map((x: Any) => x.earlierYear),
    [true, true],
    'from 1 January'
  );
  t.ok(later.steps.earlierYear.includes('Draft no entry'));
  t.notOk(later.steps.entry || later.steps.again || later.steps.ownVat);
  t.end();
});

test('#321 list: a till session is one row, and one entry takes it off', async (t) => {
  const c = await make('tt133', direct('2026-08-01'));
  await c.write('create_item', {
    name: 'Cốc',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: 'VAT-10-OUT',
    rate: '1000000',
  });
  const { session } = await openTillSession(c.fyo, {
    cashier: 'Dee',
    openingCount: [{ denomination: 1000, count: 0 }],
  } as Any);
  const names: string[] = [];
  for (let i = 0; i < 3; i++)
    names.push(
      (
        (await recordSale(c.fyo, session, {
          idempotencyKey: `dm1-sale-${i}-abcdefgh`,
          draftedBy: 'Dee',
          customer: 'KH',
          lines: [{ item: 'Cốc', quantity: 1 }],
          payments: [{ method: 'Cash', amount: '1100000' }],
        } as Any)) as Any
      ).sale.invoice
    );
  const closed = (await closeSession(c.fyo, session, {
    idempotencyKey: 'dm1-close-abcdefgh',
    closingCount: [{ denomination: '1000', count: 3300 }],
    cashOut: null,
    closedBy: 'Dee',
    expectedDifference: '0',
  } as Any)) as Any;
  const batch = await c.read('get_batch_approval', { id: closed.batch.id });
  const sales = batch.vatsOnDirectSales ?? batch.batch?.vatsOnDirectSales;
  t.equal(sales?.length, 3, 'on the session’s batch');
  t.equal(sales?.[0].till, session);
  t.equal(sales?.[0].since, null, 'handed over as it is sold');
  t.ok(sales?.[0].steps[0].includes('approves it as it is'));
  t.ok(sales?.[0].steps.some((x: string) => x.includes('update_item')));
  await decideBatch(
    c.fyo,
    closed.batch.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    } as Any,
    TOKEN
  );
  await postUiBatch(c.fyo, closed.batch.id, 'Chủ');

  const r = await check(c);
  t.deepEqual(
    r.rows.map((x: Any) => [x.schemaName, x.name, x.amount, x.sales.count]),
    [['TillSession', session, '300000.00', 3]]
  );
  t.equal(r.rows[0].since, null, 'nor asked in the list');
  t.notOk(r.steps.again, 'an agent can’t cancel a till sale');
  t.ok(
    r.steps.items.some((x: string) => x.includes('rate: "1100000.00"')),
    'the item puts VAT on the next sale'
  );
  t.ok(names.includes(r.rows[0].sales.link));
  const today = String(r.rows[0].date);
  await entry(
    c,
    '33311',
    '5113',
    '300000',
    [{ schemaName: SI, name: r.rows[0].sales.link }],
    today
  );
  t.deepEqual((await check(c)).rows, [], 'one entry for all three');
  t.equal((await c.balances('3331'))['3331'], 0);
  t.end();
});

test('#321 list: the page’s answer and its file; not outside Vietnam', async (t) => {
  const c = await make('tt133', direct());
  const name = await sold(c);
  const get = async (query: Any = {}) => {
    const r = (await handleViewRequest(
      {
        method: 'GET',
        route: 'purchase-vat',
        params: {},
        query,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any;
    return r.payload;
  };
  const page = await get();
  t.deepEqual(short(page.salesVat ?? { rows: [] }), [[name, 100000]]);
  t.deepEqual(page.purchaseVat?.toCost.rows, []);
  const file = (await get({ format: 'csv' })).purchaseVat;
  t.equal(file?.rowCount, 1);
  t.ok(file?.csv.includes(name) && file?.csv.includes('100000.00'));
  t.end();
});

test('#321 list: each line by its own day, as the draft’s note', async (t) => {
  const c = await make('tt133', direct('2026-08-01'));
  const two = [S, { ...S, item: 'Hàng', rate: '2000000', tax: 'VAT-5-OUT' }];
  const right = await sold(c, { items: two, deliveredOn: '2026-07-30' });
  const asked = await sold(c, { items: two });
  // One line's day is known, the other's isn't.
  const d = await c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2026-08-05',
    items: two,
    deliveredOn: '2026-07-30',
  });
  const doc = (await c.doc(SI, d.name)) as Any;
  await doc.items[1].set('description', 'Hàng');
  await doc.sync();
  await c.post(SI, d.name);
  const r = await check(c);
  t.deepEqual(
    short(r),
    [
      [asked, 200000],
      [d.name, 100000],
    ],
    `only that line’s VAT, and not ${right}`
  );
  t.deepEqual(
    r.rows.map((x: Any) => x.since?.day),
    ['2026-08-01', '2026-08-01']
  );
  t.equal(r.steps.deliveredBefore?.length, 1, 'said once');
  t.ok(r.steps.deliveredBefore[0].includes('leave the sale as it is'));
  t.ok(
    Object.keys(r.steps).indexOf('deliveredBefore') <
      Object.keys(r.steps).indexOf('first'),
    'asked before anything is cancelled'
  );
  t.end();
});

test('#321 list: only the accountant can say: no entry, nothing cancelled', async (t) => {
  const c = await make('tt133', direct());
  await c.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-08-01' },
  });
  const name = await sold(c, { deliveredOn: '2026-07-30' });
  await sold(c);
  const r = await check(c);
  t.deepEqual(
    r.rows.map((x: Any) => [x.name, x.date, x.ask]),
    [[name, '2026-07-30', 'askMethod']]
  );
  t.deepEqual(Object.keys(r.steps), ['ask']);
  t.ok(r.steps.ask[0].includes('draft no entry'));

  const h = await make('tt133', {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  await h.set({ organizationType: 'household' });
  const day = { date: '2026-12-16', deliveredOn: '2026-12-10' };
  const d = await h.write('create_draft_sales_invoice', {
    party: 'KH',
    items: [S],
    ...day,
  });
  t.equal(d.vatOnDirectSale?.ask, 'askTaxpayer', 'now a household business');
  t.equal(d.vatOnDirectSale.who, 'household');
  t.ok(d.vatOnDirectSale.message.includes('who gives the invoice'));
  t.notOk(d.deliveredOnReturn, 'never that its VAT is right');
  const open = await h.write('create_draft_sales_invoice', {
    party: 'KH',
    items: [S],
    date: '2026-12-16',
  });
  t.deepEqual(open.vatOnDirectSale.since, {
    day: '2026-12-14',
    taxpayer: true,
  });
  t.ok(open.vatOnDirectSale.steps[0].includes('who gives the invoice'));
  t.notOk(/VAT is right/.test(JSON.stringify(open.vatOnDirectSale)));
  await h.post(SI, d.name);
  t.equal((await check(h)).rows[0].ask, 'askTaxpayer');
  t.end();
});

test('#321 list: a cancelled entry counts no more; no item once it deducts again', async (t) => {
  const c = await make('tt133', direct());
  await c.write('create_item', {
    name: 'Cốc',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: 'VAT-10-OUT',
    rate: '1000000',
  });
  const name = await sold(c, { items: [{ ...S, item: 'Cốc' }] });
  const undone = await entry(c, '33311', '5113', '100000', [
    { schemaName: SI, name },
  ]);
  t.deepEqual((await check(c)).rows, []);
  await c.post(JE, undone, 'cancel');
  const r = await check(c);
  t.deepEqual(short(r), [[name, 100000]], 'back on the list');
  t.deepEqual(
    r.items.map((i: Any) => i.item),
    ['Cốc']
  );
  await c.set({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-12-01' },
  });
  const now = await check(c);
  t.deepEqual(short(now), [[name, 100000]], 'the sale stays');
  t.deepEqual(
    [now.items, now.steps.items],
    [[], undefined],
    'its item is right'
  );
  t.end();
});

test('close', closeAll);
