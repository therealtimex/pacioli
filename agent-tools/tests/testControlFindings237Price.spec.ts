/**
 * Issue 237 round 2: PRICE_CREEP (spec 04 §4.8; worked example 6.3;
 * acceptance check 6; PLAN-237 §1's currency pin).
 *
 * - Company U (United States, USD): Supplier M's "Copy paper case" at
 *   38.00, 42.00, 42.00, 43.00, then 47.50 × 20 on 2026-12-02: JUMP 13.1%
 *   (impact 110.00) and DRIFT 25.0% (impact 190.00). The 2027-01-15 line
 *   at 46.00 gives nothing (JUMP 7.0%, DRIFT 9.5% over a 309-day history).
 * - Supplier L (CAD): its own series; the bill stores rate 60.00 in CAD,
 *   not in USD (the pin: if it fails, the rule moves to company currency).
 * - The draft answer and the approval view carry the finding; a cancel
 *   resolves it.
 * - A model-level check: the net unit price equals the model's
 *   getDiscountedTotalBeforeTaxation ÷ quantity, with a per-unit discount,
 *   a percent discount, and a bill that discounts after tax.
 *
 * Its own clock: every date here is in the company's past.
 * Synthetic company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { discountedBeforeTax, fracString } from '../controls/prices';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
// Last: the models load through server/core first (a cycle otherwise).
import { getDiscountedTotalBeforeTaxation } from 'models/baseModels/InvoiceItem/InvoiceItem';

pinClock('2027-01-20T10:00:00-08:00');
const LOADED = {
  Date: globalThis.Date,
  env: Object.fromEntries(
    ['PACIOLI_TEST_NOW', 'PACIOLI_TEST_CLOCK_OFFSET', 'NODE_OPTIONS'].map(
      (k) => [k, process.env[k]]
    )
  ),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-237-price-creep';
const PI = 'PurchaseInvoice';
const PAPER = 'Copy paper case';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `t237p-${tool}-${++seq}`,
    agentId: 't237-agent',
    reason: '237 r2 price test',
    ...input,
  });
const log = (fromDate: string, toDate: string, extra = {}) =>
  read('get_control_findings', { fromDate, toDate, ...extra });

async function approve(schemaName: string, name: string, action?: string) {
  const req = await write('request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  return req.approval;
}
const bill = (
  party: string,
  date: string,
  rate: string,
  quantity: number,
  extra: Record<string, unknown> = {}
) =>
  write('create_draft_purchase_invoice', {
    party,
    date,
    items: [{ item: PAPER, quantity, rate, tax: null }],
    ...extra,
  });
async function posted(
  party: string,
  date: string,
  rate: string,
  quantity: number,
  extra: Record<string, unknown> = {}
) {
  const b = await bill(party, date, rate, quantity, extra);
  await approve(PI, b.name);
  await write('submit_document', { schemaName: PI, name: b.name });
  return b.name as string;
}
const approvalView = async (id: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval;

const names: Record<string, string> = {};

test('setup: company U, Supplier M (USD) and L (CAD), copy paper', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Union Print Shop',
    fiscalYearStart: '2025-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Supplier M', role: 'Supplier' });
  await write('create_party', {
    name: 'Supplier L',
    role: 'Supplier',
    currency: 'CAD',
  });
  await write('create_item', {
    name: PAPER,
    for: 'Purchases',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  for (const [date, rate] of [
    ['2025-12-10', '38.00'],
    ['2026-03-12', '42.00'],
    ['2026-06-11', '42.00'],
    ['2026-09-10', '43.00'],
  ])
    await posted('Supplier M', date, rate, 10);
  t.pass('four earlier bills');
});

test('check 6: the draft of 2026-12-02 warns: JUMP and DRIFT; nothing is refused', async (t) => {
  const draft = await bill('Supplier M', '2026-12-02', '47.50', 20);
  names.dec = draft.name;
  t.deepEqual(
    draft.controlFindings?.map((f: Any) => f.rule),
    ['PRICE_CREEP'],
    'the draft answer carries the finding'
  );
  const req = await approve(PI, draft.name);
  const view = await approvalView(req.id);
  t.deepEqual(
    view.controlFindings?.map((f: Any) => f.rule),
    ['PRICE_CREEP'],
    'and the approval view'
  );
  // Product/UX 237 r3b S2-1: a draft's line carries its figures (the page
  // lists the bill only once posted).
  t.deepEqual(
    view.controlFindings?.[0]?.draft,
    {
      price: {
        item: PAPER,
        party: 'Supplier M',
        currency: 'USD',
        price: '47.50',
        baseline: '42.00',
        risePercent: '13.1',
        reason: 'JUMP',
      },
    },
    'r3b: the draft’s price, the recent price and the rise'
  );
  await write('submit_document', { schemaName: PI, name: draft.name });
  t.equal(
    (await approvalView(req.id)).controlFindings?.[0]?.draft,
    undefined,
    'r3b: posted, no figures (the page has its line)'
  );
  const dec = await log('2026-12-01', '2026-12-31', { rules: ['PRICE_CREEP'] });
  t.equal(dec.findings.length, 1, 'one finding');
  const f = dec.findings[0];
  t.deepEqual(
    [f.subject[0].name, f.facts.item, f.facts.currency, f.facts.price],
    [draft.name, PAPER, 'USD', '47.50'],
    'the line, its item, currency and net unit price'
  );
  t.deepEqual(
    f.facts.reasons.map((r: Any) => [
      r.reason,
      r.baseline,
      r.risePercent,
      r.impact,
    ]),
    [
      ['JUMP', '42.00', '13.1', '110.00'],
      ['DRIFT', '38.00', '25.0', '190.00'],
    ],
    '6.3: JUMP 13.1% (110.00) and DRIFT 25.0% (190.00)'
  );
  t.deepEqual(
    [
      f.facts.reasons[0].previous.map((p: Any) => p.price),
      f.facts.reasons[1].since.date,
      f.facts.reasons[1].days,
    ],
    [['42.00', '42.00', '43.00'], '2025-12-10', 357],
    'JUMP over the previous three; DRIFT since 2025-12-10, 357 days back'
  );
  t.ok(
    f.reason.en.includes('13.1%') && f.reason.vi.includes('25.0%'),
    `the owner's sentence: ${f.reason.en}`
  );
  t.deepEqual(
    dec.population.purchaseInvoiceLines,
    { examined: 1 },
    'December: one line examined'
  );
  t.end();
});

test('check 6: Supplier L’s CAD bill is its own series; the bill stores CAD 60.00 (the pin)', async (t) => {
  names.cad = await posted('Supplier L', '2026-12-09', '60.00', 10, {
    exchangeRate: '0.73',
  });
  const [row] = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['rate'],
    filters: { parent: names.cad },
  })) as Any[];
  t.equal(
    fyo.pesa(row.rate).round(2),
    '60.00',
    'rate is stored in the bill’s currency (CAD 60.00, not USD 43.80)'
  );
  const dec = await log('2026-12-01', '2026-12-31', {
    rules: ['PRICE_CREEP'],
    status: 'all',
  });
  t.deepEqual(
    dec.findings.map((f: Any) => [f.subject[0].name, f.facts.currency]),
    [[names.dec, 'USD']],
    'no finding for the CAD line (one price); the USD finding unchanged'
  );
  t.deepEqual(
    dec.findings[0].facts.reasons.map((r: Any) => r.risePercent),
    ['13.1', '25.0'],
    'the USD series is unchanged'
  );
  t.end();
});

test('check 6: the 2027-01-15 line at 46.00 gives nothing (JUMP 7.0%, DRIFT 9.5%)', async (t) => {
  const jan = await posted('Supplier M', '2027-01-15', '46.00', 10);
  const out = await log('2027-01-01', '2027-01-31', {
    rules: ['PRICE_CREEP'],
    status: 'all',
  });
  t.deepEqual(out.findings, [], 'no finding');
  t.deepEqual(
    out.population.purchaseInvoiceLines,
    { examined: 1 },
    'its line was examined'
  );
  const dec = await log('2026-12-01', '2026-12-31', { rules: ['PRICE_CREEP'] });
  t.equal(
    dec.findings[0].fingerprint,
    (await log('2026-12-01', '2026-12-31', { rules: ['PRICE_CREEP'] }))
      .findings[0].fingerprint,
    'December’s finding is the same (the January line only looks back)'
  );
  names.jan = jan;
  t.end();
});

test('the edges: 10% exactly is no jump; a 20% rise over 124 days is no drift (180 days)', async (t) => {
  await write('create_party', { name: 'Supplier K', role: 'Supplier' });
  const k: string[] = [];
  for (const [date, rate] of [
    ['2026-04-01', '100.00'],
    ['2026-05-01', '105.00'], // 5% over 100
    ['2026-06-01', '110.00'], // 7.3% over the median 102.50
    ['2026-07-01', '115.00'], // 9.5% over 105
    ['2026-08-03', '120.00'], // 9.1% over 110; 20% over 100, 124 days on
    ['2026-08-20', '126.50'], // exactly 10% over the median 115
  ])
    k.push(await posted('Supplier K', date, rate, 4));
  const out = await log('2026-04-01', '2026-08-31', {
    rules: ['PRICE_CREEP'],
    status: 'all',
  });
  t.deepEqual(out.findings, [], 'none of the six');
  t.deepEqual(
    out.population.purchaseInvoiceLines,
    { examined: 7 },
    'seven lines examined (K’s six and M’s of 11 June)'
  );
  t.end();
});

test('a two-month read: the January line still looks back 365 days from its own date', async (t) => {
  const out = await log('2026-12-01', '2027-01-31', { rules: ['PRICE_CREEP'] });
  t.deepEqual(
    out.findings.map((f: Any) => f.subject[0].name),
    [names.dec],
    'December’s finding only: January’s 38.00 of 2025-12-10 is 401 days back'
  );
  t.end();
});

test('a cancel resolves it', async (t) => {
  const before = await log('2026-12-01', '2026-12-31', {
    rules: ['PRICE_CREEP'],
  });
  await approve(PI, names.dec, 'cancel');
  await write('cancel_document', { schemaName: PI, name: names.dec });
  const after = await log('2026-12-01', '2026-12-31', {
    rules: ['PRICE_CREEP'],
    status: 'all',
  });
  t.deepEqual(
    after.findings.map((f: Any) => [
      f.status,
      f.fingerprint,
      f.resolvedBy?.[0]?.name,
    ]),
    [['resolved', before.findings[0].fingerprint, names.dec]],
    'resolved, the same fingerprint, naming the cancelled bill'
  );
  t.deepEqual(
    after.counts.PRICE_CREEP,
    { open: 0, dismissed: 0, resolved: 1 },
    'counted resolved'
  );
  t.end();
});

test('model level: the net unit price is getDiscountedTotalBeforeTaxation ÷ quantity', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync('enableDiscounting', true);
  const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
    [
      'a per-unit discount',
      {},
      { setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa('2.25') },
    ],
    ['a percent discount', {}, { itemDiscountPercent: 12.5 }],
    [
      'a bill that discounts after tax',
      { discountAfterTax: true },
      { itemDiscountPercent: 10 },
    ],
  ];
  for (const [label, head, line] of cases) {
    const doc = fyo.doc.getNewDoc(PI, {
      party: 'Supplier M',
      date: '2027-01-18',
      ...head,
    });
    await doc.append('items', {
      item: PAPER,
      quantity: 7,
      rate: fyo.pesa('41.30'),
      ...line,
    });
    await doc.sync();
    const [row] = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
      fields: [
        'rate',
        'quantity',
        'setItemDiscountAmount',
        'itemDiscountAmount',
        'itemDiscountPercent',
      ],
      filters: { parent: doc.name as string },
    })) as Any[];
    const model = getDiscountedTotalBeforeTaxation(
      fyo.pesa(row.rate),
      Number(row.quantity),
      fyo.pesa(row.itemDiscountAmount ?? 0),
      Number(row.itemDiscountPercent ?? 0),
      !!Number(row.setItemDiscountAmount)
    );
    const mine = discountedBeforeTax(row);
    t.equal(
      fracString(mine, 6),
      model.round(6),
      `${label}: ${fracString(mine, 6)} (unit ${fracString(
        { n: mine.n, d: mine.d * 7n },
        4
      )})`
    );
    await doc.delete();
  }
  t.end();
});

test('teardown', async (t) => {
  await fyo.close();
  globalThis.Date = LOADED.Date;
  for (const [k, v] of Object.entries(LOADED.env))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
