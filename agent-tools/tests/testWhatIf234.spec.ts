/**
 * Issue 234, round 1 (RFC research/advisory/10, option D; lead's OK
 * team/task/tz1/234/LEAD-OK-234-r1.md): what-if copies of the books, and
 * the books' refusal of a copy. Nothing posts in a copy in this round.
 *
 * - I3/I4: a copy, or a copy whose marker was dropped but which holds a
 *   copy's traces, is never taken for books; the books holding their own
 *   what-if records still are.
 * - I5: the copy is scrubbed (sign-ins, e-invoicing, open approvals, the
 *   name); the books are unchanged but for the call and its record.
 * - I9: a backup never holds a copy.
 * - §5: folder and file modes, the cap, the disk check, a failure leaves
 *   nothing, expiry, leftovers, refresh, delete, ids, a resumed call.
 * - Lead (5): a copy made while a write is queued, or mid-transaction,
 *   holds all of it or none.
 *
 * A synthetic Vietnamese company; every name and figure is made up
 * (rule 9). Its data dir is the run's temp folder.
 */
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval, signatureValid } from '../approvals';
import { batchSignatureValid, decideBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { readPasskeys } from '../passkeys';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { builderHooks, COPY_FILE, TEMP_FILE } from '../whatif/builder';
import {
  refuseWhatIfFile,
  whatIfReasonOf,
  WHATIF_MARKER_TABLE,
} from '../whatif/check';
import { copyIdFor, createWhatIfTool, deleteWhatIfTool } from '../tools/whatif';
import {
  createCopy,
  expireCopies,
  refreshCopy,
  registryHooks,
  whatIfMax,
  whatIfTtlDays,
} from '../whatif/registry';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif234-'));
const dbPath = path.join(tmp, 'pacioli.books.db');
const root = path.join(tmp, 'whatif');
const APPROVER_TOKEN = 'whatif-234-approver-token-0123456789ab';
const DAY = 24 * 60 * 60 * 1000;
/** Issue 360: as if a passkey had signed a decision; no rule asks for one. */
const SIGNED = {
  passkey: 'synthetic',
  passkeyStatement: '{}',
  passkeyAssertion: '{"synthetic":true}',
};
let fyo: Fyo;
let seq = 0;
const acc: Record<string, string> = {};

const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, {
    idempotencyKey: key ?? `whatif-234-${tool}-${++seq}`,
    agentId: 'whatif-234-agent',
    reason: 'what-if test',
    ...input,
  });
const refused = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e as Any;
  }
};
const reasonOf = (e: Any) => e?.details?.reason ?? null;
const sha = (file: string) =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const mode = (p: string) => fs.statSync(p).mode & 0o777;
const copyFile = (id: string) => path.join(root, id, COPY_FILE);
const ls = (dir: string) =>
  fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];

/** Reads a SQLite file with a query, read-only. */
function query(file: string, sql: string, ...params: unknown[]): Any[] {
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(sql).all(...params);
  } finally {
    db.close();
  }
}

/** Each table's rows, hashed: what a table diff compares. */
function tableHashes(file: string): Record<string, string> {
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    const out: Record<string, string> = {};
    for (const { name } of db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
      )
      .all() as { name: string }[])
      out[name] = createHash('sha256')
        .update(
          JSON.stringify(
            db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all()
          )
        )
        .digest('hex');
    return out;
  } finally {
    db.close();
  }
}
const changedTables = (a: Record<string, string>, b: Record<string, string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => a[k] !== b[k])
    .sort();

async function draftJe(amount: string) {
  return (
    await write('create_draft_journal_entry', {
      date: '2026-03-10',
      lines: [
        { account: acc.expense, debit: amount },
        { account: acc.cash, credit: amount },
      ],
    })
  ).name as string;
}
async function approve(id: string, passkey?: typeof SIGNED) {
  await decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'Owner (synthetic)',
      approverKind: 'human',
      reason: 'checked (synthetic)',
    },
    APPROVER_TOKEN,
    'owner',
    passkey
  );
}

test('setup: a Vietnamese company on file, e-invoicing on, sign-ins, open and used approvals', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty Thử Nghiệm',
    bankName: 'Ngân hàng X',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(dbPath, options, fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  acc.expense = accounts.find(
    (x) => x.rootType === 'Expense' && !Number(x.isGroup)
  ).name;
  acc.cash = accounts.find(
    (x) => !Number(x.isGroup) && String(x.name).startsWith('1111')
  ).name;
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync({
    einvoiceProvider: 'fake',
    einvoiceSeries: '1C26TAA',
    taxId: '0109999999',
    einvoiceTemplate: '1',
    einvoiceFrom: '2026-04-01',
  } as never);
  // Issue 360: a passkey, a change that waits for one, and where they sign.
  await fyo.doc
    .getNewDoc('ApproverPasskey', {
      name: 'PK-0001',
      credentialId: 'c3ludGhldGlj',
      approverCredential: 'owner',
      chain: 'chain-1',
      rpId: 'approve.example.test',
      publicKey: 'c3ludGhldGlj',
      algorithm: -7,
      addedAt: '2026-03-01T00:00:00.000Z',
      addedBy: 'Owner (synthetic)',
      addedWith: 'first',
      actionId: 'APA-0001',
      addProof: '{}',
    })
    .sync();
  await fyo.doc
    .getNewDoc('ApproverChange', {
      name: 'ACH-0001',
      route: '/rules',
      member: 'rules',
      reason: 'synthetic',
      proposedBy: 'Owner (synthetic)',
      proposedAt: '2026-03-01T00:00:00.000Z',
      status: 'pending',
    })
    .sync();
  // A link of the passkeys' chain, and an action that a passkey signed.
  for (const action of ['passkey_revoke', 'rules_save'])
    await fyo.doc
      .getNewDoc('ApproverAction', {
        name: `APA-${action}`,
        action,
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'synthetic',
        passkeyStatement: '{"v":"synthetic"}',
        passkeyAssertion: '{}',
      })
      .sync();
  await fyo.db.update('AccountingSettings', {
    approvalRpId: 'approve.example.test',
    recoveryPublicKey: 'c3ludGhldGlj',
  });
  // An approval pending, one approved and unused, one approved and used.
  const pending = await draftJe('100');
  await write('request_approval', {
    schemaName: 'JournalEntry',
    name: pending,
  });
  const unused = await draftJe('200');
  const u = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: unused,
  });
  await approve(u.approval.id);
  const used = await draftJe('300');
  const d = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: used,
  });
  await approve(d.approval.id, SIGNED);
  await write('submit_document', { schemaName: 'JournalEntry', name: used });
  // A batch pending.
  const b1 = await draftJe('400');
  const b2 = await draftJe('500');
  await write('request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: b1 },
      { schemaName: 'JournalEntry', name: b2 },
    ],
  });
  // Verifier 234 S3-1 (R3): a batch approved, its items not yet posted.
  const b3 = await draftJe('600');
  const b4 = await draftJe('700');
  await write('request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: b3 },
      { schemaName: 'JournalEntry', name: b4 },
    ],
  });
  await decideBatch(
    fyo,
    'APB-0002',
    {
      decision: 'approve',
      approverId: 'Owner (synthetic)',
      approverKind: 'human',
      reason: 'checked (synthetic)',
    },
    APPROVER_TOKEN,
    'owner',
    SIGNED
  );
  // Sign-ins last: with a named approver live, the owner's token alone
  // no longer posts (#95).
  const at = new Date();
  const base = {
    created: at,
    modified: at,
    createdBy: 'test',
    modifiedBy: 'test',
  };
  await fyo.db.insert('ApproverCredential', {
    ...base,
    name: 'APC-0001',
    credentialKind: 'approver',
    fullName: 'Người duyệt (synthetic)',
    tokenDigest: 'a'.repeat(64),
    madeAt: at,
    madeBy: 'owner',
  });
  await fyo.db.insert('TillCashier', {
    ...base,
    name: 'Thu ngân (synthetic)',
    fullName: 'Thu ngân (synthetic)',
    tokenDigest: 'b'.repeat(64),
    madeAt: at,
    madeBy: 'owner',
  });
  // Issue 414: and the owner's account, with the browser they are signed in to.
  await fyo.db.insert('SignInUser', {
    ...base,
    name: 'USR-0001',
    signIn: 'owner',
    secretHash: 'c'.repeat(64),
    isTemporary: false,
    setAt: at,
    madeAt: at,
    madeBy: 'owner',
  });
  await fyo.db.insert('SignInBrowser', {
    ...base,
    name: 'SIB-0001',
    user: 'USR-0001',
    signIn: 'owner',
    tokenDigest: 'd'.repeat(64),
    madeAt: at,
  });
  await fyo.db.insert('CredentialRead', {
    ...base,
    name: 'CRR-0001',
    credential: 'APC-0001',
    credentialKind: 'approver',
    readAt: at,
    route: 'GET /api/session',
    path: '/api/session',
    query: '',
    background: false,
  });
  t.equal(whatIfReasonOf(dbPath), null, 'the books are books');
  t.end();
});

