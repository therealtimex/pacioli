/**
 * Pacioli (#46, lead core2-task r42/r43): approvals and batches are signed
 * and verified with the approver token of their own company.
 *
 * - One company is as before: `main`'s token is the env, inside a request and
 *   outside one; a decision signed before verifies and posts after.
 * - A decision signed in A, copied into B's rows (B's draft the same as A's),
 *   is refused at B's posting: B's token does not verify it. With B's token
 *   made A's, the same copy posts, so the token is what refuses it.
 * - A request of one company can neither decide nor post in another's file.
 * - Outside a request, `main`'s token (the env) is used only while no other
 *   company is open; with one open, deciding and posting are refused.
 * - The views (get_approval, get_batch_approval) verify with the request's
 *   company's token: A's copied decision is `invalid` in B (verifier-2 r59).
 *
 * Until #46 P3 the tool layer and the approver surface refused posting and
 * deciding for a company other than `main` (`assertCompanyMayPost`). P3
 * (tools-dev) lifted that block, so B's submit_document now reaches the
 * core, and one pin shows the copied decision is refused there too.
 *
 * Two synthetic test companies in one process (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { registerCompany, resetCompanies } from '../../server/companies';
import {
  agentToken,
  AGENT_APPROVAL,
  approverToken,
  decideApproval,
  describeApproval,
  getApproval,
  keyIdFor,
  requireApproverToken,
  signatureValid,
} from '../approvals';
import {
  AGENT_APPROVAL_BATCH,
  AGENT_APPROVAL_BATCH_ITEM,
  decideBatch,
  describeBatch,
  getBatch,
} from '../batches';
import {
  CompanyContext,
  furtherCompaniesOpen,
  MAIN_COMPANY,
  runInCompany,
} from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { postApprovedBatch } from '../tools/batches';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN_MAIN = 'company-tokens-main-approver-0123456789';
const AGENT_MAIN = 'company-tokens-main-agent-0123456789ab';
const TOKEN_B = 'company-tokens-b-approver-0123456789abc';
const AGENT_B = 'company-tokens-b-agent-0123456789abcdef';

const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
const restore = (k: string, v: string | undefined) =>
  v === undefined ? delete process.env[k] : (process.env[k] = v);

const a = getTestFyo({ postingGate: approvalsPostingGate });
const b = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(a, `${__filename}-A`);
setupTestFyo(b, `${__filename}-B`);

/** `main` as `server/companies.ts` builds it: the env tokens. */
const mainCtx: CompanyContext = {
  id: MAIN_COMPANY,
  fyo: () => a,
  approverToken: () => process.env.PACIOLI_APPROVER_TOKEN,
  agentToken: () => process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
const bCtx: CompanyContext = {
  id: 'b',
  fyo: () => b,
  approverToken: () => TOKEN_B,
  agentToken: () => AGENT_B,
};
const inMain = <T>(fn: () => T) => runInCompany(mainCtx, fn);
const inB = <T>(fn: () => T) => runInCompany(bCtx, fn);

let seq = 0;
const write = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `company-tokens-${tool}-${++seq}`,
      agentId: 'company-tokens-agent',
      reason: 'company tokens test',
      ...input,
    })
  ).result as Any;
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    return err as Any;
  }
  return null;
};

const leaf = async (fyo: Fyo, filters: Record<string, unknown>) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { isGroup: false, ...filters },
      limit: 1,
    })) as Any[]
  )[0].name as string;
const journal = async (fyo: Fyo, amount: number) => {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-04',
    userRemark: `company tokens ${amount}`,
  }) as Any;
  await je.append('accounts', {
    account: await leaf(fyo, { rootType: 'Expense' }),
    debit: fyo.pesa(amount),
  });
  await je.append('accounts', {
    account: await leaf(fyo, { accountType: 'Cash' }),
    credit: fyo.pesa(amount),
  });
  await je.sync();
  return je.name as string;
};
/** The same draft in A and in B (same name, same content). */
const pair = async (amount: number) => {
  const inA = await journal(a, amount);
  const inBFile = await journal(b, amount);
  if (inA !== inBFile) throw new Error(`names differ: ${inA} / ${inBFile}`);
  return inA;
};
const ledgerRows = async (fyo: Fyo, name?: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: name ? { referenceName: name } : {},
    })) as Any[]
  ).length;
