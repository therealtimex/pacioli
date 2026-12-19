/**
 * Issue 237 round 3 (spec 04 §4.9–4.11; checks 2, 7, 8 and 11): a person's
 * answers on control findings, and the period's sign-off, on the approver
 * surface (POST /api/approvals/control-finding-answer and
 * /api/approvals/control-signoff), with the owner's key here; the agent's
 * key, a viewer, a cashier and a named approver are in
 * server/tests/testControlFindingRoutes237.spec.ts.
 *
 * - Check 2: dismissing {B1, B2} gives one ApproverAction and one answer
 *   row, `samePersonAs [approver]`; `undone` re-opens it; B3 joining makes
 *   a new group, open, naming the dismissal.
 * - Check 7: a Delegate, a short note, an exact duplicate as
 *   `expectedPrice` are refused, nothing written; both tables refuse update
 *   and delete in the model.
 * - Check 8: a sign-off stores the list; a stale digest is CONFLICT; two
 *   reads through different filters give one digest; after the books
 *   change, the stored list is unchanged and the log says what changed.
 * - Check 11: reading writes nothing.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import {
  answerFinding,
  canonicalJson,
  signOffPeriod,
} from '../controls/answers';
import { findingsForDocument, withControlFindings } from '../controls/findings';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-237-control-answers';
const HUMAN = {
  approverId: 'Ana Owner',
  approverKind: 'human' as const,
  reason: 'checked',
};
const PI = 'PurchaseInvoice';
const MARCH = { fromDate: '2026-03-01', toDate: '2026-03-31' };
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `t237a-${tool}-${++seq}`,
    agentId: 't237a-agent',
    reason: '237 r3 test',
    ...input,
  });
const bill = (
  date: string,
  rate: string,
  extra: Record<string, unknown> = {}
) =>
  write('create_draft_purchase_invoice', {
    party: 'AA Supplier',
    date,
    items: [{ item: 'AA Service', quantity: 1, rate, tax: null }],
    ...extra,
  });
async function approve(schemaName: string, name: string, action?: string) {
  const req = await write('request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
}
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  await write('submit_document', { schemaName, name });
}
const log = (extra: Record<string, unknown> = {}) =>
  read('get_control_findings', { ...MARCH, ...extra });
const names = (f: Any) => f.subject.map((s: Any) => s.name);
const http = async (id: string, body: Record<string, unknown>) =>
  (await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      body,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
/** A request with a named approver's own sign-in. */
const asPerson = async (
  token: string,
  id: string,
  body: Record<string, unknown>
) =>
  (await runInCompany(
    {
      id: 'main',
      fyo: () => fyo,
      approverToken: () => APPROVER_TOKEN,
      agentToken: () => undefined,
    },
    () =>
      handleApprovalsRequest(
        {
          method: 'POST',
          id,
          body,
          headers: { authorization: `Bearer ${token}` },
        } as Any,
        { getFyo: () => fyo }
      )
  )) as Any;
const answer = (body: Record<string, unknown>) =>
  http('control-finding-answer', {
    ...MARCH,
    approverId: HUMAN.approverId,
    approverKind: 'human',
    ...body,
  });
const signOff = (body: Record<string, unknown>) =>
  http('control-signoff', {
    ...MARCH,
    approverId: HUMAN.approverId,
    approverKind: 'human',
    ...body,
  });
const counted = ['ControlFindingAnswer', 'ControlSignOff', 'ApproverAction'];
const rows = async () =>
  Object.fromEntries(
    await Promise.all(
      counted.map(async (s) => [s, await fyo.db.count(s)] as const)
    )
  );
async function refused(p: Promise<Any>) {
  const r = await p;
  if (r.status === 200) throw new Error('not refused');
  return r.payload as { code: string; error: string; details: Any };
}

let b1 = '';
let b2 = '';
let e1 = '';
let pair = ''; // {B1, B2}'s fingerprint
let exact = '';

