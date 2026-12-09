/**
 * #90 (lead core2-task r116, agent-dev's reading of b13b98e8): what an
 * approval covers of a line's donor restriction.
 *
 * - P1 (S2): the restriction is in the signed content (postingContent.ts
 *   journalEntryContent, only when set) and in the stored posting
 *   (postingPreview.ts: a row per restriction, as LedgerPosting splits
 *   them). A line's restriction changed, added or cleared after the
 *   approval: APPROVAL_STALE, single and batch, nothing posts. A pre-#90
 *   approval (a file made at 1d7ef9b6) still holds.
 * - P2 (S3): the core's restriction check, read-only at the request
 *   (request_approval, request_batch_approval), as #42's dimensions.
 * - P3 (S3): create_draft_restriction_release resumed after a stop: the
 *   same draft, none made again.
 * - P4 (S4): a UI release saved without a remark says only what it is.
 *
 * Synthetic company only (rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import { postingContent } from 'models/posting/postingContent';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import { UI_DRAFT_TOOLS, uiDraftInput } from 'server/routes/uiDrafts';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { lineLabel } from '../postingPreview';
import { approvalsPostingGate } from '../postingGate';
import { AgentCallStore } from '../store';
import { createDraftRestrictionReleaseTool } from '../tools/restrictions';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-restriction-approvals-01';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `dra-${tool}-${++seq}`,
  agentId: 'restriction-approvals-agent',
  reason: 'restriction approvals test',
  ...input,
});
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
async function refused(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, writeInput(tool, input));
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool} was not refused`);
}
const HUMAN = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const count = async (schema: string) =>
  (await fyo.db.getAllRaw(schema, { fields: ['name'] })).length;

/** request_approval + approve; the approval's answer. */
async function approveOne(name: string) {
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await decideApproval(fyo, req.approval.id, HUMAN, APPROVER_TOKEN);
  return req.approval;
}
/** request_batch_approval + approve; the batch id. */
async function approveBatch(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(fyo, req.batch.id, HUMAN, APPROVER_TOKEN);
  return req.batch.id as string;
}
async function submit(name: string) {
  try {
    await write('submit_document', { schemaName: 'JournalEntry', name });
    return 'posted';
  } catch (e) {
    return e instanceof AgentToolError ? e.code : String(e);
  }
}
/** Sets line `i`'s restriction on the draft (an edit outside the tools). */
async function setRestriction(name: string, i: number, value: string | null) {
  const doc = await fyo.doc.getDoc('JournalEntry', name, {
    skipDocumentCache: true,
  });
  await ((doc as Any).accounts as Doc[])[i].set('donorRestriction', value);
  await doc.sync();
}
async function ledger(name: string) {
  return (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'donorRestriction'],
      filters: { referenceName: name, reverted: false },
    })) as Any[]
  )
    .map((r) => [
      r.account,
      Number(r.debit).toFixed(2),
      Number(r.credit).toFixed(2),
      r.donorRestriction ?? null,
    ])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
const submitted = async (name: string) =>
  Boolean(
    (await fyo.doc.getDoc('JournalEntry', name, { skipDocumentCache: true }))
      .submitted
  );

const byNumber = new Map<string, string>();
const acc = (n: string) => byNumber.get(n)!;
let bank = '';
const CAMP = 'Summer camp (sample)';
const LIBRARY = 'Library fund (sample)';
const GALA = 'Gala (sample)';

/** A gift draft: Dr bank / Cr 4110, the income line naming `r` if given. */
async function gift(date: string, amount: string, r?: string) {
  const out = await write('create_draft_journal_entry', {
    date,
    lines: [
      { account: bank, debit: amount },
      {
        account: acc('4110'),
        credit: amount,
        ...(r ? { donorRestriction: r } : {}),
      },
    ],
  });
  return out.name as string;
}