const isSubmitted = async (fyo: Fyo, name: string) =>
  Number(await fyo.getValue(ModelNameEnum.JournalEntry, name, 'submitted')) ===
  1;

const request = async (fyo: Fyo, name: string) =>
  (
    await write(fyo, 'request_approval', {
      schemaName: ModelNameEnum.JournalEntry,
      name,
    })
  ).approval.id as string;
const decide = (fyo: Fyo, id: string, token: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    token
  );
const submit = (fyo: Fyo, name: string) =>
  write(fyo, 'submit_document', {
    schemaName: ModelNameEnum.JournalEntry,
    name,
  });
/** The core's submit, through the gate (no tool layer). */
const coreSubmit = async (fyo: Fyo, name: string) =>
  await (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name)).submit();
/** The core's batch post (what submit_batch runs after its checks). */
const postBatch = (fyo: Fyo, batchId: string) =>
  postApprovedBatch(
    fyo,
    { batchId },
    { agentId: 'company-tokens-agent', key: `company-tokens-batch-${++seq}` }
  );
const view = async (fyo: Fyo, tool: string, id: string) =>
  (await invokeAgentTool(fyo, tool, { id })).result as Any;

/** Copies rows of `schema` from A into B, as stored. */
async function copyRows(schema: string, filters: Record<string, string>) {
  const fields = a.schemaMap[schema]!.fields.filter(
    (f) => f.fieldtype !== 'Table'
  ).map((f) => f.fieldname);
  const rows = (await a.db.getAllRaw(schema, { fields, filters })) as Any[];
  for (const row of rows) await b.db.insert(schema, row);
  return rows.length;
}

test('one company: main is the env, inside a request and outside one', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN_MAIN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_MAIN;
  t.equal(furtherCompaniesOpen(), false, 'no other company is open');
  t.equal(approverToken(), TOKEN_MAIN, 'outside a request: the env');
  t.equal(agentToken(), AGENT_MAIN, "outside a request: the env's agent token");
  t.equal(requireApproverToken(a), TOKEN_MAIN, 'required, for A: the env');
  t.equal(
    inMain(() => approverToken()),
    TOKEN_MAIN,
    "in main's request: the env"
  );
  t.equal(
    inMain(() => requireApproverToken(a)),
    TOKEN_MAIN,
    "required in main's request, for A: the env"
  );
  t.equal(
    inB(() => approverToken()),
    TOKEN_B,
    "in B's request: B's"
  );
  t.equal(
    inB(() => agentToken()),
    AGENT_B,
    "in B's request: B's agent token"
  );
});

test("a decision signed outside any request verifies and posts in main's request", async (t) => {
  const name = await pair(110);
  const id = await request(a, name);
  const { record } = await decide(a, id, TOKEN_MAIN);
  t.equal(record.keyId, keyIdFor(TOKEN_MAIN), "signed with the env's key");
  t.ok(signatureValid(TOKEN_MAIN, record), 'it verifies with the env token');
  await inMain(() => submit(a, name));
  t.ok(await isSubmitted(a, name), "posted in main's request");
  t.ok((await ledgerRows(a, name)) > 0, 'its ledger rows are written');
});

test("a decision signed in main's request is the env's, byte for byte, and posts outside one", async (t) => {
  const name = await pair(120);
  const id = await inMain(() => request(a, name));
  const { record } = await inMain(() => decide(a, id, requireApproverToken(a)));
  t.equal(record.keyId, keyIdFor(TOKEN_MAIN), "the env's key id");
  t.ok(
    signatureValid(TOKEN_MAIN, (await getApproval(a, id))!),
    'it verifies with the env token, outside any request'
  );
  await submit(a, name);
  t.ok(await isSubmitted(a, name), 'posted outside a request (one company)');
});

