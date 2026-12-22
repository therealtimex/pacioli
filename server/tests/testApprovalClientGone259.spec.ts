/**
 * Issue 259: approving a large batch takes minutes, and a browser or a proxy
 * can give up before the answer. The approval goes on, the next reading says
 * what was decided, and the same decision sent again starts nothing. Over
 * HTTP; names and amounts are made up.
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import * as trial from 'agent-tools/postingTrial';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { startServer } from 'server/app';
import { companyFyo } from 'server/companies';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OWNER = 'gone259-owner-approver-key-QRSTUVWXYZqrstuvwxyz01';
const DOCUMENTS = 12;

test('259: a client that gives up while an approval runs reads the true state after', async (t) => {
  const keys = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'];
  const own = keys.map((k) => process.env[k]);
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN =
    'gone259-agent-token-QRSTUVWXYZqrstuvw';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gone259-'));
  const running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'p.books.db'),
    newCompany: {
      companyName: 'Sample Batch Co (synthetic)',
      country: 'United States',
    },
  } as Any);
  const module = trial as unknown as Record<string, Any>;
  const tries = module.assertApprovedBatchPosts;
  try {
    const fyo = companyFyo()!;
    let seq = 0;
    const tool = async (name: string, input: Any) =>
      (
        await invokeAgentTool(fyo, name, {
          idempotencyKey: `gone259-${++seq}-abcdef`,
          agentId: 'agent-1',
          reason: 'test',
          ...input,
        })
      ).result as Any;
    const leaf = async (rootType: string) =>
      (
        (await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false } as Any,
          orderBy: 'name',
        })) as Any[]
      )[0].name as string;
    const [expense, income] = [await leaf('Expense'), await leaf('Income')];
    const documents: Any[] = [];
    for (let i = 0; i < DOCUMENTS; i++)
      documents.push({
        schemaName: 'JournalEntry',
        name: (
          await tool('create_draft_journal_entry', {
            date: new Date().toISOString().slice(0, 10),
            lines: [
              { account: expense, debit: '5.00' },
              { account: income, credit: '5.00' },
            ],
          })
        ).name,
      });
    const { batch } = await tool('request_batch_approval', { documents });

    const headers = {
      authorization: `Bearer ${OWNER}`,
      'content-type': 'application/json',
    };
    const body = JSON.stringify({
      decision: 'approve',
      approverId: 'Owner Example',
      approverKind: 'human',
      reason: 'checked',
    });
    const url = `${running.url}/api/approvals/${batch.id}`;
    // The client leaves as the trial starts.
    let started = 0;
    let leave: () => void = () => undefined;
    const left = new Promise<void>((done) => {
      leave = done;
    });
    module.assertApprovedBatchPosts = async (...args: unknown[]) => {
      started++;
      if (started === 1) {
        request.destroy();
        await left;
      }
      return tries(...args);
    };
    let answered = false;
    const request = http.request(`${url}/decide`, { method: 'POST', headers });
    request.on('response', () => {
      answered = true;
    });
    request.on('error', () => undefined);
    request.on('close', () => leave());
    request.end(body);
    await left;

    const read = await fetch(url, { headers });
    const state = ((await read.json()) as Any).batch;
    t.deepEqual(
      [answered, read.status, state.status],
      [false, 200, 'approved'],
      'no answer came, and the next reading says approved'
    );
    const again = await fetch(`${url}/decide`, {
      method: 'POST',
      headers,
      body,
    });
    const answer = (await again.json()) as Any;
    t.deepEqual(
      [again.status, answer.replayed, started],
      [200, true, 1],
      'the same decision again is answered; the posting isn’t tried again'
    );
    const rows = await fyo.db.getAllRaw('AccountingLedgerEntry');
    t.equal(rows.length, 0, 'and nothing has posted yet');
  } finally {
    module.assertApprovedBatchPosts = tries;
    await running.close();
    fs.rmSync(dir, { recursive: true, force: true });
    keys.forEach((k, i) => {
      if (own[i] === undefined) delete process.env[k];
      else process.env[k] = own[i];
    });
  }
});
