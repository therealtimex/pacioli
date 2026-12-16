/**
 * Issue 190: a line that names no unit is in its item's own stock unit.
 *
 * The line schemas' default was "Unit". An item kept in Kg has no conversion
 * for that, so a shipment or receipt made from an invoice was refused, and an
 * order was saved with a quantity of 0 and a total of 0.00.
 *
 * Pinned for every unit a new company has, named on the line and not: both
 * ways from an invoice; orders by the tools, as the app's page makes them and
 * from a quote, with what they total and what confirming them then needs; an
 * item that does convert from "Unit"; a line whose item is changed; and
 * orders saved before, which are refused at save and at confirm, never
 * rewritten, and can still be cancelled or closed.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import type { Fyo } from 'fyo';
import { Order } from 'models/baseModels/Order/Order';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const TOKEN = 'test-approver-token-stock-units-01';
const UNITS = ['Kg', 'Gram', 'Meter', 'Hour', 'Day', 'Unit'];

async function company() {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Grain Units Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  let n = 0;
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `stock-units-${++n}`,
        agentId: 'stock-units-agent',
        reason: 'stock units test',
        ...input,
      })
    ).result as Any;
  const order = async (name: string) =>
    (await invokeAgentTool(fyo, 'get_order', { order: name })).result as Any;
  const approve = async (schemaName: string, name: string, action?: string) => {
    const r = await write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      r.approval.id,
      {
        decision: 'approve',
        approverId: 'owner',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
  };
  const post = async (schemaName: string, name: string) => {
    await approve(schemaName, name);
    await write('submit_document', { schemaName, name });
  };
  const item = (name: string, unit: string) =>
    write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
      unit,
      rate: '10.00',
    });
  await write('create_location', { name: 'Dock' });
  await write('create_party', { name: 'Maker', role: 'Supplier' });
  await write('create_party', { name: 'Buyer', role: 'Customer' });
  return { fyo, write, order, approve, post, item };
}
type Co = Awaited<ReturnType<typeof company>>;

const said = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
};
const storedLines = async (fyo: Fyo, schemaName: string, parent: string) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['quantity', 'unit', 'transferUnit', 'unitConversionFactor'],
      filters: { parent },
    })) as Any[]
  ).map((r) => [
    Number(r.quantity),
    r.unit,
    r.transferUnit,
    Number(r.unitConversionFactor),
  ]);
/** The line as it was entered, which the approval page shows. */
const enteredAs = async (fyo: Fyo, schemaName: string, parent: string) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'quantity',
        'unit',
        'transferQuantity',
        'transferUnit',
        'unitConversionFactor',
      ],
      filters: { parent },
    })) as Any[]
  ).map((r) => [
    Number(r.quantity),
    r.unit,
    Number(r.transferQuantity),
    r.transferUnit,
    Number(r.unitConversionFactor),
  ]);
const line = (item: string, extra: Any = {}) => ({
  item,
  quantity: 20,
  rate: '10.00',
  tax: null,
  ...extra,
});
const limit = (fyo: Fyo) =>
  fyo.singles.AccountingSettings!.setAndSync(
    'purchaseOrderApprovalAbove',
    fyo.pesa(100)
  );