test('setup: a US company; B1 and B2 (likely), E1 and E2 (exact), posted by Ana Owner', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Answers Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'AA Supplier', role: 'Supplier' });
  await write('create_item', {
    name: 'AA Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  b1 = (await bill('2026-03-02', '500.00')).name;
  b2 = (await bill('2026-03-05', '500.00')).name;
  e1 = (await bill('2026-03-10', '200.00', { supplierReference: 'Q-100' }))
    .name;
  const e2 = (
    await bill('2026-03-20', '210.00', { supplierReference: 'q 100' })
  ).name;
  for (const n of [b1, b2, e1, e2]) await post(PI, n);
  const out = await log();
  const by = (n: string) => out.findings.find((f: Any) => names(f).includes(n));
  pair = by(b1).fingerprint;
  exact = by(e1).fingerprint;
  t.deepEqual(
    [by(b1).strength, names(by(b1)), by(e1).strength, out.round],
    ['likely', [b1, b2], 'exact', 3],
    'two open findings: a likely pair and an exact one; round 3'
  );
  t.deepEqual(out.signOffs, [], 'no sign-off yet; every finding has no answer');
  t.end();
});

test('check 7: refusals write nothing (a Delegate, a short note, no category, an exact duplicate as expectedPrice, an unknown fingerprint, nothing to undo)', async (t) => {
  const before = await rows();
  const cases: [string, Record<string, unknown>, string, string][] = [
    [
      'a Delegate',
      {
        fingerprint: pair,
        answer: 'dismissed',
        category: 'notDuplicate',
        note: 'checked by the delegate',
        approverId: 'delegate-1',
        approverKind: 'delegate',
      },
      'BUSINESS_RULE_VIOLATION',
      'NEEDS_PERSON',
    ],
    [
      'a note of 9 characters',
      {
        fingerprint: pair,
        answer: 'dismissed',
        category: 'notDuplicate',
        note: '123456789',
      },
      'VALIDATION_ERROR',
      'note',
    ],
    [
      'no category',
      {
        fingerprint: pair,
        answer: 'dismissed',
        note: 'two deliveries, both real',
      },
      'VALIDATION_ERROR',
      'category',
    ],
    [
      'an exact duplicate as expectedPrice',
      {
        fingerprint: exact,
        answer: 'dismissed',
        category: 'expectedPrice',
        note: 'the price is the agreed one',
      },
      'BUSINESS_RULE_VIOLATION',
      'CATEGORY_NOT_ALLOWED',
    ],
    [
      'an unknown fingerprint',
      {
        fingerprint: '0'.repeat(32),
        answer: 'dismissed',
        category: 'other',
        note: 'no such finding here',
      },
      'NOT_FOUND',
      'FINDING_NOT_FOUND',
    ],
    [
      'undone on an open finding',
      { fingerprint: pair, answer: 'undone', note: 'take it back please' },
      'BUSINESS_RULE_VIOLATION',
      'NOTHING_TO_UNDO',
    ],
  ];
  for (const [what, body, code, why] of cases) {
    const e = await refused(answer(body));
    t.deepEqual(
      [e.code, e.details?.reason ?? e.details?.field],
      [code, why],
      `${what}: ${code}`
    );
  }
  t.deepEqual(await rows(), before, 'no answer, no ApproverAction');
  t.end();
});

