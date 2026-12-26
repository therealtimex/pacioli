/**
 * Issue 237: one journal entry's check reads only the calls that name it, its
 * drafter's newest entries and the ledger of its own accounts. It must say
 * what the read of the whole year says (a shared scope, which still reads
 * everything), whoever drafted the entries before and in whatever order their
 * rows are. A synthetic US company; every figure is made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
// First: the two files import each other.
import '../controls/findings';
import {
  journalScope,
  openJournalFindingsFor,
  originsOf,
} from '../controls/journal';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

pinClock('2026-12-10T10:00:00-08:00');
const LOADED = {
  Date: globalThis.Date,
  env: Object.fromEntries(
    ['PACIOLI_TEST_NOW', 'PACIOLI_TEST_CLOCK_OFFSET', 'NODE_OPTIONS'].map(
      (k) => [k, process.env[k]]
    )
  ),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-237-one';
const JE = 'JournalEntry';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `t237one-${++seq}`,
      agentId: 'clerk',
      reason: 'one entry',
      ...input,
    })
  ).result as Any;
async function approve(name: string, action?: string) {
  const more = action ? { action } : {};
  const req = await write('request_approval', {
    schemaName: JE,
    name,
    ...more,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'Odile Owner',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
}
async function draft(
  agentId: string,
  date: string,
  debit = 'Office Rent',
  credit = 'Creditors'
): Promise<string> {
  const je = await write('create_draft_journal_entry', {
    agentId,
    date,
    userRemark: 'made up',
    lines: [
      { account: debit, debit: '12.50' },
      { account: credit, credit: '12.50' },
    ],
  });
  return je.name as string;
}
async function posted(...args: Parameters<typeof draft>): Promise<string> {
  const name = await draft(...args);
  await approve(name);
  await write('submit_document', { schemaName: JE, name });
  return name;
}
async function cancelled(...args: Parameters<typeof draft>) {
  const name = await posted(...args);
  await approve(name, 'cancel');
  await write('cancel_document', { schemaName: JE, name });
}
const row = (schemaName: string, values: Record<string, unknown>) =>
  fyo.doc
    .getNewDoc(schemaName, {
      ...(schemaName === 'AgentImportRecord'
        ? { importedBy: 'x', source: 'made up', sourceKey: values.name }
        : { reason: 'made up', requestHash: values.name, request: '{}' }),
      ...values,
    } as Any)
    .sync();

/** The markers of one entry read alone, after comparing with the full read. */
async function same(t: test.Test, name: string, what: string) {
  const alone = await openJournalFindingsFor(fyo, name);
  const full = await openJournalFindingsFor(
    fyo,
    name,
    undefined,
    journalScope([name])
  );
  t.equal(JSON.stringify(alone), JSON.stringify(full), `${what}: the same`);
  return alone.flatMap((f) => f.markers ?? []);
}
const isNew = (markers: string[]) => markers.includes('UNUSUAL_PREPARER');

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'One Entry Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await posted('first', '2026-01-10');
  t.pass('ready');
});

test('the drafter’s year: none, one, the same day, over a year ago, tomorrow', async (t) => {
  const a = await draft('ann', '2026-06-10');
  t.ok(isNew(await same(t, a, 'no entry before')), 'a first entry');
  await posted('ann', '2026-06-10');
  t.ok(isNew(await same(t, a, 'one on the same day')), 'no earlier one');
  await posted('ann', '2026-12-11');
  t.ok(isNew(await same(t, a, 'one dated tomorrow')), 'a later one');
  await posted('ann', '2026-06-09');
  t.notOk(isNew(await same(t, a, 'one the day before')), 'seen before');
  // Their newest is over a year old by then, the one made before it isn't.
  const next = await draft('ann', '2027-06-20');
  t.notOk(isNew(await same(t, next, 'made out of order')), 'seen before');
  const far = await draft('first', '2027-01-10');
  t.notOk(isNew(await same(t, far, '365 days')), 'still in the year');
  const over = await draft('first', '2027-01-11');
  t.ok(isNew(await same(t, over, '366 days')), 'out of the year');
});

