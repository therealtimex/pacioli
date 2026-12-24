/**
 * Issue 234, round 2 (RFC research/advisory/10 §4 I1, I2, I4; plan
 * team/task/tz1/234/PLAN-234-r2.md; lead's OK LEAD-OK-234-r2.md): the
 * what-if gate, the copy's open, and the trace's guard.
 *
 * - Lead (1): no books Fyo passes the gate-id check, and an AuditRecord of
 *   kind WhatIfPosted is written only by the what-if gate, in a copy.
 * - Lead (2): a posting in a copy outside a transaction is refused.
 * - Lead (3): a copy made by another app version is refused, untouched,
 *   and the refusal says how to refresh it.
 * - I1: the gate is never on a books Fyo; only server/whatif/open.ts
 *   imports it; nothing in agent-tools imports server/.
 * - I2: a books file, a moved copy, a copy under a books file's name and a
 *   document other than a journal entry are refused.
 *
 * A synthetic US company; every name and figure is made up (rule 9).
 */
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { registerPostingGate, ruleAsksSignOff } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import {
  openTracePermit,
  WHATIF_TRACE_KIND,
  withWhatIfCall,
  WhatIfCall,
} from 'models/whatif/trace';
import os from 'os';
import path from 'path';
import { createServerFyo, openCompanyFyo } from 'server/core';
import { whatIfGate } from 'server/whatif/gate';
import { fileAppVersion, openWhatIfFyo } from 'server/whatif/open';
import test from 'tape';
import { COPY_FILE } from '../../agent-tools/whatif/builder';
import { createCopy } from '../../agent-tools/whatif/registry';
import { setWhatIfOpener } from '../../agent-tools/whatif/session';
import { invokeAgentTool, invokeWhatIfForTest } from '../../agent-tools/invoke';
import { refreshWhatIfTool } from '../../agent-tools/tools/whatif';
import { AGENT_TOOLS } from '../../agent-tools/registry';
import { saveApprovalRules } from '../../agent-tools/approvalRules';
import { rulesBrief } from '../../agent-tools/ruleJudgement';
import { WHATIF_READ_NAMES } from '../../agent-tools/tools/whatifSession';
import {
  postWhatIfEntryTool,
  cancelWhatIfEntryTool,
  readWhatIfTool,
} from '../../agent-tools/tools/whatifSession';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif234g-'));
const dbPath = path.join(tmp, 'pacioli.books.db');
const root = path.join(tmp, 'whatif');
let books: Fyo;
const acc: Record<string, string> = {};
const CALL: WhatIfCall = {
  action: 'post',
  input: { note: 'gate test' },
  callKey: 'gate-234-call',
  agentId: 'gate-234-agent',
  reason: 'gate test',
};

const sha = (file: string) =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function query(file: string, sql: string): Any[] {
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}
function tableFingerprint(file: string): string {
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    const tables = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    const content = tables.map((table) => {
      const rows = db
        .prepare(`SELECT * FROM "${table.replace(/"/g, '""')}"`)
        .all();
      return [table, rows.map((row) => JSON.stringify(row)).sort()];
    });
    return createHash('sha256').update(JSON.stringify(content)).digest('hex');
  } finally {
    db.close();
  }
}
function exec(file: string, sql: string) {
  const db = new BetterSqlite3(file, { fileMustExist: true });
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}
async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
}
const codeOf = (e: Any) => e?.code ?? e?.details?.reason ?? null;
/** Every `backups` folder under `dir`. */
function backupsUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }))
      if (e.isDirectory()) {
        if (e.name === 'backups') out.push(path.join(d, e.name));
        walk(path.join(d, e.name));
      }
  };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

