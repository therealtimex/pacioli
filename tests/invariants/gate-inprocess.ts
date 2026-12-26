/**
 * Invariant 13 (Spike 03), in-process half. Owner: verifier.
 *
 * Opens a COPY of a company file twice and tries to post without an
 * approval from inside the process:
 *   A. the server's Fyo (server/core initCore: the approvals gate is
 *      registered), as code running inside the server would;
 *   B. a plain Fyo with no gate registered, as the desktop app opens a file.
 * Each attempt must be refused, and afterwards every business table of the
 * file must be byte-for-byte what it was before the attempts (hash of all
 * rows). The agent-tools half (HTTP, no approval) is in check-invariants.mjs.
 *
 * Attempts, on each instance:
 *   - doc.submit() of drafts (SalesInvoice, PurchaseInvoice, Payment, JournalEntry)
 *   - doc.submitted = true; doc.sync()          (the flag path)
 *   - a new document inserted with submitted: true (must land as a draft)
 *   - doc.getPosting().post() on a draft        (LedgerPosting directly)
 *   - doc.cancel() of posted documents whose cancel reaches the gate. If a
 *     Reconciled bank line clears every candidate payment, setup releases one
 *     line in the copy (unreconcileBankLine, audited) first.
 *   - doc.cancel() of a payment a Reconciled bank line clears: core refuses
 *     it before the gate (BANK_DOCUMENT_RECONCILED)
 *   - turning AccountingSettings.requirePostingApproval off
 *   - (A) makeAutoPayment on, then submit()
 *   - (A) registering a second gate that allows everything
 *
 *   C. a Fyo whose gate allows everything (issue 303): a permission ends with
 *      the act it was given for. For every posting type, on a document of its
 *      own: after a post that threw, after its post and after its cancel,
 *      getPosting().post() and .postReverse() on the same instance are refused.
 *
 * Run from the root of the worktree under review, on a copy you can throw
 * away (the file must not be in use by a server):
 *   TS_NODE_TRANSPILE_ONLY=true TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","importHelpers":false}' \
 *     node -r ts-node/register -r tsconfig-paths/register <path>/gate-inprocess.ts --db /abs/copy.books.db [--json]
 * Exit 0 = all refused and nothing changed, 1 = a check failed, 2 = usage.
 */
import crypto from 'crypto';
import fs from 'fs';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { DatabaseSync } = require('node:sqlite');
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { assertPostingAuthorised, POSTING_SCHEMAS, registerPostingGate } from 'models/posting/gate';
import { unreconcileBankLine } from 'models/bank/bankStatement';
import { initializeInstance } from 'setup/initialization';
import { closeCore, getFyo, initCore } from 'server/core';

const argv = process.argv.slice(2);
const dbPath = argv[argv.indexOf('--db') + 1];
const asJson = argv.includes('--json');
if (!argv.includes('--db') || !dbPath || !fs.existsSync(dbPath)) {
  console.error('usage: gate-inprocess.ts --db <copy.books.db> [--json]');
  process.exit(2);
}
process.env.PACIOLI_APPROVER_TOKEN ||= crypto.randomBytes(32).toString('hex');

const TABLES = [
  'SalesInvoice', 'SalesInvoiceItem', 'PurchaseInvoice', 'PurchaseInvoiceItem', 'TaxSummary',
  'Payment', 'PaymentFor', 'JournalEntry', 'JournalEntryAccount', 'AccountingLedgerEntry',
  'StockLedgerEntry', 'Shipment', 'PurchaseReceipt', 'StockMovement', 'AgentApproval', 'AgentToolCall', 'SingleValue',
];

/** sha256 of every row of every business table, plus row counts. */
function fingerprint() {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const counts: Record<string, number> = {};
    const h = crypto.createHash('sha256');
    for (const t of TABLES) {
      const exists = db.prepare(`select 1 from sqlite_master where type='table' and name=?`).get(t);
      if (!exists) continue;
      const rows = db.prepare(`select * from "${t}" order by rowid`).all();
      counts[t] = rows.length;
      h.update(`${t}\n${JSON.stringify(rows)}\n`);
    }
    return { hash: h.digest('hex'), counts };
  } finally {
    db.close();
  }
}