test("lead r42's cross pin: A's decision copied into B's rows is refused at B's posting", async (t) => {
  const name = await pair(130);
  const id = await inMain(() => request(a, name));
  await inMain(() => decide(a, id, requireApproverToken(a)));
  t.equal(
    await copyRows(AGENT_APPROVAL, { name: id }),
    1,
    "A's approval row copied into B as stored"
  );
  const copy = (await getApproval(b, id))!;
  t.equal(copy.status, 'approved', "B now holds A's approved decision");
  t.ok(signatureValid(TOKEN_MAIN, copy), "it verifies with A's token");
  t.notOk(signatureValid(TOKEN_B, copy), "not with B's");

  t.equal(
    (await inB(() => view(b, 'get_approval', id))).effectiveStatus,
    'invalid',
    "B's view of it (get_approval in B's request): invalid"
  );
  t.equal(
    (await inB(() => view(b, 'get_approval', id))).decision.signatureCheck,
    'invalid',
    "#87: signed with another open company's key: invalid, not an earlier key"
  );
  t.equal(
    (await inMain(() => view(a, 'get_approval', id))).effectiveStatus,
    'approved',
    "A's view of its own: approved"
  );

  const before = await ledgerRows(b);
  const viaTool = await refused(() => inB(() => submit(b, name)));
  t.equal(
    viaTool?.code,
    'APPROVAL_INVALID',
    "submit_document in B's request (P3 lifted the block): APPROVAL_INVALID"
  );
  const err = await refused(() => inB(() => coreSubmit(b, name)));
  t.equal(
    err?.code,
    'APPROVAL_INVALID',
    "the core's submit in B's request: APPROVAL_INVALID"
  );
  t.ok(
    /signature or stored snapshot does not verify/.test(String(err?.message)),
    'naming the signature'
  );
  t.notOk(await isSubmitted(b, name), "B's draft is not posted");
  t.equal(await ledgerRows(b), before, 'no ledger row written in B');

  // The control: the same copy, with B's token made A's, posts. So the
  // token is what refused it, not the copy.
  const sameTokenAsA: CompanyContext = {
    ...bCtx,
    approverToken: () => TOKEN_MAIN,
  };
  await runInCompany(sameTokenAsA, () => coreSubmit(b, name));
  t.ok(
    await isSubmitted(b, name),
    "control: with A's token as B's, the same copy posts"
  );
});

test("one company's request can neither decide nor post in another company's file", async (t) => {
  const name = await pair(140);
  const id = await inB(() => request(b, name));
  const decideErr = await refused(() =>
    inMain(() => decide(b, id, TOKEN_MAIN))
  );
  t.equal(
    decideErr?.code,
    'APPROVER_SURFACE_DISABLED',
    "deciding B's approval in main's request: refused"
  );
  t.ok(
    /company main's, and the approval is in another company's file/.test(
      String(decideErr?.message)
    ),
    "naming the request's company"
  );
  t.equal((await getApproval(b, id))!.status, 'pending', 'still pending');

  await inB(() => decide(b, id, requireApproverToken(b)));
  const decided = (await getApproval(b, id))!;
  t.equal(decided.keyId, keyIdFor(TOKEN_B), "decided in B's request: B's key");
  t.ok(signatureValid(TOKEN_B, decided), "it verifies with B's token");
  t.equal(
    (await inB(() => view(b, 'get_approval', id))).effectiveStatus,
    'approved',
    "B's view of its own decision: approved"
  );

  const postErr = await refused(() => inMain(() => submit(b, name)));
  t.equal(
    postErr?.code,
    'APPROVER_SURFACE_DISABLED',
    "posting B's draft in main's request: refused"
  );
  t.notOk(await isSubmitted(b, name), 'not posted');
  t.equal(await ledgerRows(b, name), 0, 'no ledger row');

  await inB(() => coreSubmit(b, name));
  t.ok(await isSubmitted(b, name), "in B's own request it posts");
});

