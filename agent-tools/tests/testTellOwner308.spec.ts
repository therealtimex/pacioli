/**
 * Issue 308, head 2: the owner turns the morning message on, wider, narrower
 * and off (`tellOwner` of POST /api/approvals/settings).
 *
 * - What is open when the owner starts to hear of a kind is set aside: at the
 *   start, with a wider choice only for what it adds, and after a time off.
 * - The owner's act, recorded; no Delegate, no agent.
 * - A choice that can't be read counts as off, and the answer says so.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import { withDbTransaction } from 'models/dbTransaction';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { openBefore, setTellOwner } from '../controls/tellOwnerSetting';
import { invokeAgentTool } from '../invoke';
import { OWNER_NOTICE } from '../ownerNotices';
import { approvalsPostingGate } from '../postingGate';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return */
type Any = any;
const TOKEN = 'test-approver-token-308-tell-owner';
const BY = {
  approverId: 'Sample Owner',
  approverKind: 'human' as const,
  reason: 'Chosen on Control findings',
};
const morning = (day: number) =>
  pinClock(`2026-12-${String(day).padStart(2, '0')}T08:30:00Z`);
morning(1);

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const write = async (tool: string, input: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `tell308-${tool}-${++seq}`,
      agentId: 'tell308',
      reason: '308 test',
      ...input,
    })
  ).result as Any;
