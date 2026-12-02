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
 * Master (#46 P2) still refuses posting and deciding for a company other
 * than `main` in the tool layer and on the approver surface
 * (`assertCompanyMayPost`, until tools-dev's P3 lifts it). So B posts here
 * through the core (the gate), in B's request, as P3 will; one pin shows
 * the tool layer's refusal is still there.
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
    (await inMain(() => view(a, 'get_approval', id))).effectiveStatus,
    'approved',
    "A's view of its own: approved"
  );

  const before = await ledgerRows(b);
  const blocked = await refused(() => inB(() => submit(b, name)));
  t.deepEqual(
    [blocked?.code, blocked?.details?.reason],
    ['POSTING_REFUSED', 'company_signing_pending'],
    "submit_document in B's request: master's block (until P3) refuses it first"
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

test('cleanup', async () => {
  resetCompanies();
  restore('PACIOLI_APPROVER_TOKEN', saved.approver);
  restore('PACIOLI_AGENT_TOOL_TOKEN', saved.agent);
});

closeTestFyo(a, `${__filename}-A`);
closeTestFyo(b, `${__filename}-B`);
