/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 303: a large batch is read a document at a time, so others are answered
 * in between. Who changes or posts one of its documents meanwhile waits until
 * the read has ended, so no answer shows some of it before and some after.
 * Synthetic.
 */
import { AsyncResource } from 'async_hooks';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { runInCompany } from 'agent-tools/companyContext';
import { invokeAgentTool } from 'agent-tools/invoke';
import { giveMoments, oneByOne } from 'agent-tools/moments';
import { inOneTurn, serialized } from 'agent-tools/writeQueue';
import fs from 'fs';
import { DatabaseHandler } from 'fyo/core/dbHandler';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companies, mainCompany } from '../companies';

type Any = any;
const OWNER = 'owner-token-for-a-batch-read-whole-0123456789';
const AGENT = 'agent-token-for-a-batch-read-whole-0123456789';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-read-whole-'));
const saved = { ...process.env };
const by = { approverId: 'owner', approverKind: 'human', reason: 'a test' };
const MANY = 40;
let running: RunningServer;
let keys = 0;

/** Code of nobody's request: it has no company and no place in a queue. */
const nobody = new AsyncResource('nobody');
const outside = <T>(fn: () => T): T => nobody.runInAsyncScope(fn);
const later = (ms: number) => new Promise((done) => setTimeout(done, ms));

const call = async (
  method: string,
  at: string,
  key: string,
  body?: Any
): Promise<string> => {
  const res = await fetch(`${running.url}${at}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (res.status >= 300)
    throw new Error(`${at} ${res.status} ${text.slice(0, 300)}`);
  return text;
};
const write = async (name: string, input: Any): Promise<Any> =>
  JSON.parse(
    await call('POST', `/api/agent-tools/${name}`, AGENT, {
      agentId: 'agent',
      reason: 'issue 303',
      idempotencyKey: `read-whole-303-${++keys}`,
      ...input,
    })
  ).result;
const entry = (i: number) => ({
  date: '2026-06-05',
  referenceNumber: `W${i}`,
  userRemark: 'A made-up fee',
  lines: [
    { account: '6422', debit: '1000' },
    { account: '4111', credit: '1000' },
  ],
});
const sale = (rate: number) => ({
  party: 'Khách Mẫu',
  date: '2026-06-05',
  items: [{ item: 'Trà pha', quantity: 1, rate: String(rate), tax: null }],
});
type Drafts = { id: string; names: string[] };
async function asked(n: number, schemaName = 'JournalEntry'): Promise<Drafts> {
  const names: string[] = [];
  for (let i = 0; i < n; i++)
    names.push(
      schemaName === 'JournalEntry'
        ? (await write('create_draft_journal_entry', entry(i))).name
        : (await write('create_draft_sales_invoice', sale(1000 + i))).name
    );
  const documents = names.map((name) => ({ schemaName, name }));
  const { batch } = await write('request_batch_approval', { documents });
  return { id: batch.id, names };
}
const decided = (id: string) =>
  call('POST', `/api/approvals/${id}/decide`, OWNER, {
    decision: 'approve',
    ...by,
  });
const page = (id: string) =>
  call('GET', `/api/approvals/${id}?snapshots=1`, OWNER);
const tool = (id: string) =>
  call('POST', '/api/agent-tools/get_batch_approval', AGENT, {
    id,
    includeItems: true,
    checkCurrent: true,
  });
const READS: [string, (id: string) => Promise<string>][] = [
  ['the page', page],
  ['the tool', tool],
];

test('303: a company with a large batch, and another', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: {
      companyName: 'Quán Trà',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any,
  });
  await call('POST', '/api/companies', OWNER, {
    id: 'other',
    companyName: 'Quán Cà Phê',
    country: 'Vietnam',
    ...by,
  });
  t.equal(companies().length, 2);
  await write('create_party', { name: 'Khách Mẫu', role: 'Customer' });
  const accounts = (await mainCompany()
    .fyo()!
    .db.getAllRaw('Account', {
      fields: ['name', 'accountNumber'],
    })) as { name: string; accountNumber: string }[];
  const account = (n: string) =>
    accounts.find((a) => a.accountNumber === n)!.name;
  await write('create_item', {
    name: 'Trà pha',
    for: 'Both',
    itemType: 'Service',
    tax: null,
    incomeAccount: account('5113'),
    expenseAccount: account('6422'),
    rate: '1000',
  });
});

test('303: one after another, in their order', async (t) => {
  let running = 0;
  const seen: number[] = [];
  const out = await oneByOne([3, 1, 2], async (n) => {
    seen.push(++running);
    await later(n);
    running--;
    return n * 10;
  });
  t.deepEqual(out, [30, 10, 20], 'each in its place');
  t.deepEqual(seen, [1, 1, 1], 'never two at once');
});

test('303: a read of many documents gives moments all along', async (t) => {
  const { id } = await asked(MANY);
  for (const [what, read] of READS) {
    const quiet = await read(id);
    const { touching } = DatabaseHandler;
    let since = 0;
    let most = 0;
    let moments = 0;
    DatabaseHandler.touching = (...args) => {
      most = Math.max(most, ++since);
      return touching?.(...args);
    };
    giveMoments(0, () => {
      moments++;
      since = 0;
      return Promise.resolve();
    });
    const now = await read(id);
    giveMoments(30, null);
    DatabaseHandler.touching = touching;
    t.ok(moments > MANY, `${what}: ${moments} moments`);
    t.ok(most < MANY / 2, `${what}: at most ${most} statements in one go`);
    t.equal(now, quiet, `${what}: the same answer, byte for byte`);
  }
});

test('303: a change during a read waits for its end', async (t) => {
  const { id, names } = await asked(16, 'SalesInvoice');
  const its = companies()
    .find((c) => c.id === 'other')!
    .approverToken()!;
  let changes = 0;
  for (const [what, read] of READS) {
    let moments = 0;
    giveMoments(0, () => Promise.resolve(void moments++));
    await read(id);
    const all = moments;
    // From its first moment to its last ones.
    const wrong: string[] = [];
    const places = [1, 0.25, 0.5, 0.7, 0.8, 0.9, 0.95].map((part, i) =>
      i ? Math.floor(all * part) : 1
    );
    for (const place of places) {
      giveMoments(30, null);
      const before = await read(id);
      const ends: string[] = [];
      let change: Promise<unknown> = Promise.resolve();
      let other: Promise<unknown> = Promise.resolve();
      moments = 0;
      giveMoments(0, () => {
        if (++moments !== place) return Promise.resolve();
        return outside(async () => {
          const name = names[changes++ % names.length];
          change = write('update_draft_invoice', {
            schemaName: 'SalesInvoice',
            name,
            ...sale(2000 + changes),
          }).then(() => ends.push('change'));
          other = call('GET', '/api/view/company', its).then(() =>
            ends.push('other')
          );
          // Time enough for the change, if it didn't wait.
          await later(30);
        });
      });
      const during = await read(id).finally(() => ends.push('read'));
      giveMoments(30, null);
      await Promise.all([change, other]);
      const after = await read(id);
      const at = `${what}, at ${place} of ${all}`;
      if (during !== before) wrong.push(`${at}: not as before`);
      if (after === before) wrong.push(`${at}: the change isn't there`);
      if (ends.indexOf('change') < ends.indexOf('read'))
        wrong.push(`${at}: ${ends.join(', ')}`);
      if (place < all / 2 && ends[0] !== 'other')
        wrong.push(`${at}, the other company: ${ends.join(', ')}`);
    }
    t.deepEqual(wrong, [], `${what}: ${places.length} changes`);
  }
});

