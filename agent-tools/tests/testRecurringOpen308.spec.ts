/**
 * Issue 308: the periods of recurring documents that nobody billed or booked,
 * as a person sees them (recurring/openPeriods.ts), and their word on them
 * (controls/recurringAnswers.ts). Synthetic US company; days are counted back
 * from today, and what was done "then" gets its time by SQL.
 */
import { companyTodaySync } from 'models/companyTimeZone';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { addDays } from '../salesAcrossPeriods';
import { setOwnerApproverName } from '../selfApproval';
import { AGENT_TOOLS } from '../registry';
import { handleViewRequest } from '../viewHttp';
import { knexOf } from './dbFailures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-recurring-open-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
/** All there is to a recurring document for an agent. */
const RECURRING_TOOLS = [
  'create_recurring_template',
  'draft_due_recurring',
  'get_recurring_template',
  'list_recurring_templates',
  'redraft_recurring_period',
  'set_recurring_template_disabled',
  'update_recurring_template',
];
let seq = 0;
let today = '';
const ago = (days: number) => addDays(today, -days);
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `open-${tool}-${++seq}`,
      agentId: 'night-agent',
      reason: 'tidy up',
      ...input,
    })
  ).result as Any;
const fails = async (tool: string, input: Record<string, unknown>) => {
  try {
    await write(tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e as Any;
    throw e;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
};
const view = async (): Promise<Any[]> =>
  (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'recurring-open',
        params: {},
        query: {},
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.recurringOpen.templates;
const seen = async (name: string) =>
  (await view()).find((x) => x.template === name) ?? null;
/** [period, why] of a template. */
const open = async (name: string) =>
  ((await seen(name))?.open ?? []).map((o: Any) => [o.period, o.why]);
const answer = async (id: string, body: Record<string, unknown>) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      body: { approverId: 'human-1', approverKind: 'human', ...body },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
const say = (body: Record<string, unknown>) =>
  answer('recurring-period-answer', body);
const sql = async (table: string, where: Any, set: Any) =>
  (await knexOf(fyo))(table).where(where).update(set);
const at = (day: string) => `${day}T12:00:00.000Z`;

/** The latest change of a template was made then. */
const changedThen = async (name: string, day: string) => {
  const [last] = await (await knexOf(fyo))('AuditRecord')
    .where({ targetName: name })
    .whereNot({ source: 'create_recurring_template' })
    .orderBy('created', 'desc')
    .limit(1);
  await sql('AuditRecord', { name: last.name }, { created: at(day) });
};

let made = 0;
/** A weekly template from `from` days ago, made then. */
async function template(
  from: number,
  extra: Any = {},
  body: Any = {},
  madeOn = from
) {
  const name = `T${++made}`;
  await write('create_recurring_template', {
    ...{ name, documentType: 'SalesInvoice', frequency: 'weekly' },
    startDate: ago(from),
    body: {
      party: 'Buyer',
      items: [{ item: 'Retainer', quantity: 1, rate: '100.00', tax: null }],
      ...body,
    },
    ...extra,
  });
  await sql('AuditRecord', { targetName: name }, { created: at(ago(madeOn)) });
  return name;
}
const draftDue = (name: string, asOf = today) =>
  write('draft_due_recurring', { asOf, templates: [name] });
const draftedThen = (name: string, day: string) =>
  sql('RecurringRun', { parent: name }, { at: at(day) });

test('a US company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Open Periods Co',
    fiscalYearStart: `${new Date().getFullYear()}-01-01`,
  });
  await setupInstance(':memory:', options, fyo);
  today = companyTodaySync(fyo);
  await write('create_party', { name: 'Buyer', role: 'Customer' });
  await write('create_party', { name: 'Maker', role: 'Supplier' });
  await write('create_item', {
    ...{ name: 'Retainer', for: 'Both', itemType: 'Service', tax: null },
    ...{ incomeAccount: 'Service', expenseAccount: 'Cost of Goods Sold' },
  });
  t.deepEqual(await view(), [], 'no templates: nothing');
});

