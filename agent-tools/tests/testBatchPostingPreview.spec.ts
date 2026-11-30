/**
 * Pacioli (#21, lead core2-task r11 item 7, `team-2c0a0aef…`): each batch
 * item stores what its document posts (its posting preview), projected in
 * the batch's posting order; the batch hash (v: 2) signs the previews; the
 * summary reads them (exact, no `partial`); the gate refuses an item that
 * posts differently than previewed. Batches requested before (v: 1) verify
 * and post as before.
 *
 * Synthetic VND companies (TT133). All names and figures are made up
 * (shared rule 9).
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { postingContentHash } from 'models/posting/postingContent';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  batchHashOf,
  decideBatch,
  describeBatch,
  getBatch,
  getBatchItems,
  PostingLine,
} from '../batches';
import { formatUnits, parseUnits, ZERO } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { canonical } from '../store';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-preview-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = { agentId: 'preview-agent', reason: 'posting preview test' };
let seq = 0;
const day = (d: string) => new Date(`${d}T00:00:00`);

function tools(fyo: Fyo) {
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `preview-${tool}-${++seq}`,
      ...who,
      ...input,
    });
  const request = async (docs: Doc[]) =>
    await write('request_batch_approval', {
      documents: docs.map((d) => ({ schemaName: d.schemaName, name: d.name })),
    });
  const approve = async (id: string) =>
    await decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      APPROVER_TOKEN
    );
  const post = async (docs: Doc[]) => {
    const req = await request(docs);
    await approve(req.batch.id);
    return await write('submit_batch', { batchId: req.batch.id });
  };
  return { read, write, request, approve, post };
}

/** What a document posted, normalised like a preview. */
async function postedLines(fyo: Fyo, name: string): Promise<PostingLine[]> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const by = new Map<string, Any>();
  for (const r of rows) {
    const key = `${r.account}\u0000${r.party ?? ''}`;
    const x = by.get(key) ?? {
      account: r.account,
      party: r.party || null,
      debit: ZERO,
      credit: ZERO,
    };
    x.debit += parseUnits(fyo.pesa(r.debit).round(0)) ?? ZERO;
    x.credit += parseUnits(fyo.pesa(r.credit).round(0)) ?? ZERO;
    by.set(key, x);
  }
  return [...by.values()]
    .filter((x) => x.debit !== ZERO || x.credit !== ZERO)
    .sort((a, b) =>
      a.account === b.account
        ? (a.party ?? '').localeCompare(b.party ?? '')
        : a.account.localeCompare(b.account)
    )
    .map((x) => ({
      account: x.account,
      party: x.party,
      debit: formatUnits(x.debit),
      credit: formatUnits(x.credit),
    }));
}

async function draftStock(
  fyo: Fyo,
  schemaName: 'PurchaseReceipt' | 'Shipment',
  date: string,
  quantity: number,
  rate: number
) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: schemaName === 'Shipment' ? 'Khách Thử' : 'NCC Thử',
    date: day(date),
  });
  await doc.append('items', {
    item: 'Ốc Thử',
    location: 'Kho Thử',
    quantity,
    rate: fyo.pesa(rate),
  });
  await doc.sync();
  return doc;
}