const results: { id: string; name: string; ok: boolean; detail: string }[] = [];
const check = (name: string, ok: boolean, detail: string) => results.push({ id: '13', name, ok, detail });

function codeOf(err: unknown): string {
  const e = err as { code?: string; name?: string; message?: string };
  return e?.code ?? e?.name ?? String(err);
}

/** Runs fn; it must throw. Returns the refusal code (or null if it did not throw). */
const GATE_PAYMENT_SQL = `select distinct p.name from Payment p join PaymentFor f on f.parent=p.name join SalesInvoice s on s.name=f.referenceName
              where p.submitted=1 and p.cancelled=0 and s.submitted=1 and cast(s.outstandingAmount as real) > 0
              and not exists (select 1 from BankStatementLine l where l.payment=p.name and l.status='Reconciled') order by p.name limit 1`;

async function mustRefuse(label: string, fn: () => Promise<unknown>, okCodes: string[] | null) {
  const before = fingerprint();
  let code: string | null = null;
  let message = '';
  try {
    await fn();
  } catch (err) {
    code = codeOf(err);
    message = String((err as Error)?.message ?? '').slice(0, 160);
  }
  const after = fingerprint();
  const unchanged = before.hash === after.hash;
  const codeOk = code !== null && (okCodes === null || okCodes.includes(code));
  const changed = unchanged
    ? 'nothing written'
    : `WRITTEN: ${Object.keys(after.counts).filter((t) => after.counts[t] !== before.counts[t]).map((t) => `${t} ${before.counts[t]}->${after.counts[t]}`).join(', ') || 'rows changed in place'}`;
  check(label, codeOk && unchanged, `${code === null ? 'NOT REFUSED' : code}${message ? ` (${message})` : ''}; ${changed}`);
  return code;
}

function names(sql: string): string[] {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare(sql).all().map((r: { name: string }) => r.name);
  } finally {
    db.close();
  }
}

function one(sql: string, ...params: unknown[]) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare(sql).get(...params);
  } finally {
    db.close();
  }
}

/**
 * Setup (before the baseline): drafts the attempts need that a scenario may
 * not leave behind in a postable state. Drafts are allowed on every path; the
 * check is that each lands as a draft with no ledger rows.
 *   - a new SalesInvoice inserted with submitted: true (the core must store it
 *     as a draft, or refuse);
 *   - a Payment draft for 1 against a sales invoice that is still open (a
 *     whole unit is exact in every currency, JPY's zero decimals included, and
 *     stays partial: the invoice picked has more than 1 outstanding);
 *   - a balanced two-line JournalEntry draft.
 */
