/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 268, section 7 of the plan, with a real server and file: an approval is
 * withdrawn, and the file is put back from a copy from before that. Names,
 * amounts and tokens are made up.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { withdrawApproval } from '../../agent-tools/withdraw';
import { companyFyo } from '../companies';
import { newCompanyHere } from '../companyCopyPlace';
import { WITHDRAWN_FILE } from '../withdrawnNote';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const OWNER = 'sample-approver-token-withdrawn-0123456789';
const AGENT = 'sample-agent-token-withdrawn-0123456789abcd';
const who = { approverId: 'Sample Owner', approverKind: 'human' as const };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-withdrawn-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const note = path.join(dir, WITHDRAWN_FILE);

let running: RunningServer | null = null;
const start = async () => {
  running = await startServer({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Sample Withdrawn Co', country: 'Vietnam' },
  });
};
const stop = async () => {
  await running?.close();
  running = null;
};
async function send(p: string, token: string, body: Any) {
  const res = await fetch(`${running!.url}${p}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Any };
}
let seq = 0;
const tool = (name: string, input: Any) =>
  send(`/api/agent-tools/${name}`, AGENT, {
    ...{ agentId: 'sample-agent', reason: 'synthetic test' },
    ...{ idempotencyKey: `withdrawn268-${++seq}-abcdefgh`, ...input },
  });
const made = async (name: string, input: Any) => {
  const { status, json } = await tool(name, input);
  if (status !== 200) throw new Error(`${name}: ${JSON.stringify(json)}`);
  return json.result;
};
const submit = (d: Any) => tool('submit_document', d);

test('268: a file put back from a backup, on a server', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  try {
    await start();
    const fyo = () => companyFyo()!;
    const leaf = async (rootType: string) =>
      (
        await fyo().db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false } as Any,
        })
      )[0].name as string;
    await made('create_party', { name: 'Cty Mẫu Hai', role: 'Customer' });
    await made('create_item', {
      ...{ name: 'Dịch vụ mẫu', for: 'Both', itemType: 'Service', tax: null },
      incomeAccount: await leaf('Income'),
      expenseAccount: await leaf('Expense'),
    });
    const approved = async (rate: string) => {
      const { name } = await made('create_draft_sales_invoice', {
        ...{ party: 'Cty Mẫu Hai', date: '2026-06-05' },
        items: [{ item: 'Dịch vụ mẫu', quantity: 1, rate, tax: null }],
      });
      const d = { schemaName: 'SalesInvoice', name: name as string };
      const { approval } = await made('request_approval', d);
      const { status } = await send(
        `/api/approvals/${approval.id as string}/decide`,
        OWNER,
        { ...who, decision: 'approve', reason: 'synthetic test' }
      );
      t.equal(status, 200, 'approved');
      return { d, id: approval.id as string };
    };
    const one = await approved('1000000');
    const other = await approved('2000000');
    await stop();
    fs.copyFileSync(dbPath, `${dbPath}.copy`);

    await start();
    t.notOk(fs.existsSync(note), 'no note before a withdrawal');
    await withdrawApproval(
      fyo(),
      one.id,
      { ...who, reason: 'wrong customer' },
      'owner'
    );
    t.ok(fs.existsSync(note), 'and one after it');
    if (process.platform !== 'win32')
      t.equal(fs.statSync(note).mode & 0o777, 0o600, 'for this user only');
    t.notOk(fs.readFileSync(note, 'utf8').includes(OWNER), 'without the key');
    await stop();

    const putBack = () => {
      for (const end of ['-wal', '-shm'])
        fs.rmSync(`${dbPath}${end}`, { force: true });
      fs.copyFileSync(`${dbPath}.copy`, dbPath);
    };
    putBack();
    await start();
    const refused = await submit(one.d);
    t.equal(refused.status, 409);
    const said = JSON.stringify(refused.json);
    t.match(said, /APPROVAL_WITHDRAWN/, 'refused');
    t.match(said, /this company file was put back from a backup/);
    t.equal((await submit(other.d)).status, 200, 'the other one posts');
    await stop();

    // The control: another company made here, whose earlier note says nothing.
    putBack();
    await start();
    newCompanyHere('main');
    t.deepEqual(JSON.parse(fs.readFileSync(note, 'utf8')).withdrawn, []);
    t.equal((await submit(one.d)).status, 200, 'without the note it posts');
  } finally {
    await stop();
    for (const [k, v] of saved)
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});