test('due, and nobody drafted it: after three days', async (t) => {
  const name = await template(16);
  t.deepEqual(
    await open(name),
    [
      [ago(16), 'notRun'],
      [ago(9), 'notRun'],
    ],
    'not the one of two days ago'
  );
  const done = await draftDue(name);
  t.equal(done.drafted.length, 3);
  t.deepEqual(await open(name), [], 'drafted today');
  const late = await template(4);
  const onDay = await template(3);
  t.deepEqual(await open(late), [[ago(4), 'notRun']], 'four days');
  t.deepEqual(await open(onDay), [], 'three days: not yet');
  const back = await template(60, {}, {}, 1);
  t.deepEqual(await open(back), [], 'made yesterday for the past: not yet');
});

test('skipped: at once, with its code; a draft closes it', async (t) => {
  const name = await template(8);
  const account = (disabled: boolean) =>
    fyo.db.update('Account', { name: 'Service', disabled } as Any);
  await account(true);
  const { skipped } = await draftDue(name, ago(8));
  t.equal(skipped.length, 1, JSON.stringify(skipped[0] ?? null));
  const one = (await seen(name)).open;
  t.deepEqual(
    one.map((o: Any) => [o.period, o.why, o.cause]),
    [[ago(8), 'skipped', { is: 'account', about: 'Service' }]]
  );
  await account(false);
  await write('redraft_recurring_period', { template: name, period: ago(8) });
  t.deepEqual(await open(name), [], 'drafted again');
});

test('an agent can’t quiet it: switched off, ended earlier, discarded', async (t) => {
  const off = await template(16);
  const before = await open(off);
  t.equal(before.length, 2);
  await write('set_recurring_template_disabled', { name: off, disabled: true });
  t.deepEqual(await open(off), before, 'switched off: the periods stay');
  const { stopped } = await seen(off);
  t.deepEqual(
    [stopped.how, stopped.day, stopped.agent, stopped.reason],
    ['switchedOff', today, 'night-agent', 'tidy up']
  );
  await write('set_recurring_template_disabled', {
    name: off,
    disabled: false,
  });
  t.deepEqual([await open(off), (await seen(off)).stopped], [before, null]);

  for (const change of [{ endDate: ago(16) }, { count: 1 }]) {
    const cut = await template(16);
    await write('update_recurring_template', { name: cut, ...change });
    t.deepEqual(await open(cut), before, JSON.stringify(change));
    const s = (await seen(cut)).stopped;
    t.deepEqual([s.how, s.lastDate], ['endedEarlier', ago(16)]);
    await write('update_recurring_template', {
      name: cut,
      ...{ endDate: null, count: null },
    });
    t.equal((await seen(cut)).stopped, null, 'put back');
  }

  const gone = await template(8);
  const { drafted } = await draftDue(gone, ago(8));
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: drafted[0].name,
  });
  t.deepEqual(await open(gone), [[ago(8), 'discarded']], 'its draft is gone');

  t.deepEqual(
    Object.keys(AGENT_TOOLS)
      .filter((x) => /recurring/.test(x))
      .sort(),
    RECURRING_TOOLS,
    'no tool deletes one: read a new one here before you add it'
  );
  const e = await fails('update_recurring_template', {
    name: off,
    startDate: today,
  });
  t.equal(e.code, 'VALIDATION_ERROR', 'nor moves its days');
});

