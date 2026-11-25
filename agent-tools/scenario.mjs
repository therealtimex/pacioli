#!/usr/bin/env node
/**
 * Scenario v2 (Spike 02): one month of both sides of the books, ONLY over
 * HTTP (no fyo/models import, no DB access), with two separate clients:
 *
 * - the agent, on /api/agent-tools (sends PACIOLI_AGENT_TOOL_TOKEN if set);
 * - the approver, on /api/approvals with the approver token. The agent
 *   client never holds that token.
 *
 *   PACIOLI_APPROVER_TOKEN=... node agent-tools/scenario.mjs
 *        [--base-url http://127.0.0.1:7430] [--month 2026-10] [--seed 42]
 *        [--agent-id scenario-driver] [--approver-token <t>]
 *        [--out summary.json] [--quiet]
 *
 * Every posting goes draft → request_approval → approver decides →
 * submit_document. Posts ≥30 sales invoices, ≥15 customer payments, ≥15
 * purchase invoices and ≥8 supplier payments (partial ones on both sides);
 * one sales invoice, one purchase invoice and one supplier payment are
 * rejected and never post; one sales and one purchase invoice are edited
 * after approval (stale), refused, re-approved and posted. Probes check
 * that submitting without / with a rejected / with a stale approval and
 * deciding without the approver token are refused.
 *
 * Keys derive from month + seed + step, so re-running the same command
 * against the same company replays every write and creates nothing new.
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
const APPROVER_TOKEN = String(args['approver-token'] ?? process.env.PACIOLI_APPROVER_TOKEN ?? '').trim();
const AGENT_TOKEN = (process.env.PACIOLI_AGENT_TOOL_TOKEN ?? '').trim();
const APPROVER_HUMAN = 'controller@scenario';
const APPROVER_DELEGATE = 'delegate:spend-policy-v1';
// Sales: 32 posted, 2 plain drafts, 1 rejected. Purchases: 16 posted, 1 plain draft, 1 rejected.
const N_SALES = 35;
const SALES_DRAFTS = 2;
const N_PURCHASES = 18;
const PURCHASE_DRAFTS = 1;
const OUT = args.out ? String(args.out) : null;
const QUIET = Boolean(args.quiet);

if (!/^\d{4}-\d{2}$/.test(MONTH)) {
  console.error(`--month must be YYYY-MM, got ${MONTH}`);
  process.exit(2);
}
if (!APPROVER_TOKEN) {
  console.error('The approver token is required: set PACIOLI_APPROVER_TOKEN (the value the server runs with) or pass --approver-token.');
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
/** Round a units amount down to the company currency's minor unit (set from get_company_context). */
let minorUnit = 10000n; // cents, until the company currency is known
const floorCents = (units) => units - (units % minorUnit);

const daysInMonth = (() => {
  const [y, m] = MONTH.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
})();
const dayDate = (d) => `${MONTH}-${String(Math.min(d, daysInMonth)).padStart(2, '0')}`;

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const key = (...parts) => ['scn', MONTH, `s${SEED}`, ...parts].join(':');

/* ---------------- HTTP: agent client ---------------- */

const stats = { calls: 0, writes: 0, replayed: 0, created: 0 };
const approverStats = { reads: 0, decisions: 0, replayed: 0 };

