/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 422: free goods that the bill leaves out, on the pages where a person
 * approves; what Pacioli drafts from the two goods receipts after the way on;
 * two bills for one receipt; and a company outside Vietnam. Synthetic (shared
 * rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { serializeInvoice } from '../helpers';
import { invokeAgentTool } from '../invoke';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

type Any = any;
type Line = [quantity: number, price: number];
const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';
const K = 1000;
const MONTH = { fromDate: '2026-11-01', toDate: '2026-11-30' };
const NAMED = [
  'freeGoods',
  'wrongAmounts',
  'waitingNotes',
  'openAfterReturns',
  'openAfterBills',
];

const receive = (g: Any, item: string, lines: Line[], date = '2026-11-02') =>
  g.receive(
    lines.map(([quantity, price]) => ({
      item,
      quantity,
      rate: price * K,
      location: g.location,
    })),
    date
  );
const draft = async (g: Any, item: string, receipt: string, lines: Line[]) => {
  const d = g.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    account: g.acc('331'),
    date: day('2026-11-10'),
    backReference: receipt,
  });
  for (const [quantity, price] of lines)
    await d.append('items', {
      item,
      account: g.acc('3389'),
      tax: VAT,
      quantity,
      rate: g.fyo.pesa(price * K),
    });
  await d.sync();
  return g.fyo.doc.getDoc(PI, d.name);
};
const ask = async (g: Any, schemaName: string, name: string) => {
  const asked = await g.write('request_approval', { schemaName, name });
  const page = await g.read('get_approval', { id: asked.approval.id });
  return { asked: asked.approval, page: page.approval ?? page };
};

test('issue 422: on the approval pages', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const item = await g.item();
  const came = await receive(g, item, [
    [5, 80],
    [2, 0],
  ]);
  const bill = await draft(g, item, came.name, [
    [5, 80],
    [9, 100],
  ]);
  const first = await ask(g, PI, bill.name);
  t.equal(first.page.freeGoods?.goods[0].units, 2, 'the bill’s page asks');
  t.equal(first.page.status, 'pending', 'and nothing is refused');
  await bill.submit();

  const made = await g.write('draft_receipt_from_invoice', {
    invoice: bill.name,
    date: '2026-11-12',
    location: g.location,
  });
  const rest = await ask(g, PR, made.name);
  t.ok(
    rest.page.freeGoods?.words.en.includes('2 units fewer'),
    'the page of the receipt for the rest says what it lacks'
  );
  await closeAll();
  t.end();
});

for (const method of METHODS)
  test(`issue 422: after the way on, ${method}`, async (t) => {
    const g: Any = await goods(method, 'tt133');
    const item = await g.item();
    const receipt = await receive(g, item, [
      [5, 80],
      [2, 0],
    ]);
    const bill = await draft(g, item, receipt.name, [
      [5, 80],
      [9, 100],
    ]);
    await bill.submit();
    const made = await g.write('draft_receipt_from_invoice', {
      invoice: bill.name,
      date: '2026-11-12',
      location: g.location,
    });
    await (await g.fyo.doc.getDoc(PR, made.name)).submit();
    const own = await receive(g, item, [[2, 100]], '2026-11-13');

    const check = await g.read('get_period_close_check', MONTH);
    t.deepEqual(
      NAMED.filter((k) => check[k]),
      [],
      'Month end names nothing'
    );
    const again = await invokeAgentTool(g.fyo, 'draft_invoice_from_receipt', {
      idempotencyKey: `free-goods-${method}`,
      agentId: 'agent',
      reason: 'test',
      receipt: receipt.name,
      date: '2026-11-20',
    }).then(
      (r: Any) =>
        ((r.result.items ?? []) as Any[]).map((x) => [
          x.quantity,
          Number(x.rate),
        ]),
      (e: Error) => e.message
    );
    t.ok(
      String(again).includes('invoiced already'),
      'no second bill can be made from the first receipt'
    );
    const more = await invokeAgentTool(g.fyo, 'draft_invoice_from_receipt', {
      idempotencyKey: `own-receipt-${method}`,
      agentId: 'agent',
      reason: 'test',
      receipt: own.name,
      date: '2026-11-20',
    }).then(
      (r: Any) =>
        ((r.result.items ?? []) as Any[]).map((x) => [
          x.quantity,
          Number(x.rate),
        ]),
      (e: Error) => e.message
    );
    t.deepEqual(
      more,
      [[2, 100000]],
      'a bill can be drafted from the extra one, so the words warn of it'
    );
    await closeAll();
    t.end();
  });