test('ended earlier: asked until its end is back, or a person says yes', async (t) => {
  const set = (name: string, change: Any) =>
    write('update_recurring_template', { name, ...change });
  const asks = async (name: string) =>
    (await seen(name))?.stopped?.lastDate ?? null;
  const yes = async (name: string) => {
    const { auditRecord } = (await seen(name)).stopped;
    const r = await say({
      ...{ template: name, stopped: auditRecord },
      ...{ answer: 'dismissed', note: 'agreed' },
    });
    t.equal(r.status, 200, 'yes');
  };

  // Lengthening a part of the cut: eight of its twelve are still gone.
  const some = await template(2, { count: 12 });
  const day = (n: number) => ago(2 - 7 * (n - 1));
  for (const [count, ends] of [
    ...[[3, day(3)] as const, [4, day(4)] as const, [11, day(11)] as const],
    ...[[12, null] as const, [20, null] as const, [12, day(12)] as const],
    [20, null] as const,
  ]) {
    await set(some, { count });
    t.equal(await asks(some), ends, `${count} times`);
  }
  // Cut twice and nobody said yes to either: back to the first cut isn't enough.
  const two = await template(2, { count: 12 });
  for (const count of [6, 3, 8]) await set(two, { count });
  t.equal(await asks(two), day(8), 'eight of twelve, by way of six and three');
  const endless = await template(2);
  await set(endless, { endDate: ago(-10) });
  const { stopped } = await seen(endless);
  t.equal(stopped.lastDate, ago(-5));
  await set(endless, { endDate: ago(-17) });
  const then = (await seen(endless)).stopped;
  t.deepEqual(
    [then?.lastDate, then?.auditRecord],
    [ago(-12), stopped.auditRecord],
    'a week later: still asked, with the end of now'
  );

  // A yes is to the end as it was then; a further cut is a new question.
  await yes(endless);
  t.equal(await asks(endless), null, 'yes');
  await set(endless, { endDate: ago(-24) });
  t.equal(await asks(endless), null, 'longer than what they said yes to');
  await set(endless, { endDate: ago(-17) });
  t.equal(await asks(endless), ago(-12), 'cut again');
  await yes(endless);
  await set(endless, { endDate: ago(-10) });
  t.equal(await asks(endless), ago(-5), 'cut further');
  await set(endless, { endDate: ago(-17) });
  t.equal(await asks(endless), null, 'back to the one with a yes');

  // That it is off is one question; that it ends earlier, once on, another.
  const off = await template(2, { count: 12 });
  await set(off, { count: 3 });
  await write('set_recurring_template_disabled', { name: off, disabled: true });
  t.equal((await seen(off)).stopped.how, 'switchedOff');
  await yes(off);
  await set(off, { count: 4 });
  t.equal((await seen(off))?.stopped ?? null, null, 'off, with a yes');
  await write('set_recurring_template_disabled', {
    ...{ name: off, disabled: false },
  });
  t.equal(await asks(off), day(4), 'on: its end was never agreed');

  // An end far away is reckoned, not walked to.
  const far = await template(2);
  for (const y of ['9999', '2099', '2098'])
    await set(far, { endDate: `${y}-12-31` });
  const from = Date.now();
  t.ok((await asks(far))?.startsWith('2098-12-'), 'ends in 2098');
  t.ok(Date.now() - from < 1500, `read in ${Date.now() - from} ms`);
});

test('a draft that waits: nobody asked, asked, no, yes, posted', async (t) => {
  const name = await template(8);
  const { drafted } = await draftDue(name, ago(8));
  const of = { schemaName: 'SalesInvoice', name: drafted[0].name };
  t.deepEqual(await open(name), [], 'made today');
  await draftedThen(name, ago(4));
  t.deepEqual(await open(name), [[ago(8), 'notAsked']]);
  const decide = async (id: string, decision: 'approve' | 'reject') =>
    decideApproval(
      fyo,
      id,
      { decision, approverId: 'human-1', approverKind: 'human', reason: 'ok' },
      TOKEN
    );
  const first = await write('request_approval', of);
  t.deepEqual(await open(name), [], 'asked: it stands in the approvals');
  await decide(first.approval.id, 'reject');
  t.deepEqual(await open(name), [[ago(8), 'declined']], 'a no');
  await write('discard_draft', of);
  await write('redraft_recurring_period', { template: name, period: ago(8) });
  await draftedThen(name, ago(4));
  t.deepEqual(await open(name), [[ago(8), 'notAsked']], 'a new draft');
  const [run] = (await fyo.db.getAllRaw('RecurringRun', {
    fields: ['document'],
    filters: { parent: name },
  })) as Any[];
  of.name = run.document;
  const second = await write('request_approval', of);
  t.deepEqual(await open(name), [], 'asked again');
  await decide(second.approval.id, 'approve');
  t.deepEqual(await open(name), [[ago(8), 'notPosted']], 'yes, not posted');
  await write('submit_document', of);
  t.deepEqual(await open(name), [], 'posted');
  const undo = await write('request_approval', { ...of, action: 'cancel' });
  await decide(undo.approval.id, 'approve');
  await write('cancel_document', of);
  t.deepEqual(await open(name), [], 'and cancelled: a person approved that');
});