const settings = async (method: 'GET' | 'POST', body?: unknown) =>
  (
    (await handleApprovalsRequest(
      {
        method,
        action: 'settings',
        query: {},
        body,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as { payload: Any }
  ).payload;
const now = async () => (await settings('GET')).settings.tellOwner as Any;
const choose = async (tellOwner: Any, by: Any = {}) => {
  try {
    const p = await settings('POST', { tellOwner, ...BY, ...by });
    if (p.success !== false) return p.tellOwnerRequest as Any;
    const { code, details } = p;
    return { code, field: details?.field, reason: details?.reason };
  } catch (e) {
    const { code, details } = e as Any;
    return { code, field: details?.field, reason: details?.reason };
  }
};
const take = () => write('take_new_findings');
/** The day's report, confirmed: its number of findings, or its status. */
async function told() {
  const r = await take();
  if (r.status !== 'report') return r.status as string;
  await write('confirm_owner_told', { report: r.report });
  return r.findings as number;
}
const states = async () =>
  ((await fyo.db.getAllRaw(OWNER_NOTICE, { fields: ['state'] })) as Any[])
    .map((r) => r.state as string)
    .sort();
const actions = async () =>
  (
    (await fyo.db.getAllRaw('ApproverAction', {
      fields: ['detail'],
      filters: { action: 'set_tell_owner' },
    })) as Any[]
  ).map((a) => JSON.parse(a.detail as string) as Any);
async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...BY },
    TOKEN
  );
  await write('submit_document', { schemaName, name });
}
/** One bill entered twice, both drafts beside one posted. */
async function twice(rate: string) {
  const names: string[] = [];
  for (let i = 0; i < 2; i++)
    names.push(
      (
        await write('create_draft_purchase_invoice', {
          party: 'TO One',
          date: '2026-12-01',
          supplierReference: `R-${rate}`,
          items: [{ item: 'TO Service', quantity: 1, rate, tax: null }],
        })
      ).name as string
    );
  await post('PurchaseInvoice', names[0]);
  return names;
}
const entry = async (debit: string) =>
  await post(
    'JournalEntry',
    (
      await write('create_draft_journal_entry', {
        date: '2026-12-01',
        entryType: 'Journal Entry',
        userRemark: 'x',
        lines: [
          { account: 'Cost of Goods Sold', debit },
          { account: 'Cash', credit: debit },
        ],
      })
    ).name as string
  );

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Tell Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'TO One', role: 'Supplier' });
  await write('create_item', {
    name: 'TO Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

test('off at first; the owner turns it on, and what is open isn’t told', async (t) => {
  t.deepEqual(await now(), {
    what: 'off',
    language: null,
    unreadable: false,
    last: null,
    lookedDay: null,
    setAside: 0,
  });
  await twice('100.00');
  t.deepEqual(
    await choose(
      { what: 'paidTwice', language: 'en' },
      { approverKind: 'delegate' }
    ),
    { code: 'OWNER_ONLY', field: 'approverKind', reason: undefined }
  );
  t.equal(
    (await choose({ what: 'paidTwice' })).field,
    'tellOwner.language',
    'the first time it needs a language'
  );
  t.equal((await now()).what, 'off', 'both changed nothing');
  t.deepEqual(await states(), []);

  const on = await choose({ what: 'paidTwice', language: 'en' });
  t.equal(on.changed, true);
  t.equal(on.setAside, 1);
  t.deepEqual(await states(), ['before']);
  t.equal((await now()).what, 'paidTwice');
  t.deepEqual(await actions(), [
    { from: 'off', to: 'paidTwice', language: 'en', setAside: 1 },
  ]);
  const waits = await now();
  t.deepEqual([waits.lookedDay, waits.setAside], [null, 1], 'no agent looked');
  t.equal(await told(), 'nothing', 'a year of old findings is no news');
  const looked = await now();
  t.deepEqual(
    [looked.lookedDay, looked.setAside],
    ['2026-12-01', 1],
    'an agent looked; the number stays until a message is confirmed'
  );

  const same = await choose({ what: 'paidTwice' });
  t.deepEqual(same, { changed: false, actionId: null, setAside: 0 });
  t.equal((await actions()).length, 1, 'the same again records nothing');
});

test('the open company goes on saving its settings', async (t) => {
  const doc = await fyo.doc.getDoc('SystemSettings');
  await doc.setAndSync('displayPrecision', 3);
  t.equal((await now()).what, 'paidTwice');
});

test('wider: only what it adds is set aside, a new double bill is still told', async (t) => {
  morning(2);
  await entry('55.00');
  await twice('200.00');
  const all = await choose({ what: 'all', language: 'vi' });
  t.ok(all.setAside >= 1, 'the entry');
  const aside = (await states()).filter((s) => s === 'before').length;
  t.equal(aside, 1 + all.setAside, 'and not the bill');
  const r = await take();
  t.equal(r.findings, 1, 'the bill entered twice since');
  t.match(r.message, /R-200\.00/);
  t.match(r.message, /hóa đơn/i, 'in the language chosen now');
  t.equal((await now()).setAside, 1 + all.setAside, 'both numbers');
  await write('confirm_owner_told', { report: r.report });
  const { last, setAside } = await now();
  t.equal(setAside, 0, 'said until the first confirmed message');
  t.deepEqual([last.day, last.things, last.confirmed], ['2026-12-02', 1, true]);
  morning(3);
  await entry('66.00');
  t.equal(await told(), 1, 'a new entry is told now');
});

test('narrower, or another language: nothing is set aside', async (t) => {
  t.equal((await choose({ what: 'paidTwice' })).setAside, 0);
  t.equal((await now()).language, 'vi', 'the language stays');
  pinClock('2026-12-03T10:00:00Z');
  const other = await choose({ what: 'paidTwice', language: 'en' });
  t.equal(
    (await now()).lookedDay,
    '2026-12-03',
    'the earlier look still counts'
  );
  t.deepEqual([other.changed, other.setAside], [true, 0]);
});

test('off for a while: what came isn’t told, what was told and got worse is', async (t) => {
  morning(4);
  const [, copy] = await twice('300.00');
  t.equal(await told(), 1);
  morning(5);
  await twice('400.00');
  t.equal((await take()).status, 'report', 'given, and nobody confirms it');
  t.equal((await now()).last.confirmed, false);
  const off = await choose({ what: 'off' });
  t.deepEqual([off.changed, off.setAside], [true, 0]);
  t.equal((await now()).language, null);
  morning(6);
  t.equal(await told(), 'off');
  await twice('500.00');
  await post('PurchaseInvoice', copy);
  const on = await choose({ what: 'paidTwice', language: 'en' });
  t.equal(on.setAside, 1, 'only what the owner was never told of');
  t.ok((await states()).includes('given'), 'nobody confirmed that one');
  const waits = await now();
  t.deepEqual(
    [waits.last.confirmed, waits.lookedDay, waits.setAside],
    [false, null, 1],
    'earlier looks don’t count'
  );
  morning(7);
  const again = await take();
  t.equal(again.findings, 2, 'the unconfirmed one and the worse one');
  t.match(again.message, /R-300\.00/);
  t.match(again.message, /1 more new finding: 1 bill/);
  t.notOk(/R-500/.test(again.message), 'not the one that came meanwhile');
  await write('confirm_owner_told', { report: again.report });
  await twice('600.00');
  morning(8);
  t.equal(await told(), 1, 'and from then on what is new');
});

test('a choice that can’t be read is off, and the owner can choose again', async (t) => {
  await fyo.db.update('SystemSettings', { tellOwner: '{"what":"x"}' } as Any);
  const read = await now();
  t.deepEqual([read.what, read.unreadable], ['off', true]);
  t.equal(await told(), 'off');
  const off = await choose({ what: 'off' });
  t.equal(off.changed, true, 'off is a choice here');
  t.deepEqual(
    (await actions()).filter((a) => a.from === 'unreadable'),
    [{ from: 'unreadable', to: 'off', language: null, setAside: 0 }]
  );
  t.equal((await now()).unreadable, false);
  const doc = await fyo.doc.getDoc('SystemSettings');
  await doc.setAndSync('displayPrecision', 2);
  t.equal((await now()).what, 'off', 'the open settings know it too');
});

test('changed meanwhile, or the books can’t be read: refused, nothing changed', async (t) => {
  const choice = { what: 'paidTwice', language: 'en' } as const;
  const before = await openBefore(fyo, choice);
  await choose({ what: 'all', language: 'en' });
  try {
    await setTellOwner(fyo, choice, before, BY);
    t.fail('not refused');
  } catch (e) {
    t.equal((e as Any).details.reason, 'tell_owner_changed');
  }
  t.equal((await now()).what, 'all');
  await choose({ what: 'off' });

  const kept = await states();
  const free = await openBefore(fyo, choice);
  try {
    await withDbTransaction(fyo, async () => {
      await setTellOwner(fyo, choice, free, BY);
      throw new Error('another setting of the same save');
    });
  } catch (e) {
    t.match((e as Error).message, /another setting/);
  }
  t.equal((await now()).what, 'off', 'undone with the rest of its save');
  t.deepEqual(await states(), kept);
  const doc = await fyo.doc.getDoc('SystemSettings');
  await doc.setAndSync('displayPrecision', 4);
  t.equal((await now()).what, 'off', 'the open settings forgot it too');

  const rows = await states();
  const real = fyo.db.getAllRaw.bind(fyo.db);
  const log = console.error;
  console.error = () => undefined;
  const failing = async (schemaName: string, options: Any) => {
    if (schemaName === 'PaymentFor') throw new Error('made up');
    return await real(schemaName, options);
  };
  (fyo.db as Any).getAllRaw = failing;
  const refused = await choose(choice);
  await fyo.db.update('SystemSettings', {
    tellOwner: '{"what":"all","language":"en"}',
  } as Any);
  const narrower = await choose(choice);
  const off = await choose({ what: 'off' });
  (fyo.db as Any).getAllRaw = real;
  console.error = log;
  t.equal(refused.reason, 'findings_not_read');
  t.deepEqual(
    [narrower.changed, off.changed],
    [true, true],
    'less, or nothing, can always be chosen'
  );
  t.equal((await now()).what, 'off');
  t.deepEqual(await states(), rows);

  morning(9);
  await choose(choice);
  console.error = () => undefined;
  (fyo.db as Any).getAllRaw = failing;
  t.equal((await take()).status, 'notChecked');
  (fyo.db as Any).getAllRaw = real;
  console.error = log;
  t.equal((await now()).lookedDay, null, 'a check that failed is no look');
  await take();
  t.equal((await now()).lookedDay, '2026-12-09');
});

test('teardown', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
});