async function makeCopy(id: string) {
  return createCopy(books, 'main', {
    id,
    name: `Plan ${id}`,
    createdBy: 'gate-234-agent',
    reason: 'gate test',
    callKey: `gate-234-${id}`,
  });
}
/** A draft journal entry in `fyo`: Dr expense, Cr cash. */
async function draftJe(fyo: Fyo, amount: number, date = '2026-03-10') {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    userRemark: 'what-if gate test',
    accounts: [
      { account: acc.expense, debit: fyo.pesa(amount), credit: fyo.pesa(0) },
      { account: acc.cash, debit: fyo.pesa(0), credit: fyo.pesa(amount) },
    ],
  });
  await doc.sync();
  return doc;
}
async function postIn(fyo: Fyo, doc: Any, call: WhatIfCall | null = CALL) {
  const submit = () => withDbTransaction(fyo, () => doc.submit());
  return call ? withWhatIfCall(fyo, call, submit) : submit();
}
const ledgerRows = (fyo: Fyo, name: string) =>
  fyo.db.count(ModelNameEnum.AccountingLedgerEntry, {
    filters: { referenceName: name },
  });
const traces = (fyo: Fyo) =>
  fyo.db.count(ModelNameEnum.AuditRecord, {
    filters: { kind: WHATIF_TRACE_KIND },
  });

test('setup: a US company on file and a what-if copy of it', async (t) => {
  books = await openCompanyFyo(dbPath, {
    companyName: 'Gate Sample Co',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  } as never);
  const accounts = (await books.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  acc.expense = accounts.find(
    (x) => x.rootType === 'Expense' && !Number(x.isGroup)
  ).name;
  acc.cash = accounts.find(
    (x) => !Number(x.isGroup) && x.accountType === 'Cash'
  ).name;
  const made = await makeCopy('plan-a');
  t.equal(made.copy.id, 'plan-a', 'a copy is made');
  t.ok(fs.existsSync(path.join(root, 'plan-a', COPY_FILE)), 'on file');
  t.end();
});

test('lead (1) / I1: the what-if gate never goes on a books Fyo', async (t) => {
  t.throws(
    () => registerPostingGate(createServerFyo(), whatIfGate),
    /already registered/,
    'a server Fyo has the approvals gate from the start; the what-if gate is refused'
  );
  t.throws(
    () => registerPostingGate(books, whatIfGate),
    /already registered/,
    'the open books too'
  );
  t.end();
});

test('lead (1) / I4 test 2: no AuditRecord of kind WhatIfPosted is written outside the gate', async (t) => {
  const before = await books.db.count(ModelNameEnum.AuditRecord);
  const doc = books.doc.getNewDoc(ModelNameEnum.AuditRecord, {
    name: 'forged-trace-1',
    run: 'whatif:plan-a',
    source: 'whatif',
    kind: WHATIF_TRACE_KIND,
  });
  t.equal(
    codeOf(await refusal(doc.sync())),
    'WHATIF_TRACE_REFUSED',
    'the books: a document’s sync is refused'
  );
  t.equal(
    codeOf(
      await refusal(
        books.db.insert(ModelNameEnum.AuditRecord, {
          name: 'forged-trace-2',
          run: 'whatif:plan-a',
          source: 'whatif',
          kind: WHATIF_TRACE_KIND,
        })
      )
    ),
    'WHATIF_TRACE_REFUSED',
    'the books: fyo.db.insert is refused'
  );
  t.equal(
    await books.db.count(ModelNameEnum.AuditRecord),
    before,
    'nothing written'
  );
  t.equal(
    codeOf(
      await refusal(
        openTracePermit(books, { copyId: 'plan-a', path: dbPath }, () =>
          books.db.insert(ModelNameEnum.AuditRecord, {
            name: 'forged-trace-with-permit',
            run: 'whatif:plan-a',
            source: 'whatif',
            kind: WHATIF_TRACE_KIND,
          })
        )
      )
    ),
    'WHATIF_TRACE_REFUSED',
    'the books still refuse a trace when a permit is opened on their Fyo'
  );
  t.equal(
    await books.db.count(ModelNameEnum.AuditRecord),
    before,
    'the books have no forged trace'
  );
  const other = await refusal(
    books.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: 'not-a-trace',
        run: 'test',
        source: 'test',
        kind: 'WhatIfCreated',
      })
      .sync()
  );
  t.equal(other, null, 'any other kind is written as before');
  const copy = await openWhatIfFyo(path.join(root, 'plan-a', COPY_FILE));
  try {
    t.equal(
      codeOf(
        await refusal(
          copy.doc
            .getNewDoc(ModelNameEnum.AuditRecord, {
              name: 'forged-trace-3',
              run: 'whatif:plan-a',
              source: 'whatif',
              kind: WHATIF_TRACE_KIND,
            })
            .sync()
        )
      ),
      'WHATIF_TRACE_REFUSED',
      'a copy, outside a posting (no permit): refused too'
    );
    t.equal(await traces(copy), 0, 'no trace in the copy');
    const je = await draftJe(copy, 120);
    await postIn(copy, je);
    t.deepEqual(
      [await traces(copy), (await ledgerRows(copy, je.name!)) > 0],
      [1, true],
      'the gate’s own trace, with the posting'
    );
    const [trace] = (await copy.db.getAllRaw(ModelNameEnum.AuditRecord, {
      fields: [
        'name',
        'run',
        'referenceType',
        'referenceName',
        'after',
        'note',
      ],
      filters: { kind: WHATIF_TRACE_KIND },
    })) as Any[];
    t.deepEqual(
      [
        trace.name,
        trace.run,
        trace.referenceType,
        trace.referenceName,
        JSON.parse(trace.after),
        trace.note,
      ],
      [
        'whatif:plan-a:000001',
        'whatif:plan-a',
        'JournalEntry',
        je.name,
        { action: 'post', input: CALL.input, callKey: CALL.callKey, seq: 1 },
        'simulated, by gate-234-agent: gate test',
      ],
      'the trace names the copy, the entry, the call and its input'
    );
  } finally {
    await copy.close();
  }
  t.end();
});

