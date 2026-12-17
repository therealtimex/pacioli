/**
 * Issue 190: an order is stored as it was checked.
 *
 * An order line worked its factor out again at every save, after the sign-off
 * limit and the approval had been checked. A conversion changed on the item
 * since the draft (set_item_units, which says drafts already made keep their
 * quantities) then changed what confirming stored. Closing, cancelling and
 * amending another line did it too.
 *
 * Pinned: the conversion made larger, smaller, removed, and added, at each
 * step of an order under the limit, over it and approved; the same for
 * closing, cancelling and amending; a tax template, which can't change once used;
 * and the check of what was stored, with a cause made up for the test.
 */
import { Order } from 'models/baseModels/Order/Order';
import test from 'tape';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import {
  Any,
  Co,
  company,
  limit,
  line,
  said,
  TOKEN,
} from './stockUnitsCompany';

const CHANGES: [string, number | null, number | null][] = [
  // what, the factor when drafted, the factor after
  ['ten times as many', 4, 40],
  ['half of one', 4, 0.5],
  ['removed', 4, null],
  ['added', null, 40],
];

async function crates(c: Co) {
  await c.write('create_unit', { name: 'Crate', whole: true });
  let n = 0;
  const units = (item: string, factor: number | null) =>
    c.write('set_item_units', {
      item,
      conversions: factor ? [{ unit: 'Crate', factor }] : [],
    });
  /** A draft of 8 Kg of a new item: 2 Crate, or in Kg with no conversion. */
  const draft = async (side: string, factor: number | null, perKg: number) => {
    const item = `Good ${++n}`;
    await c.item(item, 'Kg');
    await units(item, factor);
    const { name } = await c.write(`create_draft_${side}_order`, {
      party: side === 'sales' ? 'Buyer' : 'Maker',
      date: '2026-03-04',
      items: [
        factor
          ? line(item, {
              quantity: 2,
              unit: 'Crate',
              rate: `${perKg * factor}.00`,
            })
          : line(item, { quantity: 8, rate: `${perKg}.00` }),
      ],
    });
    return { item, name: name as string };
  };
  const stored = async (schemaName: string, name: string) => {
    const [order] = (await c.fyo.db.getAllRaw(schemaName, {
      fields: ['netTotal', 'grandTotal'],
      filters: { name },
    })) as Any[];
    const lines = (await c.fyo.db.getAllRaw(`${schemaName}Item`, {
      fields: [
        'item',
        'quantity',
        'unit',
        'transferQuantity',
        'transferUnit',
        'unitConversionFactor',
        'rate',
        'amount',
      ],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    })) as Any[];
    return { order, lines };
  };
  const status = async (name: string) =>
    (await c.order(name)).order.status as string;
  return { units, draft, stored, status };
}

test('an order under the limit: confirmed as drafted', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    const { units, draft, stored, status } = await crates(c);
    for (const [side, schemaName] of [
      ['purchase', 'PurchaseOrder'],
      ['sales', 'SalesOrder'],
    ])
      for (const [what, from, to] of CHANGES) {
        const { item, name } = await draft(side, from, 10);
        const before = await stored(schemaName, name);
        t.equal(Number(before.order.grandTotal), 80, `${side}: 8 Kg, 80.00`);
        await units(item, to);
        const read = (await c.order(name)).order;
        t.deepEqual(
          [read.lines[0].quantity, read.grandTotal],
          [8, '80.00'],
          `conversion ${what}: the draft reads the same`
        );
        await c.write('confirm_order', { order: name });
        t.equal(await status(name), 'confirmed', 'it is confirmed');
        t.deepEqual(await stored(schemaName, name), before, 'as it was');
      }
  } finally {
    await c.fyo.close();
  }
});

