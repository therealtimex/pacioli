/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: Month end asks whether goods that went back are those of a debit
 * note. When its approver could answer that already, it says who it was, and
 * when. With the posting gate. Synthetic (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { makeCredential } from '../../server/credentials';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { approvalsPostingGate } from '../postingGate';
import { closeAll, TOKEN } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

type Any = any;
type By = 'owner' | 'named' | 'delegate';
const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
const YES = {
  decision: 'approve',
  approverId: 'Chủ',
  approverKind: 'human',
  reason: 'thử',
} as const;

/** 4 at 100,000 and 4 at 120,000; the bill is for 4 and 2. */
async function start() {
  let isOn = false;
  const g: Any = await goods('FIFO', 'tt133', {
    ...approvalsPostingGate,
    check: (r: Any, f: Any) =>
      isOn
        ? approvalsPostingGate.check(r, f)
        : Promise.resolve({ allow: true, ref: 'setup' }),
  } as Any);
  const item = await g.item();
  const lines = [100_000, 120_000].map((rate) => ({ item, quantity: 4, rate }));
  const { name: receipt } = await g.receive(lines, '2026-12-01');
  const [, dear] = (await g.fyo.doc.getDoc(P, receipt)).items;
  const bill = await g.post(
    PI,
    {
      party: 'NCC',
      date: day('2026-12-02'),
      account: g.acc('331'),
      backReference: receipt,
    },
    lines.map((l, i) => ({
      ...l,
      quantity: i ? 2 : 4,
      account: g.acc('3389'),
      tax: VAT,
    }))
  );
  const post = async (schemaName: string, name: string) =>
    (
      await g.fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true })
    ).submit();
  return {
    /** Drafts, both dated the same day: only their posting has an order. */
    back: async () =>
      (
        await g.write('draft_stock_return', {
          against: { schemaName: P, name: receipt },
          lines: [{ line: dear.name, quantity: 2 }],
          date: '2026-12-10',
        })
      ).name as string,
    note: async () =>
      (
        await g.write('create_draft_credit_note', {
          invoiceType: PI,
          invoice: bill.name,
          date: '2026-12-10',
          returnReason: 'trả lại',
          lines: [{ item, line: 1, quantity: 1 }],
        })
      ).name as string,
    post,
    approve: async (name: string, inBatch = false, by: By = 'owner') => {
      const its = { schemaName: PI, name };
      const lan =
        by === 'named'
          ? (
              await makeCredential(
                g.fyo,
                { kind: 'approver', fullName: 'Lan' },
                { ...YES, credential: 'owner' } as Any
              )
            ).credential.id
          : undefined;
      const yes = {
        ...YES,
        approverId: by === 'named' ? 'Lan' : YES.approverId,
        approverKind: by === 'delegate' ? 'delegate' : 'human',
      } as Any;
      isOn = true;
      if (inBatch) {
        const { batch } = await g.write('request_batch_approval', {
          documents: [its],
        });
        await decideBatch(g.fyo, batch.id, yes, TOKEN, lan);
        await g.write('submit_batch', { batchId: batch.id });
      } else {
        const { approval } = await g.write('request_approval', its);
        await decideApproval(g.fyo, approval.id, yes, TOKEN, lan);
        await g.write('submit_document', its);
      }
      isOn = false;
    },
    /** The other goods that Month end asks about. */
    asks: async () => {
      const { waitingNotes } = await g.read('get_period_close_check', {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      });
      const list = waitingNotes?.documents ?? [];
      return list.flatMap((x: Any) => x.others) as Any[];
    },
  };
}

for (const [inBatch, by] of [false, true].flatMap((x) =>
  (['owner', 'named', 'delegate'] as By[]).map((y) => [x, y] as const)
))
  test(`they had gone back when it was approved, ${by}${
    inBatch ? ', in a batch' : ''
  }`, async (t) => {
    const c = await start();
    const back = await c.back();
    await c.post(P, back);
    const name = await c.note();
    const from = Date.now();
    await c.approve(name, inBatch, by);
    const [other, ...more] = await c.asks();
    t.deepEqual([other?.name, more.length], [back, 0], 'it still asks');
    if (by === 'delegate') {
      t.notOk('approved' in other, 'a Delegate can’t know which goods left');
      await closeAll();
      return t.end();
    }
    const who = by === 'named' ? 'Lan' : 'Chủ';
    t.equal(other?.approved?.person, who, 'who, by name');
    const at = Date.parse(other?.approved?.decidedAt);
    t.ok(at >= from && at <= Date.now(), `when: ${new Date(at).toISOString()}`);
    await closeAll();
    t.end();
  });

test('they went back after it: its approver was not asked', async (t) => {
  const c = await start();
  const name = await c.note();
  await c.approve(name);
  const back = await c.back();
  await c.post(P, back);
  const [other] = await c.asks();
  t.equal(other?.name, back, 'it asks');
  t.notOk('approved' in other, 'with no name');
  await closeAll();
  t.end();
});

test('nobody approved it: no name either', async (t) => {
  const c = await start();
  const back = await c.back();
  await c.post(P, back);
  await c.post(PI, await c.note());
  const [other] = await c.asks();
  t.equal(other?.name, back, 'it asks');
  t.notOk('approved' in other, 'with no name');
  await closeAll();
  t.end();
});

test('close', closeAll);