test('303: posted during a read, all of it or nothing', async (t) => {
  for (const [what, read] of READS) {
    const { id } = await asked(5);
    await decided(id);
    const before = await read(id);
    let moments = 0;
    let posting: Promise<unknown> = Promise.resolve();
    giveMoments(0, () => {
      if (++moments === 3)
        outside(() => {
          posting = write('submit_batch', { batchId: id });
        });
      return later(1).then(() => undefined);
    });
    const during = await read(id);
    giveMoments(30, null);
    await posting;
    t.equal(during, before, `${what}: as before it`);
    const posted = (await read(id)).match(/"posted":\{/g) ?? [];
    t.equal(posted.length, 5, `${what}: after it, all five`);
  }
});

test('303: decided and posted while a read waits for its turn', async (t) => {
  for (const [what, read] of READS) {
    const { id } = await asked(3);
    const main = mainCompany();
    let end = () => undefined as void;
    const act = runInCompany(main, () =>
      serialized(() => new Promise<void>((done) => (end = done)))
    );
    const reading = read(id);
    await later(100);
    // One act for both, next in the queue behind the read.
    const deciding = runInCompany(main, () =>
      inOneTurn(async () => {
        const { status } = await handleApprovalsRequest(
          {
            method: 'POST',
            id,
            action: 'decide',
            body: { decision: 'approve', ...by },
            headers: { authorization: `Bearer ${OWNER}` },
          } as Any,
          { getFyo: () => main.fyo() }
        );
        await invokeAgentTool(main.fyo()!, 'submit_batch', {
          agentId: 'agent',
          reason: 'issue 303',
          idempotencyKey: `read-whole-303-${++keys}`,
          batchId: id,
        });
        return status;
      })
    );
    end();
    await act;
    const text = await reading;
    t.equal(await deciding, 200);
    const answer = JSON.parse(text);
    const batch = answer.batch ?? answer.result;
    const posted = batch.items.filter((i: Any) => i.posted).length;
    t.deepEqual([batch.status, posted], ['pending', 0], `${what}: as it was`);
    const now = JSON.parse(await read(id));
    const items = (now.batch ?? now.result).items as Any[];
    t.ok(
      items.every((i) => i.posted),
      `${what}: then all posted`
    );
  }
});

test('303: closed', async (t) => {
  await running.close();
  for (const key of Object.keys(process.env))
    if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});
