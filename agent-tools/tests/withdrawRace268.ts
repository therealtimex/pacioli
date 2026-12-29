/* eslint-disable @typescript-eslint/unbound-method, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 268, run as a process of its own by testWithdrawRace268: one program
 * with a company file open. It reads a command from each line and answers with
 * one line. `hold` stops it between what it reads and what it writes, until
 * the next line is `go`. `outside` is the fault that the spec has to see: it
 * reads before the transaction that writes.
 */
import { DatabaseManager } from 'backend/database/manager';
import Database from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { createInterface } from 'readline';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { withdrawApproval } from '../withdraw';

type Any = any;
const TOKEN = process.env.PACIOLI_APPROVER_TOKEN!;
let file = '';
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const nextLine = async () => String((await lines.next()).value ?? '');
const say = (value: unknown) =>
  process.stdout.write(`RESULT ${JSON.stringify(value)}\n`);
const hold = async () => {
  say('held');
  if ((await nextLine()) !== 'go') throw new Error('go was expected');
};

/** What the gate does beyond its own check. */
let atGate: null | ((check: () => Promise<Any>) => Promise<Any>) = null;
const gate = {
  ...approvalsPostingGate,
  check: (request: Any, fyo: Any) => {
    const check = async () => await approvalsPostingGate.check(request, fyo);
    return atGate ? atGate(check) : check();
  },
} as Any;
let fyo = getTestFyo({ postingGate: gate });
/** What the statements go through. */
let manager: Any;
const connect = DatabaseManager.prototype.connectToDatabase;
DatabaseManager.prototype.connectToDatabase = async function (...args) {
  // eslint-disable-next-line @typescript-eslint/no-this-alias
  manager = this;
  return await connect.apply(this, args);
};
const open = async (of: string) => {
  file = of;
  fyo = getTestFyo({ postingGate: gate });
  await initializeInstance(of, false, 'us', fyo);
};
const tool = async (name: string, input: Any, key: string) =>
  (
    (await invokeAgentTool(fyo, name, {
      ...{ idempotencyKey: `race268-${key}-abcdefgh`, agentId: 'agent-1' },
      ...{ reason: 'test', ...input },
    })) as Any
  ).result;
const outcome = (act: Promise<unknown>) =>
  act.then(
    () => 'done',
    (e: Any) => {
      const { reason, coreCode } = e.details ?? {};
      return [e.code ?? e.name, reason ?? coreCode].filter(Boolean).join(' ');
    }
  );

async function make(of: string) {
  file = of;
  const options = {
    ...{ companyName: 'Race Co', bankName: 'Bank', country: 'United States' },
    fiscalYearStart: '2026-01-01',
  };
  await setupInstance(
    file,
    await resolveSetupWizardOptions(fyo, options as Any),
    fyo
  );
  const leaf = async (rootType: string) =>
    (
      await fyo.db.getAllRaw('Account', {
        ...{ fields: ['name'], orderBy: 'name', order: 'asc' },
        filters: { rootType, isGroup: false } as Any,
      })
    )[0].name as string;
  await tool('create_party', { name: 'Buyer', role: 'Customer' }, 'party');
  await tool(
    'create_item',
    {
      ...{ name: 'Service', for: 'Both', itemType: 'Service', tax: null },
      incomeAccount: await leaf('Income'),
      expenseAccount: await leaf('Expense'),
    },
    'item'
  );
  const items = [{ item: 'Service', quantity: 2, rate: '100.00', tax: null }];
  const { name } = await tool(
    'create_draft_sales_invoice',
    { party: 'Buyer', date: '2026-03-02', items },
    'draft'
  );
  const asked = await tool(
    'request_approval',
    { schemaName: 'SalesInvoice', name },
    'ask'
  );
  const { id } = asked.approval;
  await decideApproval(
    fyo,
    id,
    {
      ...{ decision: 'approve', approverId: 'human-1', reason: 'ok' },
      approverKind: 'human',
    } as Any,
    TOKEN
  );
  await fyo.close();
  return { name, id };
}

/** Another journal mode for a file that nobody has open. */
function journal(of: string, mode: string) {
  const db = new Database(of);
  const now: unknown = db.pragma(`journal_mode = ${mode}`, { simple: true });
  db.close();
  return now;
}

const post = (name: string, key = 'post') =>
  outcome(tool('submit_document', { schemaName: 'SalesInvoice', name }, key));