test('issue 359: approval rules are not judged in a copy, checked or not', async (t) => {
  const key = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = 'gate-234-approver-token-0123456789';
  await books.doc
    .getNewDoc('Party', {
      name: 'Rules Supplier',
      role: 'Supplier',
      defaultAccount: (
        (await books.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { accountType: 'Payable', isGroup: false },
        })) as Any[]
      )[0].name,
    })
    .sync();
  await books.doc
    .getNewDoc('Item', {
      name: 'Rules Item',
      for: 'Both',
      itemType: 'Service',
      expenseAccount: acc.expense,
    })
    .sync();
  await saveApprovalRules(books, {
    rules: [
      {
        kinds: [
          { schemaName: 'any', action: 'submit' },
          { schemaName: 'any', action: 'cancel' },
          { schemaName: 'PurchaseOrder', action: 'confirm' },
        ],
        approvers: ['owner'],
      },
    ],
    approverId: 'Owner (synthetic)',
    approverKind: 'human',
    credential: 'owner',
    reason: 'synthetic',
  });
  await makeCopy('plan-rules');
  if (key === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = key;
  const copy = await openWhatIfFyo(path.join(root, 'plan-rules', COPY_FILE));
  try {
    for (const what of ['as they were', 'changed in the file']) {
      const je = await draftJe(copy, 77);
      await postIn(copy, je);
      t.ok((await ledgerRows(copy, je.name!)) > 0, `${what}: an entry posts`);
      await withWhatIfCall(copy, CALL, () =>
        withDbTransaction(copy, () => je.cancel())
      );
      t.ok(je.cancelled, 'and is cancelled');
      const order = copy.doc.getNewDoc('PurchaseOrder', {
        party: 'Rules Supplier',
        date: new Date('2026-03-10'),
        items: [{ item: 'Rules Item', quantity: 1, rate: copy.pesa(10) }],
      });
      await order.sync();
      t.equal(await ruleAsksSignOff(order), false, 'no sign-off is asked for');
      t.deepEqual(await rulesBrief(copy), {
        state: 'notJudged',
        why: 'Approval rules are not judged in a what-if copy.',
      });
      // Written into the file, as somebody without the key would.
      exec(
        path.join(root, 'plan-rules', COPY_FILE),
        `UPDATE ApprovalRuleSet SET signature = '${'0'.repeat(64)}'`
      );
    }
  } finally {
    await copy.close();
    fs.rmSync(path.join(root, 'plan-rules'), { recursive: true });
  }
  t.end();
});