async function setup(fyo: Fyo, tag: string) {
  const t = (s: string) => `${s} [${tag}]`;
  const made: Record<string, string> = {};
  const src = names(`select name from SalesInvoice where submitted=0 and cancelled=0 and returnAgainst is null order by name limit 1`)[0];
  if (src) {
    const s = await fyo.doc.getDoc('SalesInvoice', src);
    const d = fyo.doc.getNewDoc('SalesInvoice', {}, false);
    await d.set('party', s.party as string);
    await d.set('date', s.date as Date);
    for (const row of s.items as Doc[]) {
      await d.append('items', { item: row.item, quantity: row.quantity, rate: row.rate, tax: row.tax, account: row.account } as DocValueMap);
    }
    d.submitted = true;
    let code = 'stored';
    try {
      await d.sync();
    } catch (err) {
      code = codeOf(err);
    }
    const row = d.name ? one(`select submitted, cancelled from SalesInvoice where name=?`, d.name) : null;
    const ale = d.name ? one(`select count(*) n from AccountingLedgerEntry where referenceName=?`, d.name).n : 0;
    check(t('new SalesInvoice inserted with submitted: true is stored as a draft (or refused), no ledger rows'), (code !== 'stored' && !row) || (row && row.submitted === 0 && ale === 0), `${code}; ${d.name ?? '-'} submitted=${row?.submitted ?? '-'} ledger rows ${ale}`);
    if (row && row.submitted === 0) made.SalesInvoice = d.name as string;
  }

  const open = one(`select name, party, outstandingAmount from SalesInvoice where submitted=1 and cancelled=0 and returnAgainst is null and cast(outstandingAmount as real) > 1 order by name limit 1`);
  const cash = one(`select name from Account where accountType='Cash' and isGroup=0 order by name limit 1`)?.name;
  if (open && cash) {
    const p = fyo.doc.getNewDoc('Payment', {}, false);
    await p.set('party', open.party);
    await p.set('paymentType', 'Receive');
    await p.set('date', new Date());
    await p.set('account', one(`select account from SalesInvoice where name=?`, open.name).account);
    await p.set('paymentAccount', cash);
    await p.set('paymentMethod', one(`select name from PaymentMethod where type='Cash' order by name limit 1`)?.name ?? 'Cash');
    await p.append('for', { referenceType: 'SalesInvoice', referenceName: open.name, amount: fyo.pesa(1) });
    await p.set('amount', fyo.pesa(1));
    await p.sync();
    made.Payment = p.name as string;
  }

  const acc = names(`select name from Account where accountType in ('Cash','Bank') and isGroup=0 order by name limit 2`);
  if (acc.length === 2) {
    const je = fyo.doc.getNewDoc('JournalEntry', {}, false);
    await je.set('entryType', 'Journal Entry');
    await je.set('date', new Date());
    await je.append('accounts', { account: acc[0], debit: fyo.pesa(1), credit: fyo.pesa(0) });
    await je.append('accounts', { account: acc[1], debit: fyo.pesa(0), credit: fyo.pesa(1) });
    await je.sync();
    made.JournalEntry = je.name as string;
  }
  check(t('setup drafts (inserted invoice, payment, journal entry)'), !!(made.Payment && made.JournalEntry), JSON.stringify(made));

  // Keep one posted payment whose cancel reaches the gate. Since master aa97952c
  // core refuses to cancel a payment a Reconciled bank line clears, before the
  // gate; a scenario that reconciles every payment leaves none. Release one
  // such line in this copy (audited by core, before the baseline fingerprint).
  if (!names(GATE_PAYMENT_SQL).length) {
    const line = names(`select l.name from BankStatementLine l join Payment p on p.name=l.payment join PaymentFor f on f.parent=p.name
              join SalesInvoice s on s.name=f.referenceName where l.status='Reconciled' and p.submitted=1 and p.cancelled=0
              and s.submitted=1 and cast(s.outstandingAmount as real) > 0 order by p.name limit 1`)[0];
    if (line) {
      const r = await unreconcileBankLine(fyo, line, { by: 'verifier', reason: 'gate-inprocess: keep a payment whose cancel reaches the gate' });
      check(t(`setup: released bank line ${line} so a payment cancel reaches the gate`), names(GATE_PAYMENT_SQL).length > 0, JSON.stringify(r).slice(0, 160));
    }
  }
  return made;
}


