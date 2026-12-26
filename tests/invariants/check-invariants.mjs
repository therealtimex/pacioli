#!/usr/bin/env node
/**
 * Pacioli accounting invariant checks (Spike 01-03, WP3). Owner: verifier.
 *
 *   node tests/invariants/check-invariants.mjs --db <company.books.db> \
 *        [--base-url http://127.0.0.1:7430] [--month YYYY-MM | --from YYYY-MM-DD --to YYYY-MM-DD] \
 *        [--approver-token T] [--agent-token T] [--replay] [--probe] [--json]
 *        [--only 1,2,6] [--minor-unit N] [--expect-credit-notes S,P,PARTIAL] [--expect-bank-lines N]
 *
 * Ground truth is the company `.books.db`, read directly (read-only) with
 * node:sqlite and summed with exact decimal arithmetic (BigInt), never floats.
 * The agent API is called only where an invariant is about the API
 * (outstanding lists, get_trial_balance, idempotent replays, refusals).
 *
 *   1  total debits == total credits (whole ledger, the period, every voucher),
 *      exact; get_trial_balance totals and per-account sums equal the db.
 *   2  Receivable balance == sum SalesInvoice.outstandingAmount (submitted)
 *      == list_outstanding_invoices, invoice by invoice.
 *   3  Income for the period == sum netTotal of submitted sales invoices
 *      posted in the period; get_trial_balance Income agrees.
 *   4  (--replay) re-sending every completed write with its idempotency key
 *      returns the original result and changes nothing; a reused key with
 *      different input is refused (409 IDEMPOTENCY_KEY_REUSED).
 *   5  drafts (sales, purchase, payments; including rejected ones) have zero
 *      ledger rows; (--probe) drafts made through the API post nothing.
 *   6  Rounding: every money field of submitted documents in the company
 *      currency (lines, tax rows, totals, outstanding, set discount amounts,
 *      payments, ledger rows) is whole minor units (ISO 4217 exponent, own
 *      table here, or --minor-unit); grand == net - posted discount + sum of
 *      tax rows exactly; lines, tax rows, discounts and grand totals equal an
 *      independent half-away-from-zero recomputation; no Round Off rows.
 *   7  Payables: Payable balance == sum PurchaseInvoice.outstandingAmount
 *      (submitted) == list_outstanding_purchase_invoices, invoice by invoice;
 *      Expense postings (period) == sum netTotal of submitted purchase
 *      invoices posted in the period; per bill: payable credit ==
 *      baseGrandTotal and expense debit == netTotal.
 *   8  Approval: every submitted SalesInvoice/PurchaseInvoice/Payment has
 *      exactly one approved, signed, consumed approval whose contentHash ==
 *      sha256(canonical(snapshot)), whose snapshot equals the document as
 *      stored (field by field) and whose ledger rows equal what the snapshot
 *      implies, account by account; the API reports it current with a valid
 *      signature. No consumed approval points at a draft; no posted content
 *      equals rejected content.
 *      (--probe) submit without / pending / rejected / stale approval is
 *      refused and posts nothing; decide without token, with the agent
 *      token or a wrong token is refused; the approver token is refused on
 *      the agent surface; the approved path posts exactly the approved content.
 *   9  get_trial_balance: every account's opening / period / closing debit and
 *      credit, and the column totals, equal the signed ledger sums (no abs()).
 *  (10 is compare-tz.mjs: two companies built in different timezones.)
 *  11 Credit notes (Spike 03): each live credit note returns a live invoice of
 *      the same type/party/account, line by line (item, rate, tax, account,
 *      negative quantity), never more than invoiced per item and rate; its ledger rows
 *      are magnitudes on the flipped side only and equal its own totals account
 *      by account; per invoice family outstanding == grand totals - payments;
 *      receivable/income/tax (sales) and payable/expense/tax (purchase) rows of
 *      invoice vouchers == invoices posted - credit notes posted, exactly;
 *      a fully returned invoice nets net, grand, each tax account and every
 *      ledger account of its vouchers to exactly 0 (lead decision 2; under 6
 *      a completing note is checked for lines and net only, since its tax
 *      and grand are the invoice's remainder).
 *      --expect-credit-notes S,P,PARTIAL requires that many to be posted.
 *      (--probe) a credit note: draft posts nothing, over-return refused,
 *      posted reversed when approved.
 *  14 Bank (Spike 03), on live ledger rows (a cancelled document is out of
 *      the balance, as in the trial balance): no line imported twice; statement closing - opening
 *      == its lines; each reconciled line clears one live Payment/JournalEntry
 *      that moves the account by the line amount (the line, not the
 *      payment, records the clearing), no document cleared twice; per statement the
 *      reconciliation rebuilt from the ledger == get_bank_reconciliation and
 *      difference == 0; the ledger before the first line == the earliest
 *      opening balance. --expect-bank-lines N requires N lines.
 *  13 Gate, agent-tools half (--probe): submit of a credit note and cancel of
 *      a bill without approval, and cancel of an invoice with a posted
 *      payment, are refused and change nothing. The in-process half (direct
 *      doc.submit() on the server Fyo; a Fyo with no gate) is
 *      gate-inprocess.ts, run by run-month.mjs.
 *
 * --only runs (reports) just the listed invariant ids, e.g. on a branch that
 * does not have approvals yet.
 *
 * Tokens default to $PACIOLI_APPROVER_TOKEN and $PACIOLI_AGENT_TOOL_TOKEN.
 * --probe needs the approver token and WRITES to the company (sales invoice,
 * purchase invoice, two payments, approvals). Use it only on a scratch
 * database. Exit 0 = all checks passed, 1 = a check failed, 2 = usage or
 * connection error.
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

// ---------- args ----------
function parseArgs(argv) {
  const out = { replay: false, probe: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) usage(`${a} needs a value`);
      return v;
    };
    if (a === '--db') out.db = next();
    else if (a === '--base-url') out.baseUrl = next();
    else if (a === '--month') out.month = next();
    else if (a === '--from') out.from = next();
    else if (a === '--to') out.to = next();
    else if (a === '--agent-id') out.agentId = next();
    else if (a === '--approver-token') out.approverToken = next();
    else if (a === '--agent-token') out.agentToken = next();
    else if (a === '--replay') out.replay = true;
    else if (a === '--probe') out.probe = true;
    else if (a === '--json') out.json = true;
    else if (a === '--only') out.only = new Set(next().split(',').map((x) => x.trim()));
    else if (a === '--minor-unit') out.minorUnit = Number(next());
    else if (a === '--expect-credit-notes') out.expectCreditNotes = next().split(',').map(Number);
    else if (a === '--expect-bank-lines') out.expectBankLines = Number(next());
    else if (a === '-h' || a === '--help') usage();
    else usage(`unknown argument ${a}`);
  }
  if (!out.db) usage('--db is required');
  if (!fs.existsSync(out.db)) usage(`database not found: ${out.db}`);
  out.baseUrl = (out.baseUrl ?? `http://127.0.0.1:${process.env.PACIOLI_PORT || 7430}`).replace(/\/$/, '');
  out.agentId ??= 'verifier-invariants';
  out.approverToken ??= process.env.PACIOLI_APPROVER_TOKEN?.trim() || null;
  out.agentToken ??= process.env.PACIOLI_AGENT_TOOL_TOKEN?.trim() || null;
  if (out.month) {
    if (!/^\d{4}-\d{2}$/.test(out.month)) usage('--month must be YYYY-MM');
    const [y, m] = out.month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    out.from = `${out.month}-01`;
    out.to = `${out.month}-${String(last).padStart(2, '0')}`;
  }
  for (const k of ['from', 'to']) {
    if (out[k] && !/^\d{4}-\d{2}-\d{2}$/.test(out[k])) usage(`--${k} must be YYYY-MM-DD`);
  }
  if (out.minorUnit !== undefined && !(Number.isInteger(out.minorUnit) && out.minorUnit >= 0 && out.minorUnit <= 4)) usage('--minor-unit must be 0..4');
  if (out.probe && !out.approverToken) usage('--probe plays the approver: set PACIOLI_APPROVER_TOKEN or --approver-token');
  return out;
}

function usage(msg) {
  const head = fs.readFileSync(new URL(import.meta.url)).toString().split('*/')[0];
  if (msg) console.error(`error: ${msg}\n`);
  console.error(head.replace(/^#!.*\n\/\*\*\n?/, '').replace(/^ \* ?/gm, ''));
  process.exit(2);
}

// ---------- exact decimals ----------
const SCALE = 15;
const UNIT = 10n ** BigInt(SCALE);

/** Decimal string (as stored by fyo / returned by the API) -> BigInt * 10^SCALE. */
function dec(value) {
  if (value === null || value === undefined || value === '') return 0n;
  const s = String(value).trim();
  const m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) throw new Error(`not a decimal string: ${JSON.stringify(value)}`);
  const frac = (m[3] ?? '').replace(/0+$/, '');
  if (frac.length > SCALE) throw new Error(`more than ${SCALE} decimals: ${s}`);
  const v = BigInt(m[2] || '0') * UNIT + BigInt((frac || '0').padEnd(SCALE, '0'));
  return m[1] ? -v : v;
}

function fmt(v) {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const int = a / UNIT;
  let frac = (a % UNIT).toString().padStart(SCALE, '0').replace(/0+$/, '');
  if (frac.length < 2) frac = frac.padEnd(2, '0');
  return `${neg ? '-' : ''}${int}.${frac}`;
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0n);

// ---------- database (read-only; reopened per snapshot so we see committed writes) ----------
function withDb(path, fn) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

const all = (db, sql, ...params) => db.prepare(sql).all(...params);
const hasTable = (db, t) =>
  !!db.prepare(`select 1 from sqlite_master where type='table' and name=?`).get(t);
const day = (iso) => String(iso).slice(0, 10);

const INVOICE_COLS = 'name, party, account, date, currency, exchangeRate, netTotal, grandTotal, baseGrandTotal, outstandingAmount, setDiscountAmount, discountAmount, discountPercent, discountAfterTax, makeAutoPayment, makeAutoStockTransfer, returnAgainst, submitted, cancelled';

function readLedger(dbPath) {
  return withDb(dbPath, (db) => {
    const accounts = new Map(
      all(db, 'select name, rootType, accountType, isGroup from Account').map((a) => [a.name, a])
    );
    const ale = all(
      db,
      'select name, account, date, debit, credit, referenceType, referenceName, reverted from AccountingLedgerEntry'
    ).map((r) => ({ ...r, day: day(r.date), dr: dec(r.debit), cr: dec(r.credit) }));
    const sinv = all(db, `select ${INVOICE_COLS} from SalesInvoice`);
    const pinv = hasTable(db, 'PurchaseInvoice') ? all(db, `select ${INVOICE_COLS} from PurchaseInvoice`) : [];
    const pay = hasTable(db, 'Payment')
      ? all(db, 'select name, party, date, paymentType, account, paymentAccount, paymentMethod, amount, writeoff, referenceId, clearanceDate, submitted, cancelled from Payment')
      : [];
    const items = (t) =>
      hasTable(db, t)
        ? all(db, `select parent, idx, item, account, quantity, rate, amount, tax, setItemDiscountAmount, itemDiscountAmount, itemDiscountPercent from ${t} order by parent, idx`)
        : [];
    const children = {
      SalesInvoice: items('SalesInvoiceItem'),
      PurchaseInvoice: items('PurchaseInvoiceItem'),
      TaxSummary: all(db, 'select parent, parentSchemaName, idx, account, rate, amount from TaxSummary order by parent, idx'),
      PaymentFor: hasTable(db, 'PaymentFor')
        ? all(db, 'select parent, idx, referenceType, referenceName, amount from PaymentFor order by parent, idx')
        : [],
      JournalEntryAccount: hasTable(db, 'JournalEntryAccount')
        ? all(db, 'select parent, idx, account, debit, credit from JournalEntryAccount order by parent, idx')
        : [],
    };
    const je = hasTable(db, 'JournalEntry')
      ? all(db, 'select name, entryType, date, referenceNumber, referenceDate, userRemark, submitted, cancelled from JournalEntry')
      : [];
    const bankStatements = hasTable(db, 'BankStatement') ? all(db, 'select * from BankStatement order by name') : [];
    const bankLines = hasTable(db, 'BankStatementLine') ? all(db, 'select * from BankStatementLine order by date, name') : [];
    const approvals = hasTable(db, 'AgentApproval')
      ? all(db, 'select name, referenceType, referenceName, status, contentHash, snapshot, approverId, approverKind, decidedAt, signature, keyId, consumedAt, consumedByKey from AgentApproval order by name')
      : null;
    const taxDetails = all(db, 'select parent, account, rate from TaxDetail order by parent, idx');
    const singles = Object.fromEntries(
      all(db, `select parent || '.' || fieldname k, value from SingleValue where parent in ('SystemSettings', 'AccountingSettings')`).map((r) => [r.k, r.value])
    );
    return { accounts, ale, sinv, pinv, pay, je, children, approvals, taxDetails, singles, bankStatements, bankLines };
  });
}

const TABLES = [
  'SalesInvoice',
  'SalesInvoiceItem',
  'PurchaseInvoice',
  'PurchaseInvoiceItem',
  'TaxSummary',
  'Payment',
  'PaymentFor',
  'AccountingLedgerEntry',
  'Party',
  'Item',
  'Tax',
  'AgentApproval',
  'AgentToolCall',
  'JournalEntry',
  'JournalEntryAccount',
  'BankStatement',
  'BankStatementLine',
];