test('from an invoice: a shipment and a receipt in every stock unit', async (t) => {
  const c = await company();
  try {
    for (const unit of UNITS) {
      const name = `Good ${unit}`;
      await c.item(name, unit);
      for (const [side, party, invoice, tool, made] of [
        [
          'purchase',
          'Maker',
          'PurchaseInvoice',
          'draft_receipt_from_invoice',
          'PurchaseReceipt',
        ],
        [
          'sales',
          'Buyer',
          'SalesInvoice',
          'draft_shipment_from_invoice',
          'Shipment',
        ],
      ]) {
        const inv = await c.write(`create_draft_${side}_invoice`, {
          party,
          date: '2026-03-02',
          items: [line(name)],
        });
        await c.post(invoice, inv.name);
        const doc = await c.write(tool, {
          invoice: inv.name,
          date: '2026-03-03',
          location: 'Dock',
        });
        t.deepEqual(
          await storedLines(c.fyo, `${made}Item`, doc.name),
          [[20, unit, unit, 1]],
          `${made} of 20 ${unit}`
        );
        await c.post(made, doc.name);
        const after = (await c.fyo.db.getAllRaw(invoice, {
          fields: ['stockNotTransferred'],
          filters: { name: inv.name },
        })) as Any[];
        t.equal(
          Number(after[0].stockNotTransferred),
          0,
          `nothing left on the ${side} invoice`
        );
      }
      t.equal(
        await c.fyo.db.getStockQuantity(name, 'Dock'),
        0,
        `20 ${unit} in, 20 out`
      );
      // And the other way: an invoice made from a receipt.
      const direct = await c.write('create_draft_purchase_receipt', {
        party: 'Maker',
        date: '2026-03-04',
        items: [{ item: name, quantity: 20, location: 'Dock', rate: '10.00' }],
      });
      await c.post('PurchaseReceipt', direct.name);
      const bill = await c.write('draft_invoice_from_receipt', {
        receipt: direct.name,
      });
      t.deepEqual(
        await enteredAs(c.fyo, 'PurchaseInvoiceItem', bill.name),
        [[20, unit, 20, unit, 1]],
        `an invoice from a receipt reads 20 ${unit}`
      );
    }
  } finally {
    await c.fyo.close();
  }
});

test('orders in every stock unit: the quantity, the total, and confirming', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    for (const unit of UNITS) {
      const name = `Good ${unit}`;
      await c.item(name, unit);
      for (const named of [false, true]) {
        const how = `20 ${unit} at 10.00${named ? ', unit named' : ''}`;
        const lines = [line(name, named ? { unit } : {})];
        const po = await c.write('create_draft_purchase_order', {
          party: 'Maker',
          date: '2026-03-04',
          items: lines,
        });
        const v = await c.order(po.name);
        t.deepEqual(
          [
            v.order.lines[0].quantity,
            v.order.lines[0].unit,
            v.order.lines[0].inUnit,
            v.order.grandTotal,
          ],
          [20, unit, undefined, '200.00'],
          `purchase order, ${how}: 20, 200.00`
        );
        t.deepEqual(
          [v.order.signOff.required, v.order.signOff.companyTotal],
          [true, '200.00'],
          'it needs an approval above 100.00'
        );
        const e = await said(() =>
          c.write('confirm_order', { order: po.name })
        );
        t.equal(
          e?.code,
          'APPROVAL_REQUIRED',
          'confirming without one is refused'
        );
        t.equal(
          (await c.order(po.name)).order.status,
          'draft',
          'and it stays a draft'
        );
        await c.approve('PurchaseOrder', po.name, 'confirm');
        await c.write('confirm_order', { order: po.name });
        const receipt = await c.write('draft_receipt_from_order', {
          order: po.name,
          date: '2026-03-05',
          location: 'Dock',
        });
        t.deepEqual(
          await storedLines(c.fyo, 'PurchaseReceiptItem', receipt.draft.name),
          [[20, unit, unit, 1]],
          'its receipt is for 20'
        );
        await c.post('PurchaseReceipt', receipt.draft.name);

        const so = await c.write('create_draft_sales_order', {
          party: 'Buyer',
          date: '2026-03-04',
          items: lines,
        });
        await c.write('confirm_order', { order: so.name });
        const open = await c.order(so.name);
        t.deepEqual(
          [
            open.order.lines[0].quantity,
            open.order.grandTotal,
            open.order.progress.state,
          ],
          [20, '200.00', 'open'],
          `sales order, ${how}: 20, 200.00, open`
        );
        const bill = await c.write('draft_invoice_from_order', {
          order: so.name,
          date: '2026-03-05',
        });
        const invoice = (await c.fyo.db.getAllRaw('SalesInvoice', {
          fields: ['grandTotal'],
          filters: { name: bill.draft.name },
        })) as Any[];
        t.equal(
          Number(invoice[0].grandTotal),
          200,
          'its invoice is for 200.00'
        );
        t.deepEqual(
          await enteredAs(c.fyo, 'SalesInvoiceItem', bill.draft.name),
          [[20, unit, 20, unit, 1]],
          `and its line, which the approval shows, reads 20 ${unit}`
        );
        const shipment = await c.write('draft_shipment_from_order', {
          order: so.name,
          date: '2026-03-05',
          location: 'Dock',
        });
        await c.post('Shipment', shipment.draft.name);
        t.equal(
          (await c.order(so.name)).order.progress.lines[0].delivered,
          20,
          'and 20 are delivered'
        );
      }
    }
  } finally {
    await c.fyo.close();
  }
});