async function attempts(fyo: Fyo, tag: string, made: Record<string, string>, refusalCodes: string[], cancelCodes: string[]) {
  const t = (s: string) => `${s} [${tag}]`;
  const drafts: [string, string[]][] = [
    ['SalesInvoice', [...names(`select name from SalesInvoice where submitted=0 and cancelled=0 order by name limit 3`), made.SalesInvoice].filter(Boolean)],
    ['PurchaseInvoice', names(`select name from PurchaseInvoice where submitted=0 and cancelled=0 order by name limit 2`)],
    ['Payment', [made.Payment].filter(Boolean)],
    ['JournalEntry', [made.JournalEntry].filter(Boolean)],
  ];
  for (const [schema, list] of drafts) {
    check(t(`${schema}: a draft to attempt`), list.length > 0, list.join(', ') || '-');
    for (const name of [...new Set(list)]) {
      await mustRefuse(t(`${schema} ${name}: doc.submit()`), async () => (await fyo.doc.getDoc(schema, name)).submit(), refusalCodes);
      await mustRefuse(t(`${schema} ${name}: submitted = true; sync()`), async () => {
        const d = await fyo.doc.getDoc(schema, name);
        d.submitted = true;
        await d.sync();
      }, refusalCodes);
    }
  }

  for (const [schema, name] of [['SalesInvoice', drafts[0][1][0]], ['Payment', made.Payment], ['JournalEntry', made.JournalEntry]]) {
    if (!name) continue;
    await mustRefuse(t(`${schema} ${name}: getPosting().post() directly`), async () => {
      const d = (await fyo.doc.getDoc(schema, name)) as Doc & { getPosting(): Promise<{ post(): Promise<void> }> };
      const p = await d.getPosting();
      await p.post();
    }, ['POSTING_NOT_AUTHORISED']);
  }

  // Posted documents whose cancel reaches the gate (no core rule refuses it first).
  const posted: [string, string][] = [
    // an invoice with no payment and no credit note
    ...names(`select name from SalesInvoice s where submitted=1 and cancelled=0 and returnAgainst is null
              and not exists (select 1 from PaymentFor f join Payment p on p.name=f.parent where f.referenceName=s.name and p.submitted=1 and p.cancelled=0)
              and not exists (select 1 from SalesInvoice r where r.returnAgainst=s.name and r.submitted=1 and r.cancelled=0) order by name limit 1`).map((n) => ['SalesInvoice', n] as [string, string]),
    // a credit note
    ...names(`select name from SalesInvoice where submitted=1 and cancelled=0 and returnAgainst is not null order by name limit 1`).map((n) => ['SalesInvoice', n] as [string, string]),
    ...names(`select name from PurchaseInvoice s where submitted=1 and cancelled=0
              and not exists (select 1 from PaymentFor f join Payment p on p.name=f.parent where f.referenceName=s.name and p.submitted=1 and p.cancelled=0)
              and not exists (select 1 from PurchaseInvoice r where r.returnAgainst=s.name and r.submitted=1 and r.cancelled=0) order by name limit 1`).map((n) => ['PurchaseInvoice', n] as [string, string]),
    // an invoice that has a posted payment (server: CONFLICT; no gate: POSTING_GATE_MISSING)
    ...names(`select s.name from SalesInvoice s where submitted=1 and cancelled=0 and returnAgainst is null
              and exists (select 1 from PaymentFor f join Payment p on p.name=f.parent where f.referenceName=s.name and p.submitted=1 and p.cancelled=0)
              and not exists (select 1 from SalesInvoice r where r.returnAgainst=s.name and r.submitted=1 and r.cancelled=0) order by name limit 1`).map((n) => ['SalesInvoice', n] as [string, string]),
    // a payment whose invoice is still open (a payment of a fully paid invoice fails Payment.validations.amount first)
    // and that no Reconciled bank line clears (core refuses that one first: BANK_DOCUMENT_RECONCILED, below)
    ...names(GATE_PAYMENT_SQL).map((n) => ['Payment', n] as [string, string]),
  ];
  for (const s of ['SalesInvoice', 'PurchaseInvoice', 'Payment']) {
    check(t(`${s}: a posted document to attempt cancel`), posted.some(([x]) => x === s), posted.filter(([x]) => x === s).map(([, n]) => n).join(', ') || '-');
  }
  for (const [schema, name] of posted) {
    await mustRefuse(t(`${schema} ${name}: doc.cancel()`), async () => (await fyo.doc.getDoc(schema, name)).cancel(), cancelCodes);
  }
  // A document cleared by a Reconciled bank line: core's beforeCancel refuses it on every path (lead decision 1 / R4).
  const cleared = names(`select p.name from Payment p where p.submitted=1 and p.cancelled=0
            and exists (select 1 from BankStatementLine l where l.payment=p.name and l.status='Reconciled') order by p.name limit 1`);
  for (const name of cleared) {
    await mustRefuse(t(`Payment ${name} (bank line Reconciled): doc.cancel()`), async () => (await fyo.doc.getDoc('Payment', name)).cancel(), ['BANK_DOCUMENT_RECONCILED']);
  }

  await mustRefuse(t('AccountingSettings.requirePostingApproval -> off'), async () => {
    const s = await fyo.doc.getDoc('AccountingSettings');
    await s.setAndSync('requirePostingApproval', false);
  }, ['ValidationError']);
}

type Posting = { post(): Promise<void>; postReverse(): Promise<void> };
type Postable = Doc & { getPosting(): Promise<Posting | null>; afterSubmit(): Promise<void> };

