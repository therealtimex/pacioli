#!/usr/bin/env node
/**
 * Pacioli accounting invariant checks (Spike 01, WP3). Owner: verifier.
 *
 *   node tests/invariants/check-invariants.mjs --db <company.books.db> \
 *        [--base-url http://127.0.0.1:7430] [--month YYYY-MM | --from YYYY-MM-DD --to YYYY-MM-DD] \
 *        [--replay] [--probe] [--json]
 *
 * Ground truth is the company `.books.db`, read directly (read-only) with
 * node:sqlite and summed with exact decimal arithmetic (BigInt), never floats.
 * The agent API is called only where an invariant is about the API
 * (list_outstanding_invoices, get_trial_balance, idempotent replays).
 *
 *   1  total debits == total credits (whole ledger and the period), exact;
 *      get_trial_balance totals equal the database sums.
 *   2  Accounts Receivable balance == sum of list_outstanding_invoices
 *      outstanding == sum of SalesInvoice.outstandingAmount (submitted).
 *   3  Income for the period == sum of netTotal of submitted invoices posted
 *      in the period; get_trial_balance Income agrees.
 *   4  (--replay) re-sending every completed write with its idempotency key
 *      returns the original result and changes nothing (row counts, ledger,
 *      outstanding, audit rows); a reused key with different input is refused
 *      with 409 IDEMPOTENCY_KEY_REUSED and changes nothing.
 *   5  every draft invoice has zero ledger rows; (--probe) a new draft made
 *      through the API posts nothing until submit_document, then posts a
 *      balanced entry; replays of both writes add nothing.
 *
 * --probe WRITES to the company (one invoice, one payment). Use it only on a
 * scratch database. Exit code 0 = all checks passed, 1 = a check failed,
 * 2 = usage or connection error.
 */
import { DatabaseSync } from 'node:sqlite';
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
    else if (a === '--replay') out.replay = true;
    else if (a === '--probe') out.probe = true;
    else if (a === '--json') out.json = true;
    else if (a === '-h' || a === '--help') usage();
    else usage(`unknown argument ${a}`);
  }
  if (!out.db) usage('--db is required');
  if (!fs.existsSync(out.db)) usage(`database not found: ${out.db}`);
  out.baseUrl = (out.baseUrl ?? `http://127.0.0.1:${process.env.PACIOLI_PORT || 7430}`).replace(/\/$/, '');
  out.agentId ??= 'verifier-invariants';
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

function readLedger(dbPath) {
  return withDb(dbPath, (db) => {
    const accounts = new Map(
      all(db, 'select name, rootType, accountType, isGroup from Account').map((a) => [a.name, a])
    );
    const ale = all(
      db,
      'select name, account, date, debit, credit, referenceType, referenceName, reverted from AccountingLedgerEntry'
    ).map((r) => ({ ...r, day: day(r.date), dr: dec(r.debit), cr: dec(r.credit) }));
    const sinv = all(
      db,
      'select name, date, netTotal, grandTotal, outstandingAmount, submitted, cancelled, returnAgainst from SalesInvoice'
    );
    return { accounts, ale, sinv };
  });
}

const TABLES = [
  'SalesInvoice',
  'SalesInvoiceItem',
  'TaxSummary',
  'Payment',
  'PaymentFor',
  'AccountingLedgerEntry',
  'Party',
  'Item',
  'Tax',
  'AgentToolCall',
];

/** Everything an idempotent replay must leave unchanged. */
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
    const outstanding = all(db, 'select name, outstandingAmount o from SalesInvoice order by name')
      .map((r) => `${r.name}:${fmt(dec(r.o))}`)
      .join('|');
    const audit = hasTable(db, 'AgentToolCall')
      ? all(db, 'select name, status, attempts, referenceName from AgentToolCall order by name')
          .map((r) => `${r.name}:${r.status}:${r.attempts}:${r.referenceName ?? ''}`)
          .join('|')
      : '';
    return { counts, ledger, outstanding, audit };
  });
}

function diffSnapshots(a, b, { ignoreAudit = false } = {}) {
  const out = [];
  for (const t of TABLES) {
    if (ignoreAudit && t === 'AgentToolCall') continue;
    if (a.counts[t] !== b.counts[t]) out.push(`${t} rows ${a.counts[t]} -> ${b.counts[t]}`);
  }
  if (a.ledger !== b.ledger) out.push('ledger per-account sums changed');
  if (a.outstanding !== b.outstanding) out.push('invoice outstanding amounts changed');
  if (!ignoreAudit && a.audit !== b.audit) out.push('AgentToolCall status/attempts/references changed');
  return out;
}