test('orders made as the app makes them, from a quote, and by amending', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    for (const unit of UNITS) await c.item(`Good ${unit}`, unit);
    for (const unit of UNITS) {
      const name = `Good ${unit}`;
      for (const schemaName of ['SalesOrder', 'PurchaseOrder']) {
        const doc = c.fyo.doc.getNewDoc(schemaName, {
          party: schemaName === 'SalesOrder' ? 'Buyer' : 'Maker',
          date: new Date('2026-03-04'),
        }) as Any;
        await doc.append('items', {});
        await doc.items[0].set('item', name);
        await doc.items[0].set('transferQuantity', 20);
        await doc.sync();
        const v = await c.order(doc.name);
        t.deepEqual(
          [
            v.order.lines[0].quantity,
            v.order.grandTotal,
            v.order.signOff?.required ?? null,
          ],
          [20, '200.00', schemaName === 'PurchaseOrder' ? true : null],
          `${schemaName} of 20 ${unit}, typed line by line`
        );
        const whole = c.fyo.doc.getNewDoc(schemaName, {
          party: schemaName === 'SalesOrder' ? 'Buyer' : 'Maker',
          date: new Date('2026-03-04'),
          items: [{ item: name, transferQuantity: 20, rate: c.fyo.pesa(10) }],
        }) as Any;
        await whole.sync();
        t.equal(
          (await c.order(whole.name)).order.grandTotal,
          '200.00',
          'and given whole, as an import gives it'
        );
      }
      const quote = c.fyo.doc.getNewDoc('SalesQuote', {
        party: 'Buyer',
        date: new Date('2026-03-04'),
      }) as Any;
      await quote.append('items', {});
      await quote.items[0].set('item', name);
      await quote.items[0].set('quantity', 20);
      await quote.sync();
      const made = await c.write('convert_quote_to_order', {
        quote: quote.name,
        date: '2026-03-04',
      });
      const v = await c.order(made.order.name);
      t.deepEqual(
        [v.order.lines[0].quantity, v.order.grandTotal],
        [20, '200.00'],
        `from a quote: 20 ${unit}`
      );
      await c.write('confirm_order', { order: made.order.name });
      await c.write('amend_order', {
        order: made.order.name,
        lines: [{ item: 'Good Kg', quantity: 5, rate: '10.00', tax: null }],
      });
      const amended = await c.order(made.order.name);
      t.deepEqual(
        [amended.order.lines[1].quantity, amended.order.grandTotal],
        [5, '250.00'],
        'a line of 5 Kg added by amending'
      );
    }
  } finally {
    await c.fyo.close();
  }
});

test('an item that converts from "Unit"; a line whose item is changed', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    await c.item('Half', 'Kg');
    await c.write('set_item_units', {
      item: 'Half',
      conversions: [{ unit: 'Unit', factor: 0.5 }],
    });
    for (const [extra, quantity, total, required] of [
      [{}, 20, '200.00', true],
      [{ unit: 'Kg' }, 20, '200.00', true],
      [{ unit: 'Unit' }, 10, '200.00', true],
    ] as [Any, number, string, boolean][]) {
      const po = await c.write('create_draft_purchase_order', {
        party: 'Maker',
        date: '2026-03-04',
        items: [line('Half', extra)],
      });
      const v = await c.order(po.name);
      t.deepEqual(
        [
          v.order.lines[0].quantity,
          v.order.grandTotal,
          v.order.signOff.required,
        ],
        [quantity, total, required],
        `20 ${extra.unit ?? 'with no unit named'}: ${quantity} Kg, ${total}`
      );
    }
    // One that holds more than a Kg: 20 was saved as 40.
    await c.item('Twin', 'Kg');
    await c.write('set_item_units', {
      item: 'Twin',
      conversions: [{ unit: 'Unit', factor: 2 }],
    });
    // A service, sold by the hour and not kept in stock: 20 was saved as 0.
    const leaf = async (rootType: string) =>
      (
        (await c.fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false },
        })) as Any[]
      )[0].name;
    await c.write('create_item', {
      name: 'Advice',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: await leaf('Income'),
      expenseAccount: await leaf('Expense'),
      tax: null,
      unit: 'Hour',
      rate: '10.00',
    });
    for (const [item, unit] of [
      ['Twin', 'Kg'],
      ['Advice', 'Hour'],
    ]) {
      const po = await c.write('create_draft_purchase_order', {
        party: 'Maker',
        date: '2026-03-04',
        items: [line(item)],
      });
      const v = await c.order(po.name);
      t.deepEqual(
        [
          v.order.lines[0].quantity,
          v.order.lines[0].unit,
          v.order.grandTotal,
          v.order.signOff.required,
        ],
        [20, unit, '200.00', true],
        `${item}: 20 ${unit}, 200.00`
      );
    }
    await c.item('Grain', 'Kg');
    await c.item('Bolt', 'Unit');
    const doc = c.fyo.doc.getNewDoc('PurchaseOrder', {
      party: 'Maker',
      date: new Date('2026-03-04'),
    }) as Any;
    await doc.append('items', {});
    await doc.items[0].set('item', 'Bolt');
    await doc.items[0].set('transferQuantity', 20);
    await doc.items[0].set('item', 'Grain');
    await doc.sync();
    t.deepEqual(
      await storedLines(c.fyo, 'PurchaseOrderItem', doc.name),
      [[20, 'Kg', 'Kg', 1]],
      'Bolt changed to Grain: 20 Kg'
    );
  } finally {
    await c.fyo.close();
  }
});