test('an order over the limit: approved, and confirmed as approved', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    const { units, draft, stored, status } = await crates(c);
    for (const [what, from, to] of CHANGES) {
      const { item, name } = await draft('purchase', from, 50);
      await units(item, to);
      const e = await said(() => c.write('confirm_order', { order: name }));
      t.equal(
        e?.code,
        'APPROVAL_REQUIRED',
        `conversion ${what}, no approval: refused`
      );
      t.equal(await status(name), 'draft', 'and it stays a draft');

      for (const when of [
        'before the request',
        'before the decision',
        'after it',
      ]) {
        const o = await draft('purchase', from, 50);
        const before = await stored('PurchaseOrder', o.name);
        if (when === 'before the request') await units(o.item, to);
        const { approval } = await c.write('request_approval', {
          schemaName: 'PurchaseOrder',
          name: o.name,
          action: 'confirm',
        });
        if (when === 'before the decision') await units(o.item, to);
        const decided = (await decideApproval(
          c.fyo,
          approval.id,
          {
            decision: 'approve',
            approverId: 'owner',
            approverKind: 'human',
            reason: 'ok',
          },
          TOKEN
        )) as Any;
        t.ok(decided, `conversion ${what} ${when}: it can be approved`);
        if (when === 'after it') await units(o.item, to);
        await c.write('confirm_order', { order: o.name });
        const after = await stored('PurchaseOrder', o.name);
        t.deepEqual(after, before, 'confirmed and stored as drafted');
        const [record] = (await c.fyo.db.getAllRaw('AgentApproval', {
          fields: ['snapshot'],
          filters: { name: approval.id },
        })) as Any[];
        const snapshot = JSON.parse(record.snapshot);
        const signed = snapshot.document ?? snapshot;
        t.deepEqual(
          [Number(signed.items[0].quantity), Number(signed.grandTotal)],
          [8, 400],
          'and the approver was shown 8 Kg and 400.00'
        );
      }
    }
  } finally {
    await c.fyo.close();
  }
});

test('an item kept in "Unit", bought by the box: the same', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    const { stored, status } = await crates(c);
    await said(() => c.write('create_unit', { name: 'Box', whole: true }));
    let n = 0;
    const boxes = async (each: number) => {
      const item = `Part ${++n}`;
      await c.item(item, 'Unit');
      const holds = (factor: number) =>
        c.write('set_item_units', {
          item,
          conversions: [{ unit: 'Box', factor }],
        });
      await holds(12);
      const { name } = await c.write('create_draft_purchase_order', {
        party: 'Maker',
        date: '2026-03-04',
        items: [
          line(item, { quantity: 2, unit: 'Box', rate: `${each * 12}.00` }),
        ],
      });
      return { name: name as string, holds };
    };
    const under = await boxes(3);
    const was = await stored('PurchaseOrder', under.name);
    t.deepEqual(
      [Number(was.lines[0].quantity), Number(was.order.grandTotal)],
      [24, 72],
      '2 boxes of 12 at 3.00 each: 24, 72.00, under the limit'
    );
    await under.holds(120);
    await c.write('confirm_order', { order: under.name });
    t.deepEqual(
      await stored('PurchaseOrder', under.name),
      was,
      'a box set to hold 120: confirmed as 24, 72.00'
    );

    const over = await boxes(10);
    const before = await stored('PurchaseOrder', over.name);
    t.equal(Number(before.order.grandTotal), 240, '240.00, over the limit');
    await over.holds(120);
    const e = await said(() => c.write('confirm_order', { order: over.name }));
    t.equal(e?.code, 'APPROVAL_REQUIRED', 'refused without an approval');
    await over.holds(12);
    await c.approve('PurchaseOrder', over.name, 'confirm');
    await over.holds(120);
    await c.write('confirm_order', { order: over.name });
    t.equal(await status(over.name), 'confirmed', 'approved: confirmed');
    t.deepEqual(
      await stored('PurchaseOrder', over.name),
      before,
      'as approved, 24 and 240.00'
    );
  } finally {
    await c.fyo.close();
  }
});