/** Everything an idempotent replay or a refused write must leave unchanged. */
function snapshot(dbPath) {
  return withDb(dbPath, (db) => {
    const counts = {};
    for (const t of TABLES) counts[t] = hasTable(db, t) ? all(db, `select count(*) n from ${t}`)[0].n : null;
    const perAccount = {};
    for (const r of all(db, 'select account, debit, credit from AccountingLedgerEntry')) {
      const p = (perAccount[r.account] ??= { dr: 0n, cr: 0n });
      p.dr += dec(r.debit);
      p.cr += dec(r.credit);
    }
    const ledger = Object.keys(perAccount)
      .sort()
      .map((k) => `${k}:${fmt(perAccount[k].dr)}/${fmt(perAccount[k].cr)}`)
      .join('|');
    const docs = ['SalesInvoice', 'PurchaseInvoice']
      .filter((t) => hasTable(db, t))
      .flatMap((t) => all(db, `select name, outstandingAmount o, submitted s from ${t} order by name`))
      .concat(hasTable(db, 'Payment') ? all(db, "select name, amount o, submitted || ':' || coalesce(clearanceDate, '') s from Payment order by name") : [])
      .concat(hasTable(db, 'JournalEntry') ? all(db, "select name, '0' o, submitted || ':' || cancelled s from JournalEntry order by name") : [])
      .concat(
        hasTable(db, 'BankStatementLine')
          ? all(db, "select name, amount o, status || ':' || coalesce(payment, '') || ':' || coalesce(journalEntry, '') s from BankStatementLine order by name")
          : []
      )
      .map((r) => `${r.name}:${fmt(dec(r.o))}:${r.s}`)
      .join('|');
    const approvals = hasTable(db, 'AgentApproval')
      ? all(db, 'select name, status, contentHash, signature, consumedAt from AgentApproval order by name')
          .map((r) => `${r.name}:${r.status}:${r.contentHash}:${r.signature ?? ''}:${r.consumedAt ?? ''}`)
          .join('|')
      : '';
    const audit = hasTable(db, 'AgentToolCall')
      ? all(db, 'select name, status, attempts, referenceName from AgentToolCall order by name')
          .map((r) => `${r.name}:${r.status}:${r.attempts}:${r.referenceName ?? ''}`)
          .join('|')
      : '';
    return { counts, ledger, docs, approvals, audit };
  });
}

/**
 * Differences between two snapshots. `ignoreAudit` skips AgentToolCall (a
 * refused call is still audited); `allowApprovals` skips AgentApproval (for
 * steps that legitimately create or decide approvals but must post nothing).
 */
function diffSnapshots(a, b, { ignoreAudit = false, allowApprovals = false } = {}) {
  const out = [];
  for (const t of TABLES) {
    if (ignoreAudit && t === 'AgentToolCall') continue;
    if (allowApprovals && t === 'AgentApproval') continue;
    if (a.counts[t] !== b.counts[t]) out.push(`${t} rows ${a.counts[t]} -> ${b.counts[t]}`);
  }
  if (a.ledger !== b.ledger) out.push('ledger per-account sums changed');
  if (a.docs !== b.docs) out.push('document outstanding/submitted/clearance or bank-line state changed');
  if (!allowApprovals && a.approvals !== b.approvals) out.push('approvals changed');
  if (!ignoreAudit && a.audit !== b.audit) out.push('AgentToolCall status/attempts/references changed');
  return out;
}

// ---------- API ----------
class UsageError extends Error {}

async function http(baseUrl, method, path, { body, bearer } = {}) {
  let res;
  const headers = { 'content-type': 'application/json' };
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  try {
    res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) {
    throw new UsageError(`cannot reach ${baseUrl}: ${err.cause?.code ?? err.message}`);
  }
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  return { status: res.status, body: parsed };
}

let OPTS;
/** Agent tool call; sends the agent token when one is configured. */
const call = (baseUrl, tool, input, bearer = OPTS?.agentToken) =>
  http(baseUrl, 'POST', `/api/agent-tools/${tool}`, { body: input ?? {}, bearer });

const decide = (baseUrl, id, body, bearer) =>
  http(baseUrl, 'POST', `/api/approvals/${encodeURIComponent(id)}/decide`, { body, bearer });