test('a stock movement given whole, with no unit named', async (t) => {
  const c = await company();
  try {
    await c.item('Grain', 'Kg');
    await c.item('Half', 'Kg');
    await c.write('set_item_units', {
      item: 'Half',
      conversions: [{ unit: 'Unit', factor: 0.5 }],
    });
    for (const item of ['Grain', 'Half']) {
      const doc = c.fyo.doc.getNewDoc('StockMovement', {
        movementType: 'MaterialReceipt',
        date: new Date('2026-03-04'),
        items: [
          { item, quantity: 20, rate: c.fyo.pesa(10), toLocation: 'Dock' },
        ],
      }) as Any;
      await doc.sync();
      t.deepEqual(
        await storedLines(c.fyo, 'StockMovementItem', doc.name),
        [[20, 'Kg', 'Kg', 1]],
        `20 Kg of ${item}`
      );
    }
  } finally {
    await c.fyo.close();
  }
});

test('an order saved before with a quantity of 0: refused, never rewritten', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    await c.item('Grain', 'Kg');
    await c.item('Bolt', 'Unit');
    const spoil = async (schemaName: string, status: string, extra = false) => {
      const doc = c.fyo.doc.getNewDoc(schemaName, {
        party: schemaName === 'SalesOrder' ? 'Buyer' : 'Maker',
        date: new Date('2026-03-04'),
      }) as Any;
      for (const item of extra ? ['Bolt', 'Grain'] : ['Grain']) {
        await doc.append('items', {});
        await doc.items.at(-1).set('item', item);
        await doc.items.at(-1).set('transferQuantity', 20);
      }
      await doc.sync();
      // As a version before this one stored it.
      await c.fyo.db.update(`${schemaName}Item`, {
        name: doc.items.at(-1).name,
        transferUnit: 'Unit',
        unitConversionFactor: 0,
        quantity: 0,
        amount: c.fyo.pesa(0).store,
      } as Any);
      await c.fyo.db.update(schemaName, {
        name: doc.name,
        status,
        netTotal: c.fyo.pesa(extra ? 200 : 0).store,
        grandTotal: c.fyo.pesa(extra ? 200 : 0).store,
      } as Any);
      c.fyo.doc.removeFromCache(schemaName, doc.name);
      return doc.name as string;
    };
    const rows = async (schemaName: string, name: string) =>
      JSON.stringify([
        await storedLines(c.fyo, `${schemaName}Item`, name),
        await c.fyo.db.getAllRaw(schemaName, {
          fields: ['status', 'grandTotal'],
          filters: { name },
        }),
      ]);
    for (const schemaName of ['SalesOrder', 'PurchaseOrder'])
      for (const extra of [false, true]) {
        const what = `${schemaName}${
          extra ? ' with another line that is right' : ''
        }`;
        const draft = await spoil(schemaName, 'draft', extra);
        const before = await rows(schemaName, draft);
        const e = await said(() => c.write('confirm_order', { order: draft }));
        t.ok(
          /Grain has no conversion for the unit Unit/.test(String(e?.message)),
          `${what}: confirming the draft is refused, naming the item and the unit`
        );
        if (schemaName === 'PurchaseOrder') {
          const asked = await said(() =>
            c.write('request_approval', {
              schemaName,
              name: draft,
              action: 'confirm',
            })
          );
          t.ok(
            /Grain has no conversion.*No approval was requested/.test(
              String(asked?.message)
            ),
            'and nobody is asked to approve it'
          );
        }
        const doc = (await c.fyo.doc.getDoc(schemaName, draft, {
          skipDocumentCache: true,
        } as Any)) as Any;
        await doc.set('terms', 'changed');
        t.ok(
          /no conversion/.test(String((await said(() => doc.sync()))?.message)),
          'saving it is refused'
        );
        t.equal(
          await rows(schemaName, draft),
          before,
          'and the stored order is as it was'
        );
        await c.write('cancel_order', { order: draft });
        t.equal(
          (await c.order(draft)).order.status,
          'cancelled',
          'it can be cancelled'
        );
        const listed = async () =>
          (
            (await invokeAgentTool(c.fyo, 'list_orders', {})).result as Any
          ).orders.filter((o: Any) => o.zeroLines);
        t.deepEqual(await listed(), [], 'no confirmed one yet: none listed');
        const waiting = await spoil(schemaName, 'confirmed', extra);
        const kept = await rows(schemaName, waiting);
        const [found, ...more] = await listed();
        t.deepEqual(
          [
            more.length,
            found?.name,
            found?.state,
            found?.zeroLines.lines.map((l: Any) => [l.item, l.given, l.unit]),
          ],
          [0, waiting, 'open', [['Grain', 20, 'Kg']]],
          'a confirmed one is listed with the open orders, with the 20 Kg given'
        );
        t.deepEqual(
          [found?.zeroLines.rightTotal, found?.zeroLines.needsApproval],
          [
            extra ? '400.00' : '200.00',
            schemaName === 'PurchaseOrder' ? true : null,
          ],
          'with what it should total, and whether that needs an approval'
        );
        t.equal(
          await rows(schemaName, waiting),
          kept,
          'listing it changes nothing'
        );
        await c.write('cancel_order', { order: waiting });
        for (const [tool, status] of [
          ['cancel_order', 'cancelled'],
          ['close_order', 'closed'],
        ]) {
          const confirmed = await spoil(schemaName, 'confirmed', extra);
          await c.write(tool, { order: confirmed });
          t.equal(
            (await c.order(confirmed)).order.status,
            status,
            `a confirmed one can be ${status}`
          );
        }
      }
  } finally {
    await c.fyo.close();
  }
});