test('check 2: dismissing {B1, B2}: one ApproverAction, one row, samePersonAs [approver]; the documents lose the line', async (t) => {
  const before = await rows();
  const r = await answer({
    fingerprint: pair,
    answer: 'dismissed',
    category: 'notDuplicate',
    note: 'two deliveries, both received',
  });
  t.equal(r.status, 200, 'answered');
  const a = r.payload.answer;
  t.deepEqual(
    [
      r.payload.status,
      a.id,
      a.answer,
      a.category,
      a.answeredBy,
      a.samePerson,
      a.samePersonAs,
      a.subject,
    ],
    [
      'dismissed',
      `${pair}-0001`,
      'dismissed',
      'notDuplicate',
      'Ana Owner',
      true,
      ['approver'],
      [b1, b2],
    ],
    'the answer: named by its fingerprint, Ana approved both bills'
  );
  const after = await rows();
  t.deepEqual(
    [
      after.ControlFindingAnswer - before.ControlFindingAnswer,
      after.ApproverAction - before.ApproverAction,
    ],
    [1, 1],
    'one row and one ApproverAction'
  );
  const action = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'action', 'approverId', 'reason'],
    filters: { name: a.actionId },
  })) as Any[];
  t.deepEqual(
    action.map((x) => [x.action, x.approverId, x.reason]),
    [['answer_control_finding', 'Ana Owner', 'two deliveries, both received']],
    'the ApproverAction it names'
  );
  const open = await log();
  t.notOk(
    open.findings.some((f: Any) => f.fingerprint === pair),
    'the open list leaves it out'
  );
  t.deepEqual(
    open.counts.DUPLICATE_BILL,
    { open: 1, dismissed: 1, resolved: 0 },
    'counted dismissed'
  );
  const all = await log({ status: 'all' });
  const f = all.findings.find((x: Any) => x.fingerprint === pair);
  t.deepEqual(
    [f.status, f.answers.map((x: Any) => x.id)],
    ['dismissed', [`${pair}-0001`]],
    'status all: dismissed, with its history'
  );
  t.deepEqual(
    await findingsForDocument(fyo, PI, b1),
    [],
    'B1 has no open finding beside it'
  );
  const beside = await withControlFindings(fyo, { schemaName: PI, name: b1 });
  t.deepEqual(
    [
      'controlFindings' in beside,
      beside.controlFindingsDismissed?.map((d) => [
        d.fingerprint,
        d.dismissal.answer,
        d.dismissal.category,
        d.dismissal.by,
      ]),
    ],
    [
      false,
      [[pair, `${pair}-0001`, f.answers[0].category, f.answers[0].answeredBy]],
    ],
    'beside B1: no open line, the dismissed one with its answer (PUX 237 r3 S3-3)'
  );
  const again = await refused(
    answer({
      fingerprint: pair,
      answer: 'dismissed',
      category: 'other',
      note: 'dismissing it twice over',
    })
  );
  t.deepEqual(
    [again.code, again.details.reason],
    ['BUSINESS_RULE_VIOLATION', 'NOT_OPEN'],
    'dismissing it again: NOT_OPEN'
  );
  t.end();
});

test('check 2: undone re-opens the pair; dismissed again; B3 joins: a new group, open, naming the dismissal', async (t) => {
  const undo = await answer({
    fingerprint: pair,
    answer: 'undone',
    note: 'dismissed too early, sorry',
  });
  t.deepEqual(
    [undo.payload.status, undo.payload.answer.id, undo.payload.answer.category],
    ['open', `${pair}-0002`, null],
    'undone: open again, no category'
  );
  t.ok(
    (await log()).findings.some((f: Any) => f.fingerprint === pair),
    'back in the open list'
  );
  await answer({
    fingerprint: pair,
    answer: 'dismissed',
    category: 'notDuplicate',
    note: 'two deliveries, checked again',
  });
  const b3 = (await bill('2026-03-08', '500.00')).name;
  await post(PI, b3);
  const out = await log();
  const group = out.findings.find((f: Any) => names(f).includes(b3));
  t.deepEqual(
    [names(group), group.status, group.fingerprint === pair],
    [[b1, b2, b3], 'open', false],
    'B3 joins: {B1, B2, B3}, a new fingerprint, open'
  );
  t.deepEqual(
    [
      group.facts.earlierDismissal.fingerprint,
      group.facts.earlierDismissal.answer,
      group.facts.earlierDismissal.by,
      group.facts.earlierDismissal.documents,
    ],
    [pair, `${pair}-0003`, 'Ana Owner', [b1, b2]],
    'it names the dismissal of {B1, B2}'
  );
  t.deepEqual(group.answers, [], 'and has no answer of its own');
  const gone = await refused(
    answer({
      fingerprint: pair,
      answer: 'undone',
      note: 'the old pair is gone',
    })
  );
  t.equal(gone.code, 'NOT_FOUND', 'the old fingerprint is no longer a finding');
  t.end();
});

