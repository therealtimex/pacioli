/**
 * Issue 208: in a batch, the note on goods that go out at a cost of 0 counts
 * the batch's earlier drafts, as the signed lines do. It read each document
 * by itself: a shipment that posts 8,006 was said to go out at a cost of 0,
 * and one that posts 0 had no note. The same while the batch waits, once
 * it's approved, and once it's posted.
 *
 * Synthetic VND company. All names and figures are made up (shared rule 9).
 */
import * as valuation from 'models/inventory/valuation';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { serializeStockDocument } from '../tools/stock';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-batch-208-00001';
const headers = { authorization: `Bearer ${TOKEN}` };
const { FIFO, MovingAverage } = {
  FIFO: 'FIFO',
  MovingAverage: 'MovingAverage',
};
let seq = 0;

for (const method of ['FIFO', 'MovingAverage']) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-${method}`, { fiscalYear: 2026 });

  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `batch-208-${++seq}-abcdefgh`,
        agentId: 'batch-208',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  const http = async (
    method: string,
    id: string,
    action?: string,
    body?: Any
  ) =>
    (
      (await handleApprovalsRequest(
        {
          method,
          id,
          action,
          body,
          headers,
          query: { items: '1', snapshots: '1' },
        } as Any,
        { getFyo: () => fyo }
      )) as Any
    ).payload;
  const draft = async (
    schemaName: string,
    day: number,
    item: string,
    quantity: number,
    rate = 30000
  ) => {
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: 'Khach',
      date: parseCalendarDate(`2026-03-${String(day).padStart(2, '0')}`),
    }) as Any;
    await doc.append('items', {
      item,
      location: 'Quay',
      quantity,
      rate: fyo.pesa(rate),
    });
    await doc.sync();
    return doc;
  };
  const ask = async (docs: Any[]) =>
    (
      await write('request_batch_approval', {
        documents: docs.map(({ schemaName, name }) => ({ schemaName, name })),
      })
    ).batch.id as string;
  const approve = (id: string) =>
    http('POST', id, 'decide', {
      decision: 'approve',
      approverId: 'Mai',
      approverKind: 'human',
      reason: 'checked',
    });
  const post = async (id: string) => {
    const out = await write('submit_batch', { batchId: id });
    if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  };
  const posted = async (doc: Any) => {
    const id = await ask([doc]);
    await approve(id);
    await post(id);
    return doc;
  };
  /** Per document: what its signed lines post, and the note. */
  const shown = async (id: string) =>
    ((await http('GET', id)).batch.items as Any[]).map((i) => {
      const content = i.snapshot.document ?? i.snapshot;
      const debit = (content.posting as { debit: string }[]).reduce(
        (a, l) => a + Number(l.debit),
        0
      );
      return [
        debit,
        (i.costsNothing ?? []).map((r: Any) =>
          [r.reason, r.worth && Number(r.worth), r.posted && 'posted']
            .filter(Boolean)
            .join(' ')
        )[0] ?? null,
      ];
    });
  /** An item an older version left with no goods and -23,930. */
  const left = async (name: string) => {
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(30000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    await posted(await draft('PurchaseReceipt', 1, name, 10, 12000));
    const out = await posted(await draft('Shipment', 2, name, 10));
    const [entry] = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['name'],
      filters: { referenceName: out.name },
    })) as { name: string }[];
    await fyo.db.update('StockLedgerEntry', {
      name: entry.name,
      value: fyo.pesa(-143930).store,
    });
    return async () => {
      await fyo.db.update('StockLedgerEntry', {
        name: entry.name,
        value: fyo.pesa(-120000).store,
      });
    };
  };
  /** The batch waiting, approved and posted. */
  const through = async (t: Test, what: string, docs: Any[], want: Any[]) => {
    const id = await ask(docs);
    t.deepEqual(await shown(id), want, `${what}: waiting`);
    await approve(id);
    t.deepEqual(await shown(id), want, `${what}: approved, not posted yet`);
    await post(id);
    t.deepEqual(
      await shown(id),
      want.map(([debit, note]) => [
        debit,
        note && `${String(note).split(' ')[0]} posted`,
      ]),
      `${what}: posted, in the past and without a value`
    );
  };

  test(`${method}: setup`, async () => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    await fyo.singles.InventorySettings!.setAndSync('valuationMethod', method);
    await fyo.doc.getNewDoc('Location', { name: 'Quay' }).sync();
    await fyo.doc
      .getNewDoc('Party', {
        name: 'Khach',
        role: 'Both',
        defaultAccount: accountName('131'),
      })
      .sync();
  });

  test(`${method}: the note says what the signed lines do, with earlier drafts counted`, async (t) => {
    const mend = await left('Tra');
    await posted(await draft('PurchaseReceipt', 3, 'Tra', 2, 10000));
    // 2 on hand, worth -3,930. With the 10 in, 12 are worth 96,070.
    await through(
      t,
      '10 in at 10,000, then 1 out',
      [
        await draft('PurchaseReceipt', 4, 'Tra', 10, 10000),
        await draft('Shipment', 5, 'Tra', 1),
      ],
      method === 'FIFO'
        ? [
            [100000, null],
            [0, 'MADE_UP'],
          ]
        : [
            [100000, null],
            [8006, null],
          ]
    );
    await mend();
    t.end();
  });

  test(`${method}: goods that make up for it in the same batch have the note`, async (t) => {
    const mend = await left('Che');
    await through(
      t,
      '2 in at 10,000, then 1 out',
      [
        await draft('PurchaseReceipt', 3, 'Che', 2, 10000),
        await draft('Shipment', 4, 'Che', 1),
      ],
      [
        [20000, null],
        [0, 'BELOW_ZERO -3930'],
      ]
    );
    await mend();
    t.end();
  });

  test(`${method}: an approved batch of other goods is not costed for the note`, async (t) => {
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Ca phe',
        rate: fyo.pesa(30000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    await posted(await draft('PurchaseReceipt', 1, 'Ca phe', 50, 10000));
    const mend = await left('Cacao');
    const docs = [];
    for (let i = 0; i < 3; i++)
      docs.push(await draft('Shipment', 5, 'Ca phe', 1));
    const id = await ask(docs);
    await approve(id);
    const real = valuation.pendingStockEntriesOf;
    let costed = 0;
    Object.defineProperty(valuation, 'pendingStockEntriesOf', {
      configurable: true,
      enumerable: true,
      value: (doc: Any) => (costed++, real(doc)),
    });
    try {
      t.deepEqual(
        (await shown(id)).map((r) => r[1]),
        [null, null, null],
        'no note'
      );
      t.equal(
        costed,
        0,
        'and no document costed, though other goods were below 0'
      );
    } finally {
      Object.defineProperty(valuation, 'pendingStockEntriesOf', {
        configurable: true,
        enumerable: true,
        value: real,
      });
    }
    await mend();
    t.end();
  });

  test(`${method}: where valuation refuses a draft, nothing is said and all opens`, async (t) => {
    await fyo.doc
      .getNewDoc('Item', {
        name: 'Duong',
        rate: fyo.pesa(30000),
        for: 'Both',
        trackItem: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
    const receipt = await posted(
      await draft('PurchaseReceipt', 1, 'Duong', 10, 10000)
    );
    const back = (await receipt.getReturnDoc()) as Any;
    await back.set('date', parseCalendarDate('2026-03-06'));
    await back.items[0].set('quantity', -5);
    await back.sync();
    const id = await ask([back]);
    await approve(id);
    // Its goods are sold before it posts: the return can't have them now.
    await posted(await draft('Shipment', 5, 'Duong', 8));
    const refused = await valuation.pendingStockEntriesOf(back).then(
      () => null,
      (err: Error) => err.name
    );
    t.equal(refused, 'ValidationError', 'valuation refuses the return');
    const own = (await serializeStockDocument(
      fyo,
      await fyo.doc.getDoc(back.schemaName, back.name)
    )) as Any;
    t.equal(own.status, 'Draft', 'the draft is given all the same');
    t.notOk('costsNothing' in own, 'without a note');
    t.deepEqual(
      (await shown(id)).map((r) => r[1]),
      [null],
      'and the approved batch opens, without one'
    );
    t.end();
  });

  test(`${method}: cleanup`, async () => {
    delete process.env.PACIOLI_APPROVER_TOKEN;
    await fyo.close();
  });
}