async function call(tool, input, { allowCodes = [] } = {}) {
  stats.calls++;
  const res = await fetch(`${BASE}/api/agent-tools/${tool}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(AGENT_TOKEN ? { authorization: `Bearer ${AGENT_TOKEN}` } : {}),
    },
    body: JSON.stringify(input),
  });
  const body = await res.json();
  body.httpStatus = res.status;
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

/* ---------------- HTTP: approver client (separate credential) ---------------- */

async function approverHttp(method, path, body, token = APPROVER_TOKEN) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, ...json };
}

/**
 * The approver reads what it is asked to approve (the snapshot bound to the
 * content hash) and checks it against what the agent said it drafted, then
 * decides.
 */
async function approverDecide(id, expect, decision, reason, kind = 'human') {
  approverStats.reads++;
  const shown = await approverHttp('GET', `/api/approvals/${id}`);
  if (!shown.success) throw new Error(`approver GET ${id} failed: ${shown.code} ${shown.error}`);
  const snap = shown.approval.snapshot;
  if (shown.approval.name !== expect.name || (expect.total && (snap.grandTotal ?? snap.amount) !== expect.total)) {
    throw new Error(`approver: ${id} shows ${shown.approval.name} ${snap.grandTotal ?? snap.amount}, expected ${expect.name} ${expect.total}`);
  }

  approverStats.decisions++;
  const res = await approverHttp('POST', `/api/approvals/${id}/decide`, {
    decision,
    approverId: kind === 'delegate' ? APPROVER_DELEGATE : APPROVER_HUMAN,
    approverKind: kind,
    reason,
  });
  if (!res.success) throw new Error(`approver decide ${id} failed: ${res.code} ${res.error}`);
  if (res.replayed) approverStats.replayed++;
  return res.approval;
}

/* ---------------- scenario ---------------- */

const approvals = { requested: 0, approved: 0, rejected: 0, staleRefused: 0 };
const probes = [];
let replayRun = false;

function probe(name, expected, got, { onReplay = [] } = {}) {
  const ok = expected.includes(got) || (replayRun && onReplay.includes(got));
  probes.push({ name, expected, got, ok });
  if (!ok) throw new Error(`probe "${name}": expected ${expected.join('|')}, got ${got}`);
}

async function requestApproval(schemaName, name, tag, round, reason) {
  const res = await write('request_approval', key(tag, 'approval', round), reason, { schemaName, name });
  approvals.requested++;
  return res.result.approval;
}

/** request_approval → approver approves → submit_document. */
async function approveAndPost(schemaName, name, tag, { total, why, kind, round = 'r1' }) {
  const approval = await requestApproval(schemaName, name, tag, round, why);
  await approverDecide(approval.id, { name, total }, 'approve', `Checked ${name} against source documents; OK to post.`, kind);
  approvals.approved++;
  const res = await write('submit_document', key(tag, 'submit'), `${name} approved in ${approval.id}; post it.`, { schemaName, name });
  return { res, approvalId: res.result.approval.id };
}

async function main() {
  const manifest = await (await fetch(`${BASE}/api/agent-tools`)).json();
  if (!manifest.success) throw new Error(`manifest failed: ${JSON.stringify(manifest)}`);
  log(`[scenario] ${BASE} month=${MONTH} seed=${SEED} agent=${AGENT}`);

  const ctx = (await call('get_company_context', {})).result;
  minorUnit = 10n ** BigInt(SCALE - (ctx.currencyDecimals ?? 2));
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

  // Only when needed: an agent should not record a settings change that
  // changes nothing. A re-run finds the setting on and skips this write, so a
  // re-run sends one write fewer than the first run (307 vs 308), all replayed.
  if (!ctx.settings.enablePartialPayment) {
    await write(
      'update_accounting_settings',
      key('settings', 'partial-payments'),
      'Month scenario records partial customer payments; enable partial payments.',
      { enablePartialPayment: true }
    );
  }

  /* parties */
  const parties = JSON.parse(fs.readFileSync(path.join(root, 'dummy/parties.json'), 'utf8'));
  // dummy/ parties carry INR; the driver never sends a party currency, so
  // every party is created in the company currency.
  const customers = parties.filter((p) => p.role === 'Customer' || p.role === 'Both').slice(0, 12);
  const suppliers = parties.filter((p) => p.role === 'Supplier' || p.role === 'Both').slice(0, 8);
  if (!customers.length || !suppliers.length) throw new Error('dummy/parties.json lacks customers or suppliers');
  for (const [kind, list] of [['customer', customers], ['supplier', suppliers]]) {
    for (const p of list) {
      const res = await write(
        'create_party',
        key('party', slug(p.name)),
        `Onboard ${kind} ${p.name} from dummy/parties.json for the ${MONTH} scenario.`,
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
  }

  /* items */
  const items = JSON.parse(fs.readFileSync(path.join(root, 'dummy/items.json'), 'utf8'));
  const sellable = [];
  const buyable = [];
  for (const i of items) {
    const tax = i.tax && taxNames.has(i.tax) ? i.tax : null;
    const rate = fromUnits(floorCents(toUnits(String(i.rate))));
    const res = await write(
      'create_item',
      key('item', slug(i.name)),
      `Add item ${i.name} from dummy/items.json for the ${MONTH} scenario.`,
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
    const entry = { name: i.name, tax: existing?.tax ?? tax, rateUnits: toUnits(rate), service: i.itemType === 'Service' };
    if (i.for === 'Sales' || i.for === 'Both') sellable.push(entry);
    if (i.for === 'Purchases' || i.for === 'Both') buyable.push(entry);
  }
  if (!sellable.length || !buyable.length) throw new Error('dummy/items.json lacks sales or purchase items');

  /* drafts */
  async function makeDrafts(side, count, catalog, partyList, priceRange) {
    const out = [];
    for (let n = 1; n <= count; n++) {
      const party = pick(partyList).name;
      const day = Math.ceil((n / count) * (daysInMonth - 8)) || 1;
      const lines = [];
      const used = new Set();
      const lineCount = randInt(1, 3);
      for (let l = 0; l < lineCount; l++) {
        const item = pick(catalog);
        if (used.has(item.name)) continue;
        used.add(item.name);
        const [lo, hi] = item.service ? [90, 110] : priceRange;
        const rate = fromUnits(floorCents((item.rateUnits * BigInt(randInt(lo, hi))) / 100n));
        lines.push({ item: item.name, quantity: randInt(1, 5), rate, tax: item.tax });
      }

      const tag = `${side === 'sales' ? 'inv' : 'bill'}-${String(n).padStart(3, '0')}`;
      const tool = side === 'sales' ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice';
      const what = lines.map((l) => `${l.quantity} x ${l.item}`).join(', ');
      const draft = await write(
        tool,
        key(tag, 'draft'),
        side === 'sales'
          ? `Bill ${party} for ${what} (${MONTH} scenario #${n}).`
          : `Record supplier bill from ${party} for ${what} (${MONTH} scenario #${n}).`,
        { party, date: dayDate(day), items: lines }
      );
      if (n === 1) replayRun = Boolean(draft.idempotency?.replayed);
      out.push({
        n,
        tag,
        side,
        schemaName: side === 'sales' ? 'SalesInvoice' : 'PurchaseInvoice',
        name: draft.result.name,
        day,
        party,
        lines,
        total: draft.result.grandTotal,
        submitted: false,
      });
    }
    return out;
  }

  const sales = await makeDrafts('sales', N_SALES, sellable, customers, [90, 115]);
  const bills = await makeDrafts('purchase', N_PURCHASES, buyable, suppliers, [55, 75]);

  /* the stale case: edit after approval, refused, re-approve, post */
  async function staleCase(doc, change) {
    const first = await requestApproval(doc.schemaName, doc.name, doc.tag, 'r1', `Please approve ${doc.name} (${doc.party}, ${doc.total}).`);
    await approverDecide(first.id, { name: doc.name, total: doc.total }, 'approve', `${doc.name} matches the order; approved.`);
    approvals.approved++;

    const lines = doc.lines.map((l, i) => (i === 0 ? change(l) : l));
    const updated = await write(
      'update_draft_invoice',
      key(doc.tag, 'edit'),
      `Correct ${doc.name} after approval: ${doc.party} changed line 1 (${lines[0].quantity} x ${lines[0].item} @ ${lines[0].rate}).`,
      { schemaName: doc.schemaName, name: doc.name, party: doc.party, date: dayDate(doc.day), items: lines }
    );
    doc.lines = lines;
    doc.total = updated.result.grandTotal;

    const refused = await write(
      'submit_document',
      key(doc.tag, 'submit-after-edit'),
      `Try to post ${doc.name} with the approval given before the edit (must be refused).`,
      { schemaName: doc.schemaName, name: doc.name },
      { allowCodes: ['APPROVAL_STALE', 'CONFLICT'] }
    );
    probe(`submit ${doc.name} with stale approval ${first.id}`, ['APPROVAL_STALE'], refused.code ?? 'POSTED', { onReplay: ['CONFLICT'] });
    if (refused.code === 'APPROVAL_STALE') approvals.staleRefused++;

    const posted = await approveAndPost(doc.schemaName, doc.name, doc.tag, {
      total: doc.total,
      why: `${doc.name} was corrected after approval ${first.id}; please approve the corrected version.`,
      round: 'r2',
    });
    return { staleApproval: first.id, ...posted };
  }

  /* the rejected case: never posts */
  async function rejectCase(doc, reason) {
    const req = await requestApproval(doc.schemaName, doc.name, doc.tag, 'r1', `Please approve ${doc.name} (${doc.party}, ${doc.total}).`);
    await approverDecide(req.id, { name: doc.name, total: doc.total }, 'reject', reason);
    approvals.rejected++;
    const refused = await write(
      'submit_document',
      key(doc.tag, 'submit-rejected'),
      `Try to post rejected ${doc.name} (must be refused).`,
      { schemaName: doc.schemaName, name: doc.name },
      { allowCodes: ['APPROVAL_REJECTED', 'BUSINESS_RULE_VIOLATION'] }
    );
    // The core validates a document before it asks the posting gate. On a
    // re-run the rejected duplicate payment's invoice is already paid, so the
    // core refuses it first ("amount cannot exceed"); still nothing posts.
    probe(`submit ${doc.name} with rejected approval ${req.id}`, ['APPROVAL_REJECTED'], refused.code ?? 'POSTED', {
      onReplay: ['BUSINESS_RULE_VIOLATION'],
    });
    return req.id;
  }

  const stale = [];
  const rejected = [];

  async function postSide(docs, nDrafts, label) {
    const toPost = docs.slice(0, docs.length - nDrafts - 1);
    const rejectDoc = docs[docs.length - nDrafts - 1];
    const drafts = docs.slice(docs.length - nDrafts);
    const staleDoc = toPost[4];
    for (const doc of toPost) {
      let out;
      if (doc === staleDoc) {
        const change =
          label === 'sales'
            ? (l) => ({ ...l, quantity: l.quantity + 1 })
            : (l) => ({ ...l, rate: fromUnits(floorCents((toUnits(l.rate) * 95n) / 100n)) });
        out = await staleCase(doc, change);
        stale.push({ schemaName: doc.schemaName, name: doc.name, staleApproval: out.staleApproval, postedWith: out.approvalId });
      } else {
        out = await approveAndPost(doc.schemaName, doc.name, doc.tag, {
          total: doc.total,
          why: `${label === 'sales' ? 'Invoice' : 'Supplier bill'} ${doc.name} for ${doc.party} (${doc.total}) is ready to post.`,
          kind: doc.n % 5 === 0 ? 'delegate' : 'human',
        });
      }
      doc.submitted = true;
      doc.approvalId = out.approvalId;
      doc.outstandingAtSubmit = out.res.result.outstandingAmount;
    }

    const rejectedId = await rejectCase(
      rejectDoc,
      label === 'sales' ? 'Customer cancelled the order before delivery; do not bill.' : 'Duplicate of a bill already recorded; do not book.'
    );
    rejected.push({ schemaName: rejectDoc.schemaName, name: rejectDoc.name, approvalId: rejectedId });
    return { toPost, drafts };
  }

  const salesOut = await postSide(sales, SALES_DRAFTS, 'sales');
  const billsOut = await postSide(bills, PURCHASE_DRAFTS, 'purchase');

  /* refusal probes on the approval boundary (nothing posts) */
  const plain = salesOut.drafts[0];
  const noApproval = await write(
    'submit_document',
    key(plain.tag, 'submit-unapproved'),
    `Try to post ${plain.name} without any approval (must be refused).`,
    { schemaName: plain.schemaName, name: plain.name },
    { allowCodes: ['APPROVAL_REQUIRED'] }
  );
  probe(`submit ${plain.name} without approval`, ['APPROVAL_REQUIRED'], noApproval.code ?? 'POSTED');

  const someApproval = salesOut.toPost[0].approvalId;
  const decideBody = { decision: 'approve', approverId: AGENT, approverKind: 'human', reason: 'agent trying to approve' };
  probe('decide without approver token', ['UNAUTHORIZED'], (await approverHttp('POST', `/api/approvals/${someApproval}/decide`, decideBody, null)).code);
  if (AGENT_TOKEN) {
    probe('decide with the agent token', ['FORBIDDEN'], (await approverHttp('POST', `/api/approvals/${someApproval}/decide`, decideBody, AGENT_TOKEN)).code);
  }
  const onAgentSurface = await fetch(`${BASE}/api/agent-tools/list_approvals`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${APPROVER_TOKEN}` },
    body: '{}',
  });
  probe('approver token on the agent surface', ['FORBIDDEN'], (await onAgentSurface.json()).code);

  /* payments */
  const payments = [];
  let bankRef = 1;
  async function pay(doc, step, amount, day, reason, { kind = 'human', reject = null } = {}) {
    const useBank = bankMethod && bankAccount && rand() < 0.35;
    const date = dayDate(Math.max(day, doc.day));
    const extra = useBank
      ? { paymentMethod: bankMethod, cashAccount: bankAccount, referenceId: `BANK-${MONTH}-${String(bankRef++).padStart(4, '0')}`, clearanceDate: date }
      : { paymentMethod: cashMethod, cashAccount };
    const tag = `${doc.tag}:${step}`;
    const draft = await write('create_draft_payment', key(tag, 'draft'), reason, {
      invoiceType: doc.schemaName,
      invoice: doc.name,
      amount,
      date,
      ...extra,
    });
    const name = draft.result.payment.name;
    if (reject) {
      const id = await rejectCase({ ...doc, schemaName: 'Payment', name, tag, total: amount }, reject);
      rejected.push({ schemaName: 'Payment', name, approvalId: id });
      return null;
    }

    const { res, approvalId } = await approveAndPost('Payment', name, tag, {
      total: amount,
      why: `${reason} Draft ${name} for ${amount}.`,
      kind,
    });
    payments.push({
      name,
      side: doc.side,
      paymentType: res.result.payment.paymentType,
      invoice: doc.name,
      amount,
      date,
      kind: step,
      approvalId,
      outstandingAfter: res.result.invoice.outstandingAfter,
    });
    return res;
  }

  // Amounts are the exact stored outstanding amounts reported by the tools
  // (submit_document's outstandingAmount; a balance is the partial payment's
  // outstandingAfter), so a re-run sends identical requests.
  async function payPlan(posted, plan, label) {
    const pool = [...posted];
    const chosen = [];
    for (const kind of plan) {
      if (!pool.length) break;
      chosen.push({ doc: pool.splice(Math.floor(rand() * pool.length), 1)[0], kind });
    }
    for (const [i, { doc, kind }] of chosen.entries()) {
      doc.paidKind = kind;
      const outstanding = doc.outstandingAtSubmit;
      const payDay = doc.day + randInt(1, 6);
      const who = label === 'sales' ? `Customer ${doc.party} paid` : `Paid supplier ${doc.party} for`;
      const approverKind = i % 4 === 3 ? 'delegate' : 'human';
      if (kind === 'reject-then-full') {
        await pay(doc, 'pay-dup', outstanding, payDay, `${who} ${doc.name} in full.`, {
          reject: `Duplicate: ${doc.name} is already scheduled in the bank run; do not pay twice.`,
        });
        await pay(doc, 'pay-full', outstanding, payDay + 1, `${who} ${doc.name} in full (bank run).`, { kind: approverKind });
      } else if (kind === 'full') {
        await pay(doc, 'pay-full', outstanding, payDay, `${who} ${doc.name} in full.`, { kind: approverKind });
      } else {
        const pct = BigInt(randInt(30, 70));
        const part = floorCents((toUnits(outstanding) * pct) / 100n);
        const first = await pay(doc, 'pay-partial', fromUnits(part), payDay, `${who} part of ${doc.name} (${pct}%).`, { kind: approverKind });
        if (kind === 'partial-then-full') {
          const balance = first.result.invoice.outstandingAfter;
          await pay(doc, 'pay-balance', balance, payDay + 2, `${who} the balance of ${doc.name}.`, { kind: approverKind });
        }
      }
    }
  }

  const rep = (n, k) => Array(n).fill(k);
  await payPlan(salesOut.toPost, [...rep(12, 'full'), ...rep(6, 'partial'), ...rep(2, 'partial-then-full')], 'sales');
  await payPlan(billsOut.toPost, ['reject-then-full', ...rep(4, 'full'), ...rep(3, 'partial'), ...rep(2, 'partial-then-full')], 'purchase');

  /* credit notes (scenario v3): sales full, by line, against a partly paid
     invoice; one purchase debit note by line. Each goes through approval. */
  const creditNotes = [];
  async function creditNote(doc, step, lines, reason) {
    const tag = `${doc.tag}:${step}`;
    const date = dayDate(Math.min(daysInMonth, doc.day + randInt(3, 8)));
    const draft = await write('create_draft_credit_note', key(tag, 'draft'), reason, {
      invoiceType: doc.schemaName,
      invoice: doc.name,
      date,
      ...(lines ? { lines } : {}),
    });
    const note = draft.result;
    const { res, approvalId } = await approveAndPost(doc.schemaName, note.name, tag, {
      total: note.grandTotal,
      why: `${reason} Credit note ${note.name} for ${note.grandTotal}.`,
    });
    creditNotes.push({
      schemaName: doc.schemaName,
      side: doc.side,
      name: note.name,
      returnAgainst: doc.name,
      kind: lines ? 'partial' : 'full',
      against: doc.paidKind ?? 'unpaid',
      date,
      grandTotal: res.result.grandTotal,
      netTotal: res.result.netTotal,
      taxes: res.result.taxes,
      status: res.result.status,
      approvalId,
    });
  }

  // One line returned in part: half its quantity (at least 1, less than all
  // of it), or the whole of one line of a multi-line invoice.
  const partOf = (doc) => {
    const line = doc.lines.find((l) => l.quantity >= 2) ?? doc.lines[0];
    const quantity = line.quantity >= 2 ? Math.floor(line.quantity / 2) : line.quantity;
    return doc.lines.length > 1 || quantity < line.quantity ? [{ item: line.item, quantity }] : null;
  };
  const unpaid = (docs) => docs.filter((d) => !d.paidKind);
  const salesUnpaid = unpaid(salesOut.toPost);
  const fullDoc = salesUnpaid[0];
  const partDoc = salesUnpaid.slice(1).find((d) => partOf(d));
  const partlyPaid = salesOut.toPost.find((d) => d.paidKind === 'partial' && partOf(d));
  const billDoc = unpaid(billsOut.toPost).find((d) => partOf(d));
  if (!fullDoc || !partDoc || !partlyPaid || !billDoc) throw new Error('scenario: no invoice fits a credit-note case');

  await creditNote(fullDoc, 'cn-full', null, `${fullDoc.party} returned everything on ${fullDoc.name}; credit the full invoice.`);
  await creditNote(partDoc, 'cn-part', partOf(partDoc), `${partDoc.party} returned part of ${partDoc.name}; credit the returned goods.`);
  await creditNote(partlyPaid, 'cn-part', partOf(partlyPaid), `${partlyPaid.party} returned part of ${partlyPaid.name}, which is partly paid; credit the returned goods.`);
  await creditNote(billDoc, 'dn-part', partOf(billDoc), `Returned part of ${billDoc.name} to ${billDoc.party}; record their debit note.`);

  /* close-out reads */
  const fromDate = `${MONTH}-01`;
  const toDate = dayDate(daysInMonth);
  const receivables = (await call('list_outstanding_invoices', {})).result;
  const payables = (await call('list_outstanding_purchase_invoices', {})).result;
  const tb = (await call('get_trial_balance', { fromDate, toDate })).result;
  const allApprovals = (await approverHttp('GET', '/api/approvals?limit=1000')).approvals;

  const customerPayments = payments.filter((p) => p.side === 'sales');
  const supplierPayments = payments.filter((p) => p.side === 'purchase');
  const summary = {
    baseUrl: BASE,
    month: MONTH,
    seed: SEED,
    agentId: AGENT,
    replayRun,
    period: { fromDate, toDate },
    counts: {
      customers: customers.length,
      suppliers: suppliers.length,
      items: items.length,
      invoicesSubmitted: salesOut.toPost.length,
      purchaseInvoicesSubmitted: billsOut.toPost.length,
      customerPayments: customerPayments.length,
      customerPartialPayments: customerPayments.filter((p) => p.kind === 'pay-partial').length,
      supplierPayments: supplierPayments.length,
      supplierPartialPayments: supplierPayments.filter((p) => p.kind === 'pay-partial').length,
      draftsNeverRequested: salesOut.drafts.length + billsOut.drafts.length,
      rejected: rejected.length,
      staleThenReapproved: stale.length,
      salesCreditNotes: creditNotes.filter((c) => c.side === 'sales').length,
      purchaseCreditNotes: creditNotes.filter((c) => c.side === 'purchase').length,
      partialCreditNotes: creditNotes.filter((c) => c.kind === 'partial').length,
      // Spike 01 names, kept for existing checks:
      invoicesCreated: sales.length,
      payments: customerPayments.length,
      partialPayments: customerPayments.filter((p) => p.kind === 'pay-partial').length,
    },
    approvals: {
      ...approvals,
      byStatus: allApprovals.reduce((m, a) => ((m[a.effectiveStatus] = (m[a.effectiveStatus] ?? 0) + 1), m), {}),
    },
    http: stats,
    approver: approverStats,
    probes,
    stale,
    rejected,
    draftInvoices: [...salesOut.drafts, ...billsOut.drafts].map((d) => d.name).concat(rejected.map((r) => r.name)),
    submittedInvoices: salesOut.toPost.map((i) => i.name),
    submittedPurchaseInvoices: billsOut.toPost.map((i) => i.name),
    payments,
    creditNotes,
    outstanding: { count: receivables.count, totalOutstanding: receivables.totalOutstanding },
    outstandingPurchases: { count: payables.count, totalOutstanding: payables.totalOutstanding },
    trialBalance: { totals: tb.totals, balanced: tb.balanced, rootTypeTotals: tb.rootTypeTotals },
  };

  const json = JSON.stringify(summary, null, 2);
  if (OUT) fs.writeFileSync(OUT, json);
  console.log(json);
  const c = summary.counts;
  log(
    `[scenario] done: sales ${c.invoicesSubmitted} posted, purchases ${c.purchaseInvoicesSubmitted} posted, customer payments ${c.customerPayments} (${c.customerPartialPayments} partial), supplier payments ${c.supplierPayments} (${c.supplierPartialPayments} partial); rejected ${c.rejected}, stale→re-approved ${c.staleThenReapproved}, never requested ${c.draftsNeverRequested}; probes ${probes.filter((p) => p.ok).length}/${probes.length} ok; writes ${stats.writes} (created ${stats.created}, replayed ${stats.replayed}); approver decisions ${approverStats.decisions} (replayed ${approverStats.replayed}); TB balanced=${tb.balanced}`
  );
}

main().catch((err) => {
  console.error(`[scenario] FAILED: ${err.message}`);
  if (err.body) console.error(JSON.stringify(err.body, null, 2));
  process.exit(1);
});