let made: Any;
let booksBefore: Record<string, string>;
test('create_whatif: a copy in the company folder, marked, private, scrubbed; the books unchanged but for the call and its record', async (t) => {
  booksBefore = tableHashes(dbPath);
  made = await write(
    'create_whatif',
    { name: 'Thuê thêm 2 người từ tháng 3' },
    'whatif-234-create-1'
  );
  const id = made.copy.id as string;
  t.match(
    id,
    /^thue-them-2-nguoi-tu-thang-3-[0-9a-f]{6}$/,
    'the id is made from the name (accents dropped) and the call'
  );
  const file = copyFile(id);
  t.deepEqual(
    [fs.existsSync(file), mode(root), mode(path.join(root, id)), mode(file)],
    [true, 0o700, 0o700, 0o600],
    '<companyDir>/whatif/<id>/whatif.db: folders 0700, file 0600'
  );
  t.deepEqual(
    ls(path.join(root, id)),
    [COPY_FILE],
    'only the copy: no temporary file left'
  );
  const [marker] = query(file, `SELECT * FROM "${WHATIF_MARKER_TABLE}"`);
  t.deepEqual(
    [
      query(file, `SELECT count(*) AS n FROM "${WHATIF_MARKER_TABLE}"`)[0].n,
      marker.copyId,
      marker.companyId,
      marker.path,
      marker.sourcePath,
      marker.sourceSha256,
      marker.callKey,
    ],
    [
      1,
      id,
      'main',
      fs.realpathSync(file),
      fs.realpathSync(dbPath),
      made.copy.basedOn.sourceSha256,
      'whatif-234-create-1',
    ],
    'one marker row: its id, company, its own real path, the books it came from'
  );
  t.deepEqual(
    [made.copy.basedOn.company, made.copy.simulated, made.copy.file],
    ['main', true, `whatif/${id}/whatif.db`],
    'the answer says what it is based on, simulated'
  );
  t.equal(whatIfReasonOf(file), 'whatif_copy', 'the copy is a copy');

  // I5: what could act for the company is gone from the copy.
  const single = (f: string) =>
    Object.fromEntries(
      query(
        file,
        "SELECT fieldname, value FROM SingleValue WHERE parent = 'AccountingSettings' AND fieldname IN ('einvoiceProvider','einvoiceEnvironment','einvoiceTemplate','einvoiceSeries','einvoiceFrom','companyName','taxId')"
      ).map((r) => [r.fieldname, r.value])
    )[f] ?? null;
  t.deepEqual(
    [
      'einvoiceProvider',
      'einvoiceTemplate',
      'einvoiceSeries',
      'einvoiceFrom',
      'taxId',
      'companyName',
    ].map(single),
    [null, null, null, null, '0109999999', 'What-if: Công ty Thử Nghiệm'],
    'e-invoicing unset (the tax id stays); the name starts "What-if: "'
  );
  t.deepEqual(
    [
      query(
        file,
        'SELECT tokenDigest, revokeReason, revokedAt IS NOT NULL AS revoked FROM ApproverCredential'
      ),
      query(
        file,
        'SELECT tokenDigest, revokeReason, revokedAt IS NOT NULL AS revoked FROM TillCashier'
      ),
      query(file, 'SELECT count(*) AS n FROM CredentialRead')[0].n,
      query(file, 'SELECT count(*) AS n FROM SignInUser')[0].n,
      query(file, 'SELECT count(*) AS n FROM SignInBrowser')[0].n,
      ['c', 'd'].filter((x) => fs.readFileSync(file).includes(x.repeat(64))),
    ],
    [
      [{ tokenDigest: '', revokeReason: 'WHATIF_COPY', revoked: 1 }],
      [{ tokenDigest: '', revokeReason: 'WHATIF_COPY', revoked: 1 }],
      0,
      0,
      0,
      [],
    ],
    'sign-ins: no digest, revoked WHATIF_COPY; credential reads, users and their browsers gone, with every byte of what they sign in with'
  );
  t.deepEqual(
    [file, dbPath].map((f) => [
      query(f, 'SELECT count(*) AS n FROM ApproverPasskey')[0].n,
      query(f, 'SELECT count(*) AS n FROM ApproverChange')[0].n,
      query(
        f,
        "SELECT count(*) AS n FROM SingleValue WHERE parent = 'AccountingSettings' AND fieldname IN ('approvalRpId','recoveryPublicKey') AND value IS NOT NULL"
      )[0].n,
    ]),
    [
      [0, 0, 0],
      [1, 1, 2],
    ],
    'issue 360: no passkeys in the copy; the books keep theirs'
  );
  t.deepEqual(
    [file, dbPath].map((f) =>
      query(
        f,
        "SELECT action, passkeyStatement IS NULL AND passkeyAssertion IS NULL AS empty FROM ApproverAction WHERE name IN ('APA-passkey_revoke', 'APA-rules_save') ORDER BY action"
      )
    ),
    [
      [{ action: 'rules_save', empty: 1 }],
      [
        { action: 'passkey_revoke', empty: 0 },
        { action: 'rules_save', empty: 0 },
      ],
    ],
    'issue 360: nor what their chain hangs on, nor what they signed'
  );
  t.deepEqual(
    [file, dbPath].map((f) =>
      query(
        f,
        ['AgentApproval', 'AgentApprovalBatch']
          .map(
            (table) =>
              `SELECT passkey, passkeyStatement, passkeyAssertion FROM ${table} WHERE passkey IS NOT NULL`
          )
          .join(' UNION ALL ')
      )
    ),
    [
      [
        { ...SIGNED, passkeyAssertion: null },
        { ...SIGNED, passkeyAssertion: null },
      ],
      [SIGNED, SIGNED],
    ],
    "issue 360: a decision keeps what the approver key signed too, not the passkey's signature"
  );
  const copied = getTestFyo();
  // From a file of its own: this read leaves the copy as it was made.
  const readFrom = path.join(path.dirname(dbPath), 'read-passkeys.db');
  fs.copyFileSync(file, readFrom);
  await copied.db.connectToDatabase(readFrom, 'vn');
  const chain = await readPasskeys(copied);
  const decided = query(
    dbPath,
    "SELECT name FROM AgentApproval WHERE status = 'approved'"
  ) as { name: string }[];
  t.equal(decided.length, 2);
  for (const { name } of decided)
    t.ok(
      signatureValid(APPROVER_TOKEN, (await getApproval(copied, name))!),
      `issue 360: ${name} still checks in the copy`
    );
  t.ok(
    batchSignatureValid(APPROVER_TOKEN, (await getBatch(copied, 'APB-0002'))!)
  );
  await copied.db.close();
  fs.unlinkSync(readFrom);
  t.deepEqual(
    [chain.id, chain.changed, chain.broken, chain.codeTaken],
    [null, [], [], false],
    'issue 360: so the copy reads as a company without passkeys, not a damaged one'
  );
  const lapsed = query(
    file,
    "SELECT approval, referenceType, code FROM AgentApprovalEvent WHERE kind = 'lapsed' ORDER BY approval"
  );
  const open = query(
    dbPath,
    "SELECT name FROM AgentApproval WHERE status = 'pending' OR (status = 'approved' AND (consumedAt IS NULL OR consumedAt = '')) ORDER BY name"
  ).map((r) => r.name);
  const batches = query(dbPath, 'SELECT name FROM AgentApprovalBatch').map(
    (r) => r.name
  );
  t.deepEqual(
    [
      lapsed.map((l) => l.approval),
      lapsed.every((l) => l.code === 'WHATIF_COPY'),
      open.length,
      batches.length,
    ],
    [[...open, ...batches].sort(), true, 2, 2],
    'the pending and the approved-unused approval, the pending batch and the approved one with unused items, lapse (WHATIF_COPY); the used approval does not'
  );
  t.deepEqual(
    made.scrubbed,
    {
      approverCredentials: 1,
      cashiers: 1,
      credentialReads: 1,
      passkeys: 1,
      einvoiceSettings: 4,
      approvalsLapsed: 2,
      batchesLapsed: 2,
    },
    'the answer counts what was scrubbed'
  );
  t.deepEqual(
    query(dbPath, "SELECT kind FROM AgentApprovalEvent WHERE kind = 'lapsed'"),
    [],
    'nothing lapsed in the books'
  );

  // The books: only the call's log and its audit record changed.
  t.deepEqual(
    changedTables(booksBefore, tableHashes(dbPath)),
    ['AgentToolCall', 'AuditRecord'],
    'books table diff: AgentToolCall and AuditRecord only'
  );
  const rec = query(
    dbPath,
    "SELECT kind, targetType, targetName, source FROM AuditRecord WHERE kind LIKE 'WhatIf%'"
  );
  t.deepEqual(
    rec,
    [
      {
        kind: 'WhatIfCreated',
        targetType: 'WhatIfCopy',
        targetName: id,
        source: 'create_whatif',
      },
    ],
    'AuditRecord WhatIfCreated in the books'
  );
  t.equal(
    whatIfReasonOf(dbPath),
    null,
    'the books holding a WhatIfCreated record are still books'
  );
  t.end();
});