test('entries that look like the drafter’s and are not', async (t) => {
  const b = await draft('ben', '2026-07-20');
  await draft('ben', '2026-07-01');
  await cancelled('ben', '2026-07-02');
  t.ok(isNew(await same(t, b, 'a draft and a cancelled one')), 'none counts');
  // Imported: the import's record decides, not the call.
  const taken = await posted('ben', '2026-07-03');
  await row('AgentImportRecord', {
    name: 't237one-import',
    referenceType: JE,
    referenceName: taken,
  });
  t.ok(isNew(await same(t, b, 'an imported one')), 'nor an imported one');
  // An earlier call lists it: that call made it, not Ben's.
  const listedName = await posted('ben', '2026-07-04');
  await row('AgentToolCall', {
    name: 't237one-listed',
    tool: 'draft_accruals',
    agentId: 'other',
    status: 'completed',
    response: JSON.stringify({ drafts: [{ name: listedName }] }),
    completedAt: new Date('2026-01-01T00:00:00Z'),
  });
  t.ok(isNew(await same(t, b, 'one another call made')), 'nor that one');
  await same(t, listedName, 'the listed one itself');
  // More of them than are checked one by one, and a real one behind them.
  const real = await posted('ben', '2026-06-30');
  for (let i = 0; i < 7; i++) {
    const name = await posted('ben', '2026-07-05');
    await row('AgentImportRecord', {
      name: `t237one-import-${i}`,
      referenceType: JE,
      referenceName: name,
    });
  }
  t.notOk(isNew(await same(t, b, 'a real one behind seven')), 'it is found');
  await same(t, real, 'the real one');
});

test('two keys, a drafter who changed, rows of the same second', async (t) => {
  const c = await draft('cam', '2026-08-20');
  const d = await draft('dee', '2026-08-20');
  await posted('cam', '2026-08-01');
  t.notOk(isNew(await same(t, c, 'Cam')), 'Cam had one');
  t.ok(isNew(await same(t, d, 'Dee')), 'Dee had none');
  // Drafted by Dee's key, signed as a person's draft: the person's.
  const moved = await posted('dee', '2026-08-02');
  const [{ name: id }] = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: { referenceName: moved, action: 'submit' },
  })) as Any[];
  await fyo.db.update('AgentApproval', { name: id, draftedBy: 'Pia' } as Any);
  t.ok(isNew(await same(t, d, 'Dee, after it moved')), 'no longer Dee’s');
  const p = await posted('dee', '2026-08-21');
  const [{ name: pid }] = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: { referenceName: p, action: 'submit' },
  })) as Any[];
  await fyo.db.update('AgentApproval', { name: pid, draftedBy: 'Pia' } as Any);
  t.notOk(isNew(await same(t, p, 'Pia’s own')), 'the moved one is Pia’s');
  // Two that count, and every call finished in the same second.
  await posted('cam', '2026-08-03');
  const calls = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['name'],
    filters: { agentId: 'cam' },
  })) as Any[];
  const at = new Date('2026-08-05T00:00:00Z');
  for (const order of [calls, [...calls].reverse()]) {
    for (const { name } of order)
      await fyo.db.update('AgentToolCall', { name, completedAt: at } as Any);
    t.notOk(isNew(await same(t, c, 'the same second')), 'the same answer');
  }
});

test('names inside other names, and a name with signs of a pattern', async (t) => {
  const short = await draft('eli', '2026-09-20');
  for (const [i, name] of [`${short}0`, `X${short}`, short].entries())
    await row('AgentToolCall', {
      name: `t237one-near-${i}`,
      tool: 'draft_accruals',
      agentId: `near-${i}`,
      status: i === 2 ? 'failed' : 'completed',
      response: JSON.stringify({ documents: [name] }),
      completedAt: new Date('2026-01-01T00:00:00Z'),
    });
  t.ok((await same(t, short, 'near names')).length, 'still Eli’s own entry');
  // Names a company can give by its own number series.
  const odd = ['JV%1', 'JV_1', 'JV"1', 'JV\\1', "JV'1", 'BÚT-ĐỎ-1', 'jv-é/1'];
  for (const [i, name] of odd.entries())
    await row('AgentToolCall', {
      name: `t237one-odd-${i}`,
      tool: 'draft_accruals',
      agentId: `odd-${i}`,
      status: 'completed',
      response: JSON.stringify({ drafts: [{ name }] }),
      completedAt: new Date('2026-01-01T00:00:00Z'),
    });
  const all = await originsOf(fyo, odd.map((name) => ({ name })) as Any);
  for (const [i, name] of odd.entries()) {
    const alone = (await originsOf(fyo, [{ name }] as Any)).get(name);
    t.equal(alone?.drafter, `odd-${i}`, `${name} is found by itself`);
    t.deepEqual(alone, all.get(name));
  }
});