test('outside a request: the env only while no other company is open', async (t) => {
  const name = await pair(150);
  const id = await request(a, name);
  await decide(a, id, TOKEN_MAIN);
  const pendingName = await pair(151);
  const pendingId = await request(a, pendingName);

  registerCompany({ ...bCtx, id: 'company-tokens-b' });
  try {
    t.equal(furtherCompaniesOpen(), true, 'another company is open');
    const postErr = await refused(() => coreSubmit(a, name));
    t.equal(
      postErr?.code,
      'APPROVER_SURFACE_DISABLED',
      'posting outside a request: refused'
    );
    t.ok(
      /Several companies are open and this runs outside a company's request/.test(
        String(postErr?.message)
      ),
      'saying why'
    );
    t.notOk(await isSubmitted(a, name), 'not posted');
    const decideErr = await refused(() => decide(a, pendingId, TOKEN_MAIN));
    t.equal(
      decideErr?.code,
      'APPROVER_SURFACE_DISABLED',
      'deciding outside a request: refused'
    );
    t.equal(
      (await getApproval(a, pendingId))!.status,
      'pending',
      'still pending'
    );
    await inMain(() => submit(a, name));
    t.ok(await isSubmitted(a, name), "in main's request it posts");
  } finally {
    resetCompanies();
  }
  t.equal(furtherCompaniesOpen(), false, 'main only again');
  await decide(a, pendingId, TOKEN_MAIN);
  await submit(a, pendingName);
  t.ok(
    await isSubmitted(a, pendingName),
    'with main only, deciding and posting outside a request work as before'
  );
});

test("batches: A's batch copied into B is refused at B's posting; one company's request can't decide another's", async (t) => {
  const names = [await pair(160), await pair(161)];
  const requested = await inMain(() =>
    write(a, 'request_batch_approval', {
      documents: names.map((name) => ({
        schemaName: ModelNameEnum.JournalEntry,
        name,
      })),
    })
  );
  const batchId = requested.batch.id as string;
  await inMain(() =>
    decideBatch(
      a,
      batchId,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      requireApproverToken(a)
    )
  );
  t.equal(
    await copyRows(AGENT_APPROVAL_BATCH, { name: batchId }),
    1,
    'batch row copied'
  );
  t.equal(
    await copyRows(AGENT_APPROVAL_BATCH_ITEM, { batch: batchId }),
    2,
    'its two items copied'
  );

  t.equal(
    (await inB(() => view(b, 'get_batch_approval', batchId))).effectiveStatus,
    'invalid',
    "B's view of the copied batch: invalid"
  );
  t.equal(
    (await inMain(() => view(a, 'get_batch_approval', batchId)))
      .effectiveStatus,
    'approved',
    "A's view of its own batch: approved"
  );

  const before = await ledgerRows(b);
  const err = await refused(() => inB(() => postBatch(b, batchId)));
  t.equal(
    err?.code,
    'APPROVAL_INVALID',
    "the batch post in B's request: refused"
  );
  t.ok(
    /signature does not verify/.test(String(err?.message)),
    'naming the signature'
  );
  t.equal(await ledgerRows(b), before, 'no ledger row written in B');
  for (const name of names)
    t.notOk(await isSubmitted(b, name), `${name} not posted in B`);

  const crossErr = await refused(() =>
    inMain(() => write(b, 'submit_batch', { batchId }))
  );
  t.equal(
    crossErr?.code,
    'APPROVER_SURFACE_DISABLED',
    "submit_batch on B's file in main's request: refused"
  );
  t.equal(await ledgerRows(b), before, 'still no ledger row in B');

  const decideErr = await refused(() =>
    inB(() =>
      decideBatch(
        a,
        batchId,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        TOKEN_B
      )
    )
  );
  t.equal(
    decideErr?.code,
    'APPROVER_SURFACE_DISABLED',
    "deciding A's batch in B's request: refused"
  );

  await inMain(() => write(a, 'submit_batch', { batchId }));
  for (const name of names)
    t.ok(await isSubmitted(a, name), `${name} posts in A, in main's request`);
});

test("the gate's batch path: a document of B's batch, posted in main's request, is refused; in B's it posts", async (t) => {
  const name = await pair(170);
  const requested = await inB(() =>
    write(b, 'request_batch_approval', {
      documents: [{ schemaName: ModelNameEnum.JournalEntry, name }],
    })
  );
  const batchId = requested.batch.id as string;
  await inB(() =>
    decideBatch(
      b,
      batchId,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      requireApproverToken(b)
    )
  );
  const err = await refused(() => inMain(() => submit(b, name)));
  t.equal(
    err?.code,
    'APPROVER_SURFACE_DISABLED',
    "submit_document of B's batch item in main's request: refused"
  );
  t.notOk(await isSubmitted(b, name), 'not posted');
  t.equal(await ledgerRows(b, name), 0, 'no ledger row');
  await inB(() => coreSubmit(b, name));
  t.ok(await isSubmitted(b, name), "in B's request it posts under its batch");
});