test('the marker’s sourceSha256 is the books file’s, read while nothing writes (made outside a tool call: no call log)', async (t) => {
  const before = sha(dbPath);
  const direct = await createCopy(fyo, 'main', {
    id: 'direct',
    name: 'direct',
    createdBy: 'test',
    reason: 'test',
    callKey: 'whatif-234-direct',
  });
  t.deepEqual(
    [direct.copy.basedOn.sourceSha256, sha(dbPath)],
    [before, before],
    'sha256 of the books file; making a copy leaves the books’ bytes as they were'
  );
  fs.rmSync(path.join(root, 'direct'), { recursive: true });
  t.end();
});

test('a resumed or repeated call makes no second copy; ids are checked; an id is taken once', async (t) => {
  const again = await write(
    'create_whatif',
    { name: 'Thuê thêm 2 người từ tháng 3' },
    'whatif-234-create-1'
  );
  t.deepEqual(again, made, 'the same key: the first answer');
  // The tool run again under the same key (a call resumed after the build).
  const resumed = await createCopy(fyo, 'main', {
    id: made.copy.id,
    name: 'x',
    createdBy: 'a',
    reason: 'r',
    callKey: 'whatif-234-create-1',
  });
  t.deepEqual(
    [resumed.resumed, resumed.copy.id],
    [true, made.copy.id],
    'resumed: the copy it built'
  );
  const taken = await refused(
    write('create_whatif', { name: 'Khác', id: made.copy.id })
  );
  t.deepEqual(
    [taken?.code, reasonOf(taken)],
    ['CONFLICT', 'WHATIF_EXISTS'],
    'an id taken: CONFLICT WHATIF_EXISTS'
  );
  for (const id of ['Bad_Id', '-dash', 'has space', 'đ']) {
    const bad = await refused(write('create_whatif', { name: 'x', id }));
    t.deepEqual(
      [bad?.code, reasonOf(bad)],
      ['VALIDATION_ERROR', 'WHATIF_ID'],
      `id "${id}": WHATIF_ID`
    );
  }
  const long = await refused(
    write('create_whatif', { name: 'x', id: 'a'.repeat(41) })
  );
  t.equal(
    long?.code,
    'VALIDATION_ERROR',
    '41 characters: refused by the input check'
  );
  t.equal(ls(root).length, 1, 'nothing made by a refused id');
  const named = await write('create_whatif', { name: '!!!', id: 'plan-b' });
  t.equal(named.copy.id, 'plan-b', 'an id given is used');
  t.equal(ls(root).length, 2, 'two copies');
  t.end();
});

