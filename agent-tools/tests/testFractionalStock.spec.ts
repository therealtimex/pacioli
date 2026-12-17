/**
 * Issue 187: stock held in fractions can all go out. Receipts of 3.8,
 * 1.8 and 4.3 add up to 9.899999999999999 in floating point, so taking 9.9
 * was drafted, approved, and then refused at posting as 1.8e-15 short.
 * Short by 0.000001, the smallest quantity one can enter, is still refused.
 * Synthetic US company.
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { stockLinksOf } from '../stockLinkView';

const APPROVER_TOKEN = 'test-approver-token-fractional-stock-01';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PARTS = [3.8, 1.8, 4.3];
const ALL = 9.9;

/** 9.9 − 1.4 − 4.9 is 3.5999999999999996: the last return looked short. */
const RETURNED = [1.4, 4.9, 3.6];

const outcome = (doing: Promise<unknown>) =>
  doing.then(
    () => 'posted',
    (err) => ((err as Error).name === 'ValidationError' ? 'refused' : err)
  );

async function books(valuationMethod: string, gated = true) {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo(gated ? { postingGate: approvalsPostingGate } : {});
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Fraction Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  let seq = 0;
  const call = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    call(tool, {
      idempotencyKey: `fraction-${tool}-${++seq}`,
      agentId: 'fraction-agent',
      reason: 'fraction test',
      ...input,
    });
  /** 'posted', or the step that refused it and why. */
  const post = async (tool: string, input: Record<string, unknown>) => {
    let step = 'draft';
    try {
      const draft = await write(tool, input);
      const { schemaName, name } = draft.document ?? draft;
      step = 'approval';
      const req = await write('request_approval', { schemaName, name });
      await decideApproval(
        fyo,
        req.approval.id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        APPROVER_TOKEN
      );
      step = 'posting';
      await write('submit_document', { schemaName, name });
      return 'posted';
    } catch (err) {
      return `${step}: ${String((err as Error).message)}`;
    }
  };
  await write('update_inventory_settings', { valuationMethod });
  for (const name of ['Dock', 'Shop']) await write('create_location', { name });
  await write('create_party', { name: 'Maker', role: 'Supplier' });
  await write('create_party', { name: 'Buyer', role: 'Customer' });
  return {
    fyo,
    call,
    write,
    post,
    item: (name: string) =>
      write('create_item', {
        name,
        for: 'Both',
        itemType: 'Product',
        incomeAccount: 'Sales',
        tax: null,
        trackItem: true,
        unit: 'Kg',
      }),
    receive: (item: string, quantity: number, date: string, rate: string) =>
      post('create_draft_purchase_receipt', {
        party: 'Maker',
        date,
        items: [{ item, quantity, location: 'Dock', rate }],
      }),
    ship: (item: string, quantity: number, date: string) =>
      post('create_draft_shipment', {
        party: 'Buyer',
        date,
        items: [{ item, quantity, location: 'Dock' }],
      }),
    move: (
      movementType: string,
      item: string,
      quantity: number,
      date: string,
      toLocation?: string
    ) =>
      post('create_draft_stock_movement', {
        movementType,
        date,
        items: [
          {
            item,
            quantity,
            fromLocation: 'Dock',
            ...(toLocation ? { toLocation } : {}),
          },
        ],
      }),
  };
}

/** The item's value at a location, and each entry's, as stored. */
async function values(fyo: Fyo, item: string, location: string) {
  const rows = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['value'],
    filters: { item, location },
    orderBy: ['date', 'created', 'name'],
    order: 'asc',
  })) as { value: string }[];
  return {
    each: rows.map((r) => Number(r.value).toFixed(2)),
    left: (
      rows.reduce((sum, r) => sum + Math.round(Number(r.value) * 100), 0) / 100
    ).toFixed(2),
  };
}

for (const method of ['FIFO', 'MovingAverage'])
  test(`${method}: all of it can be shipped, moved or issued, at its whole cost`, async (t) => {
    const b = await books(method);
    const rates = ['4.00', '5.00', '6.00'];
    for (const item of ['Rice', 'Oats', 'Corn']) {
      await b.item(item);
      for (const [i, quantity] of PARTS.entries())
        t.equal(
          await b.receive(item, quantity, '2026-03-02', rates[i]),
          'posted',
          `${item}: ${quantity} received`
        );
    }
    t.equal(await b.ship('Rice', ALL, '2026-03-04'), 'posted', 'shipped');
    t.equal(
      await b.move('MaterialTransfer', 'Oats', ALL, '2026-03-04', 'Shop'),
      'posted',
      'moved'
    );
    t.equal(
      await b.move('MaterialIssue', 'Corn', ALL, '2026-03-04'),
      'posted',
      'issued'
    );
    for (const item of ['Rice', 'Oats', 'Corn'])
      t.deepEqual(
        await values(b.fyo, item, 'Dock'),
        { each: ['15.20', '9.00', '25.80', '-50.00'], left: '0.00' },
        `${item}: the 50.00 it cost goes out, none is left`
      );
    t.notEqual(
      await b.ship('Rice', 0.000001, '2026-03-05'),
      'posted',
      'and not a millionth more'
    );

    // The next lot starts clean, at its own cost.
    await b.receive('Rice', 2.5, '2026-03-06', '7.00');
    t.equal(await b.ship('Rice', 2.5, '2026-03-07'), 'posted');
    t.deepEqual((await values(b.fyo, 'Rice', 'Dock')).each.slice(-2), [
      '17.50',
      '-17.50',
    ]);
    const tie = await b.call('get_stock_value_tie', { asOf: '2026-03-31' });
    t.equal(Number(tie.difference ?? 0), 0, 'stock and the ledger agree');
    await b.fyo.close();
    t.end();
  });