test('a person says that nothing is missing, and takes it back', async (t) => {
  const name = await template(16);
  const [[a], [b]] = await open(name);
  const why = 'The customer was closed that week';
  const no = { how: 'notNeeded', note: why };
  const log = async () =>
    JSON.stringify(
      (
        await invokeAgentTool(fyo, 'get_control_findings', {
          ...{ fromDate: ago(60), toDate: today },
        })
      ).result
    );
  const list = await log();
  const gone = await write('create_draft_sales_invoice', {
    ...{ party: 'Buyer', date: a },
    items: [{ item: 'Retainer', quantity: 1, rate: '1.00', tax: null }],
  });
  await sql('SalesInvoice', { name: gone.name }, { cancelled: 1 });
  const refusals: [string, Record<string, unknown>][] = [
    [
      'a cancelled document',
      { how: 'elsewhere', periods: [a], document: gone.name },
    ],
    ['a Delegate', { ...no, periods: [a], approverKind: 'delegate' }],
    ['no reason', { ...no, periods: [a], note: 'short' }],
    ['which of the two', { periods: [a], note: why }],
    ['one that isn’t open', { ...no, periods: [a, today] }],
    ['neither', no],
    ['no such document', { how: 'elsewhere', periods: [a], document: 'X-1' }],
    [
      'a document for two',
      { how: 'elsewhere', periods: [a, b], document: 'X' },
    ],
    ['nothing to take back', { periods: [a], note: why, answer: 'undone' }],
  ];
  // What the tests before this one recorded stays out of the count.
  const count = (table: string) => fyo.db.count(table);
  const rows = await count('ControlFindingAnswer');
  const acts = await count('ApproverAction');
  for (const [what, body] of refusals) {
    const r = await say({ template: name, answer: 'dismissed', ...body });
    t.notEqual(r.status, 200, `${what}: ${String(r.payload.error)}`);
  }
  t.equal(await count('ControlFindingAnswer'), rows, 'nothing recorded');
  t.equal(
    (await fails('answer_recurring_period', { template: name })).code,
    'FORBIDDEN',
    'no tool of an agent'
  );
  const yes = await say({
    ...{ template: name, answer: 'dismissed' },
    ...{ periods: [a, b], ...no },
  });
  t.equal(yes.status, 200, JSON.stringify(yes.payload));
  t.equal(await count('ApproverAction'), acts + 1, 'one act');
  t.equal(await count('ControlFindingAnswer'), rows + 2, 'two rows');
  const { result: listed } = await invokeAgentTool(
    fyo,
    'list_recurring_templates',
    { asOf: today }
  );
  const its = (listed as Any).templates.find((x: Any) => x.name === name);
  t.notOk(
    [its.nextDue, ...its.dueAsOf].some((d) => [a, b].includes(d)),
    'nor are they due in the agent’s list'
  );
  const now = await seen(name);
  t.deepEqual(
    [now.open, now.answered.map((x: Any) => [x.by, x.how, x.note])],
    [
      [],
      [
        ['human-1', 'notNeeded', why],
        ['human-1', 'notNeeded', why],
      ],
    ]
  );
  t.equal(await log(), list, 'the control log never meets it');
  const [row] = (await fyo.db.getAllRaw('ControlFindingAnswer', {
    fields: ['fingerprint'],
  })) as Any[];
  const other = await answer('control-finding-answer', {
    ...{ fromDate: ago(60), toDate: today, fingerprint: row.fingerprint },
    ...{ answer: 'undone', note: 'by the other way' },
  });
  t.equal(other.payload.code, 'NOT_FOUND', 'nor takes its answers');

  const behind = (
    (
      await invokeAgentTool(fyo, 'get_cash_forecast', {
        asOf: today,
        horizon: '13weeks',
      })
    ).result as Any
  ).recurring.behind.filter((x: Any) => x.template === name);
  t.notOk(
    behind.some((x: Any) => [a, b].includes(x.period)),
    'nor does the forecast wait for them'
  );
  const run = await draftDue(name);
  t.deepEqual(
    [run.drafted.length, run.answeredByPerson.map((x: Any) => x.period)],
    [1, [a, b]],
    'the agent drafts neither'
  );
  t.equal(
    (await fails('redraft_recurring_period', { template: name, period: a }))
      .code,
    'CONFLICT'
  );
  const back = await say({
    ...{ template: name, answer: 'undone' },
    ...{ periods: [a] },
  });
  t.equal(back.status, 200, JSON.stringify(back.payload));
  t.deepEqual(await open(name), [[a, 'notRun']], 'open again');

  // Two people, or two windows, at the same moment: one answer counts.
  const both = await Promise.all([
    say({ template: name, answer: 'dismissed', periods: [a], ...no }),
    say({
      ...{ template: name, answer: 'dismissed', periods: [a] },
      ...{ how: 'elsewhere', approverId: 'human-2' },
    }),
  ]);
  t.deepEqual(both.map((r) => r.status === 200).sort(), [false, true]);
  t.equal((await seen(name)).answered.length, 2, 'the other period, and one');
  await say({ template: name, answer: 'undone', periods: [a] });
  t.deepEqual(await open(name), [[a, 'notRun']], 'and one taking back is all');

  // One that had a draft: without the answer, a redraft would make another.
  const { drafted } = await draftDue(name);
  const first = drafted.find((x: Any) => x.period === a);
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: first.name,
  });
  t.deepEqual(await open(name), [[a, 'discarded']]);
  const redraft = { template: name, period: a };
  await say({ template: name, answer: 'dismissed', periods: [a], ...no });
  const refused = await fails('redraft_recurring_period', redraft);
  t.equal(refused.details?.reason, 'ANSWERED_BY_PERSON', refused.message);
  await say({ template: name, answer: 'undone', periods: [a] });
  await write('redraft_recurring_period', redraft);
  t.deepEqual(await open(name), [], 'taken back: drafted again');
});