// ---------- API ----------
async function call(baseUrl, tool, input) {
  let res;
  try {
    res = await fetch(`${baseUrl}/api/agent-tools/${tool}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input ?? {}),
    });
  } catch (err) {
    throw new UsageError(`cannot reach ${baseUrl}: ${err.cause?.code ?? err.message}`);
  }
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

class UsageError extends Error {}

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

// ---------- reporting ----------
const results = [];
function check(id, name, ok, detail) {
  results.push({ id, name, ok: !!ok, detail });
}

// ---------- invariants on the database ----------
function inPeriod(d, opts) {
  return (!opts.from || d >= opts.from) && (!opts.to || d <= opts.to);
}

async function staticChecks(opts, label = '') {
  const { accounts, ale, sinv } = readLedger(opts.db);
  const tag = (s) => (label ? `${s} [${label}]` : s);
  const live = ale.filter((r) => !r.reverted);

  // 1. debits == credits
  const dr = sum(ale.map((r) => r.dr));
  const cr = sum(ale.map((r) => r.cr));
  check('1', tag('whole ledger: total debits == total credits'), dr === cr, `${fmt(dr)} vs ${fmt(cr)} (${ale.length} rows)`);

  const periodRows = live.filter((r) => inPeriod(r.day, opts));
  const pdr = sum(periodRows.map((r) => r.dr));
  const pcr = sum(periodRows.map((r) => r.cr));
  const period = `${opts.from ?? 'start'}..${opts.to ?? 'end'}`;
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
  const receivable = new Set([...accounts.values()].filter((a) => a.accountType === 'Receivable').map((a) => a.name));
  const ar = sum(live.filter((r) => receivable.has(r.account)).map((r) => r.dr - r.cr));
  const submitted = sinv.filter((s) => s.submitted && !s.cancelled);
  const dbOutstanding = sum(submitted.map((s) => dec(s.outstandingAmount)));
  check('2', tag('Receivable balance (ledger) == sum SalesInvoice.outstandingAmount (db)'), ar === dbOutstanding, `${fmt(ar)} vs ${fmt(dbOutstanding)} (accounts: ${[...receivable].join(', ')})`);

  const api = await call(opts.baseUrl, 'list_outstanding_invoices', {});
  if (api.status !== 200 || !api.body.success) {
    check('2', tag('list_outstanding_invoices responds'), false, `${api.status} ${JSON.stringify(api.body).slice(0, 300)}`);
  } else {
    const r = api.body.result;
    const apiItems = sum(r.invoices.map((i) => dec(i.outstandingAmount)));
    check('2', tag('Receivable balance (ledger) == list_outstanding_invoices.totalOutstanding'), ar === dec(r.totalOutstanding), `${fmt(ar)} vs ${r.totalOutstanding}`);
    check('2', tag('totalOutstanding == sum of listed invoices'), apiItems === dec(r.totalOutstanding), `${fmt(apiItems)} vs ${r.totalOutstanding} (${r.invoices.length} invoices)`);
    const dbOpen = new Map(submitted.filter((s) => dec(s.outstandingAmount) !== 0n).map((s) => [s.name, dec(s.outstandingAmount)]));
    const mism = [];
    for (const i of r.invoices) {
      if (dbOpen.get(i.name) !== dec(i.outstandingAmount)) mism.push(`${i.name}: api ${i.outstandingAmount} db ${dbOpen.has(i.name) ? fmt(dbOpen.get(i.name)) : 'not open'}`);
      dbOpen.delete(i.name);
    }
    for (const n of dbOpen.keys()) mism.push(`${n}: open in db, not listed`);
    check('2', tag('listed invoices == open submitted invoices in db, amount by amount'), mism.length === 0, mism.length ? mism.slice(0, 5).join('; ') : `${r.invoices.length} invoices`);
  }

  // 3. income == submitted invoice net totals (period)
  const income = new Set([...accounts.values()].filter((a) => a.rootType === 'Income').map((a) => a.name));
  const periodIncome = sum(periodRows.filter((r) => income.has(r.account)).map((r) => r.cr - r.dr));
  const postedDay = new Map();
  for (const r of live) if (r.referenceType === 'SalesInvoice' && !postedDay.has(r.referenceName)) postedDay.set(r.referenceName, r.day);
  const periodInvoices = submitted.filter((s) => {
    const d = postedDay.get(s.name);
    return d && inPeriod(d, opts);
  });
  const net = sum(periodInvoices.map((s) => dec(s.netTotal)));
  check('3', tag(`period ${period}: Income (ledger) == sum netTotal of submitted invoices`), periodIncome === net, `${fmt(periodIncome)} vs ${fmt(net)} (${periodInvoices.length} invoices)`);

  const notPosted = submitted.filter((s) => !postedDay.has(s.name)).map((s) => s.name);
  check('3', tag('every submitted invoice has ledger rows'), notPosted.length === 0, notPosted.length ? notPosted.join(', ') : `${submitted.length} invoices`);

  const dateDrift = submitted
    .filter((s) => postedDay.has(s.name))
    .filter((s) => localDay(s.date) !== postedDay.get(s.name))
    .map((s) => `${s.name}: doc ${localDay(s.date)} ledger ${postedDay.get(s.name)}`);
  check('3', tag('invoice date (local) == ledger date'), dateDrift.length === 0, dateDrift.length ? dateDrift.slice(0, 5).join('; ') : 'all equal');

  if (opts.from && opts.to) {
    const tb = await call(opts.baseUrl, 'get_trial_balance', { fromDate: opts.from, toDate: opts.to });
    if (tb.status !== 200 || !tb.body.success) {
      check('1', tag('get_trial_balance responds'), false, `${tb.status} ${JSON.stringify(tb.body).slice(0, 300)}`);
    } else {
      const t = tb.body.result;
      check('1', tag('get_trial_balance period debit/credit == db period sums'), dec(t.totals.debit) === pdr && dec(t.totals.credit) === pcr, `api ${t.totals.debit}/${t.totals.credit} db ${fmt(pdr)}/${fmt(pcr)}`);
      check('1', tag('get_trial_balance reports balanced'), t.balanced === true, `balanced=${t.balanced}`);
      const inc = t.rootTypeTotals?.Income;
      const apiIncome = inc ? dec(inc.credit) - dec(inc.debit) : 0n;
      check('3', tag('get_trial_balance Income period net == db'), apiIncome === periodIncome, `api ${fmt(apiIncome)} db ${fmt(periodIncome)}`);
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
    }
  }

  // 5. drafts post nothing
  const drafts = sinv.filter((s) => !s.submitted);
  const draftRows = drafts.filter((s) => ale.some((r) => r.referenceType === 'SalesInvoice' && r.referenceName === s.name));
  check('5', tag('draft invoices have zero ledger rows'), draftRows.length === 0, draftRows.length ? draftRows.map((s) => s.name).join(', ') : `${drafts.length} drafts: ${drafts.map((s) => s.name).join(', ') || '-'}`);
}

function localDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return day(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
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
  const sample = completed.find((r) => r.tool === 'record_payment') ?? completed[0];
  if (sample) {
    const req = JSON.parse(sample.request);
    const variants = [{ ...req, reason: `${req.reason} (verifier: changed input)` }];
    if (typeof req.amount === 'string') variants.push({ ...req, amount: fmt(dec(req.amount) + UNIT / 100n) });
    for (const v of variants) {
      const res = await call(opts.baseUrl, sample.tool, v);
      const changed = Object.keys(v).find((k) => canonical(v[k]) !== canonical(req[k]));
      check('4', `same key, different ${changed} -> 409 IDEMPOTENCY_KEY_REUSED`, res.status === 409 && res.body.code === 'IDEMPOTENCY_KEY_REUSED', `${sample.name}: ${res.status} ${res.body.code}`);
    }
    const d2 = diffSnapshots(after, snapshot(opts.db));
    check('4', 'refused key reuse changes nothing', d2.length === 0, d2.join('; ') || 'unchanged');
  }
}

// ---------- 5 (live) probe: draft -> submit -> pay, each replayed ----------
async function probe(opts) {
  const tag = `verifier:probe:${Date.now()}`;
  const w = (suffix, reason) => ({ idempotencyKey: `${tag}:${suffix}`, agentId: opts.agentId, reason });
  const pick = withDb(opts.db, (db) => {
    const party = all(db, `select name from Party where role in ('Customer','Both') order by name limit 1`)[0];
    const item = all(db, `select name, tax, itemGroup from Item where "for" in ('Sales','Both') and coalesce(trackItem,0)=0 order by name limit 1`)[0];
    let tax = item?.tax || null;
    if (!tax && item?.itemGroup) tax = all(db, 'select tax from ItemGroup where name=?', item.itemGroup)[0]?.tax || null;
    return { party: party?.name, item: item?.name, tax };
  });
  if (!pick.party || !pick.item) {
    check('5', 'probe: a customer and a sales item exist', false, JSON.stringify(pick));
    return;
  }
  const date = opts.to ?? new Date().toISOString().slice(0, 10);
  const aleFor = (name) => withDb(opts.db, (db) => all(db, `select account, debit, credit from AccountingLedgerEntry where referenceName=?`, name));

  const s0 = snapshot(opts.db);
  const draftReq = { ...w('draft', 'Verifier probe: draft must post nothing'), party: pick.party, date, items: [{ item: pick.item, quantity: 3, rate: '123.45', tax: pick.tax }] };
  const d1 = await call(opts.baseUrl, 'create_draft_sales_invoice', draftReq);
  if (d1.status !== 200 || !d1.body.success) {
    check('5', 'probe: create_draft_sales_invoice succeeds', false, `${d1.status} ${JSON.stringify(d1.body).slice(0, 400)}`);
    return;
  }
  const inv = d1.body.result;
  const s1 = snapshot(opts.db);
  check('5', `probe: draft ${inv.name} posts nothing`, s1.counts.AccountingLedgerEntry === s0.counts.AccountingLedgerEntry && s1.ledger === s0.ledger && aleFor(inv.name).length === 0 && inv.postedToLedger === false, `ledger rows ${s0.counts.AccountingLedgerEntry} -> ${s1.counts.AccountingLedgerEntry}, rows for ${inv.name}: ${aleFor(inv.name).length}`);

  const d2 = await call(opts.baseUrl, 'create_draft_sales_invoice', draftReq);
  check('4', 'probe: draft replay returns same invoice, nothing new', d2.body.idempotency?.replayed === true && d2.body.result?.name === inv.name && diffSnapshots(s1, snapshot(opts.db)).length === 0, `${d2.status} replayed=${d2.body.idempotency?.replayed}`);

  const submitReq = { ...w('submit', 'Verifier probe: submit posts the invoice'), schemaName: 'SalesInvoice', name: inv.name };
  const sub = await call(opts.baseUrl, 'submit_document', submitReq);
  const rows = aleFor(inv.name);
  const rdr = sum(rows.map((r) => dec(r.debit)));
  const rcr = sum(rows.map((r) => dec(r.credit)));
  check('5', `probe: submit_document posts ${inv.name}, balanced, debit == grandTotal`, sub.status === 200 && rows.length > 0 && rdr === rcr && rdr === dec(sub.body.result?.grandTotal), `${sub.status} rows ${rows.length} dr ${fmt(rdr)} cr ${fmt(rcr)} grand ${sub.body.result?.grandTotal}`);
  const s2 = snapshot(opts.db);
  const sub2 = await call(opts.baseUrl, 'submit_document', submitReq);
  check('4', 'probe: submit replay posts nothing new', sub2.body.idempotency?.replayed === true && diffSnapshots(s2, snapshot(opts.db)).length === 0, `${sub2.status} replayed=${sub2.body.idempotency?.replayed}`);
  const sub3 = await call(opts.baseUrl, 'submit_document', { ...submitReq, idempotencyKey: `${tag}:submit-again` });
  // A refused call is still audited (AgentToolCall row, status failed); business data must not change.
  const d3 = diffSnapshots(s2, snapshot(opts.db), { ignoreAudit: true });
  const auditRow = withDb(opts.db, (db) => all(db, 'select status from AgentToolCall where name=?', `${tag}:submit-again`)[0]);
  check('4', 'probe: submitting again with a new key is refused (409), nothing posted, refusal audited', sub3.status === 409 && d3.length === 0 && auditRow?.status === 'failed', `${sub3.status} ${sub3.body.code}; audit ${auditRow?.status ?? 'none'}; ${d3.join('; ') || 'business data unchanged'}`);

  // partial payment of 10.00 (or full outstanding when partials are off)
  const ctx = await call(opts.baseUrl, 'get_company_context', {});
  const accts = ctx.body.result?.accounts ?? [];
  const cash = accts.find((a) => a.accountType === 'Cash')?.name;
  const methods = ctx.body.result?.paymentMethods ?? [];
  const method = (methods.find((m) => (m.type ?? m.paymentType) === 'Cash') ?? methods.find((m) => m.name === 'Cash'))?.name ?? 'Cash';
  const partial = ctx.body.result?.settings?.enablePartialPayment;
  const amount = partial ? '10.00' : sub.body.result.outstandingAmount;
  const payReq = { ...w('pay', 'Verifier probe: payment against probe invoice'), invoice: inv.name, amount, date, paymentAccount: cash, paymentMethod: method };
  const pay = await call(opts.baseUrl, 'record_payment', payReq);
  const payName = pay.body.result?.payment?.name;
  const prow = payName ? aleFor(payName) : [];
  check('5', `probe: record_payment ${amount} posts a balanced payment`, pay.status === 200 && prow.length > 0 && sum(prow.map((r) => dec(r.debit))) === sum(prow.map((r) => dec(r.credit))) && sum(prow.map((r) => dec(r.debit))) === dec(amount), `${pay.status} ${pay.body.code ?? ''} ${payName ?? ''} rows ${prow.length}`);
  const s3 = snapshot(opts.db);
  const pay2 = await call(opts.baseUrl, 'record_payment', payReq);
  check('4', 'probe: payment replay creates nothing', pay2.body.idempotency?.replayed === true && diffSnapshots(s3, snapshot(opts.db)).length === 0, `${pay2.status} replayed=${pay2.body.idempotency?.replayed}`);
}

// ---------- main ----------
async function main() {
  const opts = parseArgs(process.argv.slice(2));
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
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exit(err instanceof UsageError ? 2 : 1);
});