test("lead r48: outside a request with two companies open, the tokens and the views throw, never 'invalid'; one company: as before", async (t) => {
  const name = await pair(180);
  const id = await request(a, name);
  await decide(a, id, TOKEN_MAIN);
  const requested = await write(a, 'request_batch_approval', {
    documents: [
      { schemaName: ModelNameEnum.JournalEntry, name: await pair(181) },
    ],
  });
  const batchId = requested.batch.id as string;
  const approval = (await getApproval(a, id))!;
  const batch = (await getBatch(a, batchId))!;

  registerCompany({ ...bCtx, id: 'company-tokens-r48' });
  try {
    const outside = async (what: string, fn: () => unknown) => {
      let error: Any = null;
      let result: Any = 'returned';
      try {
        result = await fn();
      } catch (e) {
        error = e;
      }
      t.equal(error?.code, 'APPROVER_SURFACE_DISABLED', `${what}: throws`);
      t.ok(
        /outside a company's request while 2 companies are open: no approver token to use/.test(
          String(error?.message)
        ),
        `${what}: saying why`
      );
      t.notEqual(result?.effectiveStatus, 'invalid', `${what}: not 'invalid'`);
    };
    await outside('approverToken()', () => approverToken());
    await outside('agentToken()', () => agentToken());
    await outside('describeApproval', () => describeApproval(a, approval));
    await outside('describeBatch', () => describeBatch(a, batch));
    // assertApproverCompany keeps its own message, first (r42's pins).
    let own = '';
    try {
      requireApproverToken(a);
    } catch (e) {
      own = String((e as Error).message);
    }
    t.ok(
      /Several companies are open and this runs outside a company's request/.test(
        own
      ),
      "requireApproverToken(fyo): assertApproverCompany's message, first"
    );
    t.equal(
      (await inMain(() => describeApproval(a, approval))).effectiveStatus,
      'approved',
      "in main's request: the view as before"
    );
  } finally {
    resetCompanies();
  }
  t.equal(approverToken(), TOKEN_MAIN, 'one company again: the env');
  t.equal(
    (await describeApproval(a, approval)).effectiveStatus,
    'approved',
    'one company, outside a request: the view as before'
  );
  t.ok(
    ['pending', 'approved'].includes(
      String((await describeBatch(a, batch)).effectiveStatus)
    ),
    'one company, outside a request: the batch view as before'
  );
});

/*
 * #87 (lead r164): a decision signed with an approver key replaced since.
 * The keys are made up (rule 9); main's env is set to each in turn.
 */
const KEY_OLD = 'company-tokens-old-approver-0123456789ab';
const KEY_NEW = 'company-tokens-new-approver-0123456789cd';
const useKey = (key: string) => (process.env.PACIOLI_APPROVER_TOKEN = key);
const reject = (fyo: Fyo, id: string, token: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'reject',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'not this one',
    },
    token
  );
const described = (id: string) =>
  inMain(async () => describeApproval(a, (await getApproval(a, id))!));
const approveBatch = (batchId: string, token: string) =>
  decideBatch(
    a,
    batchId,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    token
  );