test('FIFO and average: all of a receipt can go back to the supplier in parts', async (t) => {
  for (const method of ['FIFO', 'MovingAverage']) {
    const b = await books(method, false);
    await b.item('Rice');
    const bought = b.fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'Maker',
      date: new Date(2026, 2, 2),
    }) as Any;
    await bought.append('items', {
      item: 'Rice',
      location: 'Dock',
      unit: 'Kg',
      transferUnit: 'Kg',
      quantity: ALL,
      rate: b.fyo.pesa(4),
    });
    await bought.sync();
    await bought.submit();
    const [receipt] = (await b.fyo.db.getAllRaw('PurchaseReceipt', {
      fields: ['name'],
    })) as { name: string }[];
    const giveBack = async (quantity: number) => {
      const source = (await b.fyo.doc.getDoc(
        'PurchaseReceipt',
        receipt.name
      )) as Any;
      const back = await source.getReturnDoc();
      await back.items[0].set('quantity', -quantity);
      await back.sync();
      return back.submit();
    };
    for (const quantity of RETURNED.slice(0, -1)) await giveBack(quantity);
    const rest = RETURNED.at(-1) as number;
    t.equal(
      await outcome(giveBack(rest + 0.000001)),
      'refused',
      `${method}: a millionth more than is left`
    );
    t.equal(await outcome(giveBack(rest)), 'posted', `${method}: the rest`);
    t.equal((await values(b.fyo, 'Rice', 'Dock')).left, '0.00');
    await b.fyo.close();
  }
  t.end();
});

test('a company file that is already stuck posts again, and nothing stored changes', async (t) => {
  for (const method of ['FIFO', 'MovingAverage']) {
    const b = await books(method);
    for (const item of ['Rice', 'Oats']) await b.item(item);
    for (const quantity of [0.3, 1.1])
      await b.receive('Rice', quantity, '2026-03-02', '4.00');
    await b.receive('Oats', 5, '2026-03-02', '3.00');
    // 1.1 − 0.7 − 0.4 leaves 1.1e-16 in its lot, which pesa refuses, as
    // v0.4.26 left it.
    for (const quantity of [0.1, 0.2, 0.7, 0.4])
      t.equal(await b.ship('Rice', quantity, '2026-03-04'), 'posted');
    const stored = async () =>
      JSON.stringify(
        await b.fyo.db.getAllRaw('StockLedgerEntry', {
          fields: ['name', 'quantity', 'value', 'rate', 'lots'],
          filters: { date: ['<', '2026-03-05'] },
          orderBy: 'name',
          order: 'asc',
        })
      );
    const before = await stored();
    for (const item of ['Rice', 'Oats']) {
      t.equal(await b.receive(item, 2.5, '2026-03-06', '7.00'), 'posted');
      t.equal(await b.ship(item, 2.5, '2026-03-07'), 'posted');
      t.equal(
        await b.move('MaterialTransfer', 'Oats', 0.3, '2026-03-07', 'Shop'),
        'posted',
        `${method}: after ${item} too`
      );
    }
    t.equal(await stored(), before, 'nothing stored before changed');
    await b.fyo.close();
  }
  t.end();
});

test('issue 194: a document is drafted by what its lines take and bring, in order', async (t) => {
  const b = await books('FIFO');
  await b.item('Rice');
  await b.receive('Rice', 5, '2026-03-02', '4.00');
  const out = { item: 'Rice', fromLocation: 'Dock', toLocation: 'Shop' };
  const back = { item: 'Rice', fromLocation: 'Shop', toLocation: 'Dock' };
  const move = (...lines: [Record<string, string>, number][]) =>
    b.post('create_draft_stock_movement', {
      movementType: 'MaterialTransfer',
      date: '2026-03-04',
      items: lines.map(([line, quantity]) => ({ ...line, quantity })),
    });
  t.match(await move([out, 3], [out, 3]), /^draft: .*takes 6/, '3 and 3 of 5');
  t.match(await move([back, 1], [out, 5]), /^draft: /, 'back before it left');
  t.equal(
    await move([out, 5], [back, 5], [out, 5]),
    'posted',
    'out, back and out again'
  );
  await b.fyo.close();
  t.end();
});