/** A line of `name` as a version before this one stored it: 20 given, 0 saved. */
async function spoilGrain(fyo: Fyo, schemaName: string, name: string) {
  const rows = (await fyo.db.getAllRaw(`${schemaName}Item`, {
    fields: ['name', 'item', 'amount'],
    filters: { parent: name },
  })) as Any[];
  let total = 0;
  for (const r of rows) {
    if (r.item !== 'Grain') {
      total += Number(r.amount);
      continue;
    }
    await fyo.db.update(`${schemaName}Item`, {
      name: r.name,
      transferUnit: 'Unit',
      unitConversionFactor: 0,
      quantity: 0,
      amount: fyo.pesa(0).store,
    } as Any);
  }
  await fyo.db.update(schemaName, {
    name,
    netTotal: fyo.pesa(total).store,
    grandTotal: fyo.pesa(total).store,
  } as Any);
  fyo.doc.removeFromCache(schemaName, name);
}

test('the ways out of an order saved before with a line at 0', async (t) => {
  const c = await company();
  try {
    await c.item('Grain', 'Kg');
    await c.item('Bolt', 'Unit');
    const listed = async () =>
      ((await invokeAgentTool(c.fyo, 'list_orders', {})).result as Any).orders
        .filter((o: Any) => o.zeroLines)
        .map((o: Any) => o.name);
    const whole = async (schemaName: string, name: string) =>
      JSON.stringify([
        await storedLines(c.fyo, `${schemaName}Item`, name),
        await c.fyo.db.getAllRaw(schemaName, {
          fields: ['status', 'grandTotal'],
          filters: { name },
        }),
      ]);
    for (const [side, schemaName, party, tool, made] of [
      [
        'purchase',
        'PurchaseOrder',
        'Maker',
        'draft_receipt_from_order',
        'PurchaseReceipt',
      ],
      ['sales', 'SalesOrder', 'Buyer', 'draft_shipment_from_order', 'Shipment'],
    ]) {
      const input = {
        party,
        date: '2026-03-04',
        items: [line('Bolt'), line('Grain')],
      };
      const draft = async () =>
        (await c.write(`create_draft_${side}_order`, input)).name as string;

      // An open draft: corrected by the agent, and on the line itself.
      const byAgent = await draft();
      await spoilGrain(c.fyo, schemaName, byAgent);
      await c.write('update_draft_order', { name: byAgent, ...input });
      t.equal(
        (await c.order(byAgent)).order.grandTotal,
        '400.00',
        `${schemaName}: the agent corrects a draft`
      );
      await c.write('confirm_order', { order: byAgent });
      const byHand = await draft();
      await spoilGrain(c.fyo, schemaName, byHand);
      const doc = (await c.fyo.doc.getDoc(schemaName, byHand)) as Any;
      await doc.items[1].set('transferUnit', 'Kg');
      await doc.sync();
      t.equal(
        (await c.order(byHand)).order.grandTotal,
        '400.00',
        'and so does its unit, set on the line'
      );

      // Confirmed: no amending while the line is at 0.
      const partly = await draft();
      await c.write('confirm_order', { order: partly });
      const bolt = (await c.order(partly)).order.lines[0].orderItem;
      const goods = await c.write(tool, {
        order: partly,
        date: '2026-03-05',
        location: 'Dock',
        lines: [{ orderItem: bolt, quantity: 5 }],
      });
      await spoilGrain(c.fyo, schemaName, partly);
      const before = await whole(schemaName, partly);
      const amended = await said(() =>
        c.write('amend_order', {
          order: partly,
          lines: [{ orderItem: bolt, quantity: 30 }],
        })
      );
      t.ok(
        /Grain has no conversion/.test(String(amended?.message)),
        'amending it is refused'
      );
      t.equal(await whole(schemaName, partly), before, 'and changes nothing');

      // Partly delivered: closed, as it can't be cancelled.
      await c.post(made, goods.draft.name);
      const e = await said(() => c.write('cancel_order', { order: partly }));
      t.ok(
        /Close it instead/.test(String(e?.message)),
        'partly delivered, it can not be cancelled'
      );
      t.deepEqual(await listed(), [partly], 'it is listed');
      await c.write('close_order', { order: partly });
      t.equal(
        (await c.order(partly)).order.status,
        'closed',
        'it can be closed'
      );
      t.deepEqual(await listed(), [], 'and is listed no more');
    }
  } finally {
    await c.fyo.close();
  }
});

test('an approval given before for an order with a line at 0', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    await c.item('Grain', 'Kg');
    await c.item('Bolt', 'Unit');
    const po = await c.write('create_draft_purchase_order', {
      party: 'Maker',
      date: '2026-03-04',
      items: [line('Bolt'), line('Grain')],
    });
    await spoilGrain(c.fyo, 'PurchaseOrder', po.name);
    // The request as the version before took it, without the check.
    const check = Order.prototype.assertLineQuantities;
    Order.prototype.assertLineQuantities = () => undefined;
    try {
      await c.approve('PurchaseOrder', po.name, 'confirm');
    } finally {
      Order.prototype.assertLineQuantities = check;
    }
    const { signOff } = (await c.order(po.name)).order;
    t.equal(
      signOff.approval?.status,
      'approved',
      'approved, at the total that leaves the line out'
    );
    const e = await said(() => c.write('confirm_order', { order: po.name }));
    t.ok(
      /item Grain has no conversion for the unit Unit/.test(String(e?.message)),
      'confirming it is refused, in the same words'
    );
    t.equal(
      (await c.order(po.name)).order.status,
      'draft',
      'and it stays a draft'
    );
  } finally {
    await c.fyo.close();
  }
});