let digest = '';

test('check 8: one digest through every filter; a stale one is CONFLICT; the sign-off stores the list', async (t) => {
  const reads = await Promise.all([
    log(),
    log({ status: 'all' }),
    log({ rules: ['DUPLICATE_BILL'] }),
    log({ document: e1 }),
  ]);
  digest = reads[0].digest;
  t.match(digest, /^[0-9a-f]{64}$/, 'a sha256');
  t.deepEqual(
    reads.map((r) => r.digest),
    [digest, digest, digest, digest],
    'four filters, one digest'
  );
  const before = await rows();
  const stale = await refused(
    signOff({ note: 'March reviewed', digest: 'f'.repeat(64) })
  );
  t.deepEqual(
    [stale.code, stale.details.reason, stale.details.digest],
    ['CONFLICT', 'FINDINGS_CHANGED', digest],
    'a stale digest: CONFLICT, with the current one'
  );
  t.deepEqual(await rows(), before, 'nothing written');
  const r = await signOff({
    note: 'March reviewed; the exact pair is with the supplier',
    digest,
  });
  t.equal(r.status, 200, 'signed off, with a finding still open');
  const so = r.payload.signOff;
  t.deepEqual(
    [so.signedBy, so.digest, so.list.counts.DUPLICATE_BILL],
    ['Ana Owner', digest, { open: 2, dismissed: 0, resolved: 0 }],
    'it stores the list: B1–B3 and E1–E2 open'
  );
  const out = await log();
  t.deepEqual(
    out.signOffs.map((x: Any) => [x.id, x.changedSince, x.digest]),
    [[so.id, false, digest]],
    'the log lists it, unchanged since'
  );
  t.deepEqual(
    Object.keys(so.list.findings[0]).sort(),
    ['fingerprint', 'latestAnswer', 'rule', 'status', 'strength', 'subject'],
    'each entry: only the canonical fields'
  );
  t.end();
});

test('check 8: the books change: the stored list is unchanged; the log says what changed; a second sign-off comes first', async (t) => {
  await answer({
    fingerprint: exact,
    answer: 'dismissed',
    category: 'notDuplicate',
    note: 'the supplier sent a new bill on purpose',
  });
  const out = await log();
  t.notEqual(out.digest, digest, 'a new digest');
  const [so] = out.signOffs;
  t.deepEqual(
    [so.digest, so.changedSince, so.changes],
    [
      digest,
      true,
      {
        added: [],
        removed: [],
        changed: [
          {
            fingerprint: exact,
            rule: 'DUPLICATE_BILL',
            documents: so.list.findings
              .find((f: Any) => f.fingerprint === exact)
              .subject.map((s: Any) => s.name),
            from: 'open',
            to: 'dismissed',
          },
        ],
      },
    ],
    'the stored list is as signed; what changed is named'
  );
  const second = await signOff({ note: 'March again', digest: out.digest });
  t.equal(second.status, 200, 'a second sign-off');
  t.deepEqual(
    (await log()).signOffs.map((x: Any) => [x.id, x.changedSince]),
    [
      [second.payload.signOff.id, false],
      [so.id, true],
    ],
    'newest first'
  );
  t.end();
});