test('setup: Oak Lane Arts (sample) on the us-nonprofit chart, three restrictions', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Oak Lane Arts (sample)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (r.accountType === 'Bank' && !Number(r.isGroup)) bank = r.name;
  }
  for (const name of [CAMP, LIBRARY, GALA])
    await write('create_donor_restriction', { name, purpose: `For ${name}` });
  t.ok(bank && acc('4110') && acc('4800'), 'bank, 4110, 4800');
  t.end();
});

/* ------------------------------------------------------------------ */
/* P1: the approval binds a line's restriction                         */
/* ------------------------------------------------------------------ */

test('P1: the signed content and the stored posting name the restriction, only where set', async (t) => {
  const g = await gift('2026-03-02', '100.00', CAMP);
  const approval = await approveOne(g);
  const shown = await read('get_approval', { id: approval.id });
  const lines = (shown.decision?.snapshot ?? shown.snapshot).accounts as Any[];
  t.deepEqual(
    lines.map((l) => [
      l.account,
      'donorRestriction' in l ? l.donorRestriction : 'none',
    ]),
    [
      [bank, 'none'],
      [acc('4110'), CAMP],
    ],
    'the signed snapshot: the income line names it; the bank line has no key'
  );
  t.deepEqual(
    approval.posting,
    [
      { account: bank, party: null, debit: '100.00', credit: '0.00' },
      {
        account: acc('4110'),
        party: null,
        debit: '0.00',
        credit: '100.00',
        donorRestriction: CAMP,
      },
    ].sort((a, b) => a.account.localeCompare(b.account)),
    'the stored posting: the 4110 row names it'
  );
  t.equal(await submit(g), 'posted', 'unchanged: it posts');
  t.end();
});

test("P1: a line's restriction switched after a single approval: APPROVAL_STALE, nothing posts; switched back, it posts", async (t) => {
  const g = await gift('2026-03-03', '100.00', CAMP);
  await approveOne(g);
  await setRestriction(g, 1, LIBRARY);
  let stale: AgentToolError | null = null;
  try {
    await write('submit_document', { schemaName: 'JournalEntry', name: g });
  } catch (e) {
    stale = e as AgentToolError;
  }
  t.deepEqual(
    [stale?.code, await submitted(g), await ledger(g)],
    ['APPROVAL_STALE', false, []],
    'CAMP → LIBRARY: stale, still a draft, no ledger rows'
  );
  await setRestriction(g, 1, CAMP);
  t.equal(await submit(g), 'posted', 'back to CAMP, as approved: posted');
  t.deepEqual(
    (await ledger(g)).map((r) => r[3]),
    [CAMP, null].sort((a, b) => String(a).localeCompare(String(b))),
    'its income row names CAMP'
  );
  t.end();
});

test('P1: added or cleared after the approval: stale', async (t) => {
  const plain = await gift('2026-03-04', '40.00');
  await approveOne(plain);
  await setRestriction(plain, 1, CAMP);
  t.equal(
    await submit(plain),
    'APPROVAL_STALE',
    'a restriction added after an approval without one'
  );
  const named = await gift('2026-03-04', '40.00', CAMP);
  await approveOne(named);
  await setRestriction(named, 1, null);
  t.equal(
    await submit(named),
    'APPROVAL_STALE',
    'a restriction cleared after the approval'
  );
  t.deepEqual(
    [await submitted(plain), await submitted(named)],
    [false, false],
    'neither posted'
  );
  t.end();
});

test("P1: switched after a batch approval: submit_batch stops at it, APPROVAL_STALE, nothing posts (agent-dev's probe)", async (t) => {
  const g = await gift('2026-03-05', '100.00', CAMP);
  const batch = await approveBatch([g]);
  await setRestriction(g, 1, LIBRARY);
  const out = await write('submit_batch', { batchId: batch });
  t.deepEqual(
    [out.posted, out.stoppedAt?.code, await submitted(g), await ledger(g)],
    [0, 'APPROVAL_STALE', false, []],
    'posted 0, stopped on APPROVAL_STALE, no ledger rows'
  );
  t.end();
});