test("a saved line takes today's conversion when its own unit or item changes", async (t) => {
  const c = await company();
  try {
    const { units, draft, stored } = await crates(c);
    await c.write('create_unit', { name: 'Pallet', whole: true });
    await c.item('Other', 'Kg');
    await units('Other', 7);
    for (const [side, schemaName] of [
      ['purchase', 'PurchaseOrder'],
      ['sales', 'SalesOrder'],
    ]) {
      const { item, name } = await draft(side, 4, 10);
      await c.write('set_item_units', {
        item,
        conversions: [
          { unit: 'Crate', factor: 5 },
          { unit: 'Pallet', factor: 30 },
        ],
      });
      const read = async () => {
        const { order, lines } = await stored(schemaName, name);
        const [l] = lines;
        return [
          Number(l.quantity),
          Number(l.transferQuantity),
          l.transferUnit,
          Number(l.unitConversionFactor),
          Number(order.grandTotal),
        ];
      };
      for (const [field, value, expected, what] of [
        [
          'transferQuantity',
          3,
          [12, 3, 'Crate', 4, 120],
          'quantity: kept at 4',
        ],
        ['transferUnit', 'Pallet', [90, 3, 'Pallet', 30, 900], 'unit: 30'],
        ['transferUnit', 'Kg', [3, 3, 'Kg', 1, 30], 'its own unit: 1'],
        ['transferUnit', 'Crate', [15, 3, 'Crate', 5, 150], 'and back: 5 now'],
      ] as [string, Any, Any[], string][]) {
        const doc = (await c.fyo.doc.getDoc(schemaName, name, {
          skipDocumentCache: true,
        } as Any)) as Any;
        await doc.items[0].set(field, value);
        await doc.sync();
        t.deepEqual(await read(), expected, `${side}, ${what}`);
      }
      const doc = (await c.fyo.doc.getDoc(schemaName, name, {
        skipDocumentCache: true,
      } as Any)) as Any;
      await doc.items[0].set('item', 'Other');
      await doc.items[0].set('transferUnit', 'Crate');
      await doc.sync();
      t.deepEqual(
        (await read()).slice(0, 4),
        [21, 3, 'Crate', 7],
        `${side}, another item: its own 7`
      );
    }
  } finally {
    await c.fyo.close();
  }
});

test('closing and cancelling write the status only; amending, the line named', async (t) => {
  const c = await company();
  try {
    const { units, draft, stored, status } = await crates(c);
    await c.item('Bolt', 'Unit');
    for (const [side, schemaName] of [
      ['purchase', 'PurchaseOrder'],
      ['sales', 'SalesOrder'],
    ])
      for (const [what, from, to] of CHANGES) {
        for (const [tool, is] of [
          ['close_order', 'closed'],
          ['cancel_order', 'cancelled'],
        ]) {
          const { item, name } = await draft(side, from, 10);
          await c.write('confirm_order', { order: name });
          const before = await stored(schemaName, name);
          await units(item, to);
          await c.write(tool, { order: name });
          t.equal(await status(name), is, `${side}, conversion ${what}: ${is}`);
          t.deepEqual(await stored(schemaName, name), before, 'lines kept');
          const { order } = await c.order(name);
          t.equal(order.statusReason, 'stock units test', 'with its reason');
        }
        const { item, name } = await draft(side, from, 10);
        await c.write('confirm_order', { order: name });
        const [first] = (await stored(schemaName, name)).lines;
        await units(item, to);
        await c.write('amend_order', {
          order: name,
          lines: [{ item: 'Bolt', quantity: 3, rate: '10.00', tax: null }],
        });
        const added = await stored(schemaName, name);
        t.deepEqual(added.lines[0], first, 'a line added: the first is kept');
        t.equal(Number(added.order.grandTotal), 110, '80.00 and 30.00');
        const bolt = (await c.order(name)).order.lines[1].orderItem;
        await c.write('amend_order', {
          order: name,
          lines: [{ orderItem: bolt, quantity: 5 }],
        });
        const amended = await stored(schemaName, name);
        t.deepEqual(amended.lines[0], first, 'the other amended: kept too');
        t.equal(Number(amended.order.grandTotal), 130, '80.00 and 50.00');
      }
  } finally {
    await c.fyo.close();
  }
});