test('the edges (verifier-style mutants): a rejecter isn’t the approver; a partial overlap names no dismissal; a re-dismissal is a change; dismissed then cancelled is resolved', async (t) => {
  await write('create_party', { name: 'AB Supplier', role: 'Supplier' });
  const ab = { party: 'AB Supplier' };
  const x = (await bill('2026-03-23', '333.00', ab)).name;
  const y = (
    await bill('2026-03-25', '333.00', { ...ab, supplierReference: 'AB-7' })
  ).name;
  // X: Rex (his own sign-in) rejects the first request, Ana (the owner key)
  // approves the second.
  const rexIn = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Rex Reviewer' },
    HUMAN
  );
  const first = await write('request_approval', { schemaName: PI, name: x });
  await decideApproval(
    fyo,
    first.approval.id,
    {
      decision: 'reject',
      approverId: 'Rex Reviewer',
      approverKind: 'human',
      reason: 'wrong cost centre',
    },
    APPROVER_TOKEN,
    rexIn.credential.id
  );
  // Changed after the rejection, as asking again requires.
  const doc = await fyo.doc.getDoc(PI, x);
  await doc.set('date', '2026-03-24');
  await doc.sync();
  await post(PI, x);
  await post(PI, y);
  const xy = (await log()).findings.find((f: Any) => names(f).includes(x));
  t.deepEqual(names(xy), [x, y], 'X and Y: a likely pair');
  const rex = await asPerson(rexIn.token, 'control-finding-answer', {
    ...MARCH,
    fingerprint: xy.fingerprint,
    answer: 'dismissed',
    category: 'notDuplicate',
    note: 'two separate site visits',
    approverId: 'Rex Reviewer',
    approverKind: 'human',
  });
  t.deepEqual(
    [
      rex.status,
      rex.payload.answer.samePerson,
      rex.payload.answer.samePersonAs,
    ],
    [200, false, []],
    'Rex rejected X’s approval, never approved it: not the approver'
  );
  // Signed off with {X, Y} in the list, so W's arrival removes it.
  const early = await signOff({
    note: 'March, before the AB reissue',
    digest: (await log()).digest,
  });
  t.equal(early.status, 200, 'signed off with {X, Y} dismissed');
  // W shares Y's bill number: an exact {Y, W}; X is left alone.
  const w = (
    await bill('2026-03-27', '334.00', { ...ab, supplierReference: 'ab 7' })
  ).name;
  await post(PI, w);
  const yw = (await log()).findings.find((f: Any) => names(f).includes(w));
  t.deepEqual(
    [names(yw), yw.strength, yw.status, yw.facts.earlierDismissal],
    [[y, w], 'exact', 'open', undefined],
    '{Y, W} holds only part of the dismissed {X, Y}: no earlier dismissal named'
  );
  const earlyNow = (await log()).signOffs.find(
    (x: Any) => x.id === early.payload.signOff.id
  );
  t.deepEqual(
    earlyNow.changes.removed,
    [
      {
        fingerprint: xy.fingerprint,
        rule: 'DUPLICATE_BILL',
        documents: [x, y],
      },
    ],
    'the earlier sign-off names {X, Y} as no longer found'
  );
  await answer({
    fingerprint: yw.fingerprint,
    answer: 'dismissed',
    category: 'notDuplicate',
    note: 'the supplier reissued the bill number',
  });
  const signed = await signOff({
    note: 'March, the AB bills',
    digest: (await log()).digest,
  });
  t.equal(signed.status, 200, 'signed off');
  await answer({
    fingerprint: yw.fingerprint,
    answer: 'undone',
    note: 'reopened to add the reason',
  });
  await answer({
    fingerprint: yw.fingerprint,
    answer: 'dismissed',
    category: 'other',
    note: 'the supplier reissued the number; credit note to follow',
  });
  const [latest] = (await log()).signOffs;
  t.deepEqual(
    [latest.id, latest.changedSince, latest.changes.changed],
    [
      signed.payload.signOff.id,
      true,
      [
        {
          fingerprint: yw.fingerprint,
          rule: 'DUPLICATE_BILL',
          documents: [y, w],
          from: 'dismissed',
          to: 'dismissed',
        },
      ],
    ],
    'dismissed again with a new answer: the same status, still a change'
  );
  await approve(PI, w, 'cancel');
  await write('cancel_document', { schemaName: PI, name: w });
  const after = (await log({ status: 'all' })).findings.find(
    (f: Any) => f.fingerprint === yw.fingerprint
  );
  t.deepEqual(
    [after.status, after.answers.length],
    ['resolved', 3],
    'W cancelled: resolved, though its last answer is a dismissal'
  );
  t.end();
});