test('P1: a release previews as two 4800 rows, one naming the restriction; the stale words name it', async (t) => {
  const r = await write('create_draft_restriction_release', {
    restriction: CAMP,
    amount: '30.00',
    date: '2026-03-10',
  });
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: r.journalEntry.name,
  });
  t.deepEqual(
    req.approval.posting,
    [
      { account: acc('4800'), party: null, debit: '0.00', credit: '30.00' },
      {
        account: acc('4800'),
        party: null,
        debit: '30.00',
        credit: '0.00',
        donorRestriction: CAMP,
      },
    ],
    'Dr 4800 naming CAMP and Cr 4800 naming none, kept apart (not one row Dr 30 / Cr 30)'
  );
  t.equal(
    lineLabel({ account: acc('4800'), party: null, donorRestriction: CAMP }),
    `${acc('4800')} (donor restriction ${CAMP})`,
    'a row in words names its restriction'
  );
  await decideApproval(fyo, req.approval.id, HUMAN, APPROVER_TOKEN);
  // LIBRARY has 50 to give, so the switched draft saves (the core's own
  // check at save) and only the approval can catch it.
  const out = await write('submit_batch', {
    batchId: await approveBatch([await gift('2026-03-01', '50.00', LIBRARY)]),
  });
  t.equal(out.posted, 1, 'a gift of 50 for LIBRARY posted');
  await setRestriction(r.journalEntry.name, 0, LIBRARY);
  let stale: AgentToolError | null = null;
  try {
    await write('submit_document', {
      schemaName: 'JournalEntry',
      name: r.journalEntry.name,
    });
  } catch (e) {
    stale = e as AgentToolError;
  }
  t.equal(
    stale?.code,
    'APPROVAL_STALE',
    'the release moved to another restriction: stale'
  );
  t.end();
});

test('P1: two restrictions on one account and side in one entry: a posting row each', async (t) => {
  const out = await write('create_draft_journal_entry', {
    date: '2026-03-12',
    lines: [
      { account: bank, debit: '30.00' },
      { account: acc('4110'), credit: '10.00', donorRestriction: CAMP },
      { account: acc('4110'), credit: '20.00', donorRestriction: GALA },
    ],
  });
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: out.name,
  });
  t.deepEqual(
    (req.approval.posting as Any[])
      .filter((l) => l.account === acc('4110'))
      .map((l) => [l.donorRestriction ?? null, l.credit]),
    [
      [CAMP, '10.00'],
      [GALA, '20.00'],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    'two 4110 rows, CAMP 10 and GALA 20, not one of 30 (as the ledger splits them)'
  );
  t.end();
});