test('#87 (lead r164) a single approval decided with a replaced key: earlierKey, approved again, posts', async (t) => {
  resetCompanies();
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_MAIN;
  useKey(KEY_OLD);
  const waiting = await journal(a, 871);
  const waitingId = await inMain(() => request(a, waiting));
  await inMain(() => decide(a, waitingId, KEY_OLD));
  const posted = await journal(a, 872);
  const postedId = await inMain(() => request(a, posted));
  await inMain(() => decide(a, postedId, KEY_OLD));
  await inMain(() => submit(a, posted));
  const rejected = await journal(a, 873);
  const rejectedId = await inMain(() => request(a, rejected));
  await inMain(() => reject(a, rejectedId, KEY_OLD));
  const changed = await journal(a, 874);
  const changedId = await inMain(() => request(a, changed));
  await inMain(() => decide(a, changedId, KEY_OLD));
  const doc = (await a.doc.getDoc(ModelNameEnum.JournalEntry, changed)) as Any;
  await doc.set('date', '2026-05-05');
  await doc.sync();

  useKey(KEY_NEW);
  t.notEqual(keyIdFor(KEY_OLD), keyIdFor(KEY_NEW), 'the two keys differ');

  const w = await described(waitingId);
  t.equal(
    w.decision?.signatureCheck,
    'earlierKey',
    'approved, not posted: earlierKey'
  );
  t.equal(
    w.decision?.signatureValid,
    null,
    "signatureValid: null (today's key can't tell)"
  );
  t.equal(
    w.effectiveStatus,
    'unverifiable',
    'effectiveStatus: unverifiable, not invalid'
  );
  const viaTool = await inMain(() => view(a, 'get_approval', waitingId));
  t.equal(
    viaTool.effectiveStatus,
    'unverifiable',
    'get_approval: unverifiable'
  );
  t.equal(
    viaTool.decision.signatureCheck,
    'earlierKey',
    'get_approval: earlierKey'
  );

  const p = await described(postedId);
  t.equal(
    p.effectiveStatus,
    'posted',
    'posted before the key changed: still posted'
  );
  t.equal(p.decision?.signatureCheck, 'earlierKey', 'its decision: earlierKey');
  const r = await described(rejectedId);
  t.equal(r.effectiveStatus, 'rejected', 'rejected: still rejected');
  t.equal(r.decision?.signatureCheck, 'earlierKey', 'its decision: earlierKey');
  const c = await described(changedId);
  t.equal(
    c.effectiveStatus,
    'stale',
    'approved, then the draft changed: still stale'
  );

  // Lead's item 3: the gate is unchanged; it says to approve it again.
  const before = await ledgerRows(a, waiting);
  const err = await refused(() => inMain(() => submit(a, waiting)));
  t.equal(
    err?.code,
    'APPROVAL_INVALID',
    'submit_document: refused, APPROVAL_INVALID'
  );
  t.equal(
    err?.details?.signature,
    'earlierKey',
    'details.signature: earlierKey'
  );
  t.equal(err?.details?.approvalId, waitingId, 'naming the approval');
  t.ok(
    /earlier approver key, replaced since/.test(String(err?.message)) &&
      /request_approval/.test(String(err?.message)),
    'in words: an earlier key, and to request approval again'
  );
  const coreErr = await refused(() => inMain(() => coreSubmit(a, waiting)));
  t.equal(coreErr?.code, 'APPROVAL_INVALID', "the core's submit: refused too");
  t.notOk(await isSubmitted(a, waiting), 'not posted');
  t.equal(await ledgerRows(a, waiting), before, 'no ledger row written');

  // Asked again: a new request (the old approved one doesn't stand for it).
  const againId = await inMain(() => request(a, waiting));
  t.notEqual(againId, waitingId, 'request_approval makes a new request');
  t.equal(
    (await described(againId)).effectiveStatus,
    'pending',
    'the new one is pending'
  );
  const pendingErr = await refused(() => inMain(() => submit(a, waiting)));
  t.equal(
    pendingErr?.code,
    'APPROVAL_PENDING',
    'while it waits: APPROVAL_PENDING'
  );
  t.equal(
    await inMain(() => request(a, waiting)),
    againId,
    'asked a third time: the pending one again'
  );
  await inMain(() => decide(a, againId, KEY_NEW));
  await inMain(() => submit(a, waiting));
  t.ok(await isSubmitted(a, waiting), "approved with today's key, it posts");
  const old = await described(waitingId);
  t.equal(
    old.effectiveStatus,
    'unused',
    'the old one: Not used (kept, not invalid)'
  );
  t.equal(
    old.decision?.signatureCheck,
    'earlierKey',
    'still said as an earlier key'
  );
});