test('issue 193: an invoice shipped in parts has nothing left to ship', async (t) => {
  const b = await books('FIFO', false);
  await b.item('Rice');
  await b.receive('Rice', 20, '2026-03-02', '4.00');
  const draft = await b.write('create_draft_sales_invoice', {
    party: 'Buyer',
    date: '2026-03-03',
    items: [{ item: 'Rice', quantity: ALL, rate: '9.00', tax: null }],
  });
  const invoice = (await b.fyo.doc.getDoc('SalesInvoice', draft.name)) as Any;
  await invoice.submit();
  const next = () =>
    b
      .write('draft_shipment_from_invoice', {
        invoice: draft.name,
        date: '2026-03-04',
        location: 'Dock',
      })
      .catch((err) => (err as Any).details?.linkCode ?? (err as Any).code);
  const left = async () =>
    (
      await stockLinksOf(
        b.fyo,
        await b.fyo.doc.getDoc('SalesInvoice', draft.name)
      )
    ).notTransferred;

  for (const quantity of [4.3, 5.6]) {
    const shipment = (await b.fyo.doc.getDoc(
      'Shipment',
      (
        await next()
      ).name
    )) as Any;
    await shipment.items[0].set('quantity', quantity);
    await shipment.sync();
    await shipment.submit();
  }
  t.deepEqual(await left(), [], 'nothing left is shown');
  t.equal(await next(), 'NOTHING_TO_TRANSFER', 'nor drafted');

  // As v0.4.25 stored it, with a draft made then still open.
  const rest = ALL - 4.3 - 5.6;
  for (const [schemaName, name] of [
    ['SalesInvoiceItem', invoice.items[0].name],
    ['SalesInvoice', draft.name],
  ])
    await b.fyo.db.update(schemaName, { name, stockNotTransferred: rest });
  b.fyo.doc.removeFromCache('SalesInvoice', draft.name);
  const open = b.fyo.doc.getNewDoc('Shipment', {
    party: 'Buyer',
    date: new Date(2026, 2, 4),
  }) as Any;
  await open.append('items', {
    item: 'Rice',
    location: 'Dock',
    quantity: 1,
    rate: b.fyo.pesa(9),
  });
  open.backReference = draft.name;
  await open.sync();
  t.deepEqual(await left(), [], 'a rest stored before: nothing left is shown');
  t.equal(await next(), 'NOTHING_TO_TRANSFER', 'nor drafted, nor a conflict');
  await b.fyo.close();
  t.end();
});

test('a real shortage is refused, at the draft and at posting', async (t) => {
  const b = await books('FIFO');
  await b.item('Rice');
  for (const quantity of PARTS)
    await b.receive('Rice', quantity, '2026-03-02', '4.00');
  for (const quantity of [9.900001, 9.91, 10, 20])
    t.match(
      await b.ship('Rice', quantity, '2026-03-04'),
      /^draft: /,
      `${quantity} of 9.9: refused at the draft`
    );

  // Drafted while there was enough, then short when it posts.
  const take = async (quantity: number) => {
    const doc = b.fyo.doc.getNewDoc('Shipment', {
      party: 'Buyer',
      date: new Date(2026, 2, 4),
    }) as Any;
    await doc.append('items', {
      item: 'Rice',
      location: 'Dock',
      quantity,
      rate: b.fyo.pesa(9),
    });
    try {
      await doc._getStockManager().validateTransfers(doc._getTransferDetails());
      return 'enough';
    } catch (err) {
      return String((err as Error).message).split('\n')[1];
    }
  };
  t.equal(await take(9.9), 'enough');
  t.match(
    await take(9.900001),
    /^Additional quantity \(0\.000001\) required/,
    'short by a millionth at posting: refused, with the true shortage'
  );
  t.match(await take(12.4), /^Additional quantity \(2\.5\) required/);
  await b.fyo.close();
  t.end();
});

test('back-dated: the later shipments keep what they took, to the last of it', async (t) => {
  const b = await books('FIFO');
  await b.item('Rice');
  for (const quantity of PARTS)
    await b.receive('Rice', quantity, '2026-03-02', '4.00');
  t.equal(await b.ship('Rice', 8.1, '2026-03-06'), 'posted');
  t.match(
    await b.ship('Rice', 1.800001, '2026-03-04'),
    /short by 0\.000001: a later-dated entry/,
    'a millionth too much: refused'
  );
  t.equal(
    await b.ship('Rice', 1.8, '2026-03-04'),
    'posted',
    'exactly the rest: posted'
  );
  await b.fyo.close();
  t.end();
});