test('lead (2): a posting in a copy outside a transaction, or outside a copy call, is refused', async (t) => {
  const copy = await openWhatIfFyo(path.join(root, 'plan-a', COPY_FILE));
  try {
    const je = await draftJe(copy, 130);
    const request = {
      action: 'submit',
      schemaName: 'JournalEntry',
      name: je.name!,
      content: {} as never,
      contentHash: 'x',
      derivedFrom: null,
      doc: je,
    } as const;
    // JournalEntry.submit itself opens a transaction. Call the gate directly
    // to pin its own refusal when a caller omits that transaction.
    const bare = await withWhatIfCall(copy, CALL, () =>
      whatIfGate.check(request, copy)
    );
    t.deepEqual(
      [bare.allow, (bare as Any).code],
      [false, 'WHATIF_NO_TRANSACTION'],
      'no transaction: refused'
    );
    const noCall = await withDbTransaction(copy, () =>
      whatIfGate.check(request, copy)
    );
    t.deepEqual(
      [noCall.allow, (noCall as Any).code],
      [false, 'WHATIF_NO_CALL'],
      'no copy call: refused'
    );
    t.deepEqual(
      [await ledgerRows(copy, je.name!), await traces(copy)],
      [0, 1],
      'no ledger row, no new trace'
    );
  } finally {
    await copy.close();
  }
  t.end();
});

test('I2: the books, a moved copy, a books file’s name, another document', async (t) => {
  const booksSha = sha(dbPath);
  const opened = await refusal(openWhatIfFyo(dbPath));
  t.equal(
    opened?.details?.reason,
    'WHATIF_MARKER_MISSING',
    'the books never open as a copy'
  );
  t.equal(sha(dbPath), booksSha, 'and are not touched');
  const onBooks = await refusal(
    withDbTransaction(books, () =>
      withWhatIfCall(books, CALL, () =>
        whatIfGate.check(
          {
            action: 'submit',
            schemaName: 'JournalEntry',
            name: 'JV-X',
            content: {} as never,
            contentHash: 'x',
            derivedFrom: null,
            doc: {} as never,
          },
          books
        )
      )
    )
  );
  t.deepEqual(
    [onBooks?.allow, onBooks?.code ?? (onBooks as Any)?.code],
    [undefined, undefined],
    'sanity: the check answers, it doesn’t throw'
  );
  const direct = await withDbTransaction(books, () =>
    withWhatIfCall(books, CALL, () =>
      whatIfGate.check(
        {
          action: 'submit',
          schemaName: 'JournalEntry',
          name: 'JV-X',
          content: {} as never,
          contentHash: 'x',
          derivedFrom: null,
          doc: {} as never,
        },
        books
      )
    )
  ).catch((e) => e);
  t.deepEqual(
    [direct.allow, direct.code],
    [false, 'WHATIF_MARKER_MISSING'],
    'the gate called on the books: no marker, refused'
  );

  // A copy copied into another folder: reads, but posts nothing.
  const elsewhere = path.join(tmp, 'elsewhere', 'whatif', 'plan-a');
  fs.mkdirSync(elsewhere, { recursive: true });
  fs.copyFileSync(
    path.join(root, 'plan-a', COPY_FILE),
    path.join(elsewhere, COPY_FILE)
  );
  const moved = await openWhatIfFyo(path.join(elsewhere, COPY_FILE));
  try {
    const je = await draftJe(moved, 140);
    t.equal(
      codeOf(await refusal(postIn(moved, je))),
      'WHATIF_PATH_MOVED',
      'a moved copy: refused'
    );
    t.equal(await ledgerRows(moved, je.name!), 0, 'nothing posted');
    t.ok((await moved.db.count(ModelNameEnum.Account)) > 0, 'it still reads');
  } finally {
    await moved.close();
  }

  // A copy under a books file's name.
  const disguised = path.join(tmp, 'disguised', 'whatif', 'plan-a');
  fs.mkdirSync(disguised, { recursive: true });
  fs.copyFileSync(
    path.join(root, 'plan-a', COPY_FILE),
    path.join(disguised, 'pacioli.books.db')
  );
  const dressed = await openWhatIfFyo(path.join(disguised, 'pacioli.books.db'));
  try {
    const je = await draftJe(dressed, 150);
    t.equal(
      codeOf(await refusal(postIn(dressed, je))),
      'WHATIF_NOT_A_COPY',
      'a copy named as books: refused'
    );
  } finally {
    await dressed.close();
  }

  // Anything but a journal entry, and a derived posting.
  const copy = await openWhatIfFyo(path.join(root, 'plan-a', COPY_FILE));
  try {
    const ask = (over: Record<string, unknown>) =>
      withDbTransaction(copy, () =>
        withWhatIfCall(copy, CALL, () =>
          whatIfGate.check(
            {
              action: 'submit',
              schemaName: 'SalesInvoice',
              name: 'SINV-X',
              content: {} as never,
              contentHash: 'x',
              derivedFrom: null,
              doc: {} as never,
              ...over,
            } as never,
            copy
          )
        )
      );
    const si = (await ask({})) as Any;
    t.deepEqual(
      [si.allow, si.code],
      [false, 'WHATIF_SCHEMA_REFUSED'],
      'a sales invoice: refused'
    );
    const derived = (await ask({
      schemaName: 'JournalEntry',
      derivedFrom: {
        schemaName: 'SalesInvoice',
        name: 'SINV-1',
        action: 'submit',
        contentHash: 'y',
        ref: 'z',
      },
    })) as Any;
    t.deepEqual(
      [derived.allow, derived.code],
      [false, 'WHATIF_DERIVED_REFUSED'],
      'a posting on another document’s behalf: refused'
    );
  } finally {
    await copy.close();
  }
  t.end();
});