test('list_whatif: the copies, the folders that are not one, the cap and the days kept', async (t) => {
  fs.mkdirSync(path.join(root, 'stray'));
  fs.writeFileSync(path.join(root, 'stray', 'notes.txt'), 'x');
  fs.mkdirSync(path.join(root, 'moved'));
  fs.copyFileSync(copyFile('plan-b'), copyFile('moved'));
  const list = await read('list_whatif');
  t.deepEqual(
    [
      list.copies.map((c: Any) => c.id).sort(),
      list.broken,
      list.max,
      list.ttlDays,
    ],
    [
      [made.copy.id, 'plan-b'].sort(),
      [
        { id: 'moved', reason: 'marker_mismatch' },
        { id: 'stray', reason: 'no_copy_file' },
      ],
      5,
      30,
    ],
    'two copies; a copy moved into another folder and a folder without one are broken'
  );
  const c = list.copies.find((x: Any) => x.id === 'plan-b');
  t.equal(
    Date.parse(c.expiresAt) - Date.parse(c.lastUsedAt),
    30 * DAY,
    'expires 30 days after it was last used'
  );
  t.equal(c.sizeBytes, fs.statSync(copyFile('plan-b')).size, 'its size');
  // Verifier mutant M19: a copy in its own folder, under its own id, whose
  // marker names another path (a data folder moved by hand).
  fs.mkdirSync(path.join(root, 'repath'));
  fs.copyFileSync(copyFile('plan-b'), copyFile('repath'));
  const db = new BetterSqlite3(copyFile('repath'));
  db.prepare(
    `UPDATE "${WHATIF_MARKER_TABLE}" SET copyId = 'repath', path = ?`
  ).run(path.join(os.tmpdir(), 'elsewhere', 'whatif', 'repath', COPY_FILE));
  db.close();
  t.deepEqual(
    (await read('list_whatif')).broken.find((x: Any) => x.id === 'repath'),
    { id: 'repath', reason: 'marker_mismatch' },
    'a marker naming another path (the folder moved): broken, marker_mismatch'
  );
  fs.rmSync(path.join(root, 'repath'), { recursive: true }); // by hand
  t.end();
});

test('the cap (PACIOLI_WHATIF_MAX): folders count; the env is read in range', async (t) => {
  const saved = process.env.PACIOLI_WHATIF_MAX;
  try {
    // made, plan-b, stray, moved: 4 folders.
    process.env.PACIOLI_WHATIF_MAX = '4';
    const full = await refused(
      write('create_whatif', { name: 'x', id: 'five' })
    );
    t.deepEqual(
      [full?.code, reasonOf(full), full?.details?.max],
      ['CONFLICT', 'WHATIF_LIMIT', 4],
      '4 of 4: WHATIF_LIMIT'
    );
    t.equal(fs.existsSync(path.join(root, 'five')), false, 'no folder made');
    process.env.PACIOLI_WHATIF_MAX = '5';
    await write('create_whatif', { name: 'x', id: 'five' });
    const sixth = await refused(
      write('create_whatif', { name: 'x', id: 'six' })
    );
    t.equal(reasonOf(sixth), 'WHATIF_LIMIT', 'the 6th of 5: WHATIF_LIMIT');
    t.deepEqual(
      ['0', '21', 'abc', '2.5', '', '1', '20'].map((v) =>
        whatIfMax({ PACIOLI_WHATIF_MAX: v })
      ),
      [5, 5, 5, 5, 5, 1, 20],
      'PACIOLI_WHATIF_MAX: 1–20, else 5'
    );
    t.deepEqual(
      ['0', 'x', '7'].map((v) => whatIfTtlDays({ PACIOLI_WHATIF_TTL_DAYS: v })),
      [30, 30, 7],
      'PACIOLI_WHATIF_TTL_DAYS: a whole number of days, else 30'
    );
  } finally {
    if (saved === undefined) delete process.env.PACIOLI_WHATIF_MAX;
    else process.env.PACIOLI_WHATIF_MAX = saved;
  }
  await write('delete_whatif', { copyId: 'five' });
  t.end();
});

test('delete_whatif: the folder goes, recorded with what it was; a folder that is not this copy is never removed (WHATIF_BROKEN); then NOT_FOUND', async (t) => {
  // Lead (RFC 10, after verify v1): a folder goes only when its file's
  // marker is this copy's; anything else is left and listed.
  const before = tableHashes(dbPath);
  for (const [id, broken] of [
    ['moved', 'marker_mismatch'],
    ['stray', 'no_copy_file'],
  ]) {
    const e = await refused(write('delete_whatif', { copyId: id }));
    t.deepEqual(
      [
        e?.code,
        reasonOf(e),
        e?.details?.broken,
        /left in place/.test(e?.message),
        fs.existsSync(path.join(root, id)),
      ],
      ['CONFLICT', 'WHATIF_BROKEN', broken, true, true],
      `${id} (${broken}): refused, left in place`
    );
  }
  t.deepEqual(
    changedTables(before, tableHashes(dbPath)),
    ['AgentToolCall'],
    'refused: the calls only, no record'
  );
  // A person removes them by hand, as the refusal says.
  for (const id of ['moved', 'stray'])
    fs.rmSync(path.join(root, id), { recursive: true });
  await write('create_whatif', { name: 'to delete', id: 'del' });
  const mid = tableHashes(dbPath);
  const gone = await write('delete_whatif', { copyId: 'del' });
  t.deepEqual(
    [gone.deleted, gone.copy.id, fs.existsSync(path.join(root, 'del'))],
    ['del', 'del', false],
    'a copy: its folder gone, named in the answer'
  );
  const rec = query(
    dbPath,
    "SELECT kind, before FROM AuditRecord WHERE kind = 'WhatIfRemoved' AND targetName = 'del'"
  );
  t.deepEqual(
    rec.map((r) => [r.kind, JSON.parse(r.before).id]),
    [['WhatIfRemoved', 'del']],
    'AuditRecord WhatIfRemoved, with what it was'
  );
  t.deepEqual(
    changedTables(mid, tableHashes(dbPath)),
    ['AgentToolCall', 'AuditRecord'],
    'books: the call and its record only'
  );
  const none = await refused(write('delete_whatif', { copyId: 'del' }));
  t.deepEqual(
    [none?.code, reasonOf(none)],
    ['NOT_FOUND', 'WHATIF_NOT_FOUND'],
    'again: NOT_FOUND'
  );
  t.end();
});