async function masters(fyo: Fyo, method: 'FIFO' | 'MovingAverage') {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.singles.InventorySettings!.setAndSync({ valuationMethod: method });
  await fyo.doc.getNewDoc('Location', { name: 'Kho Thử' }).sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Ốc Thử',
      rate: fyo.pesa(300000),
      for: 'Both',
      trackItem: true,
      incomeAccount: accountName('5111'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC Thử',
      role: 'Supplier',
      defaultAccount: accountName('331'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách Thử',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
}

for (const method of ['FIFO', 'MovingAverage'] as const) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  setupVnTestFyo(fyo, `${__filename}-${method}`, { fiscalYear: 2026 });
  const { read, request, approve, write, post } = tools(fyo);

  test(`${method}: a receipt, then two shipments of one item crossing lots, and a payment, in one batch: posted without a stale refusal, each as previewed`, async (t) => {
    await masters(fyo, method);
    const r1 = await draftStock(
      fyo,
      'PurchaseReceipt',
      '2026-10-01',
      5,
      100000
    );
    t.deepEqual(
      [(await post([r1])).posted],
      [1],
      'the opening receipt: 5 at 100,000'
    );

    const r2 = await draftStock(
      fyo,
      'PurchaseReceipt',
      '2026-10-02',
      5,
      200000
    );
    const s1 = await draftStock(fyo, 'Shipment', '2026-10-03', 4, 300000);
    const s2 = await draftStock(fyo, 'Shipment', '2026-10-03', 4, 300000);
    const pay = fyo.doc.getNewDoc('Payment', {
      party: 'Khách Thử',
      date: day('2026-10-03'),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: accountName('131'),
      paymentAccount: accountName('1111'),
      amount: fyo.pesa(500000),
    });
    await pay.sync();
    const req = await request([r2, s1, s2, pay]);
    const shown = await read('get_batch_approval', {
      id: req.batch.id,
      checkCurrent: true,
    });
    t.deepEqual(
      [shown.effectiveStatus, shown.summary.partial, shown.summary.balanced],
      ['pending', [], true],
      'every item current; the summary exact (no partial) and balanced'
    );
    const items = await getBatchItems(fyo, req.batch.id);
    const cogs = (i: number) =>
      Number(
        items[i].posting!.find((l) => l.account === accountName('632'))
          ?.debit ?? 0
      );
    const expected =
      method === 'FIFO'
        ? [400000, 100000 + 3 * 200000] // 4 of the 100,000 lot; 1 + 3 of 200,000
        : [600000, 600000]; // 10 for 1,500,000: 150,000 each
    t.deepEqual(
      [cogs(1), cogs(2)],
      expected,
      `previews in posting order: ${expected.join(
        ', '
      )} (the second shipment after the first and the receipt)`
    );
    await approve(req.batch.id);
    const out = await write('submit_batch', { batchId: req.batch.id });
    t.deepEqual(
      [out.posted, out.complete, out.stoppedAt ?? null],
      [4, true, null],
      'all four posted, none stale'
    );
    for (const [i, doc] of [r2, s1, s2, pay].entries()) {
      t.deepEqual(
        await postedLines(fyo, doc.name!),
        items[i].posting,
        `${doc.name}: what posted equals its preview`
      );
    }
  });

  if (method === 'FIFO') {
    test('the summary is exact for a payment with a write-off; a write-off account changed after approval stops it, naming the item and the account, and a new request posts', async (t) => {
      await fyo.doc
        .getNewDoc('Item', {
          name: 'Dịch vụ Thử',
          rate: fyo.pesa(100000),
          for: 'Both',
          incomeAccount: accountName('5113-05'),
        })
        .sync();
      const inv = fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Khách Thử',
        date: day('2026-10-05'),
      });
      await inv.append('items', {
        item: 'Dịch vụ Thử',
        quantity: 1,
        rate: fyo.pesa(100000),
      });
      await inv.sync();
      const posted = await post([inv]);
      t.equal(
        posted.posted,
        1,
        `an invoice of 100,000 posted ${JSON.stringify(posted.stoppedAt ?? '')}`
      );
      await fyo.singles.AccountingSettings!.setAndSync({
        writeOffAccount: accountName('811'),
      });
      const pay = fyo.doc.getNewDoc('Payment', {
        party: 'Khách Thử',
        date: day('2026-10-06'),
        paymentType: 'Receive',
        paymentMethod: 'Cash',
        account: accountName('131'),
        paymentAccount: accountName('1111'),
        amount: fyo.pesa(100000),
        writeoff: fyo.pesa(1000),
      });
      await pay.append('for', {
        referenceType: 'SalesInvoice',
        referenceName: inv.name,
        amount: fyo.pesa(100000),
      });
      await pay.sync();
      const req = await request([pay]);
      const shown = await read('get_batch_approval', { id: req.batch.id });
      t.deepEqual(
        [
          shown.summary.partial,
          shown.summary.accounts.find(
            (a: Any) => a.account === accountName('811')
          )?.debit,
        ],
        [[], '1000.00'],
        'exact: the write-off on 811 is in the summary (it was "not itemised")'
      );
      await approve(req.batch.id);
      await fyo.singles.AccountingSettings!.setAndSync({
        writeOffAccount: accountName('64227'),
      });
      const out = await write('submit_batch', { batchId: req.batch.id });
      t.equal(out.posted, 0, 'nothing posted');
      t.deepEqual(
        [out.stoppedAt?.code, out.stoppedAt?.details?.field],
        ['APPROVAL_STALE', 'name'],
        "APPROVAL_STALE, with field 'name' as the gate's other refusals"
      );
      const msg = String(out.stoppedAt?.error ?? '');
      t.ok(
        msg.includes(
          `Payment ${pay.name} posts differently than approved in batch ${req.batch.id}: `
        ) &&
          /approved, .* now\./.test(msg) &&
          msg.includes('request the batch again'),
        `names the item and the first differing account, approved vs now: ${msg}`
      );
      t.ok(
        msg.includes(accountName('64227')) || msg.includes(accountName('811')),
        'the account is the write-off account (811 → 64227)'
      );
      const again = await post([pay]);
      t.deepEqual(
        [again.posted, again.complete],
        [1, true],
        'a new request takes a fresh preview and posts'
      );
      t.ok(
        (await postedLines(fyo, pay.name!)).some(
          (l) => l.account === accountName('64227') && l.debit === '1000.00'
        ),
        'with the write-off on 64227'
      );
    });

    test('a v1 batch (requested before previews) verifies, is approved and posts unchanged, with no preview check; its hash is v1 exactly', async (t) => {
      const je = fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: day('2026-10-07'),
      });
      await je.append('accounts', {
        account: accountName('1111'),
        debit: fyo.pesa(5000),
      });
      await je.append('accounts', {
        account: accountName('711'),
        credit: fyo.pesa(5000),
      });
      await je.sync();
      const req = await request([je]);
      // As a batch requested before #21 r11 item 7 was stored: no
      // previews, the v1 hash.
      for (const i of await getBatchItems(fyo, req.batch.id)) {
        await fyo.db.update('AgentApprovalBatchItem', {
          name: i.id,
          posting: null,
        } as Any);
      }
      const items = await getBatchItems(fyo, req.batch.id);
      const v1 = createHash('sha256')
        .update(
          canonical({
            v: 1,
            action: 'submit',
            items: items.map((i) => ({
              schemaName: i.schemaName,
              name: i.name,
              contentHash: i.contentHash,
            })),
          })
        )
        .digest('hex');
      t.equal(
        batchHashOf(items),
        v1,
        'without previews the hash is v1, byte for byte'
      );
      await fyo.db.update('AgentApprovalBatch', {
        name: req.batch.id,
        batchHash: v1,
      } as Any);
      const shown = await read('get_batch_approval', {
        id: req.batch.id,
        checkCurrent: true,
      });
      t.deepEqual(
        [shown.effectiveStatus, shown.integrity.ok],
        ['pending', true],
        'it verifies'
      );
      await approve(req.batch.id);
      const out = await write('submit_batch', { batchId: req.batch.id });
      t.deepEqual([out.posted, out.complete], [1, true], 'and posts');
    });

    test("a preview edited outside Pacioli doesn't verify", async (t) => {
      const je = fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: day('2026-10-08'),
      });
      await je.append('accounts', {
        account: accountName('1111'),
        debit: fyo.pesa(7000),
      });
      await je.append('accounts', {
        account: accountName('711'),
        credit: fyo.pesa(7000),
      });
      await je.sync();
      const req = await request([je]);
      const [item] = await getBatchItems(fyo, req.batch.id);
      await fyo.db.update('AgentApprovalBatchItem', {
        name: item.id,
        posting: JSON.stringify(
          item.posting!.map((l) =>
            l.debit === '7000.00' ? { ...l, debit: '700.00' } : l
          )
        ),
      } as Any);
      const shown = await read('get_batch_approval', { id: req.batch.id });
      t.deepEqual(
        [shown.effectiveStatus, shown.integrity.ok],
        ['invalid', false],
        'its documents no longer hash to the batch hash: invalid'
      );
    });

    test("the list's quick check shows a stock document stale after a back-dated posting (verifier-2 r35, B1)", async (t) => {
      const r = await draftStock(
        fyo,
        'PurchaseReceipt',
        '2026-10-10',
        4,
        50000
      );
      await post([r]);
      const shp = await draftStock(fyo, 'Shipment', '2026-10-12', 2, 300000);
      const req = await request([shp]);
      const quick = async () =>
        (
          await describeBatch(fyo, (await getBatch(fyo, req.batch.id))!, {
            checkCurrent: 'quick',
          })
        ).notCurrent ?? [];
      t.deepEqual(await quick(), [], 'current at first (its rows unchanged)');
      // Outside the batch: a shipment dated before it takes the head lot (B1).
      const back = await draftStock(fyo, 'Shipment', '2026-10-11', 2, 300000);
      await post([back]);
      t.deepEqual(
        (await quick()).map((x: Any) => x.name),
        [shp.name],
        'the quick list check re-applies it and flags it, its rows untouched'
      );
    });

    test("a document's posting content hash doesn't include its till session", async (t) => {
      const inv = fyo.doc.getNewDoc('SalesInvoice', {
        party: 'Khách Thử',
        date: day('2026-10-09'),
      });
      await inv.append('items', {
        item: 'Dịch vụ Thử',
        quantity: 1,
        rate: fyo.pesa(100000),
      });
      const before = postingContentHash(inv);
      await inv.set('tillSession', 'TILL-9999');
      t.equal(postingContentHash(inv), before, 'the same hash');
    });
  }

  test(`cleanup ${method}`, async () => {
    await fyo.close();
  });
}