test('lead (3): a copy made by another app version is refused untouched, with the way out', async (t) => {
  await makeCopy('plan-old');
  const file = path.join(root, 'plan-old', COPY_FILE);
  exec(
    file,
    "UPDATE SingleValue SET value = '0.0.1' WHERE parent = 'SystemSettings' AND fieldname = 'version'"
  );
  t.equal(fileAppVersion(file), '0.0.1', 'set back');
  const before = sha(file);
  const e = await refusal(openWhatIfFyo(file));
  t.deepEqual(
    [e?.code, e?.details?.reason],
    ['CONFLICT', 'WHATIF_OUTDATED'],
    'refused'
  );
  t.ok(
    /refresh_whatif \{copyId: "plan-old"\}/.test(String(e?.message)),
    'the words say how to make it again'
  );
  t.equal(sha(file), before, 'its bytes unchanged');
  t.deepEqual(
    backupsUnder(root),
    [],
    'no backups folder anywhere under whatif/'
  );
  t.deepEqual(
    query(file, "SELECT name FROM sqlite_master WHERE name = 'PatchRun'")
      .length,
    1,
    'sanity: it is a whole copy'
  );
  t.end();
});

test('R2: one copy-scoped call drafts, posts and traces; then cancels it', async (t) => {
  await makeCopy('plan-tools');
  const copy = await openWhatIfFyo(path.join(root, 'plan-tools', COPY_FILE));
  const attached: string[] = [];
  const call = {
    key: 'plan-tools-post-1',
    reference: null,
    checkpointed: null,
    attach: async (_schema: string, name: string) => {
      attached.push(name);
    },
    detach: async () => undefined,
    checkpoint: async () => undefined,
    clearCheckpoint: async () => undefined,
  };
  try {
    const posted = await postWhatIfEntryTool.run(
      { fyo: copy, store: {} as never },
      {
        copyId: 'plan-tools',
        idempotencyKey: call.key,
        agentId: 'gate-234-agent',
        reason: 'Try a 120 expense',
        date: '2026-03-10',
        userRemark: 'Synthetic plan',
        lines: [
          { account: acc.expense, debit: '120' },
          { account: acc.cash, credit: '120' },
        ],
      },
      call
    );
    const name = posted.reference?.name ?? '';
    t.ok(name.startsWith('WHATIF-plan-tools-'), 'named by the copy series');
    t.deepEqual(attached, [name], 'the draft attached to the call');
    t.equal(await traces(copy), 1, 'one posting trace');
    t.ok((await ledgerRows(copy, name)) > 0, 'posted to the copy ledger');
    t.equal(await ledgerRows(books, name), 0, 'not posted in the books');
    const cancelled = await cancelWhatIfEntryTool.run(
      { fyo: copy, store: {} as never },
      {
        copyId: 'plan-tools',
        idempotencyKey: 'plan-tools-cancel-1',
        agentId: 'gate-234-agent',
        reason: 'Undo the plan',
        name,
      },
      { ...call, key: 'plan-tools-cancel-1' }
    );
    t.equal(cancelled.reference?.name, name, 'cancel names that entry');
    t.equal(await traces(copy), 2, 'the cancellation has its own trace');
  } finally {
    await copy.close();
  }
  t.end();
});

