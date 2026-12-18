/**
 * Issue 184, at the approval and the period lock. A stock draft approved and
 * then posted on a computer in another time zone posts on the day approved;
 * so does one an older version saved, approved before the update. And a
 * closed period holds a stock document by its day, in the old form and the
 * new.
 *
 * The spec sets its own time zones (process.env.TZ, put back after each).
 * All names and figures are made up (shared rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { setPeriodLock } from 'models/closing/periodLock';
import { getItem } from 'models/inventory/tests/helpers';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { storedCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { batchItemStates, decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-stock-dates-184';
const HUMAN = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const LA = 'America/Los_Angeles';
const HCM = 'Asia/Ho_Chi_Minh';
const RECEIPT = 'PurchaseReceipt';

async function knexOf(fyo: Fyo): Promise<Any> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

async function company(
  zone: string,
  run: (c: {
    fyo: Fyo;
    draft: (date: string) => Promise<string>;
    approve: (name: string) => Promise<void>;
    post: (name: string) => Promise<string>;
    /** The moment an older version stored for `date`, in this zone. */
    asBefore: (name: string, date: string) => Promise<void>;
    write: (tool: string, input: Any) => Promise<Any>;
  }) => Promise<void>
) {
  const was = process.env.TZ;
  const wasToken = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.TZ = zone;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let n = 0;
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `sd184-${tool}-${++n}`,
        agentId: 'sd-agent',
        reason: 'stock dates test',
        ...input,
      })
    ).result as Any;
  try {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'West Coast Test Co',
      fiscalYearStart: '2025-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc.getNewDoc('Location', { name: 'Shop' }).sync();
    await fyo.doc.getNewDoc('Item', getItem('Widget', 9)).sync();
    await write('create_party', { name: 'Reno Supply', role: 'Supplier' });
    await run({
      fyo,
      draft: async (date) =>
        (
          await write('create_draft_purchase_receipt', {
            party: 'Reno Supply',
            date,
            items: [
              { item: 'Widget', quantity: 10, location: 'Shop', rate: '5' },
            ],
          })
        ).name,
      approve: async (name) => {
        const asked = await write('request_approval', {
          schemaName: RECEIPT,
          name,
        });
        await decideApproval(fyo, asked.approval.id, HUMAN, TOKEN);
      },
      post: async (name) => {
        try {
          await write('submit_document', { schemaName: RECEIPT, name });
        } catch (err) {
          if (err instanceof AgentToolError) return err.code;
          throw err;
        }
        const of = { referenceType: RECEIPT, referenceName: name };
        const days = new Set<string | null>();
        for (const table of ['StockLedgerEntry', 'AccountingLedgerEntry'])
          for (const r of (await fyo.db.getAllRaw(table, {
            fields: ['date'],
            filters: of,
          })) as { date: string }[])
            days.add(storedCalendarDate(r.date));
        return [...days].join(' and ');
      },
      asBefore: async (name, date) => {
        const [y, m, d] = date.split('-').map(Number);
        await (
          await knexOf(fyo)
        )(RECEIPT)
          .where({ name })
          .update({ date: new Date(y, m - 1, d).toISOString() });
      },
      write,
    });
  } finally {
    await fyo.close();
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
    if (wasToken === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = wasToken;
  }
}

test('a receipt of 1 January, approved here or there, posts on 1 January', async (t) => {
  for (const [from, to] of [
    ['UTC', LA],
    [LA, 'Pacific/Honolulu'],
    [HCM, 'UTC'],
    [LA, LA],
  ])
    for (const where of ['before', 'after'])
      await company(from, async ({ draft, approve, post }) => {
        const name = await draft('2026-01-01');
        if (where === 'before') await approve(name);
        process.env.TZ = to;
        if (where === 'after') await approve(name);
        t.equal(
          await post(name),
          '2026-01-01',
          `saved in ${from}, posted in ${to}, approved ${where} the move`
        );
      });
  t.end();
});

for (const zone of [LA, 'UTC', HCM])
  test(`${zone}: an older version's draft, and the period lock`, async (t) => {
    await company(zone, async ({ fyo, draft, approve, post, asBefore }) => {
      const old = await draft('2026-01-10');
      await asBefore(old, '2026-01-10');
      await approve(old);
      t.equal(await post(old), '2026-01-10', 'posts on its day');

      // Approved first, so only the lock can refuse them.
      const drafts: [string, string, string][] = [];
      for (const date of ['2026-01-31', '2026-02-01'])
        for (const form of ['new', 'old']) {
          const name = await draft(date);
          if (form === 'old') await asBefore(name, date);
          await approve(name);
          drafts.push([name, date, form]);
        }
      await setPeriodLock(fyo, {
        lockDate: '2026-01-31',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'January closed for the test',
      });
      for (const [name, date, form] of drafts)
        t.equal(
          await post(name),
          date === '2026-01-31' ? 'PERIOD_LOCKED' : date,
          `dated ${date}, the ${form} form; January is closed`
        );
    });
    t.end();
  });

// lp1 (issue 215): a stock request asked for in one zone read "changed" in
// another, so every waiting stock batch went stale when the server's zone
// differed. The signed content holds the document's day.
test('a stock batch asked for in Ho Chi Minh City is current in Los Angeles, and posts on its day', async (t) => {
  await company(HCM, async ({ fyo, draft, write }) => {
    const names = [await draft('2026-01-15'), await draft('2026-01-16')];
    const { batch } = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: RECEIPT, name })),
    });
    process.env.TZ = LA;
    t.deepEqual(
      [...(await batchItemStates(fyo, batch.id)).values()],
      ['current', 'current'],
      'both read as asked'
    );
    await decideBatch(fyo, batch.id, HUMAN, TOKEN);
    const done = await write('submit_batch', { batchId: batch.id });
    t.equal(done.complete, true, 'the batch posts');
    const days = [];
    for (const name of names)
      for (const r of (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['date'],
        filters: { referenceType: RECEIPT, referenceName: name },
      })) as { date: string }[])
        days.push(storedCalendarDate(r.date));
    t.deepEqual(days, ['2026-01-15', '2026-01-16'], 'on the days asked');
  });
  t.end();
});