test('verifier 237 r3a S3-1: a Delegate never signs off; empty notes; exactly the period; the rule version read back', async (t) => {
  const { digest: now } = await log();
  const before = await rows();
  const del = await refused(
    signOff({ note: 'March reviewed', digest: now, approverKind: 'delegate' })
  );
  t.deepEqual(
    [del.code, del.details.reason],
    ['BUSINESS_RULE_VIOLATION', 'NEEDS_PERSON'],
    'a Delegate never signs off'
  );
  for (const note of ['', '   ']) {
    const r = await refused(signOff({ note, digest: now }));
    t.equal(
      r.code,
      'VALIDATION_ERROR',
      `sign-off note ${JSON.stringify(note)}: refused`
    );
  }
  const open = (await log()).findings.find((f: Any) => f.status === 'open');
  const spaces = await refused(
    answer({
      fingerprint: open.fingerprint,
      answer: 'dismissed',
      category: 'other',
      note: ' '.repeat(12),
    })
  );
  t.equal(spaces.code, 'VALIDATION_ERROR', 'twelve spaces are no note');
  t.deepEqual(await rows(), before, 'nothing written');
  const half = { fromDate: '2026-03-01', toDate: '2026-03-15' };
  const h = await http('control-signoff', {
    ...half,
    approverId: HUMAN.approverId,
    approverKind: 'human',
    note: 'the first half of March',
    digest: (await read('get_control_findings', half)).digest,
  });
  t.equal(h.status, 200, '1–15 March signed off');
  t.deepEqual(
    [
      (await log()).signOffs.some((x: Any) => x.id === h.payload.signOff.id),
      (await read('get_control_findings', half)).signOffs.map((x: Any) => x.id),
    ],
    [false, [h.payload.signOff.id]],
    'listed for exactly 1–15 March, not for the month'
  );
  const answered = (await log({ status: 'all' })).findings.flatMap(
    (f: Any) => f.answers
  );
  t.ok(
    answered.length > 0 &&
      answered.every(
        (a: Any) =>
          a.ruleVersion && a.ruleVersion === h.payload.signOff.ruleVersion
      ),
    `every answer reads back its rule version (${answered.length})`
  );
  t.end();
});

test('verifier 237 r3a S4-1: a group holding two dismissed groups names the latest dismissal', async (t) => {
  await write('create_party', { name: 'AC Supplier', role: 'Supplier' });
  const ac = { party: 'AC Supplier' };
  const made: string[] = [];
  for (const date of ['2026-03-01', '2026-03-03', '2026-03-15', '2026-03-17']) {
    const n = (await bill(date, '600.00', ac)).name as string;
    await post(PI, n);
    made.push(n);
  }
  const out = await log();
  const pairOf = (n: string) =>
    out.findings.find((f: Any) => names(f).includes(n)).fingerprint as string;
  // Dismiss the larger fingerprint first, so the latest has the smaller:
  // answer ids (fingerprint first) alone would name the other.
  const [later, first] = [pairOf(made[0]), pairOf(made[2])].sort();
  t.notEqual(later, first, 'two pairs');
  for (const fingerprint of [first, later]) {
    await answer({
      fingerprint,
      answer: 'dismissed',
      category: 'notDuplicate',
      note: 'separate weekly deliveries',
    });
    await new Promise((r) => setTimeout(r, 25));
  }
  const bridge = (await bill('2026-03-09', '600.00', ac)).name as string;
  await post(PI, bridge);
  const group = (await log()).findings.find((f: Any) =>
    names(f).includes(bridge)
  );
  t.deepEqual(
    [names(group).length, group.facts.earlierDismissal.fingerprint],
    [5, later],
    'all five joined; it names the dismissal made last'
  );
  t.end();
});