test('while it is off nothing falls due', async (t) => {
  const name = await template(30);
  await write('set_recurring_template_disabled', { name, disabled: true });
  await changedThen(name, ago(20));
  await write('update_recurring_template', { name, count: 50 });
  await changedThen(name, ago(5));
  const days = (await open(name)).map(([d]: string[]) => d);
  t.deepEqual(days, [ago(30), ago(23)], 'up to the day it was switched off');
});

test('the owner’s own name, once it is set', async (t) => {
  const name = await template(8);
  const by = { approverId: 'human-1', approverKind: 'human' as const };
  const set = (value: string | null) =>
    setOwnerApproverName(fyo, { ...by, value, reason: 'synthetic' });
  const body = {
    ...{ template: name, periods: [ago(8)], answer: 'dismissed' },
    ...{ how: 'notNeeded', note: 'The customer was closed' },
  };
  await set('Sample Owner');
  const no = await say(body);
  t.equal(no.payload.code, 'APPROVER_NAME_MISMATCH', 'another name');
  t.deepEqual(await open(name), [[ago(8), 'notRun']], 'nothing recorded');
  t.equal((await say({ ...body, approverId: 'Sample Owner' })).status, 200);
  await set(null);
});

test('answered ones take no place among those that are drafted', async (t) => {
  const name = await template(100);
  const periods = (await open(name)).slice(0, 12).map(([d]: string[]) => d);
  const yes = await say({
    ...{ template: name, periods, answer: 'dismissed' },
    ...{ how: 'notNeeded', note: 'Billed before Pacioli was used' },
  });
  t.equal(yes.status, 200, JSON.stringify(yes.payload));
  const { drafted } = await draftDue(name);
  t.deepEqual(
    drafted.map((d: Any) => d.period),
    [ago(16), ago(9), ago(2)],
    'the twelve of one call are the others'
  );
});

