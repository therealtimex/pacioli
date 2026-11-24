#!/usr/bin/env node
/**
 * WP3 scenario driver: posts one month of bookkeeping ONLY through the agent
 * tools over HTTP (no fyo/models import, no DB access).
 *
 *   node agent-tools/scenario.mjs [--base-url http://127.0.0.1:7430]
 *        [--month 2026-10] [--seed 42] [--agent-id scenario-driver]
 *        [--invoices 34] [--drafts 2] [--out summary.json]
 *
 * Input data: dummy/parties.json (customers) and dummy/items.json (sales
 * items). Every write uses a deterministic idempotency key derived from
 * month + seed + step, so re-running the same command against the same
 * company replays every write and creates nothing new.
 *
 * Posts: ≥30 sales invoices (all but `--drafts` submitted), payments against
 * ≥15 of them (full, partial, and partial-then-settled), leaves `--drafts`
 * invoices unsubmitted, then prints a JSON summary including the trial
 * balance and outstanding list for the month.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

function previousMonth() {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const args = parseArgs(process.argv.slice(2));
const port = process.env.PACIOLI_PORT ?? '7430';
const BASE = String(args['base-url'] ?? process.env.PACIOLI_URL ?? `http://127.0.0.1:${port}`).replace(/\/+$/, '');
const MONTH = String(args.month ?? previousMonth());
const SEED = Number(args.seed ?? 42);
const AGENT = String(args['agent-id'] ?? 'scenario-driver');
const N_INVOICES = Number(args.invoices ?? 34);
const N_DRAFTS = Number(args.drafts ?? 2);
const OUT = args.out ? String(args.out) : null;
const QUIET = Boolean(args.quiet);

if (!/^\d{4}-\d{2}$/.test(MONTH)) {
  console.error(`--month must be YYYY-MM, got ${MONTH}`);
  process.exit(2);
}
if (N_INVOICES - N_DRAFTS < 30) {
  console.error('--invoices minus --drafts must be at least 30');
  process.exit(2);
}

/* ---------------- deterministic helpers ---------------- */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];

/** Decimal strings ↔ BigInt micro-units (6 dp); no floats touch money. */
const SCALE = 6;
function toUnits(str) {
  const [int, frac = ''] = String(str).split('.');
  return BigInt(int) * 10n ** BigInt(SCALE) + BigInt((frac + '000000').slice(0, SCALE));
}
function fromUnits(units) {
  const neg = units < 0n;
  const u = neg ? -units : units;
  const int = u / 10n ** BigInt(SCALE);
  let frac = (u % 10n ** BigInt(SCALE)).toString().padStart(SCALE, '0').replace(/0+$/, '');
  if (frac.length < 2) frac = frac.padEnd(2, '0');
  return `${neg ? '-' : ''}${int}.${frac}`;
}
/** Round a units amount down to whole cents. */
const floorCents = (units) => units - (units % 10000n);

const daysInMonth = (() => {
  const [y, m] = MONTH.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
})();
const dayDate = (d) => `${MONTH}-${String(Math.min(d, daysInMonth)).padStart(2, '0')}`;

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const key = (...parts) => ['scn', MONTH, `s${SEED}`, ...parts].join(':');

/* ---------------- HTTP ---------------- */

const stats = { calls: 0, writes: 0, replayed: 0, created: 0 };