test('verifier 237 r3a S3-1 (direct): the writes trim the note themselves; a Delegate’s approval is not the key’s person', async (t) => {
  // The HTTP parser trims too; the functions are exported, so they hold
  // their own rule. A read reached means the note was taken.
  const never = () => Promise.reject(new Error('read reached'));
  const who = { ...HUMAN, credential: 'owner' };
  for (const [what, p] of [
    [
      'an answer note of twelve spaces',
      answerFinding(
        fyo,
        {
          ...MARCH,
          ...who,
          fingerprint: 'x',
          answer: 'dismissed',
          category: 'other',
          note: ' '.repeat(12),
        },
        never
      ),
    ],
    [
      'a sign-off note of spaces',
      signOffPeriod(fyo, { ...MARCH, ...who, note: '   ', digest: 'x' }, never),
    ],
  ] as const) {
    const code = await p.then(
      () => 'taken',
      (e: Error & { code?: string }) => e.code ?? e.message
    );
    t.equal(code, 'VALIDATION_ERROR', `${what}: refused before reading`);
  }
  await write('create_party', { name: 'AD Supplier', role: 'Supplier' });
  const ad = { party: 'AD Supplier' };
  for (const date of ['2026-03-10', '2026-03-12']) {
    const n = (await bill(date, '275.00', ad)).name as string;
    const req = await write('request_approval', { schemaName: PI, name: n });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'Pacioli Delegate',
        approverKind: 'delegate',
        reason: 'within the standing rule',
      },
      APPROVER_TOKEN
    );
    await write('submit_document', { schemaName: PI, name: n });
  }
  const pair = (await log()).findings.find((f: Any) =>
    f.subject.some((x: Any) => x.party === 'AD Supplier')
  );
  t.ok(pair, 'the Delegate-approved bills are a likely pair');
  const r = await answer({
    fingerprint: pair.fingerprint,
    answer: 'dismissed',
    category: 'notDuplicate',
    note: 'two deliveries a day apart',
  });
  t.deepEqual(
    [r.status, r.payload.answer?.samePersonAs],
    [200, []],
    'approved by a Delegate through the owner’s key: the owner is not its approver'
  );
  t.end();
});

test('canonicalJson sorts keys at every level', (t) => {
  t.equal(
    canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } }),
    '{"a":{"c":null,"d":[{"y":2,"z":1}]},"b":1}',
    'one encoding for one value'
  );
  t.end();
});

test('check 7: both tables refuse update and delete in the model', async (t) => {
  for (const schemaName of ['ControlFindingAnswer', 'ControlSignOff']) {
    const [{ name }] = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      limit: 1,
    })) as Any[];
    const doc = await fyo.doc.getDoc(schemaName, name);
    await doc.set('note', 'changed afterwards, quietly');
    for (const [op, run] of [
      ['update', () => doc.sync()],
      ['delete', () => doc.delete()],
    ] as const) {
      try {
        await run();
        t.fail(`${schemaName} ${op} went through`);
      } catch (err) {
        t.equal(
          (err as Any).code,
          'CONTROL_RECORD_IMMUTABLE',
          `${schemaName}: ${op} refused`
        );
      }
    }
    const stored = (await fyo.db.getAllRaw(schemaName, {
      fields: ['note'],
      filters: { name },
    })) as Any[];
    t.notEqual(stored[0].note, 'changed afterwards, quietly', 'unchanged');
  }
  t.end();
});

test('check 11: reading writes nothing; the agent has no tool that answers or signs off', async (t) => {
  const tables = [
    ...counted,
    'AuditRecord',
    'AgentApproval',
    'AccountingLedgerEntry',
    'PurchaseInvoice',
  ];
  const count = () =>
    Promise.all(tables.map((s) => fyo.db.count(s) as Promise<number>));
  const before = await count();
  const one = await log({ status: 'all' });
  const two = await log({ status: 'all' });
  t.deepEqual(await count(), before, 'no row written');
  t.equal(JSON.stringify(two), JSON.stringify(one), 'byte-identical');
  for (const tool of ['answer_control_finding', 'sign_off_control_findings']) {
    try {
      await write(tool, {});
      t.fail(`${tool} ran`);
    } catch (err) {
      t.ok(
        err instanceof AgentToolError &&
          /not an agent tool: only the owner or a named approver/.test(
            err.message
          ),
        `${tool}: not an agent tool`
      );
    }
  }
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