const withdraw = (id: string) =>
  outcome(
    withdrawApproval(
      fyo,
      id,
      { approverId: 'human-1', approverKind: 'human', reason: 'wrong' },
      'owner'
    )
  );

/** Posts, held once its gate has answered. */
async function heldPost(name: string, isOutside: boolean) {
  if (!isOutside) {
    atGate = async (check) => {
      const answer = await check();
      await hold();
      return answer;
    };
    return await post(name);
  }
  let answer: Any;
  atGate = async (check) => {
    answer = await check();
    throw new Error('asked before');
  };
  await post(name, 'before');
  await hold();
  atGate = () => Promise.resolve(answer);
  return await post(name);
}

/** Withdraws, held once it has read that the document isn't posted. */
async function heldWithdraw(id: string, name: string, isOutside: boolean) {
  const read = fyo.db.getAllRaw.bind(fyo.db);
  const isIt = (schemaName: string, options: Any) =>
    schemaName === 'SalesInvoice' && options?.fields?.[0] === 'submitted';
  const asked = { fields: ['submitted'], filters: { name } };
  const before = isOutside ? await read('SalesInvoice', asked) : null;
  if (before) await hold();
  let isHeld = false;
  fyo.db.getAllRaw = (async (schemaName: string, options: Any) => {
    if (!isIt(schemaName, options)) return await read(schemaName, options);
    if (before) return before;
    const rows = await read(schemaName, options);
    if (!isHeld) await hold();
    isHeld = true;
    return rows;
  }) as Any;
  return await withdraw(id);
}

const state = async () => {
  const [sale] = await fyo.db.getAllRaw('SalesInvoice', {
    fields: ['submitted'],
  });
  const all = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action'],
  })) as Any[];
  const events = (await fyo.db.getAllRaw('AgentApprovalEvent', {
    fields: ['code'],
  })) as Any[];
  return {
    posted: Boolean(sale.submitted),
    withdrawn: all.filter((x) => x.action === 'approval_withdrawn').length,
    events: events.filter((x) => x.code === 'WITHDRAWN').length,
    ledger: (await fyo.db.getAllRaw('AccountingLedgerEntry')).length,
  };
};

/**
 * Does it, and copies the file with its journal before each write, and at the
 * end: what a server that was killed there would leave. `places` counts them,
 * and of those that are the same the first one is given.
 */
async function copies(act: () => Promise<string>, to: string) {
  const all = new Map<string, string>();
  let places = 0;
  const copy = () => {
    const its = ['', '-journal', '-wal']
      .filter((end) => fs.existsSync(file + end))
      .map((end) => ({ end, data: fs.readFileSync(file + end) }));
    const hash = createHash('sha256');
    for (const { end, data } of its) hash.update(end).update(data);
    const key = hash.digest('hex');
    places++;
    if (all.has(key)) return;
    const folder = path.join(to, String(places));
    fs.mkdirSync(folder, { recursive: true });
    for (const { end, data } of its)
      fs.writeFileSync(path.join(folder, `c.db${end}`), data);
    all.set(key, path.join(folder, 'c.db'));
  };
  const isWrite = /^\s*(insert|update|delete|savepoint|release|commit)/i;
  manager.db.knex.on('query', ({ sql }: Any) => {
    if (isWrite.test(String(sql))) copy();
  });
  const done = await act();
  copy();
  return { done, places, all: [...all.values()] };
}

async function run([does, ...args]: string[]): Promise<unknown> {
  const [a, b, c] = args;
  if (does === 'make') return await make(a);
  if (does === 'open') return await open(a);
  if (does === 'journal') return journal(a, b);
  if (does === 'close') return await fyo.close();
  if (does === 'state') return await state();
  if (does === 'post') return await post(a, b);
  if (does === 'withdraw') return await withdraw(a);
  if (does === 'heldPost') return await heldPost(a, b === 'outside');
  if (does === 'heldWithdraw') return await heldWithdraw(a, b, c === 'outside');
  if (does === 'copyPost') return await copies(() => post(a), b);
  if (does === 'copyWithdraw') return await copies(() => withdraw(a), b);
  throw new Error(`not known: ${does}`);
}

async function main() {
  say('ready');
  for (let line = await nextLine(); line; line = await nextLine()) {
    say((await run(line.split(' '))) ?? null);
    atGate = null;
  }
  process.exit(0);
}
main().catch((error) => {
  process.stderr.write(`${String((error as Error).stack)}\n`);
  process.exit(1);
});