test('issue 422: two bills for one receipt', async (t) => {
  const g: Any = await goods('FIFO', 'tt133');
  const { freeGoodsNote } = await import('../freeGoodsNote');
  const item = await g.item();
  const receipt = await receive(g, item, [
    [5, 80],
    [2, 0],
  ]);
  const first = await draft(g, item, receipt.name, [[3, 80]]);
  t.equal(await freeGoodsNote(first), null, 'the first has only what came');
  await first.submit();
  const second = await draft(g, item, receipt.name, [
    [2, 80],
    [9, 100],
  ]);
  const note = await freeGoodsNote(second);
  t.equal(note?.goods[0].units, 2, 'the one with goods to come is asked about');
  t.equal(Number(note?.goods[0].amount), 200000, 'at their price');
  await closeAll();
  t.end();
});

test('issue 422: outside Vietnam', async (t) => {
  const fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Sample Goods',
      bankName: 'Sample Bank',
      currency: 'USD',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    fyo
  );
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync('enableInventory', true);
  const read = async (tool: string, input: Any) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  let n = 0;
  const write = (tool: string, input: Any) =>
    read(tool, {
      idempotencyKey: `outside-vietnam-${++n}`,
      agentId: 'agent',
      reason: 'test',
      ...input,
    });
  const account = String(
    fyo.singles.InventorySettings?.stockReceivedButNotBilled
  );
  const location = String(fyo.singles.InventorySettings?.defaultLocation);
  await write('create_party', { name: 'Sample Supplier', role: 'Supplier' });
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Tea box',
      rate: 100,
      for: 'Both',
      trackItem: true,
    })
    .sync();
  const receipt = async (lines: Line[], date: string) => {
    const d: Any = fyo.doc.getNewDoc(PR, {
      party: 'Sample Supplier',
      date: day(date),
    });
    for (const [quantity, rate] of lines)
      await d.append('items', {
        item: 'Tea box',
        quantity,
        rate: fyo.pesa(rate),
        location,
      });
    await d.sync();
    await d.submit();
    return d;
  };
  const first = await receipt(
    [
      [5, 80],
      [2, 0],
    ],
    '2026-11-02'
  );
  const bill: Any = fyo.doc.getNewDoc(PI, {
    party: 'Sample Supplier',
    date: day('2026-11-10'),
    backReference: first.name,
  });
  for (const [quantity, rate] of [
    [5, 80],
    [9, 100],
  ])
    await bill.append('items', {
      item: 'Tea box',
      account,
      quantity,
      rate: fyo.pesa(rate),
    });
  await bill.sync();
  const note = ((await serializeInvoice(fyo, bill)) as Any).freeGoods;
  t.equal(note?.goods[0].units, 2, 'the bill is asked about here too');
  t.ok(note?.words.en.includes(account), 'with this company’s account');
  t.notOk(note?.words.en.includes('3389'), 'and not Vietnam’s');
  await bill.submit();
  const made = await write('draft_receipt_from_invoice', {
    invoice: bill.name,
    date: '2026-11-12',
    location,
  });
  await (await fyo.doc.getDoc(PR, made.name)).submit();
  const left = async () =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit'],
        filters: { account },
      })) as Any[]
    ).reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
  t.equal(await left(), 200, 'so much stays on the account');
  const check = await read('get_period_close_check', MONTH);
  t.equal(check.freeGoods?.bills[0].units, 2, 'Month end names it');
  await receipt([[2, 100]], '2026-11-13');
  t.equal(await left(), 0, 'and with their own goods receipt nothing is left');
  const after = await read('get_period_close_check', MONTH);
  t.deepEqual(
    NAMED.filter((k) => after[k]),
    [],
    'Month end is quiet'
  );
  await fyo.close();
  t.end();
});