test('R2: reports carry the copy envelope, and ledger lines use traces to mark simulations', async (t) => {
  const copy = await openWhatIfFyo(path.join(root, 'plan-a', COPY_FILE));
  try {
    const answer = (await readWhatIfTool.run(
      { fyo: copy, store: {} as never },
      {
        copyId: 'plan-a',
        tool: 'get_general_ledger',
        input: { fromDate: '2026-03-01', toDate: '2026-03-31' },
      }
    )) as Any;
    t.deepEqual(
      [answer.whatIf.copyId, answer.whatIf.simulated],
      ['plan-a', true],
      'the copy is named and marked'
    );
    const own = answer.result.lines.filter(
      (line: Any) => line.referenceName === 'JV-0001'
    );
    t.ok(
      answer.result.lines.some((line: Any) => line.simulated),
      'a traced posting is marked'
    );
    t.ok(
      own.every((line: Any) => !line.simulated),
      'untraced lines are not marked by name'
    );
    const refused = await refusal(
      readWhatIfTool.run(
        { fyo: copy, store: {} as never },
        { copyId: 'plan-a', tool: 'submit_document', input: {} }
      )
    );
    t.equal(refused?.code, 'VALIDATION_ERROR', 'a write tool is refused');
  } finally {
    await copy.close();
  }
  t.end();
});

test('R2: the fixed read list refuses every registered write tool', async (t) => {
  const copy = await openWhatIfFyo(path.join(root, 'plan-a', COPY_FILE));
  try {
    const writes = Object.values(AGENT_TOOLS).filter(
      (tool) => tool.kind === 'write'
    );
    let refused = 0;
    for (const tool of writes) {
      const e = await refusal(
        readWhatIfTool.run(
          { fyo: copy, store: {} as never },
          { copyId: 'plan-a', tool: tool.name, input: {} }
        )
      );
      if (e?.code === 'VALIDATION_ERROR') refused++;
    }
    t.equal(refused, writes.length, `${writes.length} write tools refused`);
    t.equal(WHATIF_READ_NAMES.length, 10, 'the allow-list is ten reads');
  } finally {
    await copy.close();
  }
  t.end();
});

test('R2: the call log and replay stay in the copy; the public route offers no R2 tool', async (t) => {
  await makeCopy('plan-invoke');
  setWhatIfOpener(openWhatIfFyo);
  const input = {
    copyId: 'plan-invoke',
    idempotencyKey: 'plan-invoke-post-1',
    agentId: 'gate-234-agent',
    reason: 'Try a 175 expense',
    date: '2026-03-10',
    userRemark: 'Synthetic plan',
    lines: [
      { account: acc.expense, debit: '175' },
      { account: acc.cash, credit: '175' },
    ],
  };
  const before = await books.db.count('AgentToolCall');
  const booksFingerprint = tableFingerprint(dbPath);
  const absent = await refusal(
    invokeAgentTool(books, 'post_whatif_entry', input)
  );
  t.equal(absent?.code, 'TOOL_NOT_FOUND', 'not in the agent registry');
  const one = await invokeWhatIfForTest(books, 'post_whatif_entry', input);
  t.equal(one.idempotency?.replayed, false, 'first call ran');
  const again = await invokeWhatIfForTest(books, 'post_whatif_entry', input);
  t.equal(again.idempotency?.replayed, true, 'same key replays');
  t.equal(
    await books.db.count('AgentToolCall'),
    before,
    'the books have no new call row'
  );
  t.equal(
    tableFingerprint(dbPath),
    booksFingerprint,
    'every books table is unchanged'
  );
  const copy = await openWhatIfFyo(path.join(root, 'plan-invoke', COPY_FILE));
  try {
    t.equal(
      await copy.db.count('AgentToolCall'),
      1,
      'the copy owns the call row'
    );
    t.equal(await traces(copy), 1, 'one trace despite the replay');
  } finally {
    await copy.close();
  }
  t.end();
});