test('an old line at 0, once its item converts: a draft comes right, no more', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    const { stored, status } = await crates(c);
    await c.item('Grain', 'Kg');
    const spoil = async (confirmed: boolean) => {
      const { name } = await c.write('create_draft_sales_order', {
        party: 'Buyer',
        date: '2026-03-04',
        items: [line('Grain')],
      });
      if (confirmed) await c.write('confirm_order', { order: name });
      const [row] = (await c.fyo.db.getAllRaw('SalesOrderItem', {
        fields: ['name'],
        filters: { parent: name },
      })) as Any[];
      const zero = c.fyo.pesa(0).store;
      await c.fyo.db.update('SalesOrderItem', {
        name: row.name,
        transferUnit: 'Unit',
        unitConversionFactor: 0,
        quantity: 0,
        amount: zero,
      } as Any);
      await c.fyo.db.update('SalesOrder', {
        name,
        netTotal: zero,
        grandTotal: zero,
      } as Any);
      c.fyo.doc.removeFromCache('SalesOrder', name);
      return name as string;
    };
    const [draft, closed, cancelled, amended] = [
      await spoil(false),
      await spoil(true),
      await spoil(true),
      await spoil(true),
    ];
    await c.write('set_item_units', {
      item: 'Grain',
      conversions: [{ unit: 'Unit', factor: 1 }],
    });
    t.equal(
      (await c.order(draft)).order.grandTotal,
      '200.00',
      'the draft reads 20 Kg, 200.00'
    );
    await c.write('confirm_order', { order: draft });
    t.equal(
      Number((await stored('SalesOrder', draft)).order.grandTotal),
      200,
      'and is confirmed at that'
    );
    const [audit] = (await c.fyo.db.getAllRaw('AuditRecord', {
      fields: ['before', 'after'],
      filters: { targetName: draft, kind: 'OrderConfirmed' },
    })) as Any[];
    t.deepEqual(
      [audit.before, audit.after].map((r) => JSON.parse(r).grandTotal),
      [0, 200],
      'the audit record has it as stored before, 0, and after, 200.00'
    );
    for (const [tool, name, is] of [
      ['close_order', closed, 'closed'],
      ['cancel_order', cancelled, 'cancelled'],
    ]) {
      const before = await stored('SalesOrder', name);
      await c.write(tool, { order: name });
      t.equal(await status(name), is, `a confirmed one is ${is}`);
      t.deepEqual(await stored('SalesOrder', name), before, 'still at 0');
    }
    const before = await stored('SalesOrder', amended);
    const { orderItem } = (await c.order(amended)).order.lines[0];
    for (const change of [
      { orderItem, quantity: 20 },
      { item: 'Grain', quantity: 5, rate: '10.00', tax: null },
    ]) {
      const e = await said(() =>
        c.write('amend_order', { order: amended, lines: [change] })
      );
      t.ok(
        /Row 1 \(Grain\) was saved with a quantity of 0/.test(
          String(e?.message)
        ),
        'and can not be amended'
      );
    }
    t.deepEqual(await stored('SalesOrder', amended), before, 'nor changed');
  } finally {
    await c.fyo.close();
  }
});

test('a tax template on a draft order keeps its rate', async (t) => {
  const c = await company();
  try {
    await c.item('Bolt', 'Unit');
    const [{ name: account }] = (await c.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Liability', isGroup: false },
    })) as Any[];
    const tax = c.fyo.doc.getNewDoc('Tax', {
      name: 'Test tax',
      details: [{ account, rate: 5 }],
    }) as Any;
    await tax.sync();
    await c.write('create_draft_purchase_order', {
      party: 'Maker',
      date: '2026-03-04',
      items: [line('Bolt', { quantity: 9, tax: 'Test tax' })],
    });
    await tax.details[0].set('rate', 50);
    const e = await said(() => tax.sync());
    t.ok(
      /Test tax.* cannot change/.test(String(e?.message)),
      'so it can not move the total after the limit was checked'
    );
  } finally {
    await c.fyo.close();
  }
});

test('whatever the cause: an order stored otherwise than checked is undone', async (t) => {
  const c = await company();
  try {
    await limit(c.fyo);
    const { draft, stored, status } = await crates(c);
    const { name } = await draft('purchase', 4, 10);
    const other = (await draft('purchase', 4, 10)).name;
    await c.write('confirm_order', { order: other });
    const { orderItem } = (await c.order(other)).order.lines[0];
    const before = [
      await stored('PurchaseOrder', name),
      await stored('PurchaseOrder', other),
    ];
    // The save changes a quantity after everything was checked.
    const { validate } = Order.prototype;
    Order.prototype.validate = async function (this: Order) {
      await validate.call(this);
      this.items![0].quantity = 99;
    };
    try {
      for (const [tool, input] of [
        ['confirm_order', { order: name }],
        ['amend_order', { order: other, lines: [{ orderItem, quantity: 1 }] }],
      ] as [string, Any][]) {
        const e = await said(() => c.write(tool, input));
        t.ok(
          /other figures than were checked/.test(String(e?.message)),
          `${tool}: refused`
        );
      }
    } finally {
      Order.prototype.validate = validate;
    }
    t.deepEqual(
      [
        await stored('PurchaseOrder', name),
        await stored('PurchaseOrder', other),
      ],
      before,
      'both are stored as they were'
    );
    t.equal(await status(name), 'draft', 'the draft is still a draft');
    const records = (await invokeAgentTool(c.fyo, 'get_order', { order: name }))
      .result as Any;
    t.equal(records.order.grandTotal, '80.00', 'and reads 80.00');
    await c.write('confirm_order', { order: name });
    t.equal(await status(name), 'confirmed', 'it can be confirmed after that');
  } finally {
    await c.fyo.close();
  }
});