test('P1: a document naming no restriction: content and posting have no restriction key (hashes as before)', async (t) => {
  const g = await gift('2026-03-11', '15.00');
  const doc = await fyo.doc.getDoc('JournalEntry', g);
  const content = postingContent(doc) as Any;
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: g,
  });
  t.deepEqual(
    [
      (content.accounts as Any[]).some((l) => 'donorRestriction' in l),
      (req.approval.posting as Any[]).some((l) => 'donorRestriction' in l),
    ],
    [false, false],
    'no donorRestriction key on any line or row'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* P2: the restriction check at the request                            */
/* ------------------------------------------------------------------ */

test('P2: a release that no longer fits, or a retired restriction: refused at the request, single and batch; nothing requested', async (t) => {
  // GALA: 100 given; two releases drafted, 60 and 70, each fits alone.
  await approveBatch([await gift('2026-04-01', '100.00', GALA)]).then((b) =>
    write('submit_batch', { batchId: b })
  );
  const r1 = (
    await write('create_draft_restriction_release', {
      restriction: GALA,
      amount: '60.00',
      date: '2026-04-10',
    })
  ).journalEntry.name;
  const r2 = (
    await write('create_draft_restriction_release', {
      restriction: GALA,
      amount: '70.00',
      date: '2026-04-11',
    })
  ).journalEntry.name;
  await approveOne(r1);
  t.equal(await submit(r1), 'posted', 'the first release posts: 40 left');
  const before = await count('AgentApproval');
  const one = await refused('request_approval', {
    schemaName: 'JournalEntry',
    name: r2,
  });
  t.deepEqual(
    [one.code, one.details?.field, one.details?.coreCode, one.details?.line],
    [
      'BUSINESS_RULE_VIOLATION',
      'name',
      'RESTRICTION_EXCEEDED',
      'lines[0].debit',
    ],
    "request_approval: BUSINESS_RULE_VIOLATION on name, the core's code, the release line"
  );
  t.ok(
    /more than is left/.test(one.message) &&
      /No approval was requested/.test(one.message),
    'in words: more than is left; no approval requested'
  );
  const batch = await refused('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: r2 }],
  });
  const issue = (batch.details?.issues as Any[])?.[0];
  t.deepEqual(
    [batch.code, issue?.field, issue?.coreCode, issue?.line],
    [
      'BUSINESS_RULE_VIOLATION',
      'documents[0].name',
      'RESTRICTION_EXCEEDED',
      'lines[0].debit',
    ],
    'request_batch_approval: on documents[0].name, with the line'
  );

  // A gift naming LIBRARY, drafted; LIBRARY retired after it.
  const g = await gift('2026-04-12', '10.00', LIBRARY);
  await write('update_donor_restriction', { name: LIBRARY, disabled: true });
  const retired = await refused('request_approval', {
    schemaName: 'JournalEntry',
    name: g,
  });
  t.deepEqual(
    [retired.code, retired.details?.coreCode, retired.details?.line],
    [
      'BUSINESS_RULE_VIOLATION',
      'RESTRICTION_DISABLED',
      'lines[1].donorRestriction',
    ],
    'a restriction retired after the draft: refused at the request'
  );
  t.equal(await count('AgentApproval'), before, 'nothing requested');
  t.end();
});

/* ------------------------------------------------------------------ */
/* P3: the release tool resumed; P4: the UI's remark                   */
/* ------------------------------------------------------------------ */

test('P3: create_draft_restriction_release resumed after a stop: the same draft, none made again', async (t) => {
  const input = writeInput('create_draft_restriction_release', {
    restriction: CAMP,
    amount: '5.00',
    date: '2026-05-01',
  });
  const first = (
    await invokeAgentTool(fyo, 'create_draft_restriction_release', input)
  ).result as Any;
  const drafts = await count('JournalEntry');
  const resumed = (await createDraftRestrictionReleaseTool.run(
    { fyo, store: new AgentCallStore(fyo) } as Any,
    input as Any,
    {
      key: 'restriction-release-resumed',
      reference: { schemaName: 'JournalEntry', name: first.journalEntry.name },
      attach: async () => undefined,
    } as Any
  )) as Any;
  t.deepEqual(
    [
      resumed.result.journalEntry.name,
      resumed.result.restriction,
      resumed.result.amount,
      resumed.result.leftAfter,
      await count('JournalEntry'),
    ],
    [first.journalEntry.name, CAMP, '5.00', first.leftAfter, drafts],
    "the first call's draft and answer; no second draft"
  );
  t.end();
});