test('#87 (lead r164) invalid stays for a signature that fails under the key it names', async (t) => {
  useKey(KEY_NEW);
  const name = await journal(a, 875);
  const id = await inMain(() => request(a, name));
  await inMain(() => decide(a, id, KEY_NEW));
  t.equal(
    (await described(id)).decision?.signatureCheck,
    'valid',
    'decided today: valid'
  );
  await a.db.update(AGENT_APPROVAL, {
    name: id,
    decisionReason: 'rewritten later',
  });
  const v = await described(id);
  t.equal(
    v.decision?.signatureCheck,
    'invalid',
    "rewritten, naming today's key: invalid"
  );
  t.equal(v.decision?.signatureValid, false, 'signatureValid: false');
  t.equal(v.effectiveStatus, 'invalid', 'effectiveStatus: invalid');
  const err = await refused(() => inMain(() => submit(a, name)));
  t.equal(err?.code, 'APPROVAL_INVALID', 'refused');
  t.equal(
    err?.details?.signature,
    undefined,
    'no signature detail: not an earlier key'
  );
  t.ok(
    /does not verify under the key it names/.test(String(err?.message)),
    'in words: it fails under its own key'
  );
  t.notOk(await isSubmitted(a, name), 'not posted');
  // lead r167 (#87 open point a): an invalid approved one posts nothing
  // either, so asking again makes a new request, as for an earlier key.
  const againId = await inMain(() => request(a, name));
  t.notEqual(
    againId,
    id,
    'asked again: a new request (the invalid one is passed over)'
  );
  t.equal(
    (await described(againId)).effectiveStatus,
    'pending',
    'the new one is pending'
  );
  t.equal(
    await inMain(() => request(a, name)),
    againId,
    'asked a third time: the pending one again'
  );
  await inMain(() => decide(a, againId, KEY_NEW));
  await inMain(() => submit(a, name));
  t.ok(await isSubmitted(a, name), 'approved again, it posts');
  t.equal(
    (await described(id)).decision?.signatureCheck,
    'invalid',
    'the old one stays as it was: invalid'
  );
});

test('#87 (lead r167) a batch whose signature fails under the key it names: invalid, passed over when asked again', async (t) => {
  useKey(KEY_NEW);
  const names = [await journal(a, 891), await journal(a, 892)];
  const docs = names.map((name) => ({
    schemaName: ModelNameEnum.JournalEntry,
    name,
  }));
  const first = (
    await inMain(() => write(a, 'request_batch_approval', { documents: docs }))
  ).batch.id as string;
  await inMain(() => approveBatch(first, KEY_NEW));
  await a.db.update('AgentApprovalBatch', {
    name: first,
    decisionReason: 'rewritten later',
  });
  const v = await inMain(async () =>
    describeBatch(a, (await getBatch(a, first))!)
  );
  t.deepEqual(
    [v.decision?.signatureCheck, v.effectiveStatus],
    ['invalid', 'invalid'],
    "rewritten, naming today's key: invalid"
  );
  const err = await refused(() =>
    inMain(() => write(a, 'submit_batch', { batchId: first }))
  );
  t.equal(err?.code, 'APPROVAL_INVALID', 'submit_batch: refused');
  const second = (
    await inMain(() => write(a, 'request_batch_approval', { documents: docs }))
  ).batch.id as string;
  t.notEqual(second, first, 'request_batch_approval: a new batch');
  await inMain(() => approveBatch(second, KEY_NEW));
  await inMain(() => write(a, 'submit_batch', { batchId: second }));
  t.ok(
    (await isSubmitted(a, names[0])) && (await isSubmitted(a, names[1])),
    'approved again, both post'
  );
});

test('#87 (lead r164) a decision with no keyId: noKey, unchecked, not tampered; posts nothing', async (t) => {
  useKey(KEY_OLD);
  const name = await journal(a, 876);
  const id = await inMain(() => request(a, name));
  await inMain(() => decide(a, id, KEY_OLD));
  await a.db.update(AGENT_APPROVAL, { name: id, keyId: null });
  t.equal(
    (await described(id)).decision?.signatureCheck,
    'valid',
    "no keyId, and today's key verifies it: valid (it posts as before)"
  );
  useKey(KEY_NEW);
  const v = await described(id);
  t.equal(v.decision?.keyId, null, 'no keyId');
  t.equal(
    v.decision?.signatureCheck,
    'noKey',
    "today's key doesn't verify it: noKey"
  );
  t.equal(v.decision?.signatureValid, null, 'signatureValid: null');
  t.equal(v.effectiveStatus, 'unverifiable', 'unverifiable, not invalid');
  const err = await refused(() => inMain(() => submit(a, name)));
  t.equal(err?.code, 'APPROVAL_INVALID', 'refused');
  t.equal(err?.details?.signature, 'noKey', 'details.signature: noKey');
  t.ok(
    /records no approver key/.test(String(err?.message)),
    'in words: no key recorded'
  );
  t.notOk(await isSubmitted(a, name), 'not posted');
  useKey(KEY_OLD);
  await inMain(() => submit(a, name));
  t.ok(
    await isSubmitted(a, name),
    'control: with the key it was signed with back, it posts'
  );
  useKey(KEY_NEW);
});