test('the disk check: free space of twice the books plus 100 MB, else WHATIF_DISK and nothing made', async (t) => {
  // The books' size as the check reads it (the call's own log grows it).
  const need = () => 2 * fs.statSync(dbPath).size + 100 * 1024 * 1024;
  let asked = '';
  try {
    registryHooks.freeBytes = (dir) => {
      asked = dir;
      return need() - 1;
    };
    const short = await refused(
      write('create_whatif', { name: 'x', id: 'disk' })
    );
    t.deepEqual(
      [
        short?.code,
        reasonOf(short),
        short?.details?.neededBytes - short?.details?.freeBytes,
        fs.existsSync(path.join(root, 'disk')),
        asked,
      ],
      ['SERVICE_UNAVAILABLE', 'WHATIF_DISK', 1, false, root],
      'one byte short: WHATIF_DISK, no folder'
    );
    const refresh = await refused(
      write('refresh_whatif', { copyId: 'plan-b' })
    );
    t.equal(reasonOf(refresh), 'WHATIF_DISK', 'refresh checks it too');
    registryHooks.freeBytes = () => need();
    await write('create_whatif', { name: 'x', id: 'disk' });
    t.ok(fs.existsSync(copyFile('disk')), 'exactly enough: made');
  } finally {
    delete registryHooks.freeBytes;
  }
  await write('delete_whatif', { copyId: 'disk' });
  t.end();
});

test('a failure after VACUUM INTO leaves nothing: no folder, no temporary file; the books unchanged', async (t) => {
  const before = tableHashes(dbPath);
  try {
    builderHooks.afterVacuum = (temp) => {
      t.ok(fs.existsSync(temp), 'the temporary file is there when it fails');
      throw new Error('disk gone (synthetic)');
    };
    const failed = await refused(
      write('create_whatif', { name: 'x', id: 'fails' })
    );
    t.ok(failed, 'refused');
    t.deepEqual(
      [
        fs.existsSync(path.join(root, 'fails')),
        changedTables(before, tableHashes(dbPath)),
      ],
      [false, ['AgentToolCall']],
      'no folder left; in the books only the failed call’s log'
    );
    const refresh = await refused(
      write('refresh_whatif', { copyId: 'plan-b' })
    );
    t.ok(refresh, 'a refresh that fails');
    t.deepEqual(
      [
        ls(root).filter((n) => /\.(new|old)$/.test(n)),
        whatIfReasonOf(copyFile('plan-b')),
      ],
      [[], 'whatif_copy'],
      'leaves the old copy whole and no .new/.old folder'
    );
  } finally {
    delete builderHooks.afterVacuum;
  }
  t.end();
});

test('refresh_whatif: the books read again under the same id; the old copy replaced; recorded', async (t) => {
  const [old] = query(
    copyFile('plan-b'),
    `SELECT * FROM "${WHATIF_MARKER_TABLE}"`
  );
  const later = await draftJe('777');
  const done = await write('refresh_whatif', { copyId: 'plan-b' });
  const [now] = query(
    copyFile('plan-b'),
    `SELECT * FROM "${WHATIF_MARKER_TABLE}"`
  );
  t.deepEqual(
    [
      query(
        copyFile('plan-b'),
        'SELECT name FROM JournalEntry WHERE name = ?',
        later
      ).length,
      now.createdAt,
      now.name,
      now.sourceSha256 === old.sourceSha256,
      now.asOf > old.asOf,
      done.before.asOf,
      done.replayed,
    ],
    [1, old.createdAt, old.name, false, true, old.asOf, []],
    'the draft made since is in the copy; made-at and name kept; read at a later time; nothing replayed'
  );
  t.deepEqual(
    ls(root).filter((n) => /\.(new|old)$/.test(n)),
    [],
    'no .new/.old left'
  );
  t.deepEqual(
    query(
      dbPath,
      "SELECT kind FROM AuditRecord WHERE kind = 'WhatIfRefreshed' AND targetName = 'plan-b'"
    ).length,
    1,
    'AuditRecord WhatIfRefreshed'
  );
  const none = await refused(write('refresh_whatif', { copyId: 'nope' }));
  t.equal(none?.code, 'NOT_FOUND', 'no such copy: NOT_FOUND');
  fs.mkdirSync(path.join(root, 'brk'));
  fs.writeFileSync(copyFile('brk'), 'not a database');
  const broken = await refused(write('refresh_whatif', { copyId: 'brk' }));
  t.deepEqual(
    [broken?.code, reasonOf(broken)],
    ['CONFLICT', 'WHATIF_BROKEN'],
    'a broken folder: CONFLICT WHATIF_BROKEN'
  );
  fs.rmSync(path.join(root, 'brk'), { recursive: true }); // by hand
  t.end();
});

test('verifier 234 S3-1 (R8, R9, R4): a resumed refresh or delete answers from what it did; a plain file under whatif/ is no copy', async (t) => {
  const key = 'whatif-234-resume-refresh';
  const first = await refreshCopy(fyo, 'main', 'plan-b', key);
  const bytes = sha(copyFile('plan-b'));
  const again = await refreshCopy(fyo, 'main', 'plan-b', key);
  t.deepEqual(
    [
      first.resumed,
      again.resumed,
      again.copy.asOf === first.copy.asOf,
      sha(copyFile('plan-b')) === bytes,
    ],
    [false, true, true, true],
    'refresh resumed under its key: the copy it built, not built again'
  );
  await write('create_whatif', { name: 'gone', id: 'gone' });
  const call = { key: 'whatif-234-resume-delete', reference: null } as Any;
  const input = { copyId: 'gone', agentId: 'a', reason: 'r' };
  const done = (await deleteWhatIfTool.run({ fyo } as Any, input, call))
    .result as Any;
  const resumed = (await deleteWhatIfTool.run({ fyo } as Any, input, call))
    .result as Any;
  t.deepEqual(
    [done.deleted, resumed, fs.existsSync(path.join(root, 'gone'))],
    ['gone', { deleted: 'gone', auditRecord: done.auditRecord }, false],
    'delete resumed after its folder went: its record, not NOT_FOUND'
  );
  fs.writeFileSync(path.join(root, 'afile'), 'x');
  const list = await read('list_whatif');
  t.deepEqual(
    [
      list.copies.some((c: Any) => c.id === 'afile'),
      list.broken.some((b: Any) => b.id === 'afile'),
    ],
    [false, false],
    'a plain file named like an id: neither a copy nor a broken folder'
  );
  fs.rmSync(path.join(root, 'afile'));
  t.end();
});