test('it got another customer: a period is whose it was when it was due', async (t) => {
  for (const party of ['First', 'Second'])
    await write('create_party', { name: party, role: 'Customer' });
  await write('create_item', {
    ...{ name: 'Support', for: 'Both', itemType: 'Service', tax: null },
    ...{ incomeAccount: 'Service', expenseAccount: 'Cost of Goods Sold' },
  });
  const line = (item: string, rate: string) => [
    { item, quantity: 1, rate, tax: null },
  ];
  const items = line('Retainer', '100.00');
  const name = await template(16, {}, { party: 'First' });
  const whose = async () => {
    const o = await seen(name);
    return [
      ...[o.party, o.parties, o.each?.amount ?? null],
      o.open.map((p: Any) => [p.period, p.party]),
    ];
  };
  const [old, late] = [ago(16), ago(9)];
  t.deepEqual(await whose(), [
    ...['First', ['First'], '100.00'],
    [
      [old, 'First'],
      [late, 'First'],
    ],
  ]);
  const byHand = async (party: string, day: string) =>
    (await write('create_draft_sales_invoice', { party, date: day, items }))
      .name;
  const hand = [
    await byHand('First', ago(15)),
    await byHand('Second', ago(14)),
  ];
  await write('update_recurring_template', {
    ...{ name, body: { party: 'Second', items: line('Support', '300.00') } },
  });
  await changedThen(name, ago(12));
  t.deepEqual(await whose(), [
    // Not the same amount for both: none is said.
    ...['Second', ['First', 'Second'], null],
    [
      [old, 'First'],
      [late, 'Second'],
    ],
  ]);
  const [first, second] = (await seen(name)).open;
  t.deepEqual(
    [first.maybe.map((m: Any) => [m.name, m.party]), second.maybe],
    [
      [
        [hand[0], 'First'],
        [hand[1], 'Second'],
      ],
      [],
    ],
    'by hand, with the item of then: to either, as it may be put right since'
  );

  // Another price for the same customer: looked for with both, named once.
  const dearer = await template(8, {}, { party: 'First' });
  const alone = await byHand('First', ago(8));
  await write('update_recurring_template', {
    name: dearer,
    body: { party: 'First', items: line('Retainer', '120.00') },
  });
  await changedThen(dearer, ago(4));
  t.deepEqual(
    (await seen(dearer)).open[0].maybe
      .map((m: Any) => m.name)
      .filter((n: string) => n === alone),
    [alone],
    'one sale is named once'
  );

  // On the day itself it was still the earlier one's.
  await changedThen(name, old);
  t.deepEqual((await whose())[1], ['First', 'Second'], 'changed on that day');
  await changedThen(name, ago(17));
  t.deepEqual((await whose())[1], ['Second'], 'the day before');
  await changedThen(name, ago(12));

  // Drafted, it goes to the new one: the agent is told to ask first.
  const says = /when the template was for First, and it is drafted for Second/;
  const [draft] = (await draftDue(name, old)).drafted;
  t.match(draft.warning, says);
  t.ok(
    draft.warning.includes(
      `create_draft_sales_invoice, dated ${old}, with what was agreed`
    ),
    'the separate one is of that day'
  );
  t.match(
    draft.warning,
    /don't draft the period again: .* for Second\. .*that invoice is posted/
  );
  await draftedThen(name, ago(4));
  const [its] = (await seen(name)).open;
  t.deepEqual([its.why, its.party], ['notAsked', 'Second'], 'its draft’s');
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: draft.name,
  });
  t.match(
    JSON.stringify(
      await write('redraft_recurring_period', { template: name, period: old })
    ),
    says,
    'again too'
  );
  const { drafted } = await draftDue(name);
  t.deepEqual(
    drafted.map((d: Any) => [d.period, says.test(d.warning ?? '')]),
    [
      [late, false],
      [ago(2), false],
    ],
    'its own: nothing to ask'
  );

  // A supplier's.
  await write('create_party', { name: 'Maker two', role: 'Supplier' });
  const purchase = { documentType: 'PurchaseInvoice' };
  const bill = await template(8, purchase, { party: 'Maker' });
  await write('update_recurring_template', {
    ...{ name: bill, body: { party: 'Maker two', items } },
  });
  const [entered] = (await draftDue(bill, ago(8))).drafted;
  t.match(
    entered.warning,
    /If it is Maker's, .* enter their bill separately .*that bill is posted/
  );

  // Another name of the same customer: nobody is billed under the old one.
  const other = await template(8, {}, { party: 'Old name' }).catch(() => null);
  t.equal(other, null, 'it has to be in the books');
  await write('create_party', { name: 'Old name', role: 'Customer' });
  const renamed = await template(8, {}, { party: 'Old name' });
  await sql('Party', { name: 'Old name' }, { name: 'New name' });
  await write('update_recurring_template', {
    ...{ name: renamed, body: { party: 'New name', items } },
  });
  const o = await seen(renamed);
  t.deepEqual([o.parties, o.open[0].party], [['New name'], 'New name']);
  const [own] = (await draftDue(renamed, ago(8))).drafted;
  t.notOk(/was for/.test(own.warning ?? ''), 'nobody to ask about');
});