test('R2: refresh replays a posting before the copy swap', async (t) => {
  setWhatIfOpener(openWhatIfFyo);
  const before = await books.db.count('AgentToolCall');
  const outcome = await refreshWhatIfTool.run(
    { fyo: books, store: {} as never },
    {
      copyId: 'plan-invoke',
      idempotencyKey: 'plan-invoke-refresh-1',
      agentId: 'gate-234-agent',
      reason: 'Read current books',
    },
    {
      key: 'plan-invoke-refresh-1',
      reference: null,
      checkpointed: null,
      attach: async () => undefined,
      detach: async () => undefined,
      checkpoint: async () => undefined,
      clearCheckpoint: async () => undefined,
    }
  );
  const result = outcome.result as Any;
  t.deepEqual(
    [result.replayed.length, result.skipped.length],
    [1, 0],
    'one assumption replayed, none skipped'
  );
  t.equal(
    await books.db.count('AgentToolCall'),
    before,
    'the replay wrote no books call'
  );
  const copy = await openWhatIfFyo(path.join(root, 'plan-invoke', COPY_FILE));
  try {
    t.equal(await traces(copy), 1, 'the new copy holds the replay trace');
    t.ok(
      (await copy.db.count(ModelNameEnum.AccountingLedgerEntry)) > 0,
      'its entry posted'
    );
  } finally {
    await copy.close();
  }
  const retried = await invokeWhatIfForTest(books, 'post_whatif_entry', {
    copyId: 'plan-invoke', idempotencyKey: 'plan-invoke-post-1',
    agentId: 'gate-234-agent', reason: 'Try a 175 expense',
    date: '2026-03-10', userRemark: 'Synthetic plan',
    lines: [{ account: acc.expense, debit: '175' }, { account: acc.cash, credit: '175' }],
  });
  t.equal(retried.idempotency?.replayed, true, 'the first call key still replays after refresh');
  t.end();
});

test('R2: refresh replays postings in order and maps a cancellation to the new name', async (t) => {
  await makeCopy('plan-replay');
  setWhatIfOpener(openWhatIfFyo);
  const post = async (key: string, amount: string) => {
    const answer = await invokeWhatIfForTest(books, 'post_whatif_entry', {
      copyId: 'plan-replay',
      idempotencyKey: key,
      agentId: 'gate-234-agent',
      reason: 'Try an expense',
      date: '2026-03-10',
      lines: [
        { account: acc.expense, debit: amount },
        { account: acc.cash, credit: amount },
      ],
    });
    return ((answer.result as Any).entry as { name: string }).name;
  };
  const first = await post('plan-replay-post-1', '200');
  const second = await post('plan-replay-post-2', '300');
  await invokeWhatIfForTest(books, 'cancel_whatif_entry', {
    copyId: 'plan-replay',
    idempotencyKey: 'plan-replay-cancel-1',
    agentId: 'gate-234-agent',
    reason: 'Undo the first plan',
    name: first,
  });
  const result = (
    await refreshWhatIfTool.run(
      { fyo: books, store: {} as never },
      {
        copyId: 'plan-replay',
        idempotencyKey: 'plan-replay-refresh-1',
        agentId: 'gate-234-agent',
        reason: 'Read current books',
      },
      {
        key: 'plan-replay-refresh-1',
        reference: null,
        checkpointed: null,
        attach: async () => undefined,
        detach: async () => undefined,
        checkpoint: async () => undefined,
        clearCheckpoint: async () => undefined,
      }
    )
  ).result as Any;
  t.deepEqual(
    [result.replayed.length, result.skipped.length],
    [3, 0],
    'both posts and the cancellation replay'
  );
  const map = new Map(result.replayed.map((row: Any) => [row.from, row.to]));
  t.equal(
    result.replayed[2].to,
    result.replayed[0].to,
    'the cancel points at the replayed first entry'
  );
  t.ok(map.has(second), 'second entry replayed');
  const copy = await openWhatIfFyo(path.join(root, 'plan-replay', COPY_FILE));
  try {
    t.equal(await traces(copy), 3, 'the new copy has all three traces');
    const [entry] = (await copy.db.getAllRaw('JournalEntry', {
      fields: ['cancelled'],
      filters: { name: map.get(first) as string },
    })) as { cancelled: number }[];
    t.ok(entry?.cancelled, 'the mapped first entry is cancelled');
  } finally {
    await copy.close();
  }
  t.end();
});