async function call(tool, input, { allowCodes = [] } = {}) {
  stats.calls++;
  const res = await fetch(`${BASE}/api/agent-tools/${tool}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const body = await res.json();
  if (!body.success) {
    if (allowCodes.includes(body.code)) {
      return body;
    }
    const err = new Error(`${tool} failed (${res.status} ${body.code}): ${body.error}`);
    err.body = body;
    throw err;
  }

  if (body.idempotency) {
    stats.writes++;
    if (body.idempotency.replayed) stats.replayed++;
    else stats.created++;
  }
  return body;
}

const write = (tool, idempotencyKey, reason, input, opts) =>
  call(tool, { idempotencyKey, agentId: AGENT, reason, ...input }, opts);

const log = (...a) => {
  if (!QUIET) console.error(...a);
};

/* ---------------- scenario ---------------- */

async function main() {
  const manifest = await (await fetch(`${BASE}/api/agent-tools`)).json();
  if (!manifest.success) throw new Error(`manifest failed: ${JSON.stringify(manifest)}`);
  log(`[scenario] ${BASE} month=${MONTH} seed=${SEED} agent=${AGENT}`);

  const ctx = (await call('get_company_context', {})).result;
  const leaves = ctx.accounts;
  const accountOf = (name, rootType) =>
    leaves.find((a) => a.name === name && a.rootType === rootType)?.name ??
    leaves.find((a) => a.rootType === rootType)?.name;
  const taxNames = new Set(ctx.taxTemplates.map((t) => t.name));
  const cashAccount = leaves.find((a) => a.accountType === 'Cash')?.name;
  const bankAccount = leaves.find((a) => a.accountType === 'Bank')?.name;
  const cashMethod = ctx.paymentMethods.find((p) => p.type === 'Cash')?.name;
  const bankMethod = ctx.paymentMethods.find((p) => p.type === 'Bank')?.name;
  if (!cashAccount || !cashMethod) throw new Error('company has no Cash account or Cash payment method');

  if (!ctx.settings.enablePartialPayment) {
    await write(
      'update_accounting_settings',
      key('settings', 'partial-payments'),
      'Month scenario records partial customer payments; enable partial payments.',
      { enablePartialPayment: true }
    );
  }

  /* customers */
  const parties = JSON.parse(fs.readFileSync(path.join(root, 'dummy/parties.json'), 'utf8'));
  // dummy/ parties carry INR; the driver never sends a party currency, so
  // every party is created in the company currency.
  const customers = parties
    .filter((p) => p.role === 'Customer' || p.role === 'Both')
    .slice(0, 12);
  if (!customers.length) throw new Error('no customers in dummy/parties.json');
  for (const p of customers) {
    const res = await write(
      'create_party',
      key('party', slug(p.name)),
      `Onboard customer ${p.name} from dummy/parties.json for the ${MONTH} scenario.`,
      {
        name: p.name,
        role: p.role,
        ...(p.email ? { email: p.email } : {}),
        ...(p.phone ? { phone: String(p.phone) } : {}),
      },
      { allowCodes: ['CONFLICT'] }
    );
    if (!res.success) log(`[scenario] party ${p.name} already exists; reusing it`);
  }

  /* items */
  const items = JSON.parse(fs.readFileSync(path.join(root, 'dummy/items.json'), 'utf8'))
    .filter((i) => i.for === 'Sales' || i.for === 'Both');
  const catalog = [];
  for (const i of items) {
    const tax = i.tax && taxNames.has(i.tax) ? i.tax : null;
    const rate = fromUnits(toUnits(String(i.rate)));
    const res = await write(
      'create_item',
      key('item', slug(i.name)),
      `Add sales item ${i.name} from dummy/items.json for the ${MONTH} scenario.`,
      {
        name: i.name,
        for: i.for,
        itemType: i.itemType === 'Service' ? 'Service' : 'Product',
        incomeAccount: accountOf(i.incomeAccount, 'Income'),
        expenseAccount: accountOf(i.expenseAccount, 'Expense'),
        tax,
        rate,
        ...(i.description ? { description: i.description } : {}),
        ...(i.hsnCode ? { hsnCode: String(i.hsnCode) } : {}),
      },
      { allowCodes: ['CONFLICT'] }
    );
    const existing = res.success ? res.result : res.details?.existing;
    catalog.push({ name: i.name, tax: existing?.tax ?? tax, rateUnits: toUnits(rate) });
  }
  if (!catalog.length) throw new Error('no sales items in dummy/items.json');

  /* invoices */
  const invoices = [];
  for (let n = 1; n <= N_INVOICES; n++) {
    const customer = pick(customers).name;
    const day = Math.ceil((n / N_INVOICES) * (daysInMonth - 6)) || 1;
    const lines = [];
    const used = new Set();
    const lineCount = randInt(1, 3);
    for (let l = 0; l < lineCount; l++) {
      const item = pick(catalog);
      if (used.has(item.name)) continue;
      used.add(item.name);
      // price varies -10%..+15% around list, rounded to whole cents
      const pct = BigInt(randInt(90, 115));
      const rate = fromUnits(floorCents((item.rateUnits * pct) / 100n));
      lines.push({ item: item.name, quantity: randInt(1, 5), rate, tax: item.tax });
    }

    const tag = `inv-${String(n).padStart(3, '0')}`;
    const draft = await write(
      'create_draft_sales_invoice',
      key(tag, 'draft'),
      `Bill ${customer} for ${lines.map((l) => `${l.quantity} x ${l.item}`).join(', ')} (${MONTH} scenario #${n}).`,
      { party: customer, date: dayDate(day), items: lines }
    );
    invoices.push({ n, tag, name: draft.result.name, day, customer, submitted: false });
  }

  const toSubmit = invoices.slice(0, N_INVOICES - N_DRAFTS);
  for (const inv of toSubmit) {
    const res = await write(
      'submit_document',
      key(inv.tag, 'submit'),
      `Invoice ${inv.name} reviewed; post it to the ledger.`,
      { schemaName: 'SalesInvoice', name: inv.name }
    );
    inv.submitted = true;
    inv.outstandingAtSubmit = res.result.outstandingAmount;
  }

  /* payments: 12 full, 6 partial, 2 partial then settled */
  const payable = [...toSubmit];
  const plan = [];
  for (let i = 0; i < 20 && payable.length; i++) {
    const inv = payable.splice(Math.floor(rand() * payable.length), 1)[0];
    plan.push({ inv, kind: i < 12 ? 'full' : i < 18 ? 'partial' : 'partial-then-full' });
  }

  const payments = [];
  let bankRef = 1;
  async function pay(inv, step, amount, day, reason) {
    const useBank = bankMethod && bankAccount && rand() < 0.35;
    const date = dayDate(Math.max(day, inv.day));
    const extra = useBank
      ? { paymentMethod: bankMethod, paymentAccount: bankAccount, referenceId: `BANK-${MONTH}-${String(bankRef++).padStart(4, '0')}`, clearanceDate: date }
      : { paymentMethod: cashMethod, paymentAccount: cashAccount };
    const res = await write('record_payment', key(inv.tag, step), reason, {
      invoice: inv.name,
      amount,
      date,
      ...extra,
    });
    payments.push({
      name: res.result.payment.name,
      invoice: inv.name,
      amount,
      date,
      kind: step,
      outstandingAfter: res.result.invoice.outstandingAfter,
    });
    return res;
  }

  // Amounts to pay are the exact stored outstanding amounts reported by the
  // tools (full precision, may be sub-cent), never our own arithmetic:
  // submit_document's outstandingAmount right after posting, and for a
  // balance, the outstandingAfter of the partial payment. Both are replayed
  // verbatim on a re-run, so the payment requests (and keys) stay identical.
  for (const { inv, kind } of plan) {
    const outstanding = inv.outstandingAtSubmit;
    const payDay = inv.day + randInt(1, 6);
    if (kind === 'full') {
      await pay(inv, 'pay-full', outstanding, payDay, `Customer ${inv.customer} paid ${inv.name} in full.`);
    } else {
      const pct = BigInt(randInt(30, 70));
      const part = floorCents((toUnits(outstanding) * pct) / 100n);
      const first = await pay(inv, 'pay-partial', fromUnits(part), payDay, `Customer ${inv.customer} paid part of ${inv.name} (${pct}%).`);
      if (kind === 'partial-then-full') {
        const balance = first.result.invoice.outstandingAfter;
        await pay(inv, 'pay-balance', balance, payDay + 2, `Customer ${inv.customer} settled the balance of ${inv.name}.`);
      }
    }
  }

  /* close-out reads */
  const fromDate = `${MONTH}-01`;
  const toDate = dayDate(daysInMonth);
  const outstanding = (await call('list_outstanding_invoices', {})).result;
  const tb = (await call('get_trial_balance', { fromDate, toDate })).result;

  const summary = {
    baseUrl: BASE,
    month: MONTH,
    seed: SEED,
    agentId: AGENT,
    period: { fromDate, toDate },
    counts: {
      customers: customers.length,
      items: catalog.length,
      invoicesCreated: invoices.length,
      invoicesSubmitted: toSubmit.length,
      draftsLeftUnsubmitted: invoices.length - toSubmit.length,
      payments: payments.length,
      partialPayments: payments.filter((p) => p.kind === 'pay-partial').length,
      invoicesPaid: new Set(payments.map((p) => p.invoice)).size,
    },
    http: stats,
    draftInvoices: invoices.filter((i) => !i.submitted).map((i) => i.name),
    submittedInvoices: toSubmit.map((i) => i.name),
    payments,
    outstanding: { count: outstanding.count, totalOutstanding: outstanding.totalOutstanding },
    trialBalance: { totals: tb.totals, balanced: tb.balanced, rootTypeTotals: tb.rootTypeTotals },
  };

  const json = JSON.stringify(summary, null, 2);
  if (OUT) fs.writeFileSync(OUT, json);
  console.log(json);
  log(
    `[scenario] done: ${summary.counts.invoicesSubmitted} submitted + ${summary.counts.draftsLeftUnsubmitted} draft invoices, ${summary.counts.payments} payments (${summary.counts.partialPayments} partial); writes ${stats.writes} (created ${stats.created}, replayed ${stats.replayed}); TB balanced=${tb.balanced}`
  );
}

main().catch((err) => {
  console.error(`[scenario] FAILED: ${err.message}`);
  if (err.body) console.error(JSON.stringify(err.body, null, 2));
  process.exit(1);
});