test('"that’s right" on a switched off one: once for each change', async (t) => {
  const name = await template(2);
  const off = (disabled: boolean) =>
    write('set_recurring_template_disabled', { name, disabled });
  await off(true);
  const { stopped } = await seen(name);
  const body = { template: name, stopped: stopped.auditRecord };
  t.equal((await say({ ...body, answer: 'dismissed' })).status, 200);
  const now = await seen(name);
  t.deepEqual([now.stopped, now.answered.length], [null, 1]);
  t.notEqual((await say({ ...body, answer: 'dismissed' })).status, 200);
  t.equal((await say({ ...body, answer: 'undone' })).status, 200);
  t.ok((await seen(name)).stopped, 'taken back');
  await say({ ...body, answer: 'dismissed' });
  await off(false);
  t.equal(await seen(name), null, 'on again');
  await off(true);
  t.ok((await seen(name)).stopped, 'off again: asked again');
});

test('a sale by hand is named, and closes nothing; purchases; the order; a copy', async (t) => {
  await write('create_party', { name: 'Hand buyer', role: 'Customer' });
  const name = await template(8, {}, { party: 'Hand buyer' });
  const hand = await write('create_draft_sales_invoice', {
    ...{ party: 'Hand buyer', date: ago(7) },
    items: [{ item: 'Retainer', quantity: 1, rate: '100.00', tax: null }],
  });
  const [o] = (await seen(name)).open;
  t.deepEqual(
    [o.period, o.maybe.map((m: Any) => [m.date, m.posted])],
    [ago(8), [[ago(7), false]]],
    `maybe ${String(hand.name ?? hand.document?.name)}`
  );
  const doc = hand.name ?? hand.document?.name;
  const yes = await say({
    ...{ template: name, periods: [ago(8)], answer: 'dismissed' },
    ...{ how: 'elsewhere', document: doc },
  });
  t.equal(yes.status, 200, JSON.stringify(yes.payload));
  const [said] = (await seen(name)).answered;
  t.deepEqual(
    [said.how, said.document],
    ['elsewhere', doc],
    'entered another way, as this one'
  );
  const bill = await template(
    90,
    { documentType: 'PurchaseInvoice' },
    {
      party: 'Maker',
    }
  );
  t.ok((await open(bill)).length > 10, 'a quarter of weekly bills');
  const all = await view();
  const missing = all.map((x) => x.open.length > 0);
  t.equal(
    all[missing.lastIndexOf(true)].template,
    bill,
    'sales first, though newer'
  );
  t.ok(
    missing.includes(false) &&
      missing.indexOf(false) > missing.lastIndexOf(true),
    'only ended or answered: after what is missing'
  );
  await fyo.db.update('SystemSettings', {
    companyCopy: JSON.stringify({
      ...{ id: 'abcd1234', name: 'Try', reason: 'test', by: 'human-1' },
      ...{ at: at(today), documents: 'read', cameWith: [], ownKeys: [] },
    }),
  } as Any);
  t.deepEqual(await view(), [], 'a copy says nothing');
  await fyo.close();
});
