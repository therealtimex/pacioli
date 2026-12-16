/**
 * Issue 190: what posts is what was approved, when a unit conversion changes.
 *
 * The verifier's cases. Each kind of document that takes a line in another
 * unit is drafted as 2 Crate of 4 Kg, and the item's conversion is made
 * larger, smaller or removed before the request, before the decision and
 * after it. The document must post as drafted: the line, the total, what the
 * approver was shown and the stock rows. A till sale the same, through its
 * closing batch. And two controls: an approved draft altered in the database
 * is refused as stale.
 */
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import test from 'tape';
import { decideApproval } from '../approvals';
import { postUiBatch } from '../approverPost';
import { decideBatch } from '../batches';
import { closeSession, recordSale } from '../till/tillWrites';
import { Any, company, said, TOKEN } from './stockUnitsCompany';

test('a document posts as approved, whatever happens to the conversion', async (t) => {
  const c = await company();
  try {
    await c.write('create_location', { name: 'Yard' });
    await c.write('create_unit', { name: 'Crate', whole: true });
    const units = (item: string, factor: number | null) =>
      c.write('set_item_units', {
        item,
        conversions: factor ? [{ unit: 'Crate', factor }] : [],
      });
    const line = (item: string, extra: Any = {}) => ({
      item,
      quantity: 2,
      unit: 'Crate',
      rate: '40.00',
      ...extra,
    });
    const trade = (what: string, party: string) => (item: string) =>
      c.write(`create_draft_${what}`, {
        party,
        date: '2026-03-04',
        items: [line(item, { tax: null })],
      });
    const goods = (what: string, party: string) => (item: string) =>
      c.write(`create_draft_${what}`, {
        party,
        date: '2026-03-04',
        items: [line(item, { location: 'Dock' })],
      });
    const move = (movementType: string, where: Any) => (item: string) =>
      c.write('create_draft_stock_movement', {
        movementType,
        date: '2026-03-04',
        items: [line(item, where)],
      });
    const sale = trade('sales_invoice', 'Buyer');
    const bill = trade('purchase_invoice', 'Maker');
    const posted = async (schemaName: string, doc: Any) => {
      await c.post(schemaName, doc.name);
      return doc.name as string;
    };
    const from = { date: '2026-03-05', location: 'Dock' };
    const kinds: [string, string, (item: string) => Promise<Any>][] = [
      ['a sales invoice', 'SalesInvoice', sale],
      ['a bill', 'PurchaseInvoice', bill],
      ['a shipment', 'Shipment', goods('shipment', 'Buyer')],
      ['a receipt', 'PurchaseReceipt', goods('purchase_receipt', 'Maker')],
      [
        'a movement in',
        'StockMovement',
        move('MaterialReceipt', { toLocation: 'Dock' }),
      ],
      [
        'a movement out',
        'StockMovement',
        move('MaterialIssue', { fromLocation: 'Dock' }),
      ],
      [
        'a transfer',
        'StockMovement',
        move('MaterialTransfer', { fromLocation: 'Dock', toLocation: 'Yard' }),
      ],
      [
        'a shipment of an invoice',
        'Shipment',
        async (item) =>
          c.write('draft_shipment_from_invoice', {
            invoice: await posted('SalesInvoice', await sale(item)),
            ...from,
          }),
      ],
      [
        'a receipt of a bill',
        'PurchaseReceipt',
        async (item) =>
          c.write('draft_receipt_from_invoice', {
            invoice: await posted('PurchaseInvoice', await bill(item)),
            ...from,
          }),
      ],
      [
        'a credit note',
        'SalesInvoice',
        async (item) =>
          c.write('create_draft_credit_note', {
            invoiceType: 'SalesInvoice',
            invoice: await posted('SalesInvoice', await sale(item)),
            date: '2026-03-06',
            returnReason: 'returned',
          }),
      ],
      [
        'an invoice of a quote',
        'SalesInvoice',
        async (item) =>
          c.write('convert_quote_to_invoice', {
            quote: (await trade('quote', 'Buyer')(item)).name,
            date: '2026-03-05',
          }),
      ],
      [
        'a shipment of an order',
        'Shipment',
        async (item) => {
          const order = await trade('sales_order', 'Buyer')(item);
          await c.write('confirm_order', { order: order.name });
          return c.write('draft_shipment_from_order', {
            order: order.name,
            ...from,
          });
        },
      ],
    ];
    const read = async (schemaName: string, name: string) => ({
      totals:
        schemaName === 'StockMovement'
          ? null
          : await c.fyo.db.getAllRaw(schemaName, {
              fields: ['grandTotal'],
              filters: { name },
            }),
      lines: await c.fyo.db.getAllRaw(`${schemaName}Item`, {
        fields: [
          'quantity',
          'transferQuantity',
          'transferUnit',
          'unitConversionFactor',
          'rate',
          'amount',
        ],
        filters: { parent: name },
      }),
    });
    let n = 0;
    const stocked = async () => {
      const item = `Good ${++n}`;
      await c.item(item, 'Kg');
      await units(item, 4);
      const stock = await c.write('create_draft_purchase_receipt', {
        party: 'Maker',
        date: '2026-03-01',
        items: [{ item, quantity: 100, location: 'Dock', rate: '10.00' }],
      });
      await c.post('PurchaseReceipt', stock.name);
      return item;
    };
    for (const [kind, schemaName, make] of kinds)
      for (const [change, factor, when] of [
        ['ten times as many', 40, 'before the request'],
        ['half of one', 0.5, 'before the decision'],
        ['ten times as many', 40, 'after it'],
        ['removed', null, 'after it'],
      ] as [string, number | null, string][]) {
        const item = await stocked();
        const made = await make(item);
        const name = (made.name ??
          made.draft?.name ??
          made.invoice?.name ??
          made.creditNote?.name) as string;
        const drafted = await read(schemaName, name);
        if (when === 'before the request') await units(item, factor);
        const { approval } = await c.write('request_approval', {
          schemaName,
          name,
        });
        if (when === 'before the decision') await units(item, factor);
        await decideApproval(
          c.fyo,
          approval.id,
          {
            decision: 'approve',
            approverId: 'owner',
            approverKind: 'human',
            reason: 'ok',
          },
          TOKEN
        );
        if (when === 'after it') await units(item, factor);
        const e = await said(() =>
          c.write('submit_document', { schemaName, name })
        );
        const [record] = (await c.fyo.db.getAllRaw('AgentApproval', {
          fields: ['snapshot'],
          filters: { name: approval.id },
        })) as Any[];
        const snapshot = JSON.parse(record.snapshot);
        const signed = (snapshot.document ?? snapshot).items[0];
        const moved = (
          (await c.fyo.db.getAllRaw('StockLedgerEntry', {
            fields: ['quantity'],
            filters: { referenceName: name },
          })) as Any[]
        ).map((r) => Math.abs(Number(r.quantity)));
        const isStock = !schemaName.endsWith('Invoice');
        t.deepEqual(
          [
            e?.message ?? null,
            await read(schemaName, name),
            Math.abs(Number(signed.quantity)),
            moved.length > 0,
            moved.every((q) => q === 8),
          ],
          [null, drafted, 8, isStock, true],
          `${kind}, conversion ${change} ${when}: posts 8 Kg as approved`
        );
      }

    for (const [schemaName, make] of [
      ['SalesInvoice', sale],
      ['Shipment', goods('shipment', 'Buyer')],
    ] as [string, (item: string) => Promise<Any>][]) {
      const { name } = await make(await stocked());
      await c.approve(schemaName, name);
      const [row] = (await c.fyo.db.getAllRaw(`${schemaName}Item`, {
        fields: ['name'],
        filters: { parent: name },
      })) as Any[];
      await c.fyo.db.update(`${schemaName}Item`, {
        name: row.name,
        quantity: 80,
        unitConversionFactor: 40,
      } as Any);
      c.fyo.doc.removeFromCache(schemaName, name);
      const e = await said(() =>
        c.write('submit_document', { schemaName, name })
      );
      t.equal(
        e?.code,
        'APPROVAL_STALE',
        `control: ${schemaName} altered after its approval is refused`
      );
    }

    for (const factor of [40, null]) {
      const item = await stocked();
      const session = (
        await openTillSession(c.fyo, {
          cashier: 'Dee',
          openingCount: [{ denomination: 1, count: 100 }],
        })
      ).session as string;
      await c.fyo.db.update('TillSession', {
        name: session,
        location: 'Dock',
      } as Any);
      c.fyo.doc.removeFromCache('TillSession', session);
      const { sale: sold } = (await recordSale(c.fyo, session, {
        idempotencyKey: `sale-${n}-abcdefghijkl`,
        draftedBy: 'Dee',
        customer: 'Buyer',
        lines: [{ item, quantity: 3, rate: '10.00' }],
        payments: [{ method: 'Cash', amount: '30.00' }],
      })) as Any;
      const before = [
        await read('SalesInvoice', sold.invoice),
        await read('Shipment', sold.shipment),
      ];
      const closed = (await closeSession(c.fyo, session, {
        idempotencyKey: `close-${n}-abcdefghijkl`,
        closingCount: [{ denomination: '1', count: 130 }],
        cashOut: null,
        closedBy: 'Dee',
        expectedDifference: '0.00',
      } as Any)) as Any;
      await decideBatch(
        c.fyo,
        closed.batch.id,
        {
          decision: 'approve',
          approverId: 'owner',
          approverKind: 'human',
          reason: 'ok',
        },
        TOKEN
      );
      await units(item, factor);
      const { result } = (await postUiBatch(
        c.fyo,
        closed.batch.id,
        'Dee'
      )) as Any;
      const moved = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity'],
        filters: { referenceName: sold.shipment },
      })) as Any[];
      t.deepEqual(
        [
          result.complete,
          await read('SalesInvoice', sold.invoice),
          await read('Shipment', sold.shipment),
          moved.map((r) => Number(r.quantity)),
        ],
        [true, ...before, [-3]],
        `a till sale, conversion ${
          factor ? 'changed' : 'removed'
        } after the approval: posts as sold`
      );
    }
  } finally {
    await c.fyo.close();
  }
});