test('P4: a UI release saved without a remark says only what it is; with one, the remark', async (t) => {
  const body = {
    restriction: CAMP,
    amount: '1.00',
    date: '2026-05-02',
    draftedBy: 'Sam Example',
    idempotencyKey: 'ui-release-camp-0001',
  };
  const remarkOf = async (b: Record<string, unknown>) => {
    const { input } = uiDraftInput(b);
    const out = (
      await invokeAgentTool(fyo, UI_DRAFT_TOOLS['restriction-release'], input)
    ).result as Any;
    return (await fyo.doc.getDoc('JournalEntry', out.journalEntry.name))
      .userRemark;
  };
  t.deepEqual(
    [
      await remarkOf(body),
      await remarkOf({
        ...body,
        idempotencyKey: 'ui-release-camp-0002',
        userRemark: 'the camp ran in June',
      }),
      await fyo.doc
        .getDoc(
          'JournalEntry',
          (
            await write('create_draft_restriction_release', {
              restriction: CAMP,
              amount: '1.00',
              date: '2026-05-03',
            })
          ).journalEntry.name
        )
        .then((d) => d.userRemark),
    ],
    [
      `Release from restriction "${CAMP}"`,
      `Release from restriction "${CAMP}": the camp ran in June`,
      `Release from restriction "${CAMP}": restriction approvals test`,
    ],
    'the UI: no "Drafted in the approval UI by …"; an agent without a remark: its reason, as before'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* A pre-#90 approval still holds                                      */
/* ------------------------------------------------------------------ */

const FIXTURE = path.join(
  __dirname,
  '../../tests/fixtures/approval-content-v3/approval-content-v3.books.db'
);
const OLD_TOKEN = 'fixture-approver-token-acv3-0123456789';
let old: Fyo;

/* ------------------------------------------------------------------ */
/* r180 (#90 follow-up 7): the batch summary's byDimension             */
/* ------------------------------------------------------------------ */

test("r180: a batch's summary lists the restricted rows in byDimension, a release's too", async (t) => {
  const CHOIR = 'Choir (sample)';
  await write('create_donor_restriction', {
    name: CHOIR,
    purpose: `For ${CHOIR}`,
  });
  const first = await gift('2026-04-01', '80.00', CHOIR);
  await approveOne(first);
  t.equal(await submit(first), 'posted', 'a gift of 80 for CHOIR posted');

  const release = await write('create_draft_restriction_release', {
    restriction: CHOIR,
    amount: '25.00',
    date: '2026-04-10',
  });
  const second = await gift('2026-04-11', '40.00', CHOIR);
  const plain = await gift('2026-04-12', '15.00');
  const req = await write('request_batch_approval', {
    documents: [release.journalEntry.name, second, plain].map((name) => ({
      schemaName: 'JournalEntry',
      name,
    })),
  });
  const rows = [
    {
      account: acc('4110'),
      costCenter: null,
      project: null,
      donorRestriction: CHOIR,
      debit: '0.00',
      credit: '40.00',
    },
    {
      account: acc('4800'),
      costCenter: null,
      project: null,
      donorRestriction: CHOIR,
      debit: '25.00',
      credit: '0.00',
    },
  ].sort((a, b) => a.account.localeCompare(b.account));
  t.deepEqual(
    req.batch.summary.byDimension,
    rows,
    "the gift's 4110 credit and the release's 4800 debit, each naming CHOIR; the rows with no restriction (bank, the release's other 4800 row, the plain gift) are not listed"
  );
  t.end();
});

test('a pre-#90 approval (a file made at 1d7ef9b6): still current, and it posts its unchanged draft', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OLD_TOKEN;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-dr-approvals-'));
  const dbPath = path.join(dir, 'acv3.books.db');
  fs.copyFileSync(FIXTURE, dbPath);
  old = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  old.store.appVersion = '0.37.0';
  registerPostingGate(old, approvalsPostingGate);
  await initializeInstance(dbPath, false, '', old);
  // Closed whatever happens: an open file keeps the run from exiting.
  try {
    const ids = (
      (await old.db.getAllRaw('AgentApproval', {
        fields: ['name', 'status'],
        filters: { referenceType: 'JournalEntry', referenceName: 'JV-1001' },
      })) as Any[]
    )
      .filter((a) => a.status === 'approved')
      .map((a) => a.name);
    const shown = (await invokeAgentTool(old, 'get_approval', { id: ids[0] }))
      .result as Any;
    t.deepEqual(
      [ids.length, shown.current, shown.effectiveStatus],
      [1, true, 'approved'],
      "JV-1001's approval: current (its content hash unchanged by #90)"
    );
    await invokeAgentTool(old, 'submit_document', {
      idempotencyKey: 'dra-old-submit-1',
      agentId: 'restriction-approvals-agent',
      reason: 'old approval',
      schemaName: 'JournalEntry',
      name: 'JV-1001',
    });
    t.ok(
      (await old.doc.getDoc('JournalEntry', 'JV-1001')).submitted,
      'JV-1001 posted under it'
    );
  } finally {
    await old.close();
  }
  t.end();
});

closeTestFyo(fyo, __filename);