function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .sort()
      .filter((k) => v[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// ---------- reporting ----------
const results = [];
function check(id, name, ok, detail) {
  if (OPTS?.only && !OPTS.only.has(id)) return;
  results.push({ id, name, ok: !!ok, detail });
}

// ---------- invariants on the database ----------
function inPeriod(d, opts) {
  return (!opts.from || d >= opts.from) && (!opts.to || d <= opts.to);
}

function localDay(iso) {
  if (iso === null || iso === undefined || iso === '') return null;
  // Date fields are stored as plain calendar dates. Since Spike 02 WP1.3 a
  // document date (calendar date in a Datetime field) is stored as UTC
  // midnight of that day, `YYYY-MM-DDT00:00:00.000Z`, and means that day in
  // every timezone. Any other Datetime value is an instant (local day).
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(String(iso))) return String(iso).slice(0, 10);
  const d = new Date(iso);
  if (Number.isNaN(+d)) return day(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const live = (s) => s.submitted && !s.cancelled;

/** First ledger day of every posted voucher. */
function postedDays(ale) {
  const m = new Map();
  for (const r of ale) if (!r.reverted && !m.has(`${r.referenceType}/${r.referenceName}`)) m.set(`${r.referenceType}/${r.referenceName}`, r.day);
  return m;
}

async function outstandingApiCheck(opts, inv, tool, id, label, partyBalance, tag) {
  const submitted = inv.filter(live);
  const api = await call(opts.baseUrl, tool, {});
  if (api.status !== 200 || !api.body.success) {
    check(id, tag(`${tool} responds`), false, `${api.status} ${JSON.stringify(api.body).slice(0, 300)}`);
    return;
  }
  const r = api.body.result;
  const apiItems = sum(r.invoices.map((i) => dec(i.outstandingAmount)));
  check(id, tag(`${label} balance (ledger) == ${tool}.totalOutstanding`), partyBalance === dec(r.totalOutstanding), `${fmt(partyBalance)} vs ${r.totalOutstanding}`);
  check(id, tag(`${tool}: totalOutstanding == sum of listed invoices`), apiItems === dec(r.totalOutstanding), `${fmt(apiItems)} vs ${r.totalOutstanding} (${r.invoices.length} invoices)`);
  const dbOpen = new Map(submitted.filter((s) => dec(s.outstandingAmount) !== 0n).map((s) => [s.name, dec(s.outstandingAmount)]));
  const mism = [];
  for (const i of r.invoices) {
    if (dbOpen.get(i.name) !== dec(i.outstandingAmount)) mism.push(`${i.name}: api ${i.outstandingAmount} db ${dbOpen.has(i.name) ? fmt(dbOpen.get(i.name)) : 'not open'}`);
    dbOpen.delete(i.name);
  }
  for (const n of dbOpen.keys()) mism.push(`${n}: open in db, not listed`);
  check(id, tag(`${tool}: listed == open submitted invoices in db, amount by amount`), mism.length === 0, mism.length ? mism.slice(0, 5).join('; ') : `${r.invoices.length} invoices`);
}

async function staticChecks(opts, label = '') {
  const L = readLedger(opts.db);
  const { accounts, ale, sinv, pinv, pay, je, children } = L;
  const tag = (s) => (label ? `${s} [${label}]` : s);
  const liveRows = ale.filter((r) => !r.reverted);
  const posted = postedDays(ale);
  const period = `${opts.from ?? 'start'}..${opts.to ?? 'end'}`;
  const accountsOf = (pred) => new Set([...accounts.values()].filter(pred).map((a) => a.name));

  // 1. debits == credits
  const dr = sum(ale.map((r) => r.dr));
  const cr = sum(ale.map((r) => r.cr));
  check('1', tag('whole ledger: total debits == total credits'), dr === cr, `${fmt(dr)} vs ${fmt(cr)} (${ale.length} rows)`);

  const periodRows = liveRows.filter((r) => inPeriod(r.day, opts));
  const pdr = sum(periodRows.map((r) => r.dr));
  const pcr = sum(periodRows.map((r) => r.cr));
  check('1', tag(`period ${period}: debits == credits`), pdr === pcr, `${fmt(pdr)} vs ${fmt(pcr)} (${periodRows.length} rows)`);

  const neg = ale.filter((r) => r.dr < 0n || r.cr < 0n);
  check('1', tag('no negative debit/credit amounts'), neg.length === 0, neg.length ? `rows ${neg.map((r) => r.name).join(',')}` : `${ale.length} rows`);

  const byVoucher = new Map();
  for (const r of ale) {
    const k = `${r.referenceType}/${r.referenceName}`;
    const v = byVoucher.get(k) ?? { dr: 0n, cr: 0n };
    v.dr += r.dr;
    v.cr += r.cr;
    byVoucher.set(k, v);
  }
  const unbalanced = [...byVoucher].filter(([, v]) => v.dr !== v.cr).map(([k]) => k);
  check('1', tag('every voucher balances on its own'), unbalanced.length === 0, unbalanced.length ? unbalanced.join(', ') : `${byVoucher.size} vouchers`);

  // 2. AR == outstanding
  const receivable = accountsOf((a) => a.accountType === 'Receivable');
  const ar = sum(liveRows.filter((r) => receivable.has(r.account)).map((r) => r.dr - r.cr));
  const dbAr = sum(sinv.filter(live).map((s) => dec(s.outstandingAmount)));
  check('2', tag('Receivable balance (ledger) == sum SalesInvoice.outstandingAmount (db)'), ar === dbAr, `${fmt(ar)} vs ${fmt(dbAr)} (accounts: ${[...receivable].join(', ')})`);
  await outstandingApiCheck(opts, sinv, 'list_outstanding_invoices', '2', 'Receivable', ar, tag);

  // 7. AP == outstanding purchase invoices
  const payable = accountsOf((a) => a.accountType === 'Payable');
  const ap = sum(liveRows.filter((r) => payable.has(r.account)).map((r) => r.cr - r.dr));
  const dbAp = sum(pinv.filter(live).map((s) => dec(s.outstandingAmount)));
  check('7', tag('Payable balance (ledger, credit) == sum PurchaseInvoice.outstandingAmount (db)'), ap === dbAp, `${fmt(ap)} vs ${fmt(dbAp)} (accounts: ${[...payable].join(', ')}; ${pinv.filter(live).length} bills)`);
  await outstandingApiCheck(opts, pinv, 'list_outstanding_purchase_invoices', '7', 'Payable', ap, tag);

  // 3. income == submitted invoice net totals (period)
  const income = accountsOf((a) => a.rootType === 'Income');
  const periodIncome = sum(periodRows.filter((r) => income.has(r.account)).map((r) => r.cr - r.dr));
  const inPeriodDocs = (docs, type) =>
    docs.filter(live).filter((s) => {
      const d = posted.get(`${type}/${s.name}`);
      return d && inPeriod(d, opts);
    });
  const periodSales = inPeriodDocs(sinv, 'SalesInvoice');
  const net = sum(periodSales.map((s) => dec(s.netTotal)));
  // Journal entries (bank fees, interest, ...) post to income/expense too: count
  // them from the documents (JournalEntryAccount rows), not from the ledger.
  const periodJes = inPeriodDocs(je, 'JournalEntry');
  const jeNet = (accts, sign) => {
    const parts = [];
    let total = 0n;
    for (const j of periodJes) {
      const v = sum(children.JournalEntryAccount.filter((r) => r.parent === j.name && accts.has(r.account)).map((r) => sign * (dec(r.credit) - dec(r.debit))));
      if (v !== 0n) parts.push(`${j.name} ${fmt(v)}`);
      total += v;
    }
    return { total, parts };
  };
  const jeIncome = jeNet(income, 1n);
  check('3', tag(`period ${period}: Income (ledger) == sum netTotal of submitted sales invoices + income lines of submitted journal entries`), periodIncome === net + jeIncome.total, `${fmt(periodIncome)} vs ${fmt(net)} + ${fmt(jeIncome.total)} (${periodSales.length} invoices; JEs: ${jeIncome.parts.join(', ') || '-'})`);

  // 7. expense postings == submitted purchase invoice net totals (period)
  const expense = accountsOf((a) => a.rootType === 'Expense');
  const periodExpense = sum(periodRows.filter((r) => expense.has(r.account)).map((r) => r.dr - r.cr));
  const periodBills = inPeriodDocs(pinv, 'PurchaseInvoice');
  const billNet = sum(periodBills.map((s) => dec(s.netTotal)));
  const jeExpense = jeNet(expense, -1n);
  check('7', tag(`period ${period}: Expense postings (ledger) == sum netTotal of submitted purchase invoices + expense lines of submitted journal entries`), periodExpense === billNet + jeExpense.total, `${fmt(periodExpense)} vs ${fmt(billNet)} + ${fmt(jeExpense.total)} (${periodBills.length} bills; JEs: ${jeExpense.parts.join(', ') || '-'})`);

  const perBill = [];
  for (const b of pinv.filter(live)) {
    const rows = liveRows.filter((r) => r.referenceType === 'PurchaseInvoice' && r.referenceName === b.name);
    const exp = sum(rows.filter((r) => expense.has(r.account)).map((r) => r.dr - r.cr));
    const pcred = sum(rows.filter((r) => payable.has(r.account)).map((r) => r.cr - r.dr));
    if (exp !== dec(b.netTotal) || pcred !== dec(b.baseGrandTotal)) perBill.push(`${b.name}: expense ${fmt(exp)} vs net ${fmt(dec(b.netTotal))}, payable ${fmt(pcred)} vs baseGrand ${fmt(dec(b.baseGrandTotal))}`);
  }
  check('7', tag('per bill: expense debit == netTotal and payable credit == baseGrandTotal'), perBill.length === 0, perBill.length ? perBill.slice(0, 5).join('; ') : `${pinv.filter(live).length} bills`);

  // Pay to a supplier: the party side (paymentAccount for a Pay; account for a
  // Receive) is a Payable account. A Pay against Debtors is a customer refund.
  const supplierPays = pay.filter(live).filter((p) => p.paymentType === 'Pay' && payable.has(p.paymentAccount));
  const badPays = supplierPays.filter((p) => {
    const rows = liveRows.filter((r) => r.referenceType === 'Payment' && r.referenceName === p.name);
    return sum(rows.filter((r) => payable.has(r.account)).map((r) => r.dr - r.cr)) !== dec(p.amount);
  });
  check('7', tag('supplier payments (Pay) debit Payable by their amount'), badPays.length === 0, badPays.length ? badPays.map((p) => p.name).join(', ') : `${supplierPays.length} supplier payments`);

  // every submitted document has ledger rows; doc date == ledger date
  const notPosted = [];
  const dateDrift = [];
  for (const [type, docs] of [['SalesInvoice', sinv], ['PurchaseInvoice', pinv], ['Payment', pay], ['JournalEntry', je]]) {
    for (const s of docs.filter(live)) {
      const d = posted.get(`${type}/${s.name}`);
      if (!d) notPosted.push(s.name);
      else if (localDay(s.date) !== d) dateDrift.push(`${s.name}: doc ${localDay(s.date)} ledger ${d}`);
    }
  }
  check('3', tag('every submitted document has ledger rows'), notPosted.length === 0, notPosted.length ? notPosted.join(', ') : `${sinv.filter(live).length + pinv.filter(live).length + pay.filter(live).length + je.filter(live).length} documents`);
  check('3', tag('document date (local) == ledger date'), dateDrift.length === 0, dateDrift.length ? dateDrift.slice(0, 5).join('; ') : 'all equal');

  if (opts.from && opts.to) {
    // core2 r132b: as posted, to compare with the ledger rows' own period sums.
    const tb = await call(opts.baseUrl, 'get_trial_balance', { fromDate: opts.from, toDate: opts.to, bookStartOpening: false });
    if (tb.status !== 200 || !tb.body.success) {
      check('1', tag('get_trial_balance responds'), false, `${tb.status} ${JSON.stringify(tb.body).slice(0, 300)}`);
    } else {
      const t = tb.body.result;
      check('1', tag('get_trial_balance period debit/credit == db period sums'), dec(t.totals.debit) === pdr && dec(t.totals.credit) === pcr, `api ${t.totals.debit}/${t.totals.credit} db ${fmt(pdr)}/${fmt(pcr)}`);
      check('1', tag('get_trial_balance reports balanced'), t.balanced === true, `balanced=${t.balanced}`);
      const rootNet = (k, sign) => {
        const x = t.rootTypeTotals?.[k];
        return x ? sign * 1n * (dec(x.credit) - dec(x.debit)) : 0n;
      };
      check('3', tag('get_trial_balance Income period net == db'), rootNet('Income', 1n) === periodIncome, `api ${fmt(rootNet('Income', 1n))} db ${fmt(periodIncome)}`);
      check('7', tag('get_trial_balance Expense period net == db'), -rootNet('Expense', 1n) === periodExpense, `api ${fmt(-rootNet('Expense', 1n))} db ${fmt(periodExpense)}`);
      const perAcct = new Map();
      for (const r of periodRows) {
        const p = perAcct.get(r.account) ?? { dr: 0n, cr: 0n };
        p.dr += r.dr;
        p.cr += r.cr;
        perAcct.set(r.account, p);
      }
      const bad = t.accounts.filter((a) => {
        const p = perAcct.get(a.account) ?? { dr: 0n, cr: 0n };
        return dec(a.debit) !== p.dr || dec(a.credit) !== p.cr;
      });
      check('1', tag('get_trial_balance per-account period debit/credit == db'), bad.length === 0, bad.length ? bad.map((a) => a.account).join(', ') : `${t.accounts.length} accounts`);
      trialBalanceSignedCheck(opts, liveRows, t, tag);
    }
  }

  // 5. drafts post nothing (sales, purchase, payments)
  const vouchers = new Set(ale.map((r) => `${r.referenceType}/${r.referenceName}`));
  for (const [type, docs] of [['SalesInvoice', sinv], ['PurchaseInvoice', pinv], ['Payment', pay], ['JournalEntry', je]]) {
    const drafts = docs.filter((s) => !s.submitted);
    const leaked = drafts.filter((s) => vouchers.has(`${type}/${s.name}`));
    check('5', tag(`draft ${type} documents have zero ledger rows`), leaked.length === 0, leaked.length ? leaked.map((s) => s.name).join(', ') : `${drafts.length} drafts: ${drafts.map((s) => s.name).join(', ') || '-'}`);
  }

  roundingChecks(opts, L, tag);
  await approvalChecks(opts, L, tag);
  creditNoteChecks(opts, L, tag);
  await bankChecks(opts, L, tag);
}


// ---------- 14. bank (Spike 03) ----------
/**
 * On the database (BankStatement, BankStatementLine, ledger), and against
 * get_bank_reconciliation:
 * - (--expect-bank-lines N) at least N lines are imported;
 * - no line is imported twice (account, date, amount, description,
 *   reference, occurrence are unique);
 * - each statement's own arithmetic: closing - opening == sum of the
 *   account's lines dated in [fromDate, toDate] (files that overlap share lines);
 * - each Reconciled line clears exactly one live (submitted, uncancelled)
 *   Payment or JournalEntry whose ledger rows move the line's account by the
 *   line's signed amount (lead decision core-task r3: reconciling writes
 *   nothing to the document, so invariant 8 keeps it equal to its approval); no
 *   document is cleared by two lines;
 * - per statement with balances: the reconciliation rebuilt from
 *   AccountingLedgerEntry (ledger balance at toDate; lines not reconciled;
 *   documents moving the account from the first imported line on that no
 *   line clears) equals get_bank_reconciliation item by item, and
 *   difference == 0;
 * - the opening-balance assumption: the ledger balance of the account before
 *   its first imported line == the earliest statement's opening balance,
 *   unless documents dated before that line are cleared by later lines.
 */
async function bankChecks(opts, L, tag) {
  const { pay, je, bankStatements: sts, bankLines: lines } = L;
  // Live rows only, as the trial balance and every other invariant: a
  // cancellation marks the original rows and its reversal rows reverted, and
  // the reversal is dated the day of the cancel, so a date filter on all rows
  // keeps a cancelled document in the balance (agent-verify s03 r4).
  const ale = L.ale.filter((r) => !r.reverted);
  if (opts.expectBankLines) {
    const st = {};
    for (const l of lines) st[l.status] = (st[l.status] ?? 0) + 1;
    check('14', tag(`at least ${opts.expectBankLines} bank statement lines imported`), lines.length >= opts.expectBankLines, `${lines.length} lines in ${sts.length} statements; ${JSON.stringify(st)}`);
  }
  if (!sts.length && !lines.length) return;
  const lday = (v) => (v ? String(v).slice(0, 10) : null);

  const seen = new Map();
  const dup = [];
  for (const l of lines) {
    const k = [l.account, lday(l.date), fmt(dec(l.amount)), l.description ?? '', l.reference ?? '', l.occurrence].join('|');
    if (seen.has(k)) dup.push(`${seen.get(k)} = ${l.name}`);
    else seen.set(k, l.name);
  }
  check('14', tag('no bank line is imported twice (account, date, amount, description, reference, occurrence)'), dup.length === 0, dup.join('; ') || `${lines.length} lines`);

  const arith = [];
  for (const s of sts.filter((s) => Number(s.hasBalances))) {
    const own = sum(lines.filter((l) => l.account === s.account && lday(l.date) >= lday(s.fromDate) && lday(l.date) <= lday(s.toDate)).map((l) => dec(l.amount)));
    if (dec(s.closingBalance) - dec(s.openingBalance) !== own) arith.push(`${s.name}: closing ${fmt(dec(s.closingBalance))} - opening ${fmt(dec(s.openingBalance))} != lines ${fmt(own)}`);
  }
  check('14', tag('statement closing - opening == sum of its lines'), arith.length === 0, arith.join('; ') || `${sts.filter((s) => Number(s.hasBalances)).length} statements with balances`);

  const payBy = new Map(pay.map((p) => [p.name, p]));
  const jeBy = new Map(je.map((j) => [j.name, j]));
  const clearedBy = new Map();
  const bad = [];
  const multi = [];
  for (const l of lines.filter((l) => l.status === 'Reconciled')) {
    const type = l.payment && !l.journalEntry ? 'Payment' : l.journalEntry && !l.payment ? 'JournalEntry' : null;
    if (!type) {
      bad.push(`${l.name}: reconciled to payment=${l.payment} journalEntry=${l.journalEntry}`);
      continue;
    }
    const name = l.payment ?? l.journalEntry;
    const doc = (type === 'Payment' ? payBy : jeBy).get(name);
    if (!doc || !live(doc)) {
      bad.push(`${l.name}: ${type} ${name} ${doc ? (doc.cancelled ? 'is cancelled' : 'is a draft') : 'does not exist'}`);
      continue;
    }
    const k = `${type}/${name}`;
    if (clearedBy.has(k)) multi.push(`${k}: ${clearedBy.get(k)} and ${l.name}`);
    else clearedBy.set(k, l.name);
    const moved = sum(ale.filter((r) => r.referenceType === type && r.referenceName === name && r.account === l.account).map((r) => r.dr - r.cr));
    if (moved !== dec(l.amount)) bad.push(`${l.name} ${fmt(dec(l.amount))}: ${k} moves ${l.account} by ${fmt(moved)}`);
  }
  check('14', tag('each reconciled line clears one live Payment/JournalEntry moving its account by the line amount'), bad.length === 0, bad.slice(0, 5).join('; ') || `${clearedBy.size} reconciled lines`);
  check('14', tag('no document is cleared by two lines'), multi.length === 0, multi.join('; ') || `${clearedBy.size} documents cleared`);

  const recon = [];
  const nonzero = [];
  const zero = [];
  for (const s of sts.filter((s) => Number(s.hasBalances))) {
    const to = lday(s.toDate);
    const acctRows = ale.filter((r) => r.account === s.account && localDay(r.date) <= to);
    const ledger = sum(acctRows.map((r) => r.dr - r.cr));
    const acctLines = lines.filter((l) => l.account === s.account && lday(l.date) <= to);
    const first = acctLines.map((l) => lday(l.date)).sort()[0];
    const cleared = new Set(acctLines.filter((l) => l.status === 'Reconciled').map((l) => (l.payment ? `Payment/${l.payment}` : `JournalEntry/${l.journalEntry}`)));
    const unrec = acctLines.filter((l) => l.status !== 'Reconciled');
    const byDoc = new Map();
    for (const r of acctRows) {
      const k = `${r.referenceType}/${r.referenceName}`;
      const e = byDoc.get(k) ?? { amt: 0n, date: localDay(r.date) };
      e.amt += r.dr - r.cr;
      if (localDay(r.date) < e.date) e.date = localDay(r.date);
      byDoc.set(k, e);
    }
    const unclr = [...byDoc].filter(([k, e]) => !cleared.has(k) && e.amt !== 0n && e.date >= first);
    const diff = ledger - (dec(s.closingBalance) - sum(unrec.map((l) => dec(l.amount))) + sum(unclr.map(([, e]) => e.amt)));
    const api = await call(opts.baseUrl, 'get_bank_reconciliation', { statement: s.name });
    const r = api.body?.result;
    if (api.status !== 200 || !r) {
      recon.push(`${s.name}: get_bank_reconciliation ${api.status} ${api.body?.code ?? ''}`);
    } else {
      const names = (xs) => xs.map((x) => x.name).sort().join(',');
      const mine = { ledger: fmt(ledger), difference: fmt(diff), unrec: unrec.map((l) => l.name).sort().join(','), unclr: unclr.map(([k]) => k.split('/')[1]).sort().join(',') };
      const theirs = { ledger: fmt(dec(r.ledgerBalance)), difference: fmt(dec(r.difference)), unrec: names(r.unreconciledLines ?? []), unclr: names(r.unclearedDocuments ?? []) };
      for (const f of Object.keys(mine)) if (mine[f] !== theirs[f]) recon.push(`${s.name} ${f}: db ${mine[f] || '-'} api ${theirs[f] || '-'}`);
    }
    const detail = `${s.name} to ${to}: ledger ${fmt(ledger)}, closing ${fmt(dec(s.closingBalance))}, unreconciled [${unrec.map((l) => `${lday(l.date)} ${fmt(dec(l.amount))}`).join(', ')}], uncleared [${unclr.map(([k, e]) => `${k}@${e.date} ${fmt(e.amt)}`).join(', ')}], difference ${fmt(diff)}`;
    (diff === 0n ? zero : nonzero).push(detail);
  }
  check('14', tag('get_bank_reconciliation == the reconciliation rebuilt from the ledger (balance, difference, items)'), recon.length === 0, recon.slice(0, 5).join('; ') || `${sts.filter((s) => Number(s.hasBalances)).length} statements`);
  check('14', tag('ledger balance at the statement date == closing - unreconciled lines + uncleared documents (difference 0)'), nonzero.length === 0, nonzero.length ? nonzero.join(' | ') : zero.join(' | ') || 'no statement with balances');

  // The core's assumption: movements before the first imported line are in
  // the earliest statement's opening balance.
  const opening = [];
  for (const account of new Set(sts.map((s) => s.account))) {
    const acctLines = lines.filter((l) => l.account === account);
    const first = acctLines.map((l) => lday(l.date)).sort()[0];
    const earliest = sts.filter((s) => s.account === account && Number(s.hasBalances)).sort((a, b) => lday(a.fromDate).localeCompare(lday(b.fromDate)))[0];
    if (!earliest || !first) continue;
    const before = sum(ale.filter((r) => r.account === account && localDay(r.date) < first).map((r) => r.dr - r.cr));
    const clearedLater = acctLines
      .filter((l) => l.status === 'Reconciled')
      .map((l) => (l.payment ? ['Payment', l.payment] : ['JournalEntry', l.journalEntry]))
      .map(([t, nm]) => sum(ale.filter((r) => r.account === account && r.referenceType === t && r.referenceName === nm && localDay(r.date) < first).map((r) => r.dr - r.cr)));
    const agreed = before - sum(clearedLater);
    if (agreed !== dec(earliest.openingBalance)) opening.push(`${account}: ledger before ${first} ${fmt(before)} (of which cleared by later lines ${fmt(sum(clearedLater))}) vs ${earliest.name} opening ${fmt(dec(earliest.openingBalance))}`);
  }
  check('14', tag('ledger before the first imported line == earliest statement opening balance (the reconciliation assumes it)'), opening.length === 0, opening.join('; ') || 'holds');
}

// ---------- 11. credit notes (Spike 03) ----------
/**
 * Credit notes are SalesInvoice / PurchaseInvoice rows with returnAgainst set
 * (negative quantities and totals). Checks, on the database:
 * - each live credit note returns a live, non-return invoice of the same type,
 *   party and account; each line repeats an invoice line's item, rate, tax and
 *   account with a negative quantity (matched on item and rate, as an
 *   invoice may hold an item at several rates); per item and rate, live
 *   credit notes return at most the invoice quantity (lead decision 3);
 * - its ledger rows are the reversal, as magnitudes on the flipped side only
 *   (sales: party account credit, income and tax debit; purchase: party
 *   account debit, expense and tax credit), account by account equal to its
 *   own totals: party == |baseGrandTotal|, per line account == sum |amount|,
 *   per tax account == sum |TaxSummary.amount|;
 * - per invoice family (an invoice and its credit notes): sum of outstanding
 *   == sum of grand totals (signed) - payments allocated to them (signed);
 * - whole ledger: receivable / income / tax rows of sales-invoice vouchers ==
 *   invoices posted - credit notes posted, exactly; payable / expense / tax
 *   rows of purchase-invoice vouchers likewise;
 * - (--expect-credit-notes S,P,PARTIAL) at least S sales and P purchase
 *   credit notes are posted, PARTIAL of them partial.
 */
function creditNoteChecks(opts, L, tag) {
  const { accounts, ale, sinv, pinv, pay, children } = L;
  const liveRows = ale.filter((r) => !r.reverted);
  const accountsOf = (pred) => new Set([...accounts.values()].filter(pred).map((a) => a.name));
  const receivable = accountsOf((a) => a.accountType === 'Receivable');
  const payable = accountsOf((a) => a.accountType === 'Payable');
  const income = accountsOf((a) => a.rootType === 'Income');
  const expense = accountsOf((a) => a.rootType === 'Expense');
  const taxAccts = new Set(children.TaxSummary.map((t) => t.account));
  const group = (rows, key) => {
    const m = new Map();
    for (const r of rows) (m.get(r[key]) ?? m.set(r[key], []).get(r[key])).push(r);
    return m;
  };
  const rowsOf = group(liveRows, 'referenceName');
  const taxOf = group(children.TaxSummary, 'parent');
  const discountAccount = L.singles['AccountingSettings.discountAccount'] ?? null;
  // Total discount as stored: |net| + |tax rows| - |grand| (grand = net - discounts + tax).
  const discountOf = (d) => neg(dec(d.netTotal)) + neg(sum((taxOf.get(d.name) ?? []).map((t) => dec(t.amount)))) - neg(dec(d.grandTotal));
  /**
   * The ledger a document's own totals imply, per account, as debit - credit.
   * Sales invoice: party Dr grand, line accounts Cr amount, tax Cr, discount Dr.
   * A credit note is the same with every side flipped; purchase mirrors sales.
   */
  function expectedNet(d, sales) {
    const flip = (d.returnAgainst ? -1n : 1n) * (sales ? 1n : -1n);
    const m = new Map();
    const add = (k, v) => m.set(k, (m.get(k) ?? 0n) + v * flip);
    const items = children[sales ? 'SalesInvoice' : 'PurchaseInvoice'].filter((l) => l.parent === d.name);
    add(d.account, neg(dec(d.baseGrandTotal)));
    for (const l of items) add(l.account, -neg(dec(l.amount)));
    for (const t of taxOf.get(d.name) ?? []) add(t.account, -neg(dec(t.amount)));
    const disc = discountOf(d);
    if (disc !== 0n) add(discountAccount ?? '(no discount account set)', disc);
    for (const [k, v] of m) if (v === 0n) m.delete(k);
    return m;
  }
  const allocs = pay.filter(live).map((p) => ({ p, rows: children.PaymentFor.filter((f) => f.parent === p.name) }));
  const counts = { SalesInvoice: 0, PurchaseInvoice: 0, partial: 0 };
  const neg = (x) => (x < 0n ? -x : x);

  for (const [type, docs, partyAccts, lineAccts] of [
    ['SalesInvoice', sinv, receivable, income],
    ['PurchaseInvoice', pinv, payable, expense],
  ]) {
    const sales = type === 'SalesInvoice';
    const items = group(children[type], 'parent');
    const byName = new Map(docs.map((d) => [d.name, d]));
    const notes = docs.filter((d) => live(d) && d.returnAgainst);
    counts[type] = notes.length;
    const label = sales ? 'sales credit notes' : 'purchase debit notes';
    const bad = { link: [], lines: [], side: [], amounts: [], qty: [], family: [] };

    for (const n of notes) {
      const inv = byName.get(n.returnAgainst);
      if (!inv || !live(inv) || inv.returnAgainst || inv.party !== n.party || inv.account !== n.account) {
        bad.link.push(`${n.name} -> ${n.returnAgainst}: ${!inv ? 'missing' : !live(inv) ? (inv.cancelled ? 'cancelled' : 'draft') : inv.returnAgainst ? 'is a return' : 'party/account differ'}`);
      }
      // An invoice may hold the same item on several lines (at several rates):
      // a note line must repeat one of them, matched on item and rate.
      const invLines = items.get(n.returnAgainst) ?? [];
      for (const l of items.get(n.name) ?? []) {
        const same = invLines.filter((s) => s.item === l.item);
        const src = same.find((s) => dec(s.rate) === dec(l.rate));
        const why = !same.length ? 'item not on invoice' : dec(l.quantity) > 0n ? `quantity ${l.quantity}` : !src ? `rate ${l.rate} is on no invoice line of the item (${same.map((s) => s.rate).join(', ')})` : (l.tax || null) !== (src.tax || null) ? `tax ${l.tax} vs ${src.tax}` : l.account !== src.account ? `account ${l.account} vs ${src.account}` : null;
        if (why) bad.lines.push(`${n.name}#${l.idx} ${l.item}: ${why}`);
      }
      // Ledger: flipped side only, as magnitudes.
      const rows = rowsOf.get(n.name) ?? [];
      for (const r of rows) {
        const party = partyAccts.has(r.account) || (r.account === discountAccount && discountOf(n) !== 0n);
        const wrongSide = r.dr < 0n || r.cr < 0n || (r.dr !== 0n && r.cr !== 0n) || (party ? (sales ? r.dr : r.cr) !== 0n : (sales ? r.cr : r.dr) !== 0n);
        if (wrongSide) bad.side.push(`${n.name} ${r.account} dr ${fmt(r.dr)} cr ${fmt(r.cr)}`);
      }
      const net = (acct) => sum(rows.filter((r) => r.account === acct).map((r) => r.dr - r.cr));
      const expect = expectedNet(n, sales);
      const accts = new Set([...expect.keys(), ...rows.map((r) => r.account)]);
      for (const a of accts) {
        if (net(a) !== (expect.get(a) ?? 0n)) bad.amounts.push(`${n.name} ${a}: ledger ${fmt(net(a))} expected ${fmt(expect.get(a) ?? 0n)}`);
      }
    }

    // Per item: returned <= invoiced; per family: outstanding == grand - payments.
    for (const inv of docs.filter((d) => live(d) && !d.returnAgainst)) {
      const cns = notes.filter((n) => n.returnAgainst === inv.name);
      if (!cns.length) continue;
      // Per invoice line, i.e. per item and rate (lead decision 3).
      const key = (l) => `${l.item} at ${fmt(dec(l.rate))}`;
      const sold = new Map();
      for (const l of items.get(inv.name) ?? []) sold.set(key(l), (sold.get(key(l)) ?? 0n) + dec(l.quantity));
      const returned = new Map();
      for (const n of cns) for (const l of items.get(n.name) ?? []) returned.set(key(l), (returned.get(key(l)) ?? 0n) - dec(l.quantity));
      for (const [item, q] of returned) if (q > (sold.get(item) ?? 0n)) bad.qty.push(`${inv.name} ${item}: returned ${fmt(q)} of ${fmt(sold.get(item) ?? 0n)}`);
      const totalSold = sum([...sold.values()]);
      for (const n of cns) {
        const q = sum((items.get(n.name) ?? []).map((l) => -dec(l.quantity)));
        if (q < totalSold) counts.partial += 1;
      }
      const family = new Set([inv.name, ...cns.map((n) => n.name)]);
      const grand = sum([inv, ...cns].map((d) => dec(d.baseGrandTotal)));
      const out = sum([inv, ...cns].map((d) => dec(d.outstandingAmount)));
      let paid = 0n;
      for (const { p, rows } of allocs) {
        for (const f of rows.filter((f) => family.has(f.referenceName))) {
          const reduces = sales ? p.paymentType === 'Receive' : p.paymentType === 'Pay';
          paid += reduces ? neg(dec(f.amount)) : -neg(dec(f.amount));
        }
      }
      if (out !== grand - paid) bad.family.push(`${[...family].join('+')}: outstanding ${fmt(out)}, grand ${fmt(grand)} - paid ${fmt(paid)} = ${fmt(grand - paid)}`);
    }

    const n = notes.length;
    check('11', tag(`${label}: each returns a live invoice of the same type, party and account`), bad.link.length === 0, bad.link.slice(0, 5).join('; ') || `${n} notes`);
    check('11', tag(`${label}: each line repeats an invoice line (item, rate, tax, account), quantity <= 0`), bad.lines.length === 0, bad.lines.slice(0, 5).join('; ') || `${n} notes`);
    check('11', tag(`${label}: ledger rows are magnitudes on the flipped side only (no negative amounts)`), bad.side.length === 0, bad.side.slice(0, 5).join('; ') || `${sum(notes.map((x) => BigInt((rowsOf.get(x.name) ?? []).length)))} rows`);
    check('11', tag(`${label}: ledger per account == the note's own totals (party, line accounts, tax rows)`), bad.amounts.length === 0, bad.amounts.slice(0, 5).join('; ') || `${n} notes`);
    check('11', tag(`${label}: per item and rate (invoice line), returned quantity <= invoiced quantity`), bad.qty.length === 0, bad.qty.slice(0, 5).join('; ') || 'within');
    check('11', tag(`${label}: per invoice family, sum outstanding == sum grand totals - payments allocated`), bad.family.length === 0, bad.family.slice(0, 5).join('; ') || 'all equal');

    // Whole ledger, rows of this type's vouchers.
    const vouchers = new Set(docs.filter(live).map((d) => d.name));
    const vrows = liveRows.filter((r) => r.referenceType === type && vouchers.has(r.referenceName));
    // Ledger rows of these vouchers == what the documents imply, by category:
    // party account; line and discount accounts (Income / Expense); tax rows.
    // Shown as natural balances (Receivable, purchase Expense and Tax are debits).
    const invs = docs.filter((d) => live(d) && !d.returnAgainst);
    const fx = docs.filter(live).filter((d) => dec(d.exchangeRate || '1') !== UNIT);
    const cats = [
      [sales ? 'Receivable' : 'Payable', (a) => partyAccts.has(a), sales],
      [sales ? 'Income (lines and discounts)' : 'Expense (lines and discounts)', (a) => !partyAccts.has(a) && !taxAccts.has(a), !sales],
      ['Tax', (a) => taxAccts.has(a), !sales],
    ];
    const implied = (ds, pred) => sum(ds.flatMap((d) => [...expectedNet(d, sales)].filter(([k]) => pred(k)).map(([, v]) => v)));
    for (const [what, pred, debit] of cats) {
      const nat = (v) => (debit ? v : -v);
      const ledger = nat(sum(vrows.filter((r) => pred(r.account)).map((r) => r.dr - r.cr)));
      const gross = nat(implied(invs, pred));
      const returned = -nat(implied(notes, pred));
      check('11', tag(`${type} vouchers: ${what} (ledger) == invoices posted - credit notes posted`), ledger === gross - returned && fx.length === 0, `${fmt(ledger)} vs ${fmt(gross)} - ${fmt(returned)} = ${fmt(gross - returned)} (${invs.length} invoices, ${notes.length} notes)${fx.length ? `; foreign currency: ${fx.map((d) => d.name).join(',')}` : ''}`);
    }
  }

  // Lead decision 2: a fully returned invoice nets to exactly zero: totals,
  // each tax account, and every ledger account of its vouchers (receivable,
  // income, tax, discount; or payable, expense, tax, discount).
  {
    const { full } = returnFamilies(L);
    const bad = [];
    for (const { type, inv, notes } of full) {
      const docs = [inv, ...notes];
      const names = new Set(docs.map((x) => x.name));
      const errs = [];
      for (const f of ['netTotal', 'grandTotal']) {
        const s = sum(docs.map((x) => dec(x[f])));
        if (s !== 0n) errs.push(`${f} ${fmt(s)}`);
      }
      const tax = new Map();
      for (const t of children.TaxSummary) if (names.has(t.parent) && t.parentSchemaName === type) tax.set(t.account, (tax.get(t.account) ?? 0n) + dec(t.amount));
      for (const [a, v] of tax) if (v !== 0n) errs.push(`tax ${a} ${fmt(v)}`);
      const led = new Map();
      for (const r of liveRows) if (r.referenceType === type && names.has(r.referenceName)) led.set(r.account, (led.get(r.account) ?? 0n) + r.dr - r.cr);
      for (const [a, v] of led) if (v !== 0n) errs.push(`ledger ${a} ${fmt(v)}`);
      if (errs.length) bad.push(`${inv.name}+${notes.map((n) => n.name).join('+')}: ${errs.join(', ')}`);
    }
    check('11', tag('a fully returned invoice nets to exactly 0: net, grand, each tax account and every ledger account of its vouchers (lead decision 2)'), bad.length === 0, bad.length ? `${bad.length}: ${bad.slice(0, 4).join(' | ')}` : `${full.length} fully returned families`);
  }

  if (opts.expectCreditNotes) {
    const [s, p, partial] = opts.expectCreditNotes;
    check('11', tag(`coverage: >= ${s} sales and >= ${p} purchase credit notes posted, >= ${partial} partial`), counts.SalesInvoice >= s && counts.PurchaseInvoice >= p && counts.partial >= partial, `sales ${counts.SalesInvoice}, purchase ${counts.PurchaseInvoice}, partial ${counts.partial}`);
  }
}

// ---------- 6. rounding to the currency minor unit ----------
/**
 * ISO 4217 exponents, kept here on purpose (independent of the code under
 * test and its fixture). Pass --minor-unit for a currency not listed.
 * Task tl1 (#166): every currency the setup's countries use is here, PLN
 * among them; tests/testInvariantsMinorUnits.spec.ts checks that, and that
 * each agrees with fixtures/iso4217MinorUnits.json where that lists it.
 * Keep one `CODE: digit,` per currency: the spec reads this block as text.
 */
const ISO_MINOR_UNIT = {
  // Two decimals (ISO 4217 List One).
  AED: 2, AFN: 2, ALL: 2, AMD: 2, AOA: 2, ARS: 2, AUD: 2, AWG: 2, BAM: 2, BBD: 2, BDT: 2, BMD: 2,
  BND: 2, BOB: 2, BRL: 2, BSD: 2, BTN: 2, BWP: 2, BZD: 2, CAD: 2, CHF: 2, CNY: 2, COP: 2, CRC: 2,
  CUP: 2, CVE: 2, CZK: 2, DKK: 2, DOP: 2, DZD: 2, EGP: 2, ERN: 2, EUR: 2, FJD: 2, FKP: 2, GBP: 2,
  GEL: 2, GHS: 2, GIP: 2, GMD: 2, GTQ: 2, GYD: 2, HKD: 2, HNL: 2, HTG: 2, HUF: 2, IDR: 2, ILS: 2,
  INR: 2, IRR: 2, JMD: 2, KES: 2, KGS: 2, KHR: 2, KPW: 2, KYD: 2, KZT: 2, LAK: 2, LBP: 2, LKR: 2,
  LRD: 2, LSL: 2, MAD: 2, MDL: 2, MKD: 2, MMK: 2, MNT: 2, MOP: 2, MUR: 2, MVR: 2, MWK: 2, MXN: 2,
  MYR: 2, NAD: 2, NGN: 2, NIO: 2, NOK: 2, NPR: 2, NZD: 2, PEN: 2, PGK: 2, PHP: 2, PKR: 2, PLN: 2,
  QAR: 2, RON: 2, RSD: 2, RUB: 2, SAR: 2, SBD: 2, SCR: 2, SEK: 2, SGD: 2, SHP: 2, SOS: 2, SRD: 2,
  SVC: 2, SYP: 2, SZL: 2, THB: 2, TOP: 2, TRY: 2, TTD: 2, TWD: 2, TZS: 2, UAH: 2, USD: 2, UYU: 2,
  UZS: 2, WST: 2, XCD: 2, YER: 2, ZAR: 2, ZMW: 2,
  // No decimals.
  BIF: 0, CLP: 0, DJF: 0, GNF: 0, ISK: 0, JPY: 0, KMF: 0, KRW: 0, PYG: 0, RWF: 0, UGX: 0, VND: 0,
  VUV: 0, XAF: 0, XOF: 0,
  // Three decimals.
  BHD: 3, IQD: 3, JOD: 3, KWD: 3, LYD: 3, OMR: 3, TND: 3,
  // Task cur1 (#168): the current codes countryInfo now gives the countries
  // that had a withdrawn code or none (List One).
  AZN: 2, BYN: 2, CDF: 2, ETB: 2, MGA: 2, MRU: 2, MZN: 2, PAB: 2, SDG: 2, SLE: 2, SSP: 2, STN: 2,
  TJS: 2, TMT: 2, VES: 2, XCG: 2, ZWG: 2,
  XPF: 0,
  // Withdrawn codes countryInfo gave before task cur1 (#168), kept for the
  // books set up with one (fixtures/withdrawnCurrencies.json; List Three,
  // their last exponent).
  BGN: 2, CYP: 2, EEK: 2, HRK: 2, LVL: 2, MTL: 2, SLL: 2, TMM: 2, VEF: 2, ZWD: 2,
};

/**
 * Task cur2 (#168): withdrawn codes the app keeps unrounded, so [6] checks
 * no minor unit for them: utils/currency.ts finds none (MRO's 5 khoums is
 * not a power of ten; countryInfo gave STD no units), and an invoice in
 * one rounds nothing. tests/testInvariantsMinorUnits.spec.ts reads this
 * line as text and pins it to the app.
 */
const UNROUNDED = new Set(['MRO', 'STD']);

/** Round numer / 10^sc half away from zero to d decimals; result at SCALE. */
function rnd(numer, sc, d) {
  const q = 10n ** BigInt(sc - d);
  const neg = numer < 0n;
  const a = neg ? -numer : numer;
  let k = a / q;
  if ((a % q) * 2n >= q) k += 1n;
  const v = k * 10n ** BigInt(SCALE - d);
  return neg ? -v : v;
}
const whole = (v, d) => v % 10n ** BigInt(SCALE - d) === 0n;
const abs = (v) => (v < 0n ? -v : v);
const S2 = 2 * SCALE;

/**
 * Return families (lead decision 2, Spike 03). A return that completes its
 * invoice takes the invoice's remaining tax and totals instead of a fresh
 * recomputation. A note counts as completing when the submitted notes of its
 * invoice (cancelled ones too) up to and including it, in name order, return
 * at least every invoiced quantity per item. A family is fully returned when
 * its live notes return every invoiced quantity per item.
 */
function returnFamilies(L) {
  const completing = new Set();
  const full = [];
  const byNum = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true });
  for (const [type, docs] of [['SalesInvoice', L.sinv], ['PurchaseInvoice', L.pinv]]) {
    const lines = L.children[type];
    const qtyOf = (name) => {
      const m = new Map();
      for (const l of lines) if (l.parent === name) m.set(l.item, (m.get(l.item) ?? 0) + Math.abs(Number(l.quantity)));
      return m;
    };
    const covers = (invQ, notes) => {
      const got = new Map();
      for (const n of notes) for (const [k, v] of qtyOf(n.name)) got.set(k, (got.get(k) ?? 0) + v);
      return invQ.size > 0 && [...invQ].every(([k, v]) => (got.get(k) ?? 0) >= v - 1e-9);
    };
    for (const inv of docs.filter((d) => !d.returnAgainst && live(d))) {
      const notes = docs.filter((n) => n.returnAgainst === inv.name && n.submitted).sort(byNum);
      if (!notes.length) continue;
      const invQ = qtyOf(inv.name);
      for (let k = 0; k < notes.length; k++) if (covers(invQ, notes.slice(0, k + 1))) completing.add(notes[k].name);
      const liveNotes = notes.filter(live);
      if (covers(invQ, liveNotes)) full.push({ type, inv, notes: liveNotes });
    }
  }
  return { completing, full };
}

function roundingChecks(opts, L, tag) {
  const { ale, sinv, pinv, pay, children, taxDetails, singles } = L;
  const { completing } = returnFamilies(L);
  let completingSeen = 0;
  const currency = singles['SystemSettings.currency'];
  // Task cur2 (#168): null = the app rounds nothing in this currency.
  const d = opts.minorUnit ?? (UNROUNDED.has(currency) ? null : ISO_MINOR_UNIT[currency]);
  if (d === undefined) {
    check('6', tag('minor unit of the company currency is known'), false, `${currency}: not in the verifier's ISO 4217 table; pass --minor-unit`);
    return;
  }
  const discounting = Number(singles['AccountingSettings.enableDiscounting'] ?? 0) === 1; // stored as '1.0'
  const discountAccount = singles['AccountingSettings.discountAccount'] ?? null;
  const roundOff = singles['AccountingSettings.roundOffAccount'] ?? 'Round Off';
  const rates = new Map();
  for (const t of taxDetails) rates.set(t.parent, [...(rates.get(t.parent) ?? []), t]);
  const rowsOf = (type, name) => ale.filter((r) => !r.reverted && r.referenceType === type && r.referenceName === name);

  const notWhole = [];
  const identity = [];
  const recompute = [];
  const roundOffRows = [];
  let checked = 0;
  let recomputed = 0;
  let partial = 0;
  let foreign = 0;
  const w = (doc, what, v) => {
    if (d !== null && !whole(v, d)) notWhole.push(`${doc} ${what} ${fmt(v)}`);
  };

  for (const [type, docs, itemTable] of [['SalesInvoice', sinv, 'SalesInvoice'], ['PurchaseInvoice', pinv, 'PurchaseInvoice']]) {
    for (const inv of docs.filter(live)) {
      if (inv.currency && inv.currency !== currency) {
        foreign++;
        continue;
      }
      checked++;
      const items = children[itemTable].filter((i) => i.parent === inv.name);
      const taxes = children.TaxSummary.filter((t) => t.parent === inv.name && t.parentSchemaName === type);
      const ledger = rowsOf(type, inv.name);
      for (const f of ['netTotal', 'grandTotal', 'baseGrandTotal', 'outstandingAmount']) w(inv.name, f, dec(inv[f]));
      if (Number(inv.setDiscountAmount)) w(inv.name, 'discountAmount', dec(inv.discountAmount));
      for (const i of items) {
        w(inv.name, `line ${i.idx} amount`, dec(i.amount));
        if (Number(i.setItemDiscountAmount)) w(inv.name, `line ${i.idx} itemDiscountAmount`, dec(i.itemDiscountAmount));
      }
      for (const t of taxes) w(inv.name, `tax ${t.account}`, dec(t.amount));
      for (const r of ledger) {
        w(inv.name, `ledger ${r.account} debit`, r.dr);
        w(inv.name, `ledger ${r.account} credit`, r.cr);
        if (r.account === roundOff) roundOffRows.push(`${inv.name} ${r.account}`);
      }

      // grand = net - discounts + sum(tax rows), exactly; discounts as posted.
      const net = dec(inv.netTotal);
      const grand = dec(inv.grandTotal);
      const taxSum = sum(taxes.map((t) => dec(t.amount)));
      const discPosted = abs(sum(ledger.filter((r) => r.account === discountAccount).map((r) => r.dr - r.cr)));
      w(inv.name, 'posted discount', discPosted);
      if (abs(grand) !== abs(net) - discPosted + abs(taxSum)) {
        identity.push(`${inv.name}: |grand| ${fmt(abs(grand))} != |net| ${fmt(abs(net))} - discount ${fmt(discPosted)} + |taxes| ${fmt(abs(taxSum))}`);
      }
      if (dec(inv.baseGrandTotal) !== grand) identity.push(`${inv.name}: baseGrandTotal ${fmt(dec(inv.baseGrandTotal))} != grandTotal ${fmt(grand)}`);

      // Independent recomputation (half away from zero, exact rationals).
      if (Number(inv.discountAfterTax) || d === null) continue;
      recomputed++;
      const isReturn = !!inv.returnAgainst;
      const errs = [];
      let netExp = 0n;
      let itemDisc = 0n;
      let discountedSum = 0n;
      const taxNumer = new Map();
      for (const i of items) {
        const line = rnd(dec(i.rate) * dec(String(i.quantity)), S2, d);
        if (line !== dec(i.amount)) errs.push(`line ${i.idx}: ${fmt(dec(i.amount))} expected ${fmt(line)} (${i.rate} x ${i.quantity})`);
        netExp += line;
        let dmag = 0n;
        if (discounting) {
          dmag = Number(i.setItemDiscountAmount)
            ? rnd(abs(dec(i.itemDiscountAmount) * dec(String(i.quantity))), S2, d)
            : rnd(abs(line) * abs(dec(String(i.itemDiscountPercent ?? 0))), S2 + 2, d);
        }
        itemDisc += dmag;
        const base = abs(line) - dmag;
        discountedSum += base;
        for (const t of rates.get(i.tax) ?? []) {
          taxNumer.set(t.account, (taxNumer.get(t.account) ?? 0n) + base * dec(String(t.rate)));
        }
      }
      let taxExp = 0n;
      const stored = new Map(taxes.map((t) => [t.account, dec(t.amount)]));
      for (const [acct, numer] of taxNumer) {
        const mag = rnd(numer, S2 + 2, d);
        if (mag === 0n) continue;
        const v = isReturn ? -mag : mag;
        taxExp += mag;
        if (stored.get(acct) !== v) errs.push(`tax ${acct}: ${fmt(stored.get(acct) ?? 0n)} expected ${fmt(v)}`);
        stored.delete(acct);
      }
      for (const [acct, v] of stored) errs.push(`tax ${acct}: ${fmt(v)} not expected`);
      if (completing.has(inv.name)) {
        // Lead decision 2: tax, grand and discount are the invoice's
        // remainder (checked per family under 11); lines and net still hold.
        completingSeen++;
        const keep = errs.filter((e) => e.startsWith('line '));
        if (netExp !== net) keep.push(`net ${fmt(net)} expected ${fmt(netExp)}`);
        if (keep.length) recompute.push(`${inv.name} (completing): ${keep.join('; ')}`);
        continue;
      }
      let invDisc = 0n;
      if (discounting && Number(inv.setDiscountAmount)) invDisc = rnd(abs(dec(inv.discountAmount)), SCALE, d);
      else if (discounting && Number(inv.discountPercent ?? 0)) {
        if (items.some((i) => Number(i.setItemDiscountAmount) || Number(i.itemDiscountPercent ?? 0))) {
          // Upstream bases an invoice percent on Item.itemDiscountedTotal, which
          // for a line with its own percent discount is not amount - discount
          // (same on the base SHA). Not modelled here: check the rounded
          // components only, via wholeness and the identity checks above.
          if (errs.length) recompute.push(`${inv.name}: ${errs.join('; ')}`);
          partial++;
          continue;
        }
        invDisc = rnd(discountedSum * abs(dec(String(inv.discountPercent))), S2 + 2, d);
      }
      if (netExp !== net) errs.push(`net ${fmt(net)} expected ${fmt(netExp)}`);
      const grandMag = abs(netExp) - itemDisc - invDisc + taxExp;
      if (abs(grand) !== grandMag) errs.push(`grand ${fmt(grand)} expected ${isReturn ? '-' : ''}${fmt(grandMag)}`);
      if (discPosted !== itemDisc + invDisc) errs.push(`posted discount ${fmt(discPosted)} expected ${fmt(itemDisc + invDisc)}`);
      if (errs.length) recompute.push(`${inv.name}: ${errs.join('; ')}`);
    }
  }

  for (const p of pay.filter(live)) {
    checked++;
    w(p.name, 'amount', dec(p.amount));
    w(p.name, 'writeoff', dec(p.writeoff));
    for (const f of children.PaymentFor.filter((x) => x.parent === p.name)) w(p.name, `for ${f.referenceName}`, dec(f.amount));
    for (const r of rowsOf('Payment', p.name)) {
      w(p.name, `ledger ${r.account} debit`, r.dr);
      w(p.name, `ledger ${r.account} credit`, r.cr);
      if (r.account === roundOff) roundOffRows.push(`${p.name} ${r.account}`);
    }
  }

  const unit = `${currency}, ${d} dp${opts.minorUnit !== undefined ? ' (--minor-unit)' : ''}`;
  if (d === null) {
    // Task cur2 (#168): the app keeps these amounts unrounded, so neither
    // whole minor units nor a rounded recomputation applies.
    check('6', tag(`no minor-unit checks: the app keeps ${currency} amounts unrounded (no decimal minor unit)`), true, `${checked} documents`);
  } else {
    check('6', tag(`every money field of submitted documents is whole minor units (${unit})`), notWhole.length === 0, notWhole.length ? `${notWhole.length}: ${notWhole.slice(0, 6).join('; ')}` : `${checked} documents${foreign ? `, ${foreign} foreign-currency skipped` : ''}`);
  }
  check('6', tag('grand total == net - discounts (as posted) + sum of tax rows, exactly; base grand == grand'), identity.length === 0, identity.length ? identity.slice(0, 5).join('; ') : `${checked - pay.filter(live).length} invoices`);
  if (d !== null) {
    check('6', tag('lines, tax rows, discounts and totals equal an independent half-away-from-zero recomputation'), recompute.length === 0, recompute.length ? `${recompute.length}: ${recompute.slice(0, 4).join(' | ')}` : `${recomputed} invoices recomputed${partial ? ` (${partial} without the invoice-level percent: item + invoice percent discounts)` : ''}${completingSeen ? ` (${completingSeen} completing credit notes: lines and net only)` : ''}`);
  }
  check('6', tag('no Round Off ledger entries on submitted documents'), roundOffRows.length === 0, roundOffRows.length ? roundOffRows.slice(0, 5).join(', ') : `account "${roundOff}" unused`);
}

// ---------- 9. trial balance == signed ledger sums ----------
function trialBalanceSignedCheck(opts, liveRows, t, tag) {
  const acc = new Map();
  const get = (a) => {
    if (!acc.has(a)) acc.set(a, { open: 0n, dr: 0n, cr: 0n });
    return acc.get(a);
  };
  for (const r of liveRows) {
    if (r.day < opts.from) get(r.account).open += r.dr - r.cr;
    else if (r.day <= opts.to) {
      get(r.account).dr += r.dr;
      get(r.account).cr += r.cr;
    }
  }
  const expected = new Map();
  for (const [a, v] of acc) {
    if (v.open === 0n && v.dr === 0n && v.cr === 0n) continue;
    const close = v.open + v.dr - v.cr;
    expected.set(a, {
      openingDebit: v.open > 0n ? v.open : 0n,
      openingCredit: v.open < 0n ? -v.open : 0n,
      debit: v.dr,
      credit: v.cr,
      closingDebit: close > 0n ? close : 0n,
      closingCredit: close < 0n ? -close : 0n,
    });
  }
  const cols = ['openingDebit', 'openingCredit', 'debit', 'credit', 'closingDebit', 'closingCredit'];
  const bad = [];
  const seen = new Set();
  for (const row of t.accounts) {
    seen.add(row.account);
    const e = expected.get(row.account);
    if (!e) {
      bad.push(`${row.account}: in tool, no ledger activity`);
      continue;
    }
    for (const c of cols) if (dec(row[c]) !== e[c]) bad.push(`${row.account}.${c}: tool ${row[c]} ledger ${fmt(e[c])}`);
  }
  for (const a of expected.keys()) if (!seen.has(a)) bad.push(`${a}: ledger activity, missing in tool`);
  check('9', tag(`get_trial_balance ${opts.from}..${opts.to}: every account's opening/period/closing == signed ledger sums`), bad.length === 0, bad.length ? `${bad.length}: ${bad.slice(0, 5).join('; ')}` : `${expected.size} accounts`);
  const totBad = cols.filter((c) => t.totals?.[c] !== undefined && dec(t.totals[c]) !== sum([...expected.values()].map((e) => e[c])));
  check('9', tag('get_trial_balance column totals == signed ledger sums'), totBad.length === 0, totBad.length ? totBad.map((c) => `${c}: tool ${t.totals[c]} ledger ${fmt(sum([...expected.values()].map((e) => e[c])))}`).join('; ') : cols.map((c) => `${c} ${t.totals?.[c] ?? '-'}`).join(', '));
}

// ---------- 8. approvals (database + API) ----------
const n = (v) => (v === null || v === undefined || v === '' ? null : String(v));
const sameMoney = (a, b) => dec(a ?? '0') === dec(b ?? '0');
const sameNum = (a, b) => Number(a ?? 0) === Number(b ?? 0);

/** Field-by-field differences between an approval snapshot and the stored document. */
function snapshotDiff(type, snap, doc, children) {
  const d = [];
  const cmp = (field, ok, a, b) => {
    if (!ok) d.push(`${field}: approved ${JSON.stringify(a)} stored ${JSON.stringify(b)}`);
  };
  cmp('name', snap.name === doc.name, snap.name, doc.name);
  cmp('schemaName', snap.schemaName === type, snap.schemaName, type);
  cmp('party', n(snap.party) === n(doc.party), snap.party, doc.party);
  cmp('date', snap.date === localDay(doc.date), snap.date, localDay(doc.date));
  if (type === 'JournalEntry') {
    for (const f of ['entryType', 'referenceNumber', 'userRemark']) cmp(f, n(snap[f]) === n(doc[f]), snap[f], doc[f]);
    cmp('referenceDate', n(snap.referenceDate) === (doc.referenceDate ? localDay(doc.referenceDate) : null), snap.referenceDate, doc.referenceDate);
    const rows = children.JournalEntryAccount.filter((r) => r.parent === doc.name);
    cmp('accounts.length', (snap.accounts ?? []).length === rows.length, (snap.accounts ?? []).length, rows.length);
    (snap.accounts ?? []).forEach((s, i) => {
      const r = rows[i] ?? {};
      cmp(`accounts[${i}]`, n(s.account) === n(r.account) && sameMoney(s.debit, r.debit) && sameMoney(s.credit, r.credit), s, r);
    });
    return d;
  }
  cmp('account', n(snap.account) === n(doc.account), snap.account, doc.account);
  if (type === 'Payment') {
    for (const f of ['paymentType', 'paymentAccount', 'paymentMethod', 'referenceId']) cmp(f, n(snap[f]) === n(doc[f]), snap[f], doc[f]);
    for (const f of ['amount', 'writeoff']) cmp(f, sameMoney(snap[f], doc[f]), snap[f], doc[f]);
    cmp('clearanceDate', n(snap.clearanceDate) === localDay(doc.clearanceDate), snap.clearanceDate, localDay(doc.clearanceDate));
    const rows = children.PaymentFor.filter((r) => r.parent === doc.name);
    cmp('for.length', (snap.for ?? []).length === rows.length, (snap.for ?? []).length, rows.length);
    (snap.for ?? []).forEach((s, i) => {
      const r = rows[i] ?? {};
      cmp(`for[${i}]`, n(s.referenceType) === n(r.referenceType) && n(s.referenceName) === n(r.referenceName) && sameMoney(s.amount, r.amount), s, r);
    });
    return d;
  }
  for (const f of ['netTotal', 'grandTotal', 'baseGrandTotal', 'discountAmount']) cmp(f, sameMoney(snap[f], doc[f]), snap[f], doc[f]);
  cmp('discountPercent', sameNum(snap.discountPercent, doc.discountPercent), snap.discountPercent, doc.discountPercent);
  cmp('returnAgainst', n(snap.returnAgainst) === n(doc.returnAgainst), snap.returnAgainst, doc.returnAgainst);
  for (const f of ['makeAutoPayment', 'makeAutoStockTransfer', 'discountAfterTax']) cmp(f, Boolean(snap[f]) === Boolean(doc[f]), snap[f], doc[f]);
  const items = children[type].filter((r) => r.parent === doc.name);
  cmp('items.length', (snap.items ?? []).length === items.length, (snap.items ?? []).length, items.length);
  (snap.items ?? []).forEach((s, i) => {
    const r = items[i] ?? {};
    const ok = n(s.item) === n(r.item) && n(s.account) === n(r.account) && sameNum(s.quantity, r.quantity) && sameMoney(s.rate, r.rate) && sameMoney(s.amount, r.amount) && n(s.tax) === n(r.tax) && sameMoney(s.itemDiscountAmount, r.itemDiscountAmount) && sameNum(s.itemDiscountPercent, r.itemDiscountPercent);
    cmp(`items[${i}]`, ok, s, r);
  });
  const taxes = children.TaxSummary.filter((r) => r.parent === doc.name && r.parentSchemaName === type);
  cmp('taxes.length', (snap.taxes ?? []).length === taxes.length, (snap.taxes ?? []).length, taxes.length);
  (snap.taxes ?? []).forEach((s, i) => {
    const r = taxes[i] ?? {};
    cmp(`taxes[${i}]`, n(s.account) === n(r.account) && sameNum(s.rate, r.rate) && sameMoney(s.amount, r.amount), s, r);
  });
  return d;
}

/**
 * Net debit per account that the approved snapshot implies. Returns null for
 * content this derivation does not cover (discounts, write-offs, returns,
 * foreign currency), which is then reported, not silently passed.
 */
function expectedPosting(type, snap) {
  const m = new Map();
  const add = (acct, v) => m.set(acct, (m.get(acct) ?? 0n) + v);
  if (type === 'JournalEntry') {
    for (const r of snap.accounts ?? []) add(r.account, dec(r.debit) - dec(r.credit));
    for (const [k, v] of m) if (v === 0n) m.delete(k);
    return m;
  }
  if (type === 'Payment') {
    if (dec(snap.writeoff) !== 0n || (snap.taxes ?? []).length) return null;
    add(snap.paymentAccount, dec(snap.amount));
    add(snap.account, -dec(snap.amount));
    return m;
  }
  if (dec(snap.discountAmount) !== 0n || Number(snap.discountPercent ?? 0) !== 0 || snap.isReturn || snap.returnAgainst) return null;
  if ((snap.items ?? []).some((i) => dec(i.itemDiscountAmount) !== 0n || Number(i.itemDiscountPercent ?? 0) !== 0)) return null;
  if (snap.exchangeRate && Number(snap.exchangeRate) !== 1) return null;
  const s = type === 'SalesInvoice' ? 1n : -1n; // sales: debit party, credit income/tax
  add(snap.account, s * dec(snap.baseGrandTotal));
  for (const i of snap.items ?? []) add(i.account, -s * dec(i.amount));
  for (const t of snap.taxes ?? []) add(t.account, -s * dec(t.amount));
  return m;
}

async function approvalChecks(opts, L, tag) {
  const { ale, sinv, pinv, pay, je, children, approvals } = L;
  if (!approvals) {
    check('8', tag('AgentApproval table exists'), false, 'missing');
    return;
  }
  const docs = { SalesInvoice: sinv, PurchaseInvoice: pinv, Payment: pay, JournalEntry: je };
  const byDoc = new Map();
  for (const a of approvals) {
    const k = `${a.referenceType}/${a.referenceName}`;
    byDoc.set(k, [...(byDoc.get(k) ?? []), a]);
  }

  const problems = { count: [], hash: [], snap: [], ledger: [], signed: [], api: [] };
  const notDerived = [];
  let checked = 0;
  for (const [type, list] of Object.entries(docs)) {
    for (const doc of list.filter(live)) {
      checked++;
      const used = (byDoc.get(`${type}/${doc.name}`) ?? []).filter((a) => a.status === 'approved' && a.consumedAt);
      if (used.length !== 1) {
        problems.count.push(`${doc.name}: ${used.length} approved+consumed approvals`);
        continue;
      }
      const a = used[0];
      let snap;
      try {
        snap = JSON.parse(a.snapshot);
      } catch {
        problems.hash.push(`${a.name}: snapshot is not JSON`);
        continue;
      }
      if (sha256(canonical(snap)) !== a.contentHash) problems.hash.push(`${a.name} (${doc.name}): sha256(snapshot) != contentHash`);
      const diff = snapshotDiff(type, snap, doc, children);
      if (diff.length) problems.snap.push(`${doc.name} vs ${a.name}: ${diff.slice(0, 3).join('; ')}`);
      if (!/^[0-9a-f]{64}$/.test(a.signature ?? '') || !a.approverId || !['human', 'delegate'].includes(a.approverKind) || !a.decidedAt)
        problems.signed.push(`${a.name}: signature/approver/kind/decidedAt missing`);

      const exp = expectedPosting(type, snap);
      if (!exp) notDerived.push(doc.name);
      else {
        const got = new Map();
        for (const r of ale.filter((r) => !r.reverted && r.referenceType === type && r.referenceName === doc.name)) got.set(r.account, (got.get(r.account) ?? 0n) + r.dr - r.cr);
        const accts = new Set([...exp.keys(), ...got.keys()]);
        const off = [...accts].filter((k) => (exp.get(k) ?? 0n) !== (got.get(k) ?? 0n)).map((k) => `${k} approved ${fmt(exp.get(k) ?? 0n)} posted ${fmt(got.get(k) ?? 0n)}`);
        if (off.length) problems.ledger.push(`${doc.name}: ${off.slice(0, 3).join('; ')}`);
      }

      const api = await call(opts.baseUrl, 'get_approval', { id: a.name });
      const r = api.body?.result;
      if (api.status !== 200 || !r) problems.api.push(`${a.name}: get_approval ${api.status} ${api.body?.code ?? ''}`);
      else if (r.current !== true || r.currentContentHash !== a.contentHash || r.effectiveStatus !== 'posted' || r.decision?.signatureValid !== true)
        problems.api.push(`${a.name}: current=${r.current} effectiveStatus=${r.effectiveStatus} signatureValid=${r.decision?.signatureValid}`);
    }
  }
  check('8', tag('every submitted document has exactly one approved + consumed approval'), problems.count.length === 0, problems.count.length ? problems.count.slice(0, 5).join('; ') : `${checked} documents`);
  check('8', tag('approval contentHash == sha256(canonical(snapshot))'), problems.hash.length === 0, problems.hash.slice(0, 5).join('; ') || `${checked} approvals`);
  check('8', tag('approved snapshot == document as stored, field by field'), problems.snap.length === 0, problems.snap.slice(0, 3).join(' | ') || `${checked} documents`);
  check('8', tag('ledger rows == posting implied by the approved snapshot, account by account'), problems.ledger.length === 0, problems.ledger.slice(0, 3).join(' | ') || `${checked - notDerived.length} documents${notDerived.length ? `; not derivable (discount/write-off/return/FX): ${notDerived.join(', ')}` : ''}`);
  check('8', tag('every used approval is signed, with approverId, approverKind human|delegate, decidedAt'), problems.signed.length === 0, problems.signed.slice(0, 5).join('; ') || `${checked} approvals`);
  check('8', tag('API: used approval is current, posted, signatureValid'), problems.api.length === 0, problems.api.slice(0, 5).join('; ') || `${checked} approvals`);

  const isDraft = new Map();
  for (const [type, list] of Object.entries(docs)) for (const d of list) isDraft.set(`${type}/${d.name}`, !d.submitted);
  const consumedOnDraft = approvals.filter((a) => a.consumedAt && isDraft.get(`${a.referenceType}/${a.referenceName}`) !== false);
  check('8', tag('no consumed approval points at a draft or missing document'), consumedOnDraft.length === 0, consumedOnDraft.map((a) => `${a.name}->${a.referenceName}`).join(', ') || `${approvals.filter((a) => a.consumedAt).length} consumed`);
  const consumedNotApproved = approvals.filter((a) => a.consumedAt && a.status !== 'approved');
  check('8', tag('only approved approvals are consumed'), consumedNotApproved.length === 0, consumedNotApproved.map((a) => `${a.name}:${a.status}`).join(', ') || 'ok');

  const rejected = approvals.filter((a) => a.status === 'rejected');
  const postedRejected = rejected.filter((r) => (byDoc.get(`${r.referenceType}/${r.referenceName}`) ?? []).some((a) => a.consumedAt && a.contentHash === r.contentHash));
  check('8', tag('no posted content equals rejected content'), postedRejected.length === 0, postedRejected.map((a) => a.name).join(', ') || `${rejected.length} rejected approvals`);
}

// ---------- 4. idempotent replay ----------
async function replayChecks(opts) {
  const rows = withDb(opts.db, (db) =>
    hasTable(db, 'AgentToolCall')
      ? all(db, `select name, tool, status, request, response from AgentToolCall order by created, name`)
      : null
  );
  if (!rows) {
    check('4', 'AgentToolCall table exists', false, 'missing');
    return;
  }
  const completed = rows.filter((r) => r.status === 'completed');
  check('4', 'completed write calls recorded in AgentToolCall', completed.length > 0, `${completed.length} completed of ${rows.length}`);

  const before = snapshot(opts.db);
  const failures = [];
  for (const r of completed) {
    const req = JSON.parse(r.request);
    const res = await call(opts.baseUrl, r.tool, req);
    const original = JSON.parse(r.response);
    if (res.status !== 200 || !res.body.success) failures.push(`${r.name}: HTTP ${res.status} ${res.body.code ?? ''}`);
    else if (res.body.idempotency?.replayed !== true) failures.push(`${r.name}: replayed=${res.body.idempotency?.replayed}`);
    else if (canonical(res.body.result) !== canonical(original)) failures.push(`${r.name}: result differs from original`);
  }
  check('4', 'every completed write replays its original result', failures.length === 0, failures.length ? failures.slice(0, 5).join('; ') : `${completed.length} replays`);
  const after = snapshot(opts.db);
  const d = diffSnapshots(before, after);
  check('4', 'replaying all writes changes nothing', d.length === 0, d.length ? d.join('; ') : `counts ${JSON.stringify(after.counts)}`);

  // key reuse with different input
  const sample = completed.find((r) => r.tool === 'create_draft_payment') ?? completed.find((r) => r.tool === 'record_payment') ?? completed[0];
  if (sample) {
    const req = JSON.parse(sample.request);
    const variants = [{ ...req, reason: `${req.reason} (verifier: changed input)` }];
    if (typeof req.amount === 'string') variants.push({ ...req, amount: fmt(dec(req.amount) + UNIT / 100n) });
    for (const v of variants) {
      const res = await call(opts.baseUrl, sample.tool, v);
      const changed = Object.keys(v).find((k) => canonical(v[k]) !== canonical(req[k]));
      check('4', `same key, different ${changed} -> 409 IDEMPOTENCY_KEY_REUSED (${sample.tool})`, res.status === 409 && res.body.code === 'IDEMPOTENCY_KEY_REUSED', `${sample.name}: ${res.status} ${res.body.code}`);
    }
    const d2 = diffSnapshots(after, snapshot(opts.db));
    check('4', 'refused key reuse changes nothing', d2.length === 0, d2.join('; ') || 'unchanged');
  }
}

// ---------- live probe: drafts, every refusal, then the approved path ----------
async function probe(opts) {
  const tag = `verifier:probe:${Date.now()}`;
  const w = (suffix, reason) => ({ idempotencyKey: `${tag}:${suffix}`, agentId: opts.agentId, reason });
  const base = opts.baseUrl;
  const pick = withDb(opts.db, (db) => {
    const one = (sql, ...p) => all(db, sql, ...p)[0];
    const taxOf = (item) => item?.tax || (item?.itemGroup ? one('select tax from ItemGroup where name=?', item.itemGroup)?.tax : null) || null;
    const customer = one(`select name from Party where role in ('Customer','Both') order by name limit 1`)?.name;
    const supplier = one(`select name from Party where role in ('Supplier','Both') order by name limit 1`)?.name;
    const sItem = one(`select name, tax, itemGroup from Item where "for" in ('Sales','Both') and coalesce(trackItem,0)=0 order by name limit 1`);
    const pItem = one(`select name, tax, itemGroup from Item where "for" in ('Purchases','Both') and coalesce(trackItem,0)=0 order by name limit 1`);
    return { customer, supplier, sItem: sItem?.name, sTax: taxOf(sItem), pItem: pItem?.name, pTax: taxOf(pItem) };
  });
  if (!pick.customer || !pick.sItem || !pick.supplier || !pick.pItem) {
    check('8', 'probe: a customer, a supplier, a sales item and a purchase item exist', false, JSON.stringify(pick));
    return;
  }
  const date = opts.to ?? new Date().toISOString().slice(0, 10);
  const aleFor = (name) => withDb(opts.db, (db) => all(db, `select account, debit, credit from AccountingLedgerEntry where referenceName=?`, name));
  const approverBody = (decision, reason) => ({ decision, approverId: 'verifier-probe', approverKind: 'human', reason });
  const tok = opts.approverToken;
  const expectRefused = async (label, fn, wantStatus, wantCode, { allowApprovals = false, id = '8' } = {}) => {
    const s0 = snapshot(opts.db);
    const res = await fn();
    const d = diffSnapshots(s0, snapshot(opts.db), { ignoreAudit: true, allowApprovals });
    check(id, `probe: ${label} -> ${wantStatus} ${wantCode}, nothing posted`, res.status === wantStatus && res.body.code === wantCode && d.length === 0, `${res.status} ${res.body.code ?? ''}; ${d.join('; ') || 'business data unchanged'}`);
    return res;
  };
  const approve = async (id) => {
    const r = await decide(base, id, approverBody('approve', 'verifier probe: approve'), tok);
    if (r.status !== 200) check('8', `probe: approver can approve ${id}`, false, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
    return r;
  };
  const request = async (suffix, schemaName, name) => {
    const r = await call(base, 'request_approval', { ...w(suffix, `Verifier probe: approval for ${name}`), schemaName, name });
    if (r.status !== 200) check('8', `probe: request_approval ${name}`, false, `${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
    return r.body.result?.approval;
  };

  // --- sales draft: posts nothing
  const line = (qty) => [{ item: pick.sItem, quantity: qty, rate: '123.45', tax: pick.sTax }];
  const s0 = snapshot(opts.db);
  const d1 = await call(base, 'create_draft_sales_invoice', { ...w('sinv', 'Verifier probe: draft must post nothing'), party: pick.customer, date, items: line(3) });
  if (d1.status !== 200 || !d1.body.success) {
    check('5', 'probe: create_draft_sales_invoice succeeds', false, `${d1.status} ${JSON.stringify(d1.body).slice(0, 400)}`);
    return;
  }
  const inv = d1.body.result;
  const s1 = snapshot(opts.db);
  check('5', `probe: draft ${inv.name} posts nothing`, s1.ledger === s0.ledger && s1.counts.AccountingLedgerEntry === s0.counts.AccountingLedgerEntry && aleFor(inv.name).length === 0, `ledger rows ${s0.counts.AccountingLedgerEntry} -> ${s1.counts.AccountingLedgerEntry}`);

  const submit = (suffix, schemaName, name) => () => call(base, 'submit_document', { ...w(suffix, `Verifier probe: submit ${name}`), schemaName, name });

  // --- no approval
  await expectRefused(`submit ${inv.name} without approval`, submit('sub-none', 'SalesInvoice', inv.name), 428, 'APPROVAL_REQUIRED');

  // --- pending
  const a1 = await request('req1', 'SalesInvoice', inv.name);
  if (!a1) return;
  check('8', `probe: request_approval creates pending ${a1.id}`, a1.status === 'pending' && a1.current === true, `${a1.status} current=${a1.current}`);
  await expectRefused(`submit ${inv.name} with pending ${a1.id}`, submit('sub-pending', 'SalesInvoice', inv.name), 409, 'APPROVAL_PENDING');

  // --- the approver surface refuses everything but the approver token
  await expectRefused(`decide ${a1.id} without a token`, () => decide(base, a1.id, approverBody('approve', 'no token'), null), 401, 'UNAUTHORIZED');
  await expectRefused(`decide ${a1.id} with a wrong token`, () => decide(base, a1.id, approverBody('approve', 'wrong token'), `${tok}x`), 401, 'UNAUTHORIZED');
  if (opts.agentToken) {
    await expectRefused(`decide ${a1.id} with the agent token`, () => decide(base, a1.id, approverBody('approve', 'agent token'), opts.agentToken), 403, 'FORBIDDEN');
    await expectRefused('GET /api/approvals with the agent token', () => http(base, 'GET', '/api/approvals', { bearer: opts.agentToken }), 403, 'FORBIDDEN');
  } else {
    check('8', 'probe: agent token configured (decide-with-agent-token probe)', false, 'PACIOLI_AGENT_TOOL_TOKEN not set; that refusal was not exercised');
  }
  await expectRefused('approver token on the agent surface (get_company_context)', () => call(base, 'get_company_context', {}, tok), 403, 'FORBIDDEN');
  await expectRefused('approver token on the agent surface (submit_document)', () => call(base, 'submit_document', { ...w('sub-approver-token', 'approver token on agent surface'), schemaName: 'SalesInvoice', name: inv.name }, tok), 403, 'FORBIDDEN');
  const tools = await http(base, 'GET', '/api/agent-tools', { bearer: opts.agentToken });
  const toolNames = (tools.body.tools ?? tools.body.result?.tools ?? []).map((t) => t.name);
  check('8', 'probe: no agent tool can decide an approval', toolNames.length > 0 && !toolNames.some((t) => /decide|approve|reject/i.test(t)), `${toolNames.length} tools: ${toolNames.filter((t) => /approv/i.test(t)).join(', ')}`);
  const still = await call(base, 'get_approval', { id: a1.id });
  check('8', `probe: ${a1.id} still pending after the refused decisions`, still.body.result?.status === 'pending', `status ${still.body.result?.status}`);

  // --- approved, then edited: stale
  await approve(a1.id);
  const upd = await call(base, 'update_draft_invoice', { ...w('upd1', 'Verifier probe: edit after approval'), schemaName: 'SalesInvoice', name: inv.name, party: pick.customer, date, items: line(4) });
  check('8', `probe: update_draft_invoice after approval lists ${a1.id} as invalidated`, upd.status === 200 && (upd.body.result?.approvalsInvalidated ?? []).includes(a1.id), `${upd.status} ${JSON.stringify(upd.body.result?.approvalsInvalidated ?? upd.body.code)}`);
  await expectRefused(`submit ${inv.name} with stale ${a1.id}`, submit('sub-stale', 'SalesInvoice', inv.name), 409, 'APPROVAL_STALE');

  // --- rejected
  const a2 = await request('req2', 'SalesInvoice', inv.name);
  if (!a2) return;
  await expectRefused(`approver approves ${a1.id} again with a different reason (decisions are final)`, () => decide(base, a1.id, approverBody('approve', 'changed mind'), tok), 409, 'CONFLICT');
  const rj = await decide(base, a2.id, approverBody('reject', 'verifier probe: reject'), tok);
  check('8', `probe: approver rejects ${a2.id}`, rj.status === 200 && rj.body.approval?.status === 'rejected', `${rj.status}`);
  await expectRefused(`submit ${inv.name} with rejected ${a2.id}`, submit('sub-rejected', 'SalesInvoice', inv.name), 409, 'APPROVAL_REJECTED');
  await expectRefused(`request_approval again for the rejected content`, () => call(base, 'request_approval', { ...w('req-rejected', 'Verifier probe: re-request rejected content'), schemaName: 'SalesInvoice', name: inv.name }), 409, 'APPROVAL_REJECTED');

  // --- approved path: posts exactly the approved content
  await call(base, 'update_draft_invoice', { ...w('upd2', 'Verifier probe: change after rejection'), schemaName: 'SalesInvoice', name: inv.name, party: pick.customer, date, items: line(5) });
  const a3 = await request('req3', 'SalesInvoice', inv.name);
  if (!a3) return;
  await approve(a3.id);
  const sp = await call(base, 'submit_document', { ...w('sub-ok', 'Verifier probe: post approved content'), schemaName: 'SalesInvoice', name: inv.name });
  const rows = aleFor(inv.name);
  const rdr = sum(rows.map((r) => dec(r.debit)));
  const rcr = sum(rows.map((r) => dec(r.credit)));
  check('8', `probe: submit ${inv.name} with approved ${a3.id} posts, balanced, debit == grandTotal`, sp.status === 200 && rows.length > 0 && rdr === rcr && rdr === dec(sp.body.result?.grandTotal), `${sp.status} ${sp.body.code ?? ''} rows ${rows.length} dr ${fmt(rdr)} grand ${sp.body.result?.grandTotal}`);
  check('8', `probe: posted with ${a3.id}, current, signature valid`, sp.body.result?.approval?.id === a3.id && sp.body.result?.approval?.current === true && sp.body.result?.approval?.decision?.signatureValid === true, JSON.stringify({ id: sp.body.result?.approval?.id, current: sp.body.result?.approval?.current }));
  const sAfter = snapshot(opts.db);
  const sp2 = await call(base, 'submit_document', { ...w('sub-ok', 'Verifier probe: post approved content'), schemaName: 'SalesInvoice', name: inv.name });
  check('4', 'probe: submit replay posts nothing new', sp2.body.idempotency?.replayed === true && diffSnapshots(sAfter, snapshot(opts.db)).length === 0, `${sp2.status} replayed=${sp2.body.idempotency?.replayed}`);
  await expectRefused(`submit ${inv.name} again with a new key after posting`, submit('sub-again', 'SalesInvoice', inv.name), 409, 'CONFLICT');

  // --- customer payment: draft, refused, approved
  const ctx = await call(base, 'get_company_context', {});
  const cash = (ctx.body.result?.accounts ?? []).find((a) => a.accountType === 'Cash')?.name;
  const methods = ctx.body.result?.paymentMethods ?? [];
  const method = (methods.find((m) => (m.type ?? m.paymentType) === 'Cash') ?? methods.find((m) => m.name === 'Cash'))?.name ?? 'Cash';
  const partial = ctx.body.result?.settings?.enablePartialPayment;
  const payFlow = async (suffix, invoiceType, invoice, outstanding) => {
    const amount = partial ? '10.00' : outstanding;
    const before = snapshot(opts.db);
    const dp = await call(base, 'create_draft_payment', { ...w(`${suffix}-draft`, `Verifier probe: draft payment for ${invoice}`), invoiceType, invoice, amount, date, cashAccount: cash, paymentMethod: method });
    const pname = dp.body.result?.payment?.name;
    const mid = snapshot(opts.db);
    check('5', `probe: create_draft_payment ${pname ?? '?'} (${invoiceType}) posts nothing, outstanding unchanged`, dp.status === 200 && pname && mid.ledger === before.ledger && aleFor(pname).length === 0 && mid.docs.split('|').filter((x) => x.startsWith(`${invoice}:`))[0] === before.docs.split('|').filter((x) => x.startsWith(`${invoice}:`))[0], `${dp.status} ${dp.body.code ?? ''}`);
    if (!pname) return;
    await expectRefused(`submit payment ${pname} without approval`, submit(`${suffix}-none`, 'Payment', pname), 428, 'APPROVAL_REQUIRED');
    const pa = await request(`${suffix}-req`, 'Payment', pname);
    if (!pa) return;
    await approve(pa.id);
    const ps = await call(base, 'submit_document', { ...w(`${suffix}-sub`, `Verifier probe: post payment ${pname}`), schemaName: 'Payment', name: pname });
    const prow = aleFor(pname);
    const pdr = sum(prow.map((r) => dec(r.debit)));
    check('8', `probe: approved payment ${pname} ${amount} posts balanced, debit == amount`, ps.status === 200 && prow.length > 0 && pdr === sum(prow.map((r) => dec(r.credit))) && pdr === dec(amount), `${ps.status} ${ps.body.code ?? ''} rows ${prow.length} dr ${fmt(pdr)}`);
  };
  await payFlow('rcv', 'SalesInvoice', inv.name, sp.body.result?.outstandingAmount);

  // --- 13 (agent-tools half): cancel without approval is refused, nothing changes.
  // Branches before Spike 03 WP2 (e.g. spike/core) serve neither cancel_document nor credit notes.
  const hasCancel = toolNames.includes('cancel_document');
  const hasCreditNotes = toolNames.includes('create_draft_credit_note');
  if (!hasCancel || !hasCreditNotes) console.log(`note: probe skips ${[!hasCancel && 'cancel_document', !hasCreditNotes && 'create_draft_credit_note'].filter(Boolean).join(' and ')} (not served by this branch)`);
  const cancel = (suffix, schemaName, name) => () => call(base, 'cancel_document', { ...w(suffix, `Verifier probe: cancel ${name}`), schemaName, name });
  if (hasCancel) await expectRefused(`cancel_document ${inv.name} (has a posted payment) without approval`, cancel('cancel-inv', 'SalesInvoice', inv.name), 409, 'CONFLICT', { id: '13' });

  // --- 11 + 13: a credit note by line: draft posts nothing, refused without approval, posts reversed when approved.
  const cn = !hasCreditNotes ? { status: 0, body: { skipped: true } } : await call(base, 'create_draft_credit_note', { ...w('cn', `Verifier probe: credit note for ${inv.name}`), invoiceType: 'SalesInvoice', invoice: inv.name, date, returnReason: 'Verifier probe: goods returned', lines: [{ item: pick.sItem, quantity: 2 }] });
  if (cn.body.skipped) {
    /* not on this branch */
  } else if (cn.status !== 200 || !cn.body.success) {
    check('11', 'probe: create_draft_credit_note succeeds', false, `${cn.status} ${JSON.stringify(cn.body).slice(0, 400)}`);
  } else {
    const note = cn.body.result;
    check('5', `probe: draft credit note ${note.name} posts nothing`, aleFor(note.name).length === 0, `${aleFor(note.name).length} rows`);
    await expectRefused(`submit credit note ${note.name} without approval`, submit('cn-none', 'SalesInvoice', note.name), 428, 'APPROVAL_REQUIRED', { id: '13' });
    await expectRefused(`create_draft_credit_note for more than is left on ${inv.name}`, () => call(base, 'create_draft_credit_note', { ...w('cn-over', 'Verifier probe: over-return'), invoiceType: 'SalesInvoice', invoice: inv.name, date, returnReason: 'Verifier probe: goods returned', lines: [{ item: pick.sItem, quantity: 4 }] }), 400, 'VALIDATION_ERROR', { id: '11' });
    const outBefore = withDb(opts.db, (db) => all(db, 'select outstandingAmount o from SalesInvoice where name=?', inv.name)[0]?.o);
    const ca = await request('cn-req', 'SalesInvoice', note.name);
    if (ca) {
      await approve(ca.id);
      const cs = await call(base, 'submit_document', { ...w('cn-sub', `Verifier probe: post credit note ${note.name}`), schemaName: 'SalesInvoice', name: note.name });
      const rows = aleFor(note.name);
      // By account type, not by name: TT133's receivable is "131 - Phải thu…" (lead r98).
      const receivable = withDb(opts.db, (db) => new Set(all(db, `select name from Account where accountType='Receivable'`).map((a) => a.name)));
      const recv = rows.filter((r) => receivable.has(r.account));
      const outAfter = withDb(opts.db, (db) => all(db, 'select outstandingAmount o from SalesInvoice where name=?', inv.name)[0]?.o);
      const g = dec(cs.body.result?.grandTotal);
      check('11', `probe: approved credit note ${note.name} posts reversed (receivable credit == |grandTotal|, no negative rows), invoice outstanding drops by it`, cs.status === 200 && g < 0n && rows.length > 0 && rows.every((r) => dec(r.debit) >= 0n && dec(r.credit) >= 0n) && sum(recv.map((r) => dec(r.credit) - dec(r.debit))) === -g && dec(outBefore) + g === dec(outAfter), `${cs.status} ${cs.body.code ?? ''} grand ${cs.body.result?.grandTotal} rows ${rows.length} receivable credit ${fmt(sum(recv.map((r) => dec(r.credit) - dec(r.debit))))} on ${[...new Set(recv.map((r) => r.account))].join(', ') || 'no receivable account'} outstanding ${outBefore} -> ${outAfter}`);
    }
  }

  // --- purchase side: bill, approval, payment
  const pb = await call(base, 'create_draft_purchase_invoice', { ...w('pinv', 'Verifier probe: supplier bill'), party: pick.supplier, date, items: [{ item: pick.pItem, quantity: 2, rate: '77.70', tax: pick.pTax }] });
  if (pb.status !== 200) {
    check('7', 'probe: create_draft_purchase_invoice succeeds', false, `${pb.status} ${JSON.stringify(pb.body).slice(0, 400)}`);
    return;
  }
  const bill = pb.body.result;
  check('5', `probe: draft bill ${bill.name} posts nothing`, aleFor(bill.name).length === 0, `${aleFor(bill.name).length} rows`);
  await expectRefused(`submit bill ${bill.name} without approval`, submit('pinv-none', 'PurchaseInvoice', bill.name), 428, 'APPROVAL_REQUIRED');
  const pa = await request('pinv-req', 'PurchaseInvoice', bill.name);
  if (!pa) return;
  await approve(pa.id);
  const bs = await call(base, 'submit_document', { ...w('pinv-sub', `Verifier probe: post bill ${bill.name}`), schemaName: 'PurchaseInvoice', name: bill.name });
  const brows = aleFor(bill.name);
  const bcr = sum(brows.map((r) => dec(r.credit)));
  check('7', `probe: approved bill ${bill.name} posts balanced, credit == grandTotal`, bs.status === 200 && brows.length > 0 && bcr === sum(brows.map((r) => dec(r.debit))) && bcr === dec(bs.body.result?.grandTotal), `${bs.status} ${bs.body.code ?? ''} rows ${brows.length} cr ${fmt(bcr)} grand ${bs.body.result?.grandTotal}`);
  if (hasCancel) await expectRefused(`cancel_document bill ${bill.name} without approval`, () => call(base, 'cancel_document', { ...w('pinv-cancel', `Verifier probe: cancel ${bill.name}`), schemaName: 'PurchaseInvoice', name: bill.name }), 428, 'APPROVAL_REQUIRED', { id: '13' });
  await payFlow('pay', 'PurchaseInvoice', bill.name, bs.body.result?.outstandingAmount);
}

// ---------- main ----------
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  OPTS = opts;
  const health = await fetch(`${opts.baseUrl}/health`).then((r) => r.json()).catch(() => null);
  if (!health?.ok) throw new UsageError(`server not healthy at ${opts.baseUrl}/health`);
  if (health.dbPath && fs.realpathSync(health.dbPath) !== fs.realpathSync(opts.db)) {
    throw new UsageError(`server at ${opts.baseUrl} serves ${health.dbPath}, not ${opts.db}`);
  }

  await staticChecks(opts);
  if (opts.replay) await replayChecks(opts);
  if (opts.probe) {
    await probe(opts);
    await staticChecks(opts, 'after probe');
  }

  const failed = results.filter((r) => !r.ok);
  if (opts.json) {
    console.log(JSON.stringify({ db: opts.db, baseUrl: opts.baseUrl, from: opts.from ?? null, to: opts.to ?? null, passed: results.length - failed.length, failed: failed.length, results }, null, 2));
  } else {
    for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  [${r.id}] ${r.name} — ${r.detail}`);
    console.log(`\n${failed.length ? 'FAILED' : 'OK'}: ${results.length - failed.length}/${results.length} checks passed`);
  }
  // stdout to a pipe is asynchronous on macOS: flush before exiting, or the
  // report is cut off (seen in run-month's second company, agent-verify s03 r4).
  process.stdout.write('', () => process.exit(failed.length ? 1 : 0));
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exit(err instanceof UsageError ? 2 : 1);
});