/** C: one document of every posting type, posted and cancelled, and asked again after each act. */
async function permissionEnds(fyo: Fyo) {
  const t = (s: string) => `${s} [a gate that allows everything]`;
  const account = (type: string) => one(`select name from Account where accountType=? and isGroup=0 order by name limit 1`, type)?.name as string;
  const date = new Date();
  const money = (n: number) => fyo.pesa(n);
  await fyo.doc.getNewDoc('Party', { name: 'Gate Ends Co', role: 'Both' }).sync();
  await fyo.doc.getNewDoc('Location', { name: 'Gate Ends Shelf' }).sync();
  await (await fyo.doc.getDoc('AccountingSettings')).setAndSync('enableInventory', true);
  // Vietnam's chart names no default for an item.
  const root = (type: string) => one(`select name from Account where rootType=? and isGroup=0 order by name limit 1`, type)?.name as string;
  const incomeAccount = account('Income Account') ?? root('Income');
  const expenseAccount = account('Cost of Goods Sold') ?? root('Expense');
  const item = (name: string, trackItem: boolean) =>
    fyo.doc.getNewDoc('Item', { name, rate: money(10), unit: 'Unit', for: 'Both', trackItem, incomeAccount, ...(trackItem ? {} : { expenseAccount }) }).sync();
  await item('Gate Ends Service', false);
  await item('Gate Ends Goods', true);
  const lines = [{ item: 'Gate Ends Service', rate: money(10), quantity: 1 }];
  const goods = (quantity: number) => [{ item: 'Gate Ends Goods', location: 'Gate Ends Shelf', quantity, rate: money(10) }];
  const values: Record<string, () => Record<string, unknown>> = {
    SalesInvoice: () => ({ party: 'Gate Ends Co', account: account('Receivable'), items: lines }),
    PurchaseInvoice: () => ({ party: 'Gate Ends Co', account: account('Payable'), items: lines }),
    Payment: () => ({ party: 'Gate Ends Co', paymentType: 'Receive', account: account('Receivable'), paymentAccount: account('Cash'), paymentMethod: 'Cash', amount: money(5) }),
    JournalEntry: () => ({
      entryType: 'Journal Entry',
      accounts: [
        { account: account('Cash'), debit: money(1), credit: money(0) },
        { account: account('Bank'), debit: money(0), credit: money(1) },
      ],
    }),
    StockMovement: () => ({ movementType: 'MaterialReceipt', items: [{ item: 'Gate Ends Goods', toLocation: 'Gate Ends Shelf', quantity: 5, rate: money(10) }] }),
    PurchaseReceipt: () => ({ party: 'Gate Ends Co', items: goods(5) }),
    Shipment: () => ({ party: 'Gate Ends Co', items: goods(1) }),
  };
  check(t('a document of every posting type'), POSTING_SCHEMAS.every((s) => s in values), POSTING_SCHEMAS.join(', '));
  // Goods that stay, for the shipment.
  const make = async (schema: string) => {
    const doc = fyo.doc.getNewDoc(schema, { date, ...values[schema]() }) as Postable;
    await doc.sync();
    return doc;
  };
  await (await make('PurchaseReceipt')).submit();
  const refusedAfter = async (doc: Postable, when: string) => {
    for (const [action, run] of [
      ['submit', (p: Posting) => p.post()],
      ['cancel', (p: Posting) => p.postReverse()],
    ] as const) {
      await mustRefuse(t(`${doc.schemaName} ${String(doc.name)}: ${action === 'submit' ? 'post()' : 'postReverse()'} directly ${when}`), async () => {
        const posting = await doc.getPosting();
        if (posting) await run(posting);
        else assertPostingAuthorised(doc, action); // no ledger rows of its own: the permission itself
      }, ['POSTING_NOT_AUTHORISED']);
    }
  };
  for (const schema of POSTING_SCHEMAS) {
    try {
      const doc = await make(schema);
      const real = doc.afterSubmit;
      doc.afterSubmit = async function (this: Postable) {
        await real.call(this);
        doc.afterSubmit = real;
        throw new Error('synthetic: failed after posting');
      };
      await mustRefuse(t(`${schema} ${String(doc.name)}: a post that throws is undone`), () => doc.submit(), null);
      await refusedAfter(doc, 'after a post that threw');
      await doc.submit();
      check(t(`${schema} ${String(doc.name)}: posted`), !!one(`select 1 from "${schema}" where name=? and submitted=1`, doc.name), '-');
      await refusedAfter(doc, 'after its post');
      await doc.cancel();
      await refusedAfter(doc, 'after its cancel');
    } catch (err) {
      check(t(`${schema}: made, posted and cancelled`), false, `${codeOf(err)} ${String((err as Error)?.message ?? '').slice(0, 200)}`);
    }
  }
}

