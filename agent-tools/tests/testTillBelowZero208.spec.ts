/**
 * Issue 208: an older version could leave no goods and a value below 0. The
 * next goods were then worth less than nothing, and a till session that sold
 * them couldn't close. No outflow costs below 0 now; what is below 0 waits
 * for the next goods. A whole session, with both valuation methods.
 *
 * Synthetic VND company. All names and figures are made up (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { stockLots, valuedEntries } from 'models/inventory/valuation';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { serializeStockDocument } from '../tools/stock';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-till-208-000001';
const headers = { authorization: `Bearer ${TOKEN}` };
let seq = 0;
const key = () => `till-208-${++seq}-abcdefgh`;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(`${toCalendarDate(d) as string}T00:00:00`);
};

for (const method of ['FIFO', 'MovingAverage']) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-${method}`, {
    fiscalYear: new Date().getFullYear(),
  });
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: key(),
        agentId: 'till-208',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  const till = (parts: string[], body: Any) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers },
      { getFyo: () => fyo }
    ) as Promise<Any>;
  const approvals = (id: string, action: Any, body: Any) =>
    handleApprovalsRequest(
      { method: 'POST', id, action, body, headers },
      { getFyo: () => fyo }
    ) as Promise<Any>;
  const post = async (doc: Doc) => {
    const { batch } = await write('request_batch_approval', {
      documents: [{ schemaName: doc.schemaName, name: doc.name }],
    });
    await decideBatch(
      fyo,
      batch.id,
      {
        decision: 'approve',
        approverId: 'test-human',
        approverKind: 'human',
        reason: 'test',
      },
      TOKEN
    );
    const out = await write('submit_batch', { batchId: batch.id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  const stock = async (
    schemaName: string,
    ago: number,
    quantity: number,
    rate: number
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: 'Khach',
      date: daysAgo(ago),
    }) as Any;
    await doc.append('items', {
      item: 'Tra',
      location: 'Quay',
      quantity,
      rate: fyo.pesa(rate),
    });
    await doc.sync();
    await post(doc);
    return doc;
  };
  /** The last two costs, then units, worth, and what waits for new goods. */
  const state = async () => {
    const entries = (await valuedEntries(fyo)).filter((e) => e.item === 'Tra');
    const lots = (await stockLots(fyo)).find((l) => l.key.startsWith('Tra'))!;
    const last = entries[entries.length - 1];
    return [
      ...entries.slice(-2).map((e) => e.value.float),
      last.balanceQuantity,
      last.balanceValue.float,
      lots.waiting.float,
    ];
  };
  /** Sells two, one each, then closes, approves and posts the session. */
  const session = async (t: test.Test, name: string, why: unknown[]) => {
    const opened = await till([], {
      idempotencyKey: key(),
      openedBy: 'Mai',
      openingCount: [{ denomination: '500000', count: 1 }],
    });
    const id = opened.payload.session.name as string;
    for (let i = 0; i < 2; i++) {
      const sale = await till([id, 'sales'], {
        idempotencyKey: key(),
        customer: 'Khach',
        draftedBy: 'Mai',
        lines: [{ item: 'Tra', quantity: 1 }],
        payments: [{ method: 'Cash', amount: '30000' }],
        expectedGrandTotal: '30000',
      });
      t.equal(sale.status, 200, `${name}: sale ${i + 1}`);
    }
    const closed = await till([id, 'close'], {
      idempotencyKey: key(),
      closedBy: 'Mai',
      closingCount: [
        { denomination: '500000', count: 1 },
        { denomination: '10000', count: 6 },
      ],
    });
    t.equal(
      closed.status,
      200,
      `${name}: it closes ${JSON.stringify(
        closed.payload.issues ?? closed.payload.error ?? ''
      )}`
    );
    const batch = closed.payload.batch?.id as string;
    const shown = (await handleApprovalsRequest(
      {
        method: 'GET',
        id: batch,
        query: { items: '1', snapshots: '1' },
        body: undefined,
        headers,
      },
      { getFyo: () => fyo }
    )) as Any;
    const said = (shown.payload.batch.items as Any[])
      .filter((d) => d.schemaName === 'Shipment')
      .map((d) => d.costsNothing ?? null);
    t.deepEqual(said, why, `${name}: what the approver reads about the cost`);
    await approvals(batch, 'decide', {
      decision: 'approve',
      approverId: 'Mai',
      approverKind: 'human',
      reason: 'counted',
    });
    const done = await approvals(batch, 'post', { postedBy: 'Mai' });
    t.equal(done.status, 200, `${name}: approved and posted`);
    const left = (await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name'],
      filters: { tillSession: id, submitted: false },
    })) as unknown[];
    t.equal(left.length, 0, `${name}: no sale left as a draft`);
  };

  test(`${method}: a till session closes where an older version left less than nothing`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await fyo.singles.InventorySettings!.setAndSync('valuationMethod', method);
    await fyo.doc.getNewDoc('Location', { name: 'Quay' }).sync();
    await fyo.db.update('POSSettings', { inventory: 'Quay' });
    await fyo.singles.POSSettings!.load();
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Tra',
        rate: fyo.pesa(30000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Khach',
        role: 'Both',
        defaultAccount: accountName('131'),
      })
      .sync();
    await stock('PurchaseReceipt', 6, 10, 12000);
    const out = await stock('Shipment', 5, 10, 30000);
    const [entry] = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['name', 'value'],
      filters: { referenceName: out.name },
    })) as { name: string; value: string }[];
    // As an older version left it: no goods, and -23,930.
    await fyo.db.update('StockLedgerEntry', {
      name: entry.name,
      value: fyo.pesa(-143930).store,
    });
    await stock('PurchaseReceipt', 4, 2, 10000);

    // A shipment on its own: its approval says why it costs 0.
    const draft = fyo.doc.getNewDoc('Shipment', {
      party: 'Khach',
      date: daysAgo(3),
    }) as Any;
    const zero = (quantity: number, worth: string | null) => [
      {
        item: 'Tra',
        location: 'Quay',
        quantity,
        reason: 'BELOW_ZERO',
        worth,
        posted: worth === null,
      },
    ];
    await draft.append('items', {
      item: 'Tra',
      location: 'Quay',
      quantity: 2,
      rate: fyo.pesa(30000),
    });
    await draft.sync();
    const { approval } = await write('request_approval', {
      schemaName: 'Shipment',
      name: draft.name,
    });
    t.deepEqual(approval.costsNothing, zero(2, '-3930.00'), 'its approval');
    t.ok(
      approval.snapshot.posting.every(
        (l: Any) => l.debit === '0' && l.credit === '0'
      ),
      'its ledger lines are 0'
    );
    const own = await serializeStockDocument(fyo, draft);
    t.deepEqual(own.costsNothing, zero(2, '-3930.00'), 'its own page');

    const one = zero(1, '-3930.00');
    await session(t, 'the first', [one, one]);
    const [sold] = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['referenceName'],
      filters: { referenceType: 'Shipment', value: fyo.pesa(0).store },
    })) as { referenceName: string }[];
    t.deepEqual(
      (
        await serializeStockDocument(
          fyo,
          await fyo.doc.getDoc('Shipment', sold.referenceName)
        )
      ).costsNothing,
      zero(1, null),
      'once posted: said without the value'
    );
    t.deepEqual(
      await state(),
      [0, 0, 0, -3930, -3930],
      'both at a cost of 0; -3,930 waits'
    );
    await stock('PurchaseReceipt', 0, 10, 10000);
    await session(t, 'the next', [null, null]);
    t.deepEqual(
      await state(),
      [-9607, -9607, 8, 76856, 0],
      'the 10 new ones have it: 96,070, so 9,607 each'
    );
    // Put back, so the books of this test are sound.
    await fyo.db.update('StockLedgerEntry', entry);
    t.end();
  });

  test(`${method}: close`, async (t) => {
    await fyo.close();
    t.end();
  });
}