test('accounts and pairs: only its own ledger rows', async (t) => {
  const e = await draft('first', '2026-10-20', 'Travel Expenses', 'Creditors');
  const before = await same(t, e, 'a new pair');
  t.ok(before.includes('UNUSUAL_PAIR'), 'the pair is new');
  t.ok(before.includes('SELDOM_USED_ACCOUNT'), 'Travel is seldom used');
  // The account with others, then the pair itself, cancelled, then posted.
  await posted('first', '2026-10-01', 'Travel Expenses', 'Office Rent');
  t.ok((await same(t, e, 'another pair')).includes('UNUSUAL_PAIR'));
  await cancelled('first', '2026-10-02', 'Travel Expenses', 'Creditors');
  t.ok((await same(t, e, 'a cancelled one')).includes('UNUSUAL_PAIR'));
  const it = await posted(
    'first',
    '2026-10-03',
    'Travel Expenses',
    'Creditors'
  );
  t.notOk((await same(t, e, 'the pair')).includes('UNUSUAL_PAIR'), 'seen');
  t.ok((await same(t, it, 'the posted one')).includes('UNUSUAL_PAIR'));
  await posted('first', '2026-10-04', 'Travel Expenses', 'Creditors');
  t.notOk(
    (await same(t, e, 'three uses')).includes('SELDOM_USED_ACCOUNT'),
    'no longer seldom used'
  );
});

test('the rows read don’t grow with the calls and accounts of others', async (t) => {
  const e = await draft('first', '2026-11-20');
  const count = async () => {
    const real = fyo.db.getAllRaw.bind(fyo.db);
    const rows: Record<string, number> = {};
    fyo.db.getAllRaw = (async (schemaName: string, options: Any) => {
      const got = await real(schemaName, options);
      rows[schemaName] = (rows[schemaName] ?? 0) + got.length;
      return got;
    }) as typeof fyo.db.getAllRaw;
    try {
      await openJournalFindingsFor(fyo, e);
    } finally {
      delete (fyo.db as Any).getAllRaw;
    }
    return [rows.AgentToolCall, rows.AccountingLedgerEntry];
  };
  const before = await count();
  for (let i = 0; i < 30; i++)
    await row('AgentToolCall', {
      name: `t237one-many-${i}`,
      tool: 'draft_accruals',
      agentId: 'other',
      status: 'completed',
      response: JSON.stringify({ drafts: [{ name: `none-${i}` }] }),
      completedAt: new Date('2026-11-01T00:00:00Z'),
    });
  await posted('other', '2026-11-02', 'Travel Expenses', 'Sales');
  t.deepEqual(await count(), before, `calls and ledger rows: ${before.join()}`);
});

test('every entry of the file, alone and in full', async (t) => {
  const all = (await fyo.db.getAllRaw(JE, { fields: ['name'] })) as Any[];
  let differ = 0;
  let found = 0;
  for (const { name } of all) {
    const alone = await openJournalFindingsFor(fyo, name as string);
    const scope = journalScope([name as string]);
    const full = await openJournalFindingsFor(fyo, name, undefined, scope);
    if (JSON.stringify(alone) !== JSON.stringify(full)) differ++;
    if (alone.length) found++;
  }
  t.equal(differ, 0, `${all.length} entries read the same`);
  t.ok(found > 10, `${found} of them with something to say`);
});

test('teardown', async (t) => {
  await fyo.close();
  globalThis.Date = LOADED.Date;
  for (const [k, v] of Object.entries(LOADED.env))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