test('I3/I4: a copy is never books, nor a copy whose marker was dropped but which holds a copy’s postings; other files pass to the open', async (t) => {
  const traced = path.join(tmp, 'traced.db');
  const run = (file: string, sql: string, ...p: unknown[]) => {
    const db = new BetterSqlite3(file);
    try {
      db.prepare(sql).run(...p);
    } finally {
      db.close();
    }
  };
  fs.copyFileSync(copyFile('plan-b'), traced);
  run(traced, `DROP TABLE "${WHATIF_MARKER_TABLE}"`);
  t.equal(
    whatIfReasonOf(traced),
    null,
    'marker dropped, no postings: (R1) nothing to tell it by'
  );
  run(
    traced,
    "INSERT INTO AuditRecord (name, run, kind, source, created, modified, createdBy, modifiedBy) VALUES ('wi-1', 'whatif:plan-b', 'WhatIfPosted', 'whatif', '2026-01-01', '2026-01-01', 'x', 'x')"
  );
  t.equal(
    whatIfReasonOf(traced),
    'whatif_traces',
    'an AuditRecord WhatIfPosted (raw SQL, standing in for R2): whatif_traces'
  );
  // Lead (RFC 10 §8 C7): the refusal names the file, the reason, the
  // evidence and the way out.
  const words = (file: string) => {
    try {
      refuseWhatIfFile(file);
      return null;
    } catch (e) {
      return e as Any;
    }
  };
  const asCopy = words(copyFile('plan-b'));
  t.deepEqual(
    [
      asCopy?.code,
      asCopy?.reason,
      asCopy?.evidence?.copyId,
      asCopy?.evidence?.companyId,
      asCopy?.message.includes(copyFile('plan-b')),
      /copy "plan-b" of company "main"/.test(asCopy?.message),
      /open that company's own file/.test(asCopy?.message),
      /restore one from backups\//.test(asCopy?.message),
    ],
    [
      'WHATIF_FILE_NOT_BOOKS',
      'whatif_copy',
      'plan-b',
      'main',
      true,
      true,
      true,
      true,
    ],
    'a copy: its file, reason, marker (copy and company) and the way out'
  );
  const asTraced = words(traced);
  t.deepEqual(
    [
      asTraced?.reason,
      asTraced?.evidence?.record,
      asTraced?.evidence?.copyId,
      asTraced?.message.includes(traced),
      /AuditRecord "wi-1" of kind WhatIfPosted \(copy "plan-b"\)/.test(
        asTraced?.message
      ),
      /restore one from backups\//.test(asTraced?.message),
    ],
    ['whatif_traces', 'wi-1', 'plan-b', true, true, true],
    'a copy without its marker: its file, reason, the record found and the way out'
  );
  run(traced, "DELETE FROM AuditRecord WHERE kind = 'WhatIfPosted'");
  // Lead (LEAD-234-r1-S2.md): a document's name is never evidence.
  const [je] = query(traced, 'SELECT * FROM JournalEntry LIMIT 1');
  run(
    traced,
    'UPDATE JournalEntry SET name = ? WHERE name = ?',
    'WHATIF-plan-b-0001',
    je.name
  );
  t.equal(
    whatIfReasonOf(traced),
    null,
    'a journal entry named WHATIF-… is not a trace (anything in the books can make one)'
  );
  const text = path.join(tmp, 'text.db');
  fs.writeFileSync(
    text,
    'not a database at all, just text that is long enough to read'
  );
  t.deepEqual(
    [
      whatIfReasonOf(text),
      whatIfReasonOf(path.join(tmp, 'missing.db')),
      whatIfReasonOf(':memory:'),
    ],
    [null, null, null],
    'not SQLite, missing, in memory: left to the open'
  );
  // Verifier 234 S3-1 (R14): a SQLite file that can't be read is never
  // taken for books: the check throws, and the open stops with it.
  const corrupt = path.join(tmp, 'corrupt.db');
  const bytes = fs.readFileSync(copyFile('plan-b'));
  bytes.fill(0x5a, 100, 4096);
  fs.writeFileSync(corrupt, bytes);
  let thrown: Any = null;
  try {
    whatIfReasonOf(corrupt);
  } catch (e) {
    thrown = e;
  }
  t.equal(
    thrown?.code,
    'SQLITE_CORRUPT',
    'a corrupt SQLite file: the check throws (SQLITE_CORRUPT), never null'
  );
  // The check only reads.
  const before = sha(copyFile('plan-b'));
  whatIfReasonOf(copyFile('plan-b'));
  t.equal(
    sha(copyFile('plan-b')),
    before,
    'the check leaves the copy’s bytes as they were'
  );
  t.end();
});

test('verifier 234 S2-1 (P1, lead): a WHATIF- number series and a draft named by it leave the real books opening as books', async (t) => {
  await write('set_number_series', {
    schemaName: 'JournalEntry',
    prefix: 'WHATIF-',
    nextNumber: 1,
    setAsDefault: true,
  });
  const name = await draftJe('42');
  t.match(name, /^WHATIF-/, `the books name a draft ${name}`);
  t.equal(whatIfReasonOf(dbPath), null, 'the books are still books');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { backupBeforeOpen } = require('../../local-app/backup') as Any;
  const app = path.join(tmp, 'build-234-p1');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, '.pacioli-build.json'),
    JSON.stringify({ sha: 'test234p1', version: '0.0.234' })
  );
  const b = await backupBeforeOpen({
    dataDir: tmp,
    dbPath,
    appRoot: app,
    Database: BetterSqlite3,
  });
  t.ok(b.backup && fs.existsSync(b.backup), 'and the launcher backs them up');
  await write('set_number_series', {
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    setAsDefault: true,
  });
  t.end();
});

test('lead (S2) / R2: only the copy gate writes a WhatIfPosted trace', (t) => {
  const repo = path.resolve(__dirname, '..', '..');
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(repo, dir), {
      withFileTypes: true,
    })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (
          !['node_modules', 'tests', 'dist', 'dist_electron'].includes(e.name)
        )
          walk(rel);
      } else if (
        /\.(ts|js|mjs|vue|json)$/.test(e.name) &&
        /WhatIfPost/.test(fs.readFileSync(path.join(repo, rel), 'utf8'))
      )
        hits.push(rel);
    }
  };
  for (const dir of [
    'agent-tools',
    'server',
    'models',
    'fyo',
    'backend',
    'src',
    'ui/src',
    'local-app',
    'schemas',
    'reports',
    'utils',
    'setup',
    'scripts',
  ])
    if (fs.existsSync(path.join(repo, dir))) walk(dir);
  t.deepEqual(
    hits.sort(),
    [
      'agent-tools/tools/whatif.ts',
      'agent-tools/whatif/check.ts',
      'local-app/whatifCheck.js',
      'models/baseModels/AuditRecord/AuditRecord.ts',
      'models/whatif/trace.ts',
      'schemas/app/AuditRecord.json',
      'server/whatif/gate.ts',
    ],
    'the copy gate is the sole writer; the model guards it; the other hits read or declare the kind'
  );
  const audit = fs.readFileSync(
    path.join(repo, 'agent-tools/auditLog.ts'),
    'utf8'
  );
  t.notOk(
    /'WhatIfPost/.test(audit),
    'recordConfigAudit can’t take it (not a ConfigAuditKind)'
  );
  const schema = JSON.parse(
    fs.readFileSync(path.join(repo, 'schemas/app/AuditRecord.json'), 'utf8')
  );
  t.equal(schema.create, false, 'AuditRecord is never made through a form');
  t.end();
});