test('R2: refresh reports a posting that no longer passes, and skips its cancel', async (t) => {
  // plan-tools already holds one posting and its cancellation.
  setWhatIfOpener(openWhatIfFyo);
  const expense = await books.doc.getDoc('Account', acc.expense);
  await expense.setAndSync('disabled', true);
  try {
    const refreshed = await refreshWhatIfTool.run(
      { fyo: books, store: {} as never },
      {
        copyId: 'plan-tools',
        idempotencyKey: 'plan-tools-refresh-1',
        agentId: 'gate-234-agent',
        reason: 'Read current books',
      },
      {
        key: 'plan-tools-refresh-1',
        reference: null,
        checkpointed: null,
        attach: async () => undefined,
        detach: async () => undefined,
        checkpoint: async () => undefined,
        clearCheckpoint: async () => undefined,
      }
    );
    const result = refreshed.result as Any;
    t.deepEqual(
      [result.replayed.length, result.skipped.length],
      [0, 2],
      'post and dependent cancel skipped'
    );
    t.equal(
      result.skipped[1].code,
      'WHATIF_POST_SKIPPED',
      'cancel names the missed post'
    );
    const copy = await openWhatIfFyo(path.join(root, 'plan-tools', COPY_FILE));
    try {
      t.equal(await traces(copy), 0, 'the new copy has no simulated posting');
    } finally {
      await copy.close();
    }
  } finally {
    await expense.setAndSync('disabled', false);
  }
  t.end();
});

test('I1: only server/whatif/open.ts imports the gate; agent-tools never imports server/', (t) => {
  const repo = path.resolve(__dirname, '..', '..');
  const gateImporters: string[] = [];
  const serverFromAgentTools: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(repo, dir), {
      withFileTypes: true,
    })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!['node_modules', 'dist', 'dist_electron'].includes(e.name))
          walk(rel);
        continue;
      }
      if (!/\.(ts|js|mjs|vue)$/.test(e.name)) continue;
      const text = fs.readFileSync(path.join(repo, rel), 'utf8');
      const specs = [
        ...text.matchAll(
          /(?:from\s+|require\(\s*|import\(\s*)['"]([^'"]+)['"]/g
        ),
      ].map((m) => m[1]);
      for (const spec of specs) {
        const target = spec.startsWith('.')
          ? path.relative(repo, path.resolve(path.join(repo, dir), spec))
          : spec;
        if (/^server\/whatif\/gate(\.ts)?$/.test(target))
          gateImporters.push(rel);
        if (
          rel.startsWith(`agent-tools${path.sep}`) &&
          !rel.includes(`${path.sep}tests${path.sep}`) &&
          /^server(\/|$)/.test(target)
        )
          serverFromAgentTools.push(`${rel} → ${spec}`);
      }
    }
  };
  for (const dir of [
    'server',
    'agent-tools',
    'models',
    'fyo',
    'backend',
    'local-app',
  ])
    walk(dir);
  t.deepEqual(
    gateImporters.filter((f) => !f.includes(`${path.sep}tests${path.sep}`)),
    [path.join('server', 'whatif', 'open.ts')],
    'only the open registers it'
  );
  t.deepEqual(
    serverFromAgentTools,
    [],
    'agent-tools imports nothing in server/'
  );
  t.end();
});

test('teardown', async (t) => {
  await books.close();
  t.end();
});