test('#87 (lead r164) a batch decided with a replaced key: earlierKey, refused at posting, approved again', async (t) => {
  useKey(KEY_OLD);
  const names = [await journal(a, 877), await journal(a, 878)];
  const docs = names.map((name) => ({
    schemaName: ModelNameEnum.JournalEntry,
    name,
  }));
  const first = (
    await inMain(() => write(a, 'request_batch_approval', { documents: docs }))
  ).batch.id as string;
  await inMain(() => approveBatch(first, KEY_OLD));
  useKey(KEY_NEW);

  const v = await inMain(async () =>
    describeBatch(a, (await getBatch(a, first))!)
  );
  t.equal(v.decision?.signatureCheck, 'earlierKey', 'the batch: earlierKey');
  t.equal(v.decision?.signatureValid, null, 'signatureValid: null');
  t.equal(v.effectiveStatus, 'unverifiable', 'effectiveStatus: unverifiable');
  t.equal(
    (await inMain(() => view(a, 'get_batch_approval', first))).effectiveStatus,
    'unverifiable',
    'get_batch_approval: unverifiable'
  );

  const before = await ledgerRows(a);
  const err = await refused(() =>
    inMain(() => write(a, 'submit_batch', { batchId: first }))
  );
  t.equal(err?.code, 'APPROVAL_INVALID', 'submit_batch: refused');
  t.equal(
    err?.details?.signature,
    'earlierKey',
    'details.signature: earlierKey'
  );
  t.ok(
    /earlier approver key, replaced since/.test(String(err?.message)) &&
      /request_batch_approval/.test(String(err?.message)),
    'in words: an earlier key, and to request a batch again'
  );
  const gateErr = await refused(() => inMain(() => submit(a, names[0])));
  t.equal(gateErr?.code, 'APPROVAL_INVALID', "the gate's batch path: refused");
  t.equal(
    gateErr?.details?.signature,
    'earlierKey',
    'details.signature: earlierKey'
  );
  t.deepEqual(gateErr?.details?.batchIds, [first], 'naming the batch');
  t.equal(await ledgerRows(a), before, 'no ledger row written');

  const second = (
    await inMain(() => write(a, 'request_batch_approval', { documents: docs }))
  ).batch.id as string;
  t.notEqual(second, first, 'request_batch_approval: a new batch');
  await inMain(() => approveBatch(second, KEY_NEW));
  // verifier-2 r117 note 3 (V3): with no approver token configured, the
  // tool's own check refuses (nothing to check the signature with).
  delete process.env.PACIOLI_APPROVER_TOKEN;
  const noToken = await refused(() =>
    inMain(() => write(a, 'submit_batch', { batchId: second }))
  );
  useKey(KEY_NEW);
  t.equal(
    noToken?.code,
    'APPROVAL_INVALID',
    'no approver token configured: submit_batch refused'
  );
  t.equal(noToken?.details?.signature, undefined, 'not said as an earlier key');
  t.equal(await ledgerRows(a), before, 'still no ledger row written');
  await inMain(() => write(a, 'submit_batch', { batchId: second }));
  for (const name of names)
    t.ok(await isSubmitted(a, name), `${name} posts with the new batch`);
  useKey(TOKEN_MAIN);
});

test('cleanup', async () => {
  resetCompanies();
  restore('PACIOLI_APPROVER_TOKEN', saved.approver);
  restore('PACIOLI_AGENT_TOOL_TOKEN', saved.agent);
});

closeTestFyo(a, `${__filename}-A`);
closeTestFyo(b, `${__filename}-B`);