test('lead (RFC 10 §5): an id whose WHATIF-<id>- series the books hold is drawn again; a given one is refused', async (t) => {
  const key = 'whatif-234-series-draw';
  const first = copyIdFor('Series test', key);
  for (const prefix of [`WHATIF-${first}-`, 'WHATIF-taken-x-'])
    await write('set_number_series', {
      schemaName: 'JournalEntry',
      prefix,
      nextNumber: 1,
      setAsDefault: false,
    });
  const call = { key, reference: null } as Any;
  const made = (
    await createWhatIfTool.run(
      { fyo } as Any,
      { name: 'Series test', agentId: 'a', reason: 'r' },
      call
    )
  ).result as Any;
  t.deepEqual(
    [
      made.copy.id === first,
      made.copy.id,
      fs.existsSync(path.join(root, first)),
    ],
    [false, copyIdFor('Series test', key, 1), false],
    'the first draw’s series is the books’: drawn again'
  );
  const given = await refused(
    write('create_whatif', { name: 'x', id: 'taken' })
  );
  t.deepEqual(
    [given?.code, reasonOf(given), fs.existsSync(path.join(root, 'taken'))],
    ['CONFLICT', 'WHATIF_SERIES_TAKEN', false],
    'a given id under a books series (WHATIF-taken-x- starts WHATIF-taken-): refused, nothing made'
  );
  t.ok(
    (await write('create_whatif', { name: 'x', id: 'take' })).copy,
    'an id whose prefix no series starts with: made'
  );
  await write('delete_whatif', { copyId: 'take' });
  await write('delete_whatif', { copyId: made.copy.id });
  t.end();
});

test('I9: a backup never holds a copy; a copy where a company file goes is not backed up', async (t) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { backupBeforeOpen } = require('../../local-app/backup') as Any;
  const app = path.join(tmp, 'build-234');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, '.pacioli-build.json'),
    JSON.stringify({ sha: 'test234sha', version: '0.0.234' })
  );
  const r = await backupBeforeOpen({
    dataDir: tmp,
    dbPath,
    appRoot: app,
    Database: BetterSqlite3,
  });
  t.ok(
    r.backup && fs.existsSync(r.backup),
    'the books backed up (a new build)'
  );
  t.deepEqual(
    ls(path.join(tmp, 'backups')).filter(
      (f) => /whatif/.test(f) || f === COPY_FILE
    ),
    [],
    'backups/ holds no what-if file'
  );
  const placed = path.join(tmp, 'placed');
  fs.mkdirSync(placed);
  const asBooks = path.join(placed, 'pacioli.books.db');
  fs.copyFileSync(copyFile('plan-b'), asBooks);
  const skipped = await backupBeforeOpen({
    dataDir: placed,
    dbPath: asBooks,
    appRoot: app,
    Database: BetterSqlite3,
  });
  t.deepEqual(
    [
      skipped.backup,
      /what-if copy \(whatif_copy\)/.test(skipped.reason),
      fs.existsSync(path.join(placed, 'backups')),
      fs.existsSync(path.join(placed, 'last-opened.json')),
    ],
    [null, true, false, false],
    'a copy named as a company file: no backup, said why, nothing written'
  );
  t.end();
});

test('expiry: unused for the TTL, a copy goes with an AuditRecord; within it, it stays; crash leftovers go only when they are this copy’s', async (t) => {
  const [m] = query(
    copyFile('plan-b'),
    `SELECT lastUsedAt FROM "${WHATIF_MARKER_TABLE}"`
  );
  const last = Date.parse(m.lastUsedAt);
  fs.mkdirSync(path.join(root, 'x.new'));
  fs.mkdirSync(path.join(root, 'y.old'));
  fs.mkdirSync(path.join(root, 'half'));
  fs.writeFileSync(path.join(root, 'half', TEMP_FILE), 'x');
  fs.mkdirSync(path.join(root, 'kept'));
  fs.writeFileSync(path.join(root, 'kept', 'notes.txt'), 'x');
  // Leftovers that are this copy's: a refresh's plan-b.old (plan-b in
  // place), and a build stopped after its marker (temporary file only).
  fs.cpSync(path.join(root, 'plan-b'), path.join(root, 'plan-b.old'), {
    recursive: true,
  });
  // Verifier mutant V22: this copy's id but another path (moved by hand).
  fs.mkdirSync(path.join(root, 'zz.old'));
  fs.copyFileSync(copyFile('plan-b'), path.join(root, 'zz.old', COPY_FILE));
  const zdb = new BetterSqlite3(path.join(root, 'zz.old', COPY_FILE));
  zdb
    .prepare(`UPDATE "${WHATIF_MARKER_TABLE}" SET copyId = 'zz', path = ?`)
    .run(path.join(os.tmpdir(), 'elsewhere', 'whatif', 'zz', COPY_FILE));
  zdb.close();
  fs.mkdirSync(path.join(root, 'half2'));
  const half2 = path.join(root, 'half2', TEMP_FILE);
  fs.copyFileSync(copyFile('plan-b'), half2);
  const hdb = new BetterSqlite3(half2);
  hdb
    .prepare(`UPDATE "${WHATIF_MARKER_TABLE}" SET copyId = 'half2', path = ?`)
    .run(path.join(fs.realpathSync(root), 'half2', COPY_FILE));
  hdb.close();
  try {
    registryHooks.now = () => new Date(last + 30 * DAY);
    t.notOk(
      (await expireCopies(fyo, 'main')).includes('plan-b'),
      'exactly 30 days: kept'
    );
    t.deepEqual(
      ls(root).filter((n) =>
        [
          'x.new',
          'y.old',
          'half',
          'kept',
          'plan-b.old',
          'half2',
          'zz.old',
        ].includes(n)
      ),
      ['half', 'kept', 'x.new', 'y.old', 'zz.old'],
      'this copy’s leftovers gone (plan-b.old, half2’s marked temporary file); the rest left: no marker of theirs'
    );
    const listed = (await read('list_whatif')).broken;
    t.deepEqual(
      ['half', 'kept', 'x.new', 'y.old', 'zz.old'].map(
        (id) => listed.find((b: Any) => b.id === id)?.reason
      ),
      ['no_copy_file', 'no_copy_file', 'leftover', 'leftover', 'leftover'],
      'and listed'
    );
    registryHooks.now = () => new Date(last + 30 * DAY + 1000);
    const removed = await expireCopies(fyo, 'main');
    t.ok(removed.includes('plan-b'), 'past 30 days: removed');
    t.equal(fs.existsSync(path.join(root, 'plan-b')), false, 'its folder gone');
    const rec = query(
      dbPath,
      "SELECT kind, source, note, before FROM AuditRecord WHERE kind = 'WhatIfRemoved' AND targetName = 'plan-b'"
    );
    t.deepEqual(
      rec.map((r) => [
        r.kind,
        r.source,
        /^expired: not made or refreshed for 30 days/.test(r.note),
        JSON.parse(r.before).id,
      ]),
      [['WhatIfRemoved', 'whatif-expiry', true, 'plan-b']],
      'AuditRecord WhatIfRemoved (expired) in the books'
    );
    t.equal(
      whatIfReasonOf(dbPath),
      null,
      'the books holding it are still books'
    );
  } finally {
    delete registryHooks.now;
  }
  for (const id of ['half', 'kept', 'x.new', 'y.old', 'zz.old'])
    fs.rmSync(path.join(root, id), { recursive: true }); // by hand
  t.end();
});

