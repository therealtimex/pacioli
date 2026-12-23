/**
 * core2 r169b (#90, plan-core2-r169 piece 1): a sales invoice line names a
 * donor restriction, as a journal line does. Its income row carries it; the
 * receivable row doesn't. The checks are the journal's, at save, at the
 * request and at posting. A purchase line naming one is refused (Q1).
 *
 * Discounts (the lead's (A), narrowed by Product/UX words-core2-r169b;
 * core-dev's answer-core2-r169b-discount): outside Vietnam every discount
 * posts to the discount account with no restriction, so the invoice's
 * discount is refused when any line is restricted, and a restricted line's
 * own (a pricing rule's too); an unrestricted line's own discount is not.
 * A loyalty redemption on such an invoice is refused.
 *
 * core-dev's asks: (a) the content names the restriction only when set;
 * (b) a restriction changed after the request reads stale; (c) a full and
 * a partial return against what is left (RESTRICTION_EXCEEDED), and the
 * credit note keeps the line's restriction. Cancel as for a journal entry.
 * verifier-2's r169c probe: a gift posted then cancelled leaves the
 * restriction listed as Open.
 *
 * Synthetic company only (rule 9).
 */
import { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { postingContent } from 'models/posting/postingContent';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError, toAgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-restrictedinvoice169b-01';

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `r169b-${tool}-${++seq}`,
  agentId: 'restricted-invoice-agent',
  reason: 'restricted invoice lines (synthetic)',
  ...input,
});
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
async function refusedTool(tool: string, input: Record<string, unknown>) {
  try {
    await invokeAgentTool(fyo, tool, writeInput(tool, input));
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool} was not refused`);
}
/** A refused core call: its code and words. */
/** core2 r172: just these keys of a refusal's details. */
function pick(d: unknown, keys: string[]) {
  const o = (d ?? {}) as Record<string, unknown>;
  return Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));
}
async function refused(f: () => Promise<unknown>) {
  try {
    await f();
  } catch (e) {
    const err = e as Any;
    return {
      code: String(err.code ?? err.name),
      message: String(err.message),
      field: err.field ?? null,
      err: e,
    };
  }
  return null;
}
const HUMAN = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

const SI = 'SalesInvoice';
async function approveOne(schemaName: string, name: string, action?: 'cancel') {
  const req = await write('request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(fyo, req.approval.id, HUMAN, APPROVER_TOKEN);
  return req.approval;
}
async function submit(schemaName: string, name: string) {
  try {
    await write('submit_document', { schemaName, name });
    return 'posted';
  } catch (e) {
    return e instanceof AgentToolError ? e.code : String(e);
  }
}
async function postJournals(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(fyo, req.batch.id, HUMAN, APPROVER_TOKEN);
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== names.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
}
const getDoc = (schemaName: string, name: string) =>
  fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
/** Sets fields on line `i` of a draft (an edit outside the tools) and saves. */
async function setLine(
  schemaName: string,
  name: string,
  i: number,
  values: Record<string, unknown>
) {
  const doc = await getDoc(schemaName, name);
  const row = ((doc as Any).items as Doc[])[i];
  for (const [k, v] of Object.entries(values)) await row.set(k, v as never);
  await doc.sync();
}
async function ledger(name: string) {
  return (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'donorRestriction'],
      filters: { referenceName: name, reverted: false },
    })) as Any[]
  )
    .map((r) => [
      r.account,
      Number(r.debit).toFixed(2),
      Number(r.credit).toFixed(2),
      r.donorRestriction ?? null,
    ])
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}
const restriction = async (name: string) =>
  (
    (await read('list_donor_restrictions', { status: 'all' }))
      .restrictions as Any[]
  ).find((r) => r.name === name);

const byNumber = new Map<string, string>();
const acc = (n: string) => byNumber.get(n)!;
let bank = '';
let ticketIncome = '';
let expense = '';
const CAMP = 'Summer camp (synthetic)';
const LIBRARY = 'Library fund (synthetic)';
const GALA = 'Gala (synthetic)';
const OLD = 'Old roof (synthetic)';
const FRESH = 'Choir robes (synthetic)';
const DONOR = 'Hill Family (synthetic)';
const LOYAL = 'Member Circle (synthetic)';

/** A sales invoice draft of `lines` [item, quantity, rate]; restrictions set after. */
async function invoice(
  date: string,
  lines: [string, number, string][],
  more: Record<string, unknown> = {},
  party = DONOR
) {
  const out = await write('create_draft_sales_invoice', {
    party,
    date,
    items: lines.map(([item, quantity, rate]) => ({
      item,
      quantity,
      rate,
      tax: null,
    })),
    ...more,
  });
  return out.name as string;
}
/** A one-line gift invoice naming `r`, saved. */
async function gift(date: string, quantity: number, rate: string, r?: string) {
  const name = await invoice(date, [['Gift', quantity, rate]]);
  if (r) await setLine(SI, name, 0, { donorRestriction: r });
  return name;
}

test('setup: Oak Lane Arts (synthetic) on the us-nonprofit chart; restrictions, a donor, items; discounting on', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Oak Lane Arts (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'rootType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (Number(r.isGroup)) continue;
    if (r.accountType === 'Bank') bank = r.name;
    if (
      r.rootType === 'Income' &&
      !['4110', '4800', '4930'].includes(String(r.accountNumber)) &&
      !ticketIncome
    )
      ticketIncome = r.name;
    if (r.rootType === 'Expense' && !r.accountType && !expense)
      expense = r.name;
  }
  for (const name of [CAMP, LIBRARY, GALA, OLD, FRESH])
    await write('create_donor_restriction', { name, purpose: `For ${name}` });
  const old = await getDoc('DonorRestriction', OLD);
  await old.setAndSync({ disabled: true });
  await write('create_party', {
    name: DONOR,
    role: 'Customer',
    defaultAccount: acc('1150'),
  });
  await write('create_party', {
    name: LOYAL,
    role: 'Customer',
    defaultAccount: acc('1110'),
  });
  await write('create_party', {
    name: 'Print Shop (synthetic)',
    role: 'Supplier',
  });
  for (const [name, income] of [
    ['Gift', acc('4110')],
    ['Pledge gift', acc('4110')],
    ['Gala ticket', ticketIncome],
    ['Raffle ticket', ticketIncome],
  ])
    await write('create_item', {
      name,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: expense,
      tax: null,
    });
  await write('create_item', {
    name: 'Programs',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: expense,
    tax: null,
  });
  const settings = await getDoc('AccountingSettings', 'AccountingSettings');
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: acc('4930'),
  });
  t.ok(
    acc('4110') && acc('4930') && ticketIncome && expense,
    `4110 ${acc('4110')}, 4930 ${acc('4930')}, ticket ${ticketIncome}`
  );
  t.end();
});

let campGift = '';

test('a gift by invoice: the 4110 row names the restriction, the receivable row none; Received equals the line', async (t) => {
  campGift = await gift('2026-03-02', 1, '1000.00', CAMP);
  const approval = await approveOne(SI, campGift);
  t.deepEqual(
    (approval.posting as Any[]).map((r) => [
      r.account,
      'donorRestriction' in r ? r.donorRestriction : 'none',
    ]),
    [
      [acc('4110'), CAMP],
      [acc('1150'), 'none'],
    ].sort((a, b) => a[0].localeCompare(b[0])),
    'the stored posting: only the income row names it'
  );
  t.equal(await submit(SI, campGift), 'posted');
  t.deepEqual((await ledger(campGift)).map((r) => r[3]).sort(), [CAMP, null]);
  const r = await restriction(CAMP);
  t.deepEqual([r.contributed, r.left], ['1000.00', '1000.00']);
  t.end();
});

test("(a): the content names the line's restriction only when set; an invoice naming none has no key (hashes as before)", async (t) => {
  const plain = await invoice('2026-03-03', [['Gift', 1, '40.00']]);
  const named = await gift('2026-03-03', 1, '40.00', LIBRARY);
  const items = async (n: string) =>
    (postingContent(await getDoc(SI, n)) as Any).items as Any[];
  t.deepEqual(
    [
      (await items(plain)).some((l) => 'donorRestriction' in l),
      (await items(named))[0].donorRestriction,
    ],
    [false, LIBRARY]
  );
  const req = await write('request_approval', { schemaName: SI, name: plain });
  t.notOk(
    (req.approval.posting as Any[]).some((r) => 'donorRestriction' in r),
    'no restriction key on any posting row'
  );
  t.end();
});

test('(b): a restriction switched after the approval: APPROVAL_STALE, nothing posts; switched back, it posts', async (t) => {
  const g = await gift('2026-03-04', 1, '100.00', CAMP);
  await approveOne(SI, g);
  await setLine(SI, g, 0, { donorRestriction: LIBRARY });
  t.deepEqual(
    [await submit(SI, g), await ledger(g)],
    ['APPROVAL_STALE', []],
    'CAMP → LIBRARY: stale, no ledger rows'
  );
  await setLine(SI, g, 0, { donorRestriction: CAMP });
  t.equal(await submit(SI, g), 'posted', 'back to CAMP, as approved');
  t.end();
});

test("Q1 and the journal's checks: a purchase line, a retired restriction", async (t) => {
  const bill = (
    await write('create_draft_purchase_invoice', {
      party: 'Print Shop (synthetic)',
      date: '2026-03-05',
      items: [{ item: 'Programs', quantity: 1, rate: '80.00', tax: null }],
    })
  ).name as string;
  const p = await refused(() =>
    setLine('PurchaseInvoice', bill, 0, { donorRestriction: CAMP })
  );
  const programs = String(
    ((await getDoc('PurchaseInvoice', bill)) as Any).items[0].account
  );
  // core2 r169d: Product/UX's words-core2-r169d (2), with the tail.
  t.deepEqual(
    [p?.code, p?.message],
    [
      'RESTRICTION_NOT_ALLOWED',
      `Line 1 (${programs}) is a purchase line: only a sales line on an income account can name a donor restriction ("${CAMP}"). Remove the restriction from the line. Nothing was saved.`,
    ]
  );
  // Even on an income account, a purchase line can't name one (Q1).
  const q = await refused(() =>
    setLine('PurchaseInvoice', bill, 0, {
      account: acc('4110'),
      donorRestriction: CAMP,
    })
  );
  t.deepEqual(
    [q?.code, q?.field],
    ['RESTRICTION_NOT_ALLOWED', 'donorRestriction'],
    q?.message
  );
  const g = await invoice('2026-03-05', [['Gift', 1, '10.00']]);
  // core2 r169d: a sales line off income (an edited line, an imported
  // item; core-dev): its own opening and way out.
  const off = await refused(() =>
    setLine(SI, g, 0, { account: acc('2400'), donorRestriction: CAMP })
  );
  t.deepEqual(
    [off?.code, off?.message],
    [
      'RESTRICTION_NOT_ALLOWED',
      `Line 1 (${acc(
        '2400'
      )}) isn't on an income account: only a sales line on an income account can name a donor restriction ("${CAMP}"). Remove the restriction, or put the line on an income account. Nothing was saved.`,
    ]
  );
  // core2 r172 (ui-dev's W1 S4): its account in the details, name and
  // number apart, so the page names it ("2400 - …") without parsing.
  t.deepEqual(
    pick(toAgentToolError(off?.err).details, [
      'reason',
      'restriction',
      'account',
      'accountNumber',
    ]),
    {
      reason: 'RESTRICTION_NOT_ALLOWED',
      restriction: CAMP,
      account: acc('2400'),
      accountNumber: '2400',
    },
    'the account, name and number'
  );
  t.notOk(
    'account' in (toAgentToolError(p?.err).details ?? {}),
    'a purchase line: no account in the details'
  );
  const r = await refused(() => setLine(SI, g, 0, { donorRestriction: OLD }));
  t.deepEqual(
    [r?.code, r?.message],
    [
      'RESTRICTION_DISABLED',
      `Line 1 (${acc(
        '4110'
      )}): donor restriction "${OLD}" is retired, so no new gift can name it. If this gift is for the same purpose, bring "${OLD}" back first; otherwise name the restriction the donor gave it for. Nothing was saved.`,
    ]
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Discounts and loyalty                                               */
/* ------------------------------------------------------------------ */

const INVOICE_WORDS =
  "This invoice has a line with a donor restriction, so it can't take a discount on the whole invoice: the restriction would record more than was given. Remove that discount, enter each restricted line at the amount actually given, and put any discount on the other lines.";

test("the invoice's discount with a restricted line: refused at save, Product/UX's words", async (t) => {
  const g = await gift('2026-03-10', 1, '200.00', CAMP);
  const doc = await getDoc(SI, g);
  await doc.set('discountPercent', 10);
  const e = await refused(() => doc.sync());
  t.deepEqual(
    [e?.code, e?.message, e?.field],
    [
      'RESTRICTION_NOT_ALLOWED',
      `${INVOICE_WORDS} Nothing was saved.`,
      'discountPercent',
    ]
  );
  t.end();
});

test("the invoice's discount stored outside the tools: refused at the request, naming the field; nothing requested", async (t) => {
  const g = await gift('2026-03-10', 1, '200.00', CAMP);
  await fyo.db.update(SI, { name: g, discountPercent: 10 } as Any);
  const e = await refusedTool('request_approval', { schemaName: SI, name: g });
  t.deepEqual(
    [
      e.code,
      e.details?.coreCode,
      e.details?.line,
      e.message.includes(INVOICE_WORDS),
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      'RESTRICTION_NOT_ALLOWED',
      'discountPercent',
      true,
    ],
    e.message
  );
  t.notOk(
    e.message.includes('Nothing was saved.'),
    'the request has its own tail'
  );
  t.end();
});

test("a restricted line's own discount: refused, naming the line, its account and its restriction", async (t) => {
  const g = await gift('2026-03-11', 1, '300.00', CAMP);
  const e = await refused(() => setLine(SI, g, 0, { itemDiscountPercent: 10 }));
  t.deepEqual(
    [e?.code, e?.message, e?.field],
    [
      'RESTRICTION_NOT_ALLOWED',
      `Line 1 (${acc(
        '4110'
      )}) has the donor restriction “${CAMP}”, so it can't take a discount: the restriction would record more than was given. Remove the discount and enter the line at the amount actually given. Nothing was saved.`,
      'itemDiscountPercent',
    ]
  );
  t.end();
});

test('two restricted lines with discounts: the plural', async (t) => {
  const g = await invoice('2026-03-11', [
    ['Gala ticket', 1, '50.00'],
    ['Gift', 1, '300.00'],
    ['Raffle ticket', 1, '50.00'],
    ['Pledge gift', 1, '200.00'],
  ]);
  await setLine(SI, g, 1, { donorRestriction: CAMP });
  await setLine(SI, g, 3, { donorRestriction: LIBRARY });
  const doc = await getDoc(SI, g);
  const items = (doc as Any).items as Doc[];
  await items[1].set('itemDiscountPercent', 5);
  await items[3].set('itemDiscountPercent', 5);
  const e = await refused(() => doc.sync());
  t.equal(
    e?.message,
    "Lines 2 and 4 have donor restrictions, so they can't take discounts: the restrictions would record more than was given. Remove the discounts and enter the lines at the amounts actually given. Nothing was saved."
  );
  t.end();
});

test("a pricing rule's discount on a restricted line: refused (the amount, not the fields)", async (t) => {
  const settings = await getDoc('AccountingSettings', 'AccountingSettings');
  await settings.setAndSync({ enablePricingRule: true });
  await write('create_pricing_rule', {
    title: 'Pledge match 10% (synthetic)',
    items: [{ item: 'Pledge gift' }],
    discount: { kind: 'percentage', value: '10' },
  });
  const g = await invoice('2026-03-12', [['Pledge gift', 1, '500.00']]);
  t.equal(
    Number(((await getDoc(SI, g)) as Any).items[0].itemDiscountPercent),
    10,
    "the core applied the rule's 10% to the line"
  );
  const e = await refused(() => setLine(SI, g, 0, { donorRestriction: CAMP }));
  t.deepEqual(
    [
      e?.code,
      e?.message.startsWith(
        `Line 1 (${acc('4110')}) has the donor restriction`
      ),
    ],
    ['RESTRICTION_NOT_ALLOWED', true],
    e?.message
  );
  t.end();
});

test("the gala ticket's early-bird discount beside a restricted gift: posts; the gift's row names it at the gift, the discount row none", async (t) => {
  const before = (await restriction(GALA)).contributed;
  const g = await invoice('2026-03-13', [
    ['Gala ticket', 2, '100.00'],
    ['Gift', 1, '250.00'],
  ]);
  await setLine(SI, g, 1, { donorRestriction: GALA });
  await setLine(SI, g, 0, { itemDiscountPercent: 20 });
  await approveOne(SI, g);
  t.equal(await submit(SI, g), 'posted');
  const rows = await ledger(g);
  t.deepEqual(
    rows.filter((r) => r[0] === acc('4110') || r[0] === acc('4930')),
    [
      [acc('4110'), '0.00', '250.00', GALA],
      [acc('4930'), '40.00', '0.00', null],
    ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    'the gift at 250 naming GALA; the 40 discount with no restriction'
  );
  t.deepEqual(
    [before, (await restriction(GALA)).contributed],
    ['0.00', '250.00']
  );
  t.end();
});

test('loyalty: points redeemed on an invoice with a restricted line are refused; an unrestricted one redeems as before', async (t) => {
  await write('create_loyalty_program', {
    name: 'Friends (synthetic)',
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Friend', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.01,
    expiryDays: 365,
    expenseAccount: expense,
  });
  await write('set_customer_loyalty_program', {
    party: LOYAL,
    program: 'Friends (synthetic)',
  });
  const earn = await invoice(
    '2026-03-14',
    [['Gala ticket', 1, '500.00']],
    {},
    LOYAL
  );
  await approveOne(SI, earn);
  t.equal(await submit(SI, earn), 'posted', 'earns 500 points');
  const redeem = await invoice(
    '2026-03-15',
    [['Gift', 1, '100.00']],
    { redeemLoyaltyPoints: 50 },
    LOYAL
  );
  const e = await refused(() =>
    setLine(SI, redeem, 0, { donorRestriction: CAMP })
  );
  t.deepEqual(
    [e?.code, e?.message, e?.field],
    [
      'RESTRICTION_NOT_ALLOWED',
      "This invoice has a line with a donor restriction, so loyalty points can't be redeemed on it: the restriction would record more than was given. Redeem them on an invoice without restricted lines. Nothing was saved.",
      'loyaltyPoints',
    ]
  );
  await approveOne(SI, redeem);
  t.equal(
    await submit(SI, redeem),
    'posted',
    'unrestricted: redeems as before'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* (c) Returns, and cancel                                             */
/* ------------------------------------------------------------------ */

const creditNote = (inv: string, quantity: number, date: string) =>
  write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice: inv,
    date,
    lines: [{ item: 'Gift', quantity }],
  });

test('(c) a full return with nothing released: the note keeps the restriction and posts; nothing left', async (t) => {
  const g = await gift('2026-04-01', 3, '100.00', LIBRARY);
  await approveOne(SI, g);
  await submit(SI, g);
  const before = (await restriction(LIBRARY)).left;
  const cn = (await creditNote(g, 3, '2026-04-02')).name as string;
  const doc = await getDoc(SI, cn);
  t.equal(((doc as Any).items as Doc[])[0].donorRestriction, LIBRARY);
  await approveOne(SI, cn);
  t.equal(await submit(SI, cn), 'posted');
  t.deepEqual(
    (await ledger(cn)).find((r) => r[0] === acc('4110')),
    [acc('4110'), '300.00', '0.00', LIBRARY]
  );
  t.deepEqual(
    [before, (await restriction(LIBRARY)).left],
    [Number(before).toFixed(2), (Number(before) - 300).toFixed(2)]
  );
  t.end();
});

let galaGift = '';
let held = '';

test('(c) a partial return taking more than is left after a release: refused at save, in the journal words; one within it saves', async (t) => {
  // GALA: 250 from the ticket invoice; this gift adds 5 × 100.
  galaGift = await gift('2026-04-10', 5, '100.00', GALA);
  await approveOne(SI, galaGift);
  await submit(SI, galaGift);
  const rel = (
    await write('create_draft_restriction_release', {
      restriction: GALA,
      amount: '650.00',
      date: '2026-04-20',
    })
  ).journalEntry.name as string;
  await postJournals([rel]);
  t.equal((await restriction(GALA)).left, '100.00');
  const e = await refusedTool('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice: galaGift,
    date: '2026-04-25',
    lines: [{ item: 'Gift', quantity: 3 }],
  });
  // core2 r169d: Product/UX's way out (the lead's accounting call).
  t.ok(
    e.message.includes(
      `Line 1 (${acc(
        '4110'
      )}): taking 300.00 from "${GALA}" is more than is left on 2026-04-25 (100.00). Take at most 100.00 from it on this line, and put the rest on a line without a restriction. Nothing was saved.`
    ),
    e.message
  );
  held = (await creditNote(galaGift, 1, '2026-04-25')).name as string;
  t.ok(held, '1 × 100 fits: saved');
  t.end();
});

test('(c) then more is released: the saved note is refused at the request (its line named) and, approved before, at posting', async (t) => {
  await approveOne(SI, held);
  const rel = (
    await write('create_draft_restriction_release', {
      restriction: GALA,
      amount: '50.00',
      date: '2026-04-21',
    })
  ).journalEntry.name as string;
  await postJournals([rel]);
  const e = await refusedTool('request_approval', {
    schemaName: SI,
    name: held,
  });
  t.deepEqual(
    [e.details?.coreCode, e.details?.line],
    ['RESTRICTION_EXCEEDED', 'items[0].quantity'],
    e.message
  );
  const taking = `taking 100.00 from "${GALA}" is more than is left on 2026-04-25 (50.00).`;
  const atSubmit = await refusedTool('submit_document', {
    schemaName: SI,
    name: held,
  });
  t.deepEqual(
    [atSubmit.code, atSubmit.message.includes(taking)],
    ['BUSINESS_RULE_VIOLATION', true],
    atSubmit.message
  );
  const core = await refused(async () => (await getDoc(SI, held)).submit());
  t.deepEqual(
    [core?.code, core?.message.includes(taking), await ledger(held)],
    ['RESTRICTION_EXCEEDED', true, []],
    'the core refuses it at posting too; nothing posted'
  );
  t.end();
});

test('cancel: a gift invoice whose restriction has since been released is refused, naming the release', async (t) => {
  // CAMP: 1,000 (campGift) + 100; release 1,050.
  const rel = (
    await write('create_draft_restriction_release', {
      restriction: CAMP,
      amount: '1050.00',
      date: '2026-05-01',
    })
  ).journalEntry.name as string;
  await postJournals([rel]);
  const asked = await refusedTool('request_approval', {
    schemaName: SI,
    name: campGift,
    action: 'cancel',
  });
  t.equal(
    asked.details?.reason,
    'RESTRICTION_EXCEEDED',
    'refused when it is asked for (issue 328)'
  );
  const doc = await getDoc(SI, campGift);
  const e = await refused(() => doc.cancel());
  t.deepEqual(
    [
      e?.code,
      e?.message.startsWith(
        `SalesInvoice ${campGift}: cancelling it would take "${CAMP}" below zero on 2026-05-01`
      ),
      e?.message.includes(rel),
    ],
    ['RESTRICTION_EXCEEDED', true, true],
    e?.message
  );
  t.end();
});

test("verifier-2's r169c probe: a gift posted then cancelled leaves the restriction Open (nothing received)", async (t) => {
  const g = await gift('2026-05-02', 1, '60.00', FRESH);
  await approveOne(SI, g);
  await submit(SI, g);
  await approveOne(SI, g, 'cancel');
  await write('cancel_document', { schemaName: SI, name: g });
  const names = async (status: string) =>
    (
      (await read('list_donor_restrictions', { status })).restrictions as Any[]
    ).map((r) => r.name as string);
  t.deepEqual(
    [
      (await names('open')).includes(FRESH),
      (await names('released')).includes(FRESH),
    ],
    [true, false]
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* core2 r169d: retiring stops new money only; the 300 / 100 split     */
/* ------------------------------------------------------------------ */

const BUS = 'Bus fund (synthetic)';
const SPLIT = 'Piano fund (synthetic)';
const journal = async (date: string, lines: Record<string, unknown>[]) =>
  (await write('create_draft_journal_entry', { date, lines })).name as string;
let busGift = '';

test('r169d setup: Bus fund receives 500 by journal and 200 by invoice, then is retired with 700 left', async (t) => {
  await write('create_donor_restriction', {
    name: BUS,
    purpose: 'For the bus',
  });
  await postJournals([
    await journal('2026-06-01', [
      { account: bank, debit: '500.00' },
      { account: acc('4110'), credit: '500.00', donorRestriction: BUS },
    ]),
  ]);
  busGift = await gift('2026-06-01', 2, '100.00', BUS);
  await approveOne(SI, busGift);
  await submit(SI, busGift);
  await write('update_donor_restriction', { name: BUS, disabled: true });
  const r = await restriction(BUS);
  t.deepEqual([r.disabled, r.left], [true, '700.00']);
  t.end();
});

test('r169d: a new gift naming a retired restriction is refused, by journal and by invoice', async (t) => {
  const e = await refusedTool('create_draft_journal_entry', {
    date: '2026-06-02',
    lines: [
      { account: bank, debit: '50.00' },
      { account: acc('4110'), credit: '50.00', donorRestriction: BUS },
    ],
  });
  t.ok(
    e.message.includes(
      `donor restriction "${BUS}" is retired, so no new gift can name it. If this gift is for the same purpose, bring "${BUS}" back first; otherwise name the restriction the donor gave it for.`
    ),
    e.message
  );
  const g = await invoice('2026-06-02', [['Gift', 1, '50.00']]);
  const r = await refused(() => setLine(SI, g, 0, { donorRestriction: BUS }));
  t.equal(r?.code, 'RESTRICTION_DISABLED');
  t.end();
});

test('r169d: a retired restriction releases what is left (the release tool drafts it, it posts)', async (t) => {
  const rel = (
    await write('create_draft_restriction_release', {
      restriction: BUS,
      amount: '300.00',
      date: '2026-06-15',
    })
  ).journalEntry.name as string;
  await postJournals([rel]);
  t.equal((await restriction(BUS)).left, '400.00', '700 − 300');
  t.end();
});

test('r169d: a refund of what is left posts, by journal and by credit note', async (t) => {
  await postJournals([
    await journal('2026-06-16', [
      { account: acc('4110'), debit: '100.00', donorRestriction: BUS },
      { account: bank, credit: '100.00' },
    ]),
  ]);
  const cn = (await creditNote(busGift, 2, '2026-06-17')).name as string;
  await approveOne(SI, cn);
  t.equal(await submit(SI, cn), 'posted', 'the credit note of 200');
  t.equal((await restriction(BUS)).left, '100.00', '400 − 100 − 200');
  t.end();
});

test('r169d: nothing goes below zero on a retired one', async (t) => {
  const e = await refusedTool('create_draft_restriction_release', {
    restriction: BUS,
    amount: '150.00',
    date: '2026-06-20',
  });
  t.deepEqual(
    [e.details?.reason, e.details?.left],
    ['RESTRICTION_EXCEEDED', '100.00'],
    e.message
  );
  const names = (
    (await read('list_donor_restrictions', {})).restrictions as Any[]
  ).map((r) => r.name);
  t.ok(names.includes(BUS), 'retired with 100 left: still Open');
  t.end();
});

test("the lead's 300 / 100-left split: a 300 return refused with the way out; followed (100 restricted + 200 without), it posts", async (t) => {
  await write('create_donor_restriction', {
    name: SPLIT,
    purpose: 'For the piano',
  });
  const g = await gift('2026-07-01', 3, '100.00', SPLIT);
  await approveOne(SI, g);
  await submit(SI, g);
  await postJournals([
    (
      await write('create_draft_restriction_release', {
        restriction: SPLIT,
        amount: '200.00',
        date: '2026-07-05',
      })
    ).journalEntry.name as string,
  ]);
  const e = await refusedTool('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice: g,
    date: '2026-07-10',
    lines: [{ item: 'Gift', quantity: 3 }],
  });
  t.ok(
    e.message.includes(
      `Line 1 (${acc(
        '4110'
      )}): taking 300.00 from "${SPLIT}" is more than is left on 2026-07-10 (100.00). Take at most 100.00 from it on this line, and put the rest on a line without a restriction. Nothing was saved.`
    ),
    e.message
  );
  // The way out: 1 × 100 naming it, 2 × 100 on a line without one.
  const note = withReturnReason(
    await ((await getDoc(SI, g)) as Any).getReturnDoc()
  ) as Any;
  await note.set('date', '2026-07-10');
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.append('items', {
    item: 'Gift',
    quantity: -2,
    rate: fyo.pesa(100),
    account: acc('4110'),
  });
  await note.sync();
  await approveOne(SI, note.name);
  t.equal(await submit(SI, note.name), 'posted');
  t.deepEqual(
    (await ledger(note.name)).filter((r) => r[0] === acc('4110')),
    [
      [acc('4110'), '100.00', '0.00', SPLIT],
      [acc('4110'), '200.00', '0.00', null],
    ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    '100 from the restriction; 200 from net assets without restrictions'
  );
  t.equal((await restriction(SPLIT)).left, '0.00');
  t.end();
});

test('r169d (core-dev S4, Product/UX words): a credit note with nothing left says so, and where the refund comes from', async (t) => {
  const ZERO = 'Organ fund (synthetic)';
  await write('create_donor_restriction', {
    name: ZERO,
    purpose: 'For the organ',
  });
  const g = await gift('2026-08-01', 1, '100.00', ZERO);
  await approveOne(SI, g);
  await submit(SI, g);
  await postJournals([
    (
      await write('create_draft_restriction_release', {
        restriction: ZERO,
        amount: '100.00',
        date: '2026-08-05',
      })
    ).journalEntry.name as string,
  ]);
  const e = await refusedTool('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: SI,
    invoice: g,
    date: '2026-08-10',
    lines: [{ item: 'Gift', quantity: 1 }],
  });
  t.ok(
    e.message.includes(
      `Line 1 (${acc(
        '4110'
      )}): nothing is left in "${ZERO}" on 2026-08-10, so 100.00 can't be taken from it. Remove the restriction from this line, and the refund comes from net assets without restrictions. Nothing was saved.`
    ),
    e.message
  );
  t.end();
});

test('issue 192: tickets at half price beside a restricted gift, returned in parts', async (t) => {
  // What is left of the tickets' discount stays on their line: on the whole
  // note it would be refused beside the gift's restriction.
  const name = await invoice('2026-08-11', [
    ['Gift', 1, '100.00'],
    ['Gala ticket', 4, '9.99'],
  ]);
  await setLine(SI, name, 0, { donorRestriction: CAMP });
  await setLine(SI, name, 1, { itemDiscountPercent: 50 });
  await approveOne(SI, name);
  t.equal(await submit(SI, name), 'posted', 'sold');
  const names = [name];
  for (const lines of [
    [{ item: 'Gala ticket', quantity: 1 }],
    [{ item: 'Gala ticket', quantity: 2 }],
    undefined,
  ]) {
    const note = await write('create_draft_credit_note', {
      returnReason: 'Returned (test)',
      invoiceType: SI,
      invoice: name,
      date: '2026-08-12',
      ...(lines ? { lines } : {}),
    });
    await approveOne(SI, note.name);
    t.equal(
      await submit(SI, note.name),
      'posted',
      `a note of ${String(note.grandTotal)}`
    );
    names.push(note.name);
  }
  const sums = new Map<string, number>();
  for (const n of names)
    for (const [account, debit, credit, r] of await ledger(n)) {
      const k = `${String(account)} ${String(r)}`;
      sums.set(
        k,
        Number(((sums.get(k) ?? 0) + Number(debit) - Number(credit)).toFixed(2))
      );
    }
  t.deepEqual(
    [...sums].filter(([, v]) => v !== 0),
    [],
    'every account and restriction at 0'
  );
  t.end();
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(fyo, __filename);