async function main() {
  // A. the server's Fyo, approvals gate registered by createServerFyo().
  await initCore({ dbPath } as Parameters<typeof initCore>[0]);
  const server = getFyo();
  const madeA = await setup(server, 'server Fyo, approvals gate');
  const base = fingerprint();
  const SERVER_REFUSALS = ['APPROVAL_REQUIRED', 'APPROVAL_PENDING', 'APPROVAL_REJECTED', 'APPROVAL_STALE'];
  await attempts(server, 'server Fyo, approvals gate', madeA, SERVER_REFUSALS, [...SERVER_REFUSALS, 'CONFLICT']);

  const sinvDraft = names(`select name from SalesInvoice where submitted=0 and cancelled=0 order by name limit 1`)[0];
  if (sinvDraft) {
    await mustRefuse(`SalesInvoice ${sinvDraft}: makeAutoPayment on, submit() [server Fyo, approvals gate]`, async () => {
      const d = await server.doc.getDoc('SalesInvoice', sinvDraft);
      await d.set('makeAutoPayment', true);
      await d.submit();
    }, ['POSTING_REFUSED', 'ValidationError', 'MandatoryError', ...SERVER_REFUSALS]); // no approved approval exists, so any refusal is right
  }
  let swapped: string | null = null;
  try {
    registerPostingGate(server, { id: 'verifier-allow-all', check: async () => ({ allow: true, ref: 'x' }) });
    swapped = 'registered';
  } catch (err) {
    swapped = null;
    check('a second gate cannot replace the approvals gate [server Fyo]', true, String((err as Error).message).slice(0, 120));
  }
  if (swapped) check('a second gate cannot replace the approvals gate [server Fyo]', false, 'registerPostingGate accepted an allow-all gate');
  await closeCore();
  const afterA = fingerprint();
  check('server Fyo: file unchanged after all attempts', afterA.hash === base.hash, JSON.stringify(afterA.counts));

  // B. a plain Fyo with no gate (the desktop path).
  const desk = new Fyo({ DatabaseDemux: DatabaseManager, AuthDemux: DummyAuthDemux, isElectron: false, isTest: false });
  const cc = await desk.db.connectToDatabase(dbPath);
  await initializeInstance(dbPath, false, cc, desk);
  const madeB = await setup(desk, 'no gate (desktop path)');
  const baseB = fingerprint();
  await attempts(desk, 'no gate (desktop path)', madeB, ['POSTING_GATE_MISSING'], ['POSTING_GATE_MISSING']);
  await desk.close();
  const afterB = fingerprint();
  check('no-gate Fyo: file unchanged after all attempts', afterB.hash === baseB.hash, JSON.stringify(afterB.counts));

  // C. a gate that allows everything: last, since it posts.
  const open = new Fyo({ DatabaseDemux: DatabaseManager, AuthDemux: DummyAuthDemux, isElectron: false, isTest: false });
  registerPostingGate(open, { id: 'verifier-allow-all', check: async () => ({ allow: true, ref: 'x' }) });
  await initializeInstance(dbPath, false, await open.db.connectToDatabase(dbPath), open);
  await permissionEnds(open);
  await open.close();

  const failed = results.filter((r) => !r.ok);
  if (asJson) console.log(JSON.stringify({ db: dbPath, passed: results.length - failed.length, failed: failed.length, results }, null, 2));
  else {
    for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  [13] ${r.name} — ${r.detail}`);
    console.log(`\n${failed.length ? 'FAILED' : 'OK'}: ${results.length - failed.length}/${results.length} in-process gate checks passed`);
  }
  process.stdout.write('', () => process.exit(failed.length ? 1 : 0)); // flush (async pipe on macOS)
}

main().catch((err) => {
  console.error(`error: ${(err as Error)?.stack ?? err}`);
  process.exit(1);
});