test('verifier 234 S3-1 (R6): create_whatif removes the expired copies before it makes one', async (t) => {
  await write('create_whatif', { name: 'old', id: 'old-one' });
  const [m] = query(
    copyFile('old-one'),
    `SELECT lastUsedAt FROM "${WHATIF_MARKER_TABLE}"`
  );
  try {
    registryHooks.now = () => new Date(Date.parse(m.lastUsedAt) + 31 * DAY);
    await write('create_whatif', { name: 'new', id: 'new-one' });
  } finally {
    delete registryHooks.now;
  }
  t.deepEqual(
    [
      fs.existsSync(path.join(root, 'old-one')),
      query(
        dbPath,
        "SELECT source FROM AuditRecord WHERE kind = 'WhatIfRemoved' AND targetName = 'old-one'"
      ),
    ],
    [false, [{ source: 'whatif-expiry' }]],
    'the copy unused for 31 days went first, recorded'
  );
  await write('delete_whatif', { copyId: 'new-one' });
  t.end();
});

test('verifier 234 S4-1 (lead): a refresh stopped between its two renames: the next expiry puts the copy back, never deletes it', async (t) => {
  await write('create_whatif', { name: 'crash', id: 'crash' });
  const dir = path.join(root, 'crash');
  const bytes = sha(copyFile('crash'));
  // Stopped after <id> -> <id>.old, before <id>.new -> <id>: the new
  // copy read the books later (its asOf differs).
  fs.cpSync(dir, `${dir}.new`, { recursive: true });
  const ndb = new BetterSqlite3(path.join(`${dir}.new`, COPY_FILE));
  ndb
    .prepare(`UPDATE "${WHATIF_MARKER_TABLE}" SET asOf = ?`)
    .run('2099-01-01T00:00:00.000Z');
  ndb.close();
  const newBytes = sha(path.join(`${dir}.new`, COPY_FILE));
  fs.renameSync(dir, `${dir}.old`);
  await expireCopies(fyo, 'main');
  t.deepEqual(
    [
      ls(root).filter((n) => n.startsWith('crash')),
      whatIfReasonOf(copyFile('crash')),
      sha(copyFile('crash')) === newBytes && newBytes !== bytes,
    ],
    [['crash'], 'whatif_copy', true],
    'the whole new copy put in place; both leftovers gone'
  );
  // Stopped with only <id>.old (the new one not whole).
  fs.renameSync(dir, `${dir}.old`);
  fs.mkdirSync(`${dir}.new`);
  await expireCopies(fyo, 'main');
  t.deepEqual(
    [
      ls(root).filter((n) => n.startsWith('crash')),
      whatIfReasonOf(copyFile('crash')),
      (await read('list_whatif')).broken.filter(
        (b: Any) => b.id === 'crash.new'
      ),
    ],
    [
      ['crash', 'crash.new'],
      'whatif_copy',
      [{ id: 'crash.new', reason: 'leftover' }],
    ],
    'the old copy put back; the new folder, holding no copy of its own, left and listed'
  );
  fs.rmSync(`${dir}.new`, { recursive: true }); // by hand
  await write('delete_whatif', { copyId: 'crash' });
  t.end();
});

test('lead (5): a copy made while a write is queued holds all of it or none of it', async (t) => {
  // Through the queue: a write asked before the copy is all in it; one
  // asked after is not in it at all.
  const first = write('create_draft_journal_entry', {
    date: '2026-03-11',
    lines: [
      { account: acc.expense, debit: '11' },
      { account: acc.cash, credit: '11' },
    ],
  });
  const copy = write('create_whatif', { name: 'queued', id: 'queued' });
  const second = write('create_draft_journal_entry', {
    date: '2026-03-12',
    lines: [
      { account: acc.expense, debit: '12' },
      { account: acc.cash, credit: '12' },
    ],
  });
  const [a, , b] = await Promise.all([first, copy, second]);
  const rows = (name: string) => [
    query(
      copyFile('queued'),
      'SELECT count(*) AS n FROM JournalEntry WHERE name = ?',
      name
    )[0].n,
    query(
      copyFile('queued'),
      'SELECT count(*) AS n FROM JournalEntryAccount WHERE parent = ?',
      name
    )[0].n,
  ];
  t.deepEqual(
    [rows(a.name), rows(b.name)],
    [
      [1, 2],
      [0, 0],
    ],
    'the write before: whole (entry and both lines); the write after: none'
  );

  // Mid-transaction on the books' own connection: the copy holds none.
  let inside: number[] = [];
  await withDbTransaction(fyo, async () => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      date: new Date('2026-03-13'),
      entryType: 'Journal Entry',
      accounts: [
        { account: acc.expense, debit: fyo.pesa(13) },
        { account: acc.cash, credit: fyo.pesa(13) },
      ],
    });
    await doc.sync();
    await createCopy(fyo, 'main', {
      id: 'mid',
      name: 'mid',
      createdBy: 'test',
      reason: 'test',
      callKey: 'whatif-234-mid',
    });
    inside = rows(doc.name as string);
    t.ok(query(dbPath, 'SELECT 1').length, 'the books read meanwhile');
    (globalThis as Any).__whatif234mid = doc.name;
  });
  const mid = (globalThis as Any).__whatif234mid as string;
  t.deepEqual(
    [
      inside,
      query(
        dbPath,
        'SELECT count(*) AS n FROM JournalEntryAccount WHERE parent = ?',
        mid
      )[0].n,
    ],
    [[0, 0], 2],
    'a write not yet committed: none of it in the copy; all of it in the books once committed'
  );
  await write('delete_whatif', { copyId: 'queued' });
  await write('delete_whatif', { copyId: 'mid' });
  t.end();
});

test('the four tools are listed, with their kinds', (t) => {
  t.deepEqual(
    ['create_whatif', 'list_whatif', 'refresh_whatif', 'delete_whatif'].map(
      (n) => AGENT_TOOLS[n]?.kind
    ),
    ['write', 'read', 'write', 'write'],
    'create, list, refresh, delete'
  );
  t.end();
});

test('teardown', async (t) => {
  await fyo.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  t.end();
});
