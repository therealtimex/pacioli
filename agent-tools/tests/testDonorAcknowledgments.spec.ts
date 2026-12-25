/**
 * Pacioli (#91, preview): US donor acknowledgments and quid pro quo
 * disclosures (IRS Publication 1771), on a synthetic company.
 *
 * The chart: an Income group "Donations and Sponsorships" flagged Cash, with
 * Event Sponsorships and Individual Gifts (inherit: contributions), In-kind
 * Gifts (In-kind) and Gift Shop Sales (an explicit None under the flagged
 * group: not a contribution).
 *
 * 2026, by hand:
 * - Festival Sponsor: a sales invoice of 1,000.00 on Event Sponsorships
 *   (14 Jun), with two festival tickets at 60 each in return: 120.00, so
 *   880.00 deductible (the issue's example). Quid pro quo over 75: needs a
 *   disclosure; 1,000 ≥ 250: needs an acknowledgment.
 * - Donor Beta: a 300.00 gift by journal entry (Dr Cash, Cr Individual
 *   Gifts, party Beta; lead BLOCKED-1 A), 10 Mar, nothing in return: the
 *   "no goods or services" letter. A gift-shop sale to Beta (80.00 on Gift
 *   Shop Sales) is not a contribution.
 * - Donor Gamma: a 50.00 invoice with 10.00 in return: quid pro quo, but
 *   50 ≤ 75 and < 250: in neither list. A 260.00 gift on 31 Dec 2026 is in
 *   2026; a 500.00 gift on 1 Jan 2027 is in 2027.
 * - A journal line on Individual Gifts with no party: unattributed.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { handleApprovalsRequest } from '../approverHttp';
import { renderDonorLetter } from '../print/donorLetterPdf';
import { settlementsOf } from 'models/regionalModels/us/donorAcknowledgment';
import { triedTwice } from './triedTwice360';

/** PACIOLI_RECEIPT_OUT=<dir>: keep the letters for a look (as the statement PDFs). */
function keep(name: string, base64: string) {
  const dir = process.env.PACIOLI_RECEIPT_OUT;
  if (dir)
    fs.writeFileSync(path.join(dir, name), Buffer.from(base64, 'base64'));
}

const APPROVER_TOKEN = 'test-approver-token-donors91-0123456789';
const AGENT_TOKEN = 'test-agent-token-donors91-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const who = { agentId: 'donors-agent', reason: 'donor acknowledgment test' };
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, {
    idempotencyKey: key ?? `donors91-${tool}-${++seq}`,
    ...who,
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (e) {
    return e as AgentToolError;
  }
  throw new Error(`${tool} did not fail`);
}
async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length)
    throw new Error(JSON.stringify(out.stoppedAt));
}
/** A posted sales invoice, paid in full on its date unless `paid` is null. */
async function invoice(
  party: string,
  date: string,
  item: string,
  rate: string,
  paid: string | null = date
) {
  const d = await write('create_draft_sales_invoice', {
    party,
    date,
    items: [{ item, quantity: 1, rate, tax: null }],
  });
  await post([{ schemaName: 'SalesInvoice', name: d.name }]);
  if (paid) await pay(d.name, paid, rate);
  return d.name as string;
}
/** v2 addendum: money received against an invoice. */
async function pay(inv: string, date: string, amount: string) {
  const p = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: inv,
    date,
    amount,
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  await post([{ schemaName: 'Payment', name: p.payment.name }]);
  return p.payment.name as string;
}
async function journal(date: string, lines: Record<string, unknown>[]) {
  const j = await write('create_draft_journal_entry', {
    date,
    userRemark: 'gift',
    lines,
  });
  await post([{ schemaName: 'JournalEntry', name: j.name }]);
  return j.name as string;
}
const gift = (party: string | null, date: string, amount: string) =>
  journal(date, [
    { account: 'Cash', debit: amount },
    {
      account: 'Individual Gifts',
      credit: amount,
      ...(party ? { party } : {}),
    },
  ]);

/** Ledger and approvals, hashed: what no new tool or POST may change. */
const FROZEN = [
  'AccountingLedgerEntry',
  'AgentApproval',
  'AgentApprovalBatch',
  'AgentApprovalBatchItem',
  'AgentApprovalEvent',
];
async function frozenHash() {
  const h = createHash('sha256');
  for (const schemaName of FROZEN) {
    const rows = await fyo.db.getAllRaw(schemaName, {
      fields: ['*'],
      orderBy: 'name',
      order: 'asc',
    });
    h.update(`${schemaName}\0${JSON.stringify(rows)}\0`);
  }
  return h.digest('hex');
}

async function view(
  route: Any,
  query: Record<string, string>,
  token = APPROVER_TOKEN
) {
  return (await handleViewRequest(
    {
      method: 'GET',
      route,
      params: {},
      query,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  )) as Any;
}
async function approverPost(
  id: string,
  body: Record<string, unknown>,
  token = APPROVER_TOKEN
) {
  return (await handleApprovalsRequest(
    { method: 'POST', id, body, headers: { authorization: `Bearer ${token}` } },
    { getFyo: () => fyo }
  )) as Any;
}

const D: Record<string, string> = {};
const donor = (r: Any, party: string) =>
  r.donors.find((d: Any) => d.party === party);
const contribution = (r: Any, party: string, name: string) =>
  donor(r, party)?.contributions.find((c: Any) => c.name === name);
const listed = (list: Any[], name: string) =>
  list.some((x: Any) => x.name === name);

test('setup: a US company, a flagged group, donors', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Example Community Fund',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('set_company_contact', {
    address: {
      addressLine1: '1 Example Way',
      city: 'Springfield',
      state: 'Oregon',
      postalCode: '97477',
      country: 'United States',
    },
  });
  const incomeRoot = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Income', isGroup: true },
      orderBy: 'lft',
    })) as Any[]
  )[0].name as string;
  await write('create_account', {
    name: 'Donations and Sponsorships',
    parentAccount: incomeRoot,
    isGroup: true,
  });
  for (const name of [
    'Event Sponsorships',
    'Individual Gifts',
    'In-kind Gifts',
    'Gift Shop Sales',
  ]) {
    await write('create_account', {
      name,
      parentAccount: 'Donations and Sponsorships',
      isGroup: false,
    });
  }
  for (const [name, account] of [
    ['Festival Sponsorship', 'Event Sponsorships'],
    ['Gift Shop Item', 'Gift Shop Sales'],
  ]) {
    const expense = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: 'Expense', isGroup: false },
        orderBy: 'name',
      })) as Any[]
    )[0].name;
    await write('create_item', {
      name,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: account,
      expenseAccount: expense,
      rate: '1.00',
      tax: null,
    });
  }
  for (const name of ['Festival Sponsor', 'Donor Beta', 'Donor Gamma']) {
    await write('create_party', { name, role: 'Customer' });
  }
  // v2 addendum: part-paid gifts.
  await write('update_accounting_settings', { enablePartialPayment: true });
  t.pass('company set up');
});

test('the flag: a group flags its sub-accounts, an explicit None wins (lead)', async (t) => {
  const g = await write('set_account_contribution', {
    account: 'Donations and Sponsorships',
    contribution: 'Cash',
  });
  t.equal(g.after.contribution, 'Cash');
  t.ok(g.auditRecord, 'an AuditRecord');
  const kinds = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind'],
    filters: { name: g.auditRecord },
  })) as Any[];
  t.equal(kinds[0].kind, 'AccountContributionChanged');
  await write('set_account_contribution', {
    account: 'Gift Shop Sales',
    contribution: 'None',
  });
  await write('set_account_contribution', {
    account: 'In-kind Gifts',
    contribution: 'In-kind',
  });

  const chart = await read('get_chart_of_accounts', {});
  const flat: Any[] = [];
  const walk = (xs: Any[]): void =>
    xs.forEach((x) => (flat.push(x), walk(x.children ?? [])));
  walk(chart.accounts ?? chart.chart ?? []);
  const acc = (n: string) => flat.find((x) => x.name === n);
  t.equal(
    acc('Event Sponsorships')?.contributionKind,
    'Cash',
    'a sub-account of the flagged group counts (inherited)'
  );
  t.equal(
    acc('Event Sponsorships')?.contribution,
    '',
    'its own setting is empty: inherited'
  );
  t.equal(
    acc('Gift Shop Sales')?.contributionKind,
    null,
    "a child's explicit None wins"
  );
  t.equal(acc('In-kind Gifts')?.contributionKind, 'In-kind');

  const e = await fails('set_account_contribution', {
    account: 'Cash',
    contribution: 'Cash',
  });
  t.equal(e.details?.field, 'account', 'refused on a non-Income account');
  const again = await write('set_account_contribution', {
    account: 'Gift Shop Sales',
    contribution: 'None',
  });
  t.equal(again.changed, false, 'the same value: no change, no record');
});

test('a journal line on a contribution account takes the donor (BLOCKED-1 A)', async (t) => {
  const before = (await fyo.db.getAllRaw('Party', {
    fields: ['outstandingAmount'],
    filters: { name: 'Donor Beta' },
  })) as Any[];
  D.beta300 = await gift('Donor Beta', '2026-03-10', '300.00');
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'party', 'credit'],
    filters: { referenceName: D.beta300, reverted: false },
  })) as Any[];
  t.equal(
    rows.find((r) => r.account === 'Individual Gifts')?.party,
    'Donor Beta',
    'the ledger row carries the party'
  );
  const after = (await fyo.db.getAllRaw('Party', {
    fields: ['outstandingAmount'],
    filters: { name: 'Donor Beta' },
  })) as Any[];
  t.equal(
    String(after[0].outstandingAmount ?? 0),
    String(before[0].outstandingAmount ?? 0),
    "the party's outstanding is unchanged"
  );
  const st = await read('get_party_statement', {
    party: 'Donor Beta',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.equal(st.lines.length, 0, 'not on its statement');

  const draft = await write('create_draft_journal_entry', {
    date: '2026-03-11',
    userRemark: 'gift shop',
    lines: [
      { account: 'Cash', debit: '10.00' },
      { account: 'Gift Shop Sales', credit: '10.00', party: 'Donor Beta' },
    ],
  }).catch((e: AgentToolError) => e);
  t.ok(
    draft instanceof AgentToolError &&
      JSON.stringify(draft.details).includes('JOURNAL_PARTY_NOT_ALLOWED'),
    'a party on an income line that is not a contribution account is still refused'
  );
});

test('the issue example: 1,000 with 120 in return, 880 deductible', async (t) => {
  D.sponsor = await invoice(
    'Festival Sponsor',
    '2026-06-14',
    'Festival Sponsorship',
    '1000.00'
  );
  D.shop = await invoice('Donor Beta', '2026-04-02', 'Gift Shop Item', '80.00');
  D.gamma50 = await invoice(
    'Donor Gamma',
    '2026-05-05',
    'Festival Sponsorship',
    '50.00'
  );
  D.gamma260 = await gift('Donor Gamma', '2026-12-31', '260.00');
  D.gamma2027 = await gift('Donor Gamma', '2027-01-01', '500.00');
  D.anon = await gift(null, '2026-07-01', '40.00');

  const h0 = await frozenHash();
  const v = await write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.sponsor,
    value: '120.00',
    description: '2 festival tickets',
  });
  t.equal(v.value, '120.00');
  await write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.gamma50,
    value: '10.00',
    description: 'a mug',
  });
  t.equal(
    await frozenHash(),
    h0,
    'a value in return changes no ledger row or approval'
  );

  const r = await read('get_donor_contributions', { year: 2026 });
  const c = contribution(r, 'Festival Sponsor', D.sponsor);
  t.equal(c?.amount, '1000.00');
  t.equal(c?.valueInReturn, '120.00');
  t.equal(c?.deductible, '880.00');
  t.equal(c?.quidProQuo, true);
  t.equal(c?.date, '2026-06-14');
  t.equal(c?.lines?.[0]?.description, '2 festival tickets');
  t.equal(contribution(r, 'Donor Beta', D.beta300)?.deductible, '300.00');
  t.notOk(
    contribution(r, 'Donor Beta', D.shop),
    'a gift-shop sale is not a contribution'
  );
  t.ok(contribution(r, 'Donor Gamma', D.gamma260), '31 Dec is in 2026');
  t.notOk(contribution(r, 'Donor Gamma', D.gamma2027), '1 Jan 2027 is not');
  t.equal(r.unattributed.count, 1, 'the line with no party: unattributed');
  t.equal(r.unattributed.total, '40.00');
  const r27 = await read('get_donor_contributions', { year: 2027 });
  t.ok(contribution(r27, 'Donor Gamma', D.gamma2027), '1 Jan 2027 is in 2027');

  const income = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['credit'],
    filters: {
      referenceName: D.sponsor,
      account: 'Event Sponsorships',
      reverted: false,
    },
  })) as Any[];
  t.equal(Number(income[0].credit), 1000, 'the 1,000 stays 1,000 in revenue');

  const e = await fails('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.shop,
    value: '5.00',
  });
  t.equal(
    e.details?.field,
    'name',
    'refused on a document with no contribution line'
  );
  const over = await write('set_contribution_value', {
    schemaName: 'JournalEntry',
    name: D.gamma260,
    value: '300.00',
    description: 'a test over-value',
  });
  t.equal(over.deductible, '0.00', 'deductible is never below 0');
  await write('set_contribution_value', {
    schemaName: 'JournalEntry',
    name: D.gamma260,
    value: '0.00',
  });
});

test('the check before and after the letters', async (t) => {
  const c0 = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.equal(c0.ok, false);
  t.ok(
    listed(c0.missingAcknowledgments, D.sponsor),
    'the 1,000 needs an acknowledgment'
  );
  t.ok(listed(c0.missingDisclosures, D.sponsor), 'and a disclosure');
  t.ok(
    listed(c0.missingAcknowledgments, D.beta300),
    'the 300 needs an acknowledgment'
  );
  t.notOk(listed(c0.missingDisclosures, D.beta300), 'but no disclosure');
  t.ok(listed(c0.missingAcknowledgments, D.gamma260), 'the 260 too');
  t.notOk(listed(c0.missingAcknowledgments, D.gamma50), '50 is below 250');
  t.notOk(listed(c0.missingDisclosures, D.gamma50), 'and 50 is not over 75');

  const h0 = await frozenHash();
  const letter = await write(
    'print_donor_letter',
    { party: 'Festival Sponsor', year: 2026 },
    'donors91-letter-sponsor'
  );
  t.ok(letter.pdfBase64.startsWith('JVBER'), 'a PDF');
  keep('donor-letter-sponsor.pdf', letter.pdfBase64);
  t.equal(letter.letter.status, 'preview');
  const texts = (await renderDonorLetter(letter.letter)).texts.join(' ');
  for (const s of [
    '1,000.00',
    '120.00',
    '880.00',
    '2 festival tickets',
    'Example Community Fund',
    '1 Example Way',
    'Preview: review with a US tax preparer',
    'good-faith estimate',
  ]) {
    t.ok(texts.includes(s), `the letter says ${s}`);
  }
  t.notOk(
    texts.includes('No goods or services were provided'),
    'no "no goods" sentence for a quid pro quo-only letter'
  );
  const repeat = await write(
    'print_donor_letter',
    { party: 'Festival Sponsor', year: 2026 },
    'donors91-letter-sponsor'
  );
  t.equal(repeat.sha256, letter.sha256, 'the same key: the same letter');
  const acks = (await fyo.db.getAllRaw('DonorAcknowledgment', {
    fields: ['name'],
    filters: { party: 'Festival Sponsor' },
  })) as Any[];
  t.equal(acks.length, 1, 'and one record');

  const beta = await write('print_donor_letter', {
    party: 'Donor Beta',
    year: 2026,
  });
  keep('donor-letter-beta.pdf', beta.pdfBase64);
  const bt = (await renderDonorLetter(beta.letter)).texts.join(' ');
  t.ok(
    bt.includes(
      'No goods or services were provided in exchange for this contribution'
    ),
    'the "no goods or services" letter'
  );
  t.ok(bt.includes('300.00'));
  await write('print_donor_letter', { party: 'Donor Gamma', year: 2026 });
  t.equal(await frozenHash(), h0, 'letters post nothing and touch no approval');

  const c1 = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.equal(c1.ok, true, 'after the letters: nothing missing');
  t.ok(
    contribution(
      await read('get_donor_contributions', { year: 2026 }),
      'Festival Sponsor',
      D.sponsor
    ).acknowledged
  );

  D.beta400 = await gift('Donor Beta', '2026-09-09', '400.00');
  const c2 = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.ok(
    listed(c2.missingAcknowledgments, D.beta400),
    'a gift posted after the letter shows again'
  );
  t.notOk(
    listed(c2.missingAcknowledgments, D.beta300),
    'the acknowledged one does not'
  );

  await write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.sponsor,
    value: '150.00',
    description: '2 festival tickets',
  });
  const c3 = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.ok(
    listed(c3.missingDisclosures, D.sponsor),
    'a changed value needs a new disclosure'
  );
  await write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.sponsor,
    value: '120.00',
    description: '2 festival tickets',
  });
});

test('a credit note after the letter: an adjustment, the letter unchanged (lead Q2)', async (t) => {
  const [ack] = (await fyo.db.getAllRaw('DonorAcknowledgment', {
    fields: ['name', 'covered', 'letterSha256'],
    filters: { party: 'Donor Gamma' },
  })) as Any[];
  const cn = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: D.gamma50,
    date: '2026-10-01',
  });
  await post([{ schemaName: 'SalesInvoice', name: cn.name }]);
  const r = await read('get_donor_contributions', { year: 2026 });
  const g = donor(r, 'Donor Gamma');
  const returned = g.adjustments.find((a: Any) => a.name === D.gamma50);
  t.ok(
    returned?.returnedInFull &&
      returned.returns.some(
        (x: Any) => x.name === cn.name && x.amount === '-50.00'
      ),
    'v2: the credit note against its invoice nets that gift to 0: returned in full, an adjustment'
  );
  t.equal(g.total, '260.00', 'the totals net it: 50 + 260 − 50');
  t.deepEqual(
    [g.total, g.valueInReturn, g.deductible],
    ['260.00', '0.00', '260.00'],
    'v2 S2: the three totals add up'
  );
  t.notOk(
    g.contributions.some((x: Any) => x.name === cn.name),
    'not a contribution'
  );
  const [same] = (await fyo.db.getAllRaw('DonorAcknowledgment', {
    fields: ['name', 'covered', 'letterSha256'],
    filters: { party: 'Donor Gamma' },
  })) as Any[];
  t.deepEqual(same, ack, 'the recorded letter is unchanged');
  const c = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.notOk(
    listed([...c.missingAcknowledgments, ...c.missingDisclosures], cn.name),
    'adjustments are in no check'
  );
});

test('in-kind: listed, described not valued, in no check or letter (lead Q5)', async (t) => {
  D.inkind = await journal('2026-08-08', [
    { account: 'Cash', debit: '900.00' },
    { account: 'In-kind Gifts', credit: '900.00', party: 'Donor Gamma' },
  ]);
  const r = await read('get_donor_contributions', {
    year: 2026,
    party: 'Donor Gamma',
  });
  const g = donor(r, 'Donor Gamma');
  t.ok(
    g.inKind.some((c: Any) => c.name === D.inkind && c.amount === '900.00'),
    'listed under inKind'
  );
  t.notOk(
    g.contributions.some((c: Any) => c.name === D.inkind),
    'not a cash contribution'
  );
  const c = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.ok(listed(c.inKindNotChecked, D.inkind), 'named as not checked yet');
  t.notOk(
    listed([...c.missingAcknowledgments, ...c.missingDisclosures], D.inkind),
    'not in the 250 / 75 tests'
  );
  const e = await fails('set_contribution_value', {
    schemaName: 'JournalEntry',
    name: D.inkind,
    value: '10.00',
  });
  t.equal(e.details?.field, 'name', 'no value on an in-kind line');
});

test('v2 S2: refunds net all three totals; a credit note against the gift nets into it, letter too (lead)', async (t) => {
  for (const name of ['Donor Iota', 'Donor Kappa']) {
    await write('create_party', { name, role: 'Customer' });
  }
  // A journal-entry refund the books can't tie to one gift.
  D.iota260 = await gift('Donor Iota', '2026-04-01', '260.00');
  D.iotaRefund = await journal('2026-04-05', [
    { account: 'Individual Gifts', debit: '60.00', party: 'Donor Iota' },
    { account: 'Cash', credit: '60.00' },
  ]);
  // A credit note made against the gift's invoice, before the letter.
  const inv = await write('create_draft_sales_invoice', {
    party: 'Donor Kappa',
    date: '2026-05-01',
    items: [
      { item: 'Festival Sponsorship', quantity: 4, rate: '100.00', tax: null },
    ],
  });
  await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
  D.kappa = inv.name;
  await pay(D.kappa, '2026-05-01', '400.00');
  await write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.kappa,
    value: '40.00',
    description: 'a dinner seat',
  });
  const cn = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: D.kappa,
    date: '2026-05-10',
    lines: [{ item: 'Festival Sponsorship', quantity: 1 }],
  });
  await post([{ schemaName: 'SalesInvoice', name: cn.name }]);
  D.kappaCn = cn.name;

  const r = await read('get_donor_contributions', { year: 2026 });
  const iota = donor(r, 'Donor Iota');
  t.deepEqual(
    [iota.total, iota.valueInReturn, iota.deductible],
    ['200.00', '0.00', '200.00'],
    'Iota: given 260, refunded 60: 200 / 0 / 200 (Product/UX S2)'
  );
  const refund = iota.adjustments.find((a: Any) => a.name === D.iotaRefund);
  t.equal(refund?.amount, '-60.00', 'the journal refund is an adjustment');
  t.equal(refund?.inLetter, false, 'not in the letter: the card says so');
  // 91b v3 (Product/UX, v0.4.6 check): the card's headline is the letter's.
  t.deepEqual(
    iota.letter,
    { total: '260.00', valueInReturn: '0.00', deductible: '260.00' },
    'Iota: in the letter 260 / 0 / 260; the refund stays an adjustment'
  );

  const kappa = donor(r, 'Donor Kappa');
  const k = contribution(r, 'Donor Kappa', D.kappa);
  t.deepEqual(
    [k?.amount, k?.valueInReturn, k?.deductible],
    ['300.00', '40.00', '260.00'],
    'Kappa: 400 less the 100 credit note against it: 300, 40 back, 260 deductible'
  );
  t.ok(
    k?.returns?.some(
      (x: Any) => x.name === D.kappaCn && x.amount === '-100.00'
    ),
    'the credit note is named on the gift'
  );
  t.equal(kappa.adjustments.length, 0, 'not a separate adjustment');
  t.deepEqual(
    [kappa.total, kappa.valueInReturn, kappa.deductible],
    ['300.00', '40.00', '260.00'],
    'and the card adds up'
  );
  t.deepEqual(
    kappa.letter,
    { total: '300.00', valueInReturn: '40.00', deductible: '260.00' },
    'Kappa: the credit note is in the letter, so letter = net (v3)'
  );

  const lk = await write('print_donor_letter', {
    party: 'Donor Kappa',
    year: 2026,
  });
  t.deepEqual(
    lk.covered.map((c: Any) => [
      c.name,
      c.amount,
      c.valueInReturn,
      c.deductible,
    ]),
    [[D.kappa, '300.00', '40.00', '260.00']],
    'the letter states what Kappa actually gave'
  );
  keep('donor-letter-kappa-credit-note.pdf', lk.pdfBase64);
  const lt = (await renderDonorLetter(lk.letter)).texts.join(' ');
  t.ok(
    lt.includes('300.00') && lt.includes('260.00') && !lt.includes('400.00'),
    'the letter reads 300 / 260, not 400'
  );
  const li = await write('print_donor_letter', {
    party: 'Donor Iota',
    year: 2026,
  });
  keep('donor-letter-iota-refund-not-in-letter.pdf', li.pdfBase64);
  t.deepEqual(
    li.covered.map((c: Any) => [c.name, c.amount]),
    [[D.iota260, '260.00']],
    'the journal refund stays out of the letter (Q2)'
  );
});

test('v2 S3 1: a value above 0 needs a description', async (t) => {
  const e = await fails('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.sponsor,
    value: '75.00',
  });
  t.equal(e.details?.field, 'description', 'refused on description');
  const blank = await fails('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.sponsor,
    value: '75.00',
    description: '   ',
  });
  t.equal(blank.details?.field, 'description', 'blank is none');
  const p = await approverPost('contribution-value', {
    schemaName: 'SalesInvoice',
    name: D.sponsor,
    value: '75.00',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'no description',
  });
  t.equal(p.status, 400, 'the page POST too');
  t.equal(p.payload.details?.field, 'description');
});

test('v2 addendum 1: an unpaid invoice is pledged, not received (lead)', async (t) => {
  await write('create_party', { name: 'Donor Lambda', role: 'Customer' });
  D.lambda = await invoice(
    'Donor Lambda',
    '2026-02-01',
    'Festival Sponsorship',
    '600.00',
    null
  );
  let r = await read('get_donor_contributions', { year: 2026 });
  let l = donor(r, 'Donor Lambda');
  t.deepEqual(
    [l.contributions.length, l.total, l.pledged],
    [0, '0.00', '600.00'],
    'unpaid: nothing received, 600 pledged'
  );
  t.deepEqual(
    l.pledges.map((x: Any) => [x.name, x.pledged]),
    [[D.lambda, '600.00']],
    'listed as pledged, not yet received'
  );
  let c = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.notOk(
    listed([...c.missingAcknowledgments, ...c.missingDisclosures], D.lambda),
    'a pledge is in no check'
  );
  const none = await fails('print_donor_letter', {
    party: 'Donor Lambda',
    year: 2026,
  });
  t.equal(none.details?.code, 'NO_CONTRIBUTIONS', 'and no letter');

  D.lambdaPay = await pay(D.lambda, '2026-02-10', '200.00');
  r = await read('get_donor_contributions', { year: 2026 });
  l = donor(r, 'Donor Lambda');
  const g = contribution(r, 'Donor Lambda', D.lambda);
  t.deepEqual(
    [g?.amount, g?.invoiced, g?.pledged, g?.date, g?.invoiceDate],
    ['200.00', '600.00', '400.00', '2026-02-10', '2026-02-01'],
    'part-paid: received only what was paid, on the payment date'
  );
  t.deepEqual(
    [l.total, l.deductible, l.pledged],
    ['200.00', '200.00', '400.00']
  );
  c = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.notOk(
    listed(c.missingAcknowledgments, D.lambda),
    '200 received: under 250'
  );
  const letter = await write('print_donor_letter', {
    party: 'Donor Lambda',
    year: 2026,
  });
  t.deepEqual(
    letter.covered.map((x: Any) => [x.name, x.amount]),
    [[D.lambda, '200.00']],
    'the letter says what was received'
  );
  const lt = (await renderDonorLetter(letter.letter)).texts.join(' ');
  t.notOk(
    lt.includes('600.00') || lt.includes('400.00'),
    'no pledge in the letter'
  );

  await pay(D.lambda, '2027-01-05', '150.00');
  const r26 = await read('get_donor_contributions', { year: 2026 });
  t.equal(
    contribution(r26, 'Donor Lambda', D.lambda)?.amount,
    '200.00',
    'a 2027 payment leaves 2026 as it was'
  );
  t.equal(
    contribution(r26, 'Donor Lambda', D.lambda)?.pledged,
    '400.00',
    'pledged as at 31 Dec 2026'
  );
  const r27 = await read('get_donor_contributions', { year: 2027 });
  t.deepEqual(
    [
      contribution(r27, 'Donor Lambda', D.lambda)?.amount,
      contribution(r27, 'Donor Lambda', D.lambda)?.pledged,
    ],
    ['150.00', '250.00'],
    'received in 2027: 150, 250 still pledged'
  );

  // An invoice with a non-contribution line: what was paid counts pro rata.
  const mixed = await write('create_draft_sales_invoice', {
    party: 'Donor Lambda',
    date: '2026-03-01',
    items: [
      { item: 'Festival Sponsorship', quantity: 1, rate: '300.00', tax: null },
      { item: 'Gift Shop Item', quantity: 1, rate: '100.00', tax: null },
    ],
  });
  await post([{ schemaName: 'SalesInvoice', name: mixed.name }]);
  await pay(mixed.name, '2026-03-02', '200.00');
  const rm = await read('get_donor_contributions', { year: 2026 });
  t.deepEqual(
    [
      contribution(rm, 'Donor Lambda', mixed.name)?.amount,
      contribution(rm, 'Donor Lambda', mixed.name)?.pledged,
    ],
    ['150.00', '150.00'],
    'half of a 400 invoice paid: half of its 300 contribution received'
  );
});

test('v2 addendum 2–3: the 250 test on the contribution, the 75 on the payment, at the boundaries', async (t) => {
  const cases: [string, string, string | null][] = [
    ['Donor Mu', '250.00', null],
    ['Donor Nu', '249.99', null],
    ['Donor Rho', '350.00', '100.00'],
    ['Donor Sigma', '349.99', '100.00'],
    ['Donor Xi', '300.00', '100.00'],
    ['Donor Omicron', '75.00', '10.00'],
    ['Donor Pi', '75.01', '10.00'],
  ];
  const n: Record<string, string> = {};
  for (const [party, amount, value] of cases) {
    await write('create_party', { name: party, role: 'Customer' });
    n[party] = await gift(party, '2026-06-01', amount);
    if (value)
      await write('set_contribution_value', {
        schemaName: 'JournalEntry',
        name: n[party],
        value,
        description: 'a dinner',
      });
  }
  const c = await read('get_donor_acknowledgment_check', { year: 2026 });
  const ack = (p: string) => listed(c.missingAcknowledgments, n[p]);
  const disc = (p: string) => listed(c.missingDisclosures, n[p]);
  t.ok(ack('Donor Mu'), 'a contribution of 250.00 needs a letter');
  t.notOk(ack('Donor Nu'), '249.99 does not');
  t.ok(
    ack('Donor Rho'),
    '350 with a 100 dinner: a 250.00 contribution needs a letter'
  );
  t.notOk(ack('Donor Sigma'), '349.99 with a 100 dinner: 249.99, no letter');
  t.notOk(
    ack('Donor Xi'),
    '300 with a 100 dinner: a 200 contribution, no acknowledgment needed'
  );
  t.ok(disc('Donor Xi'), 'but the disclosure is (300 paid, over 75)');
  t.notOk(
    disc('Donor Omicron'),
    'a 75.00 payment with value in return: no disclosure'
  );
  t.ok(disc('Donor Pi'), '75.01: a disclosure');
  t.notOk(ack('Donor Pi') || ack('Donor Omicron'), 'neither needs a letter');
});

test('v3 P1: a gift entry still cancels after its account stops being a contribution account (core-dev, lead a)', async (t) => {
  await write('create_account', {
    name: 'Appeal Gifts',
    parentAccount: 'Donations and Sponsorships',
    isGroup: false,
  });
  await write('create_party', { name: 'Donor Upsilon', role: 'Customer' });
  const lines = (amount: string) => [
    { account: 'Cash', debit: amount },
    { account: 'Appeal Gifts', credit: amount, party: 'Donor Upsilon' },
  ];
  const je = await journal('2026-07-07', lines('500.00'));
  const other = await journal('2026-07-08', lines('70.00'));
  await write('set_account_contribution', {
    account: 'Appeal Gifts',
    contribution: 'None',
  });

  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: je,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'wrong account',
    },
    APPROVER_TOKEN
  );
  const done = await write('cancel_document', {
    schemaName: 'JournalEntry',
    name: je,
  }).catch((e: AgentToolError) => e);
  t.equal(
    (done as Any).status,
    'Cancelled',
    `cancelled, not JOURNAL_PARTY_NOT_ALLOWED (${
      (done as Any).message ?? 'ok'
    })`
  );
  const live = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: je, reverted: false },
  })) as Any[];
  t.equal(live.length, 0, 'its ledger rows are reverted');

  // Only lines as they were posted skip the check: a posted entry re-saved
  // with a line changed is checked again (Doc.sync would store it).
  const posted = await fyo.doc.getDoc('JournalEntry', other, {
    skipDocumentCache: true,
  });
  await ((posted.accounts as Any[])[1] as Any).set('party', 'Donor Beta');
  const edited = await posted.sync().then(
    () => null,
    (e: Error) => e
  );
  fyo.doc.removeFromCache('JournalEntry', other);
  const stored = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['party'],
    filters: { parent: other, account: 'Appeal Gifts' },
  })) as Any[];
  t.ok(
    edited?.message?.includes('a party is allowed only on'),
    'a posted line changed in place is refused'
  );
  t.equal(stored[0].party, 'Donor Upsilon', 'and the stored line is kept');

  const draft = await write('create_draft_journal_entry', {
    date: '2026-07-08',
    userRemark: 'gift',
    lines: lines('5.00'),
  }).catch((e: AgentToolError) => e);
  t.ok(
    draft instanceof AgentToolError &&
      JSON.stringify(draft.details).includes('JOURNAL_PARTY_NOT_ALLOWED'),
    'a new entry naming a donor on it is refused'
  );
});

test("v3 P2: a payee's gift by journal entry doesn't lower their 1099 total (core-dev)", async (t) => {
  await write('create_party', { name: 'Board Member Phi', role: 'Supplier' });
  await write('set_party_1099', {
    party: 'Board Member Phi',
    is1099Payee: true,
    form: 'MISC',
    box: '10',
    tin: '123-45-6789',
  });
  const payable = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Payable', isGroup: false },
      orderBy: 'name',
    })) as Any[]
  )[0].name as string;
  await journal('2026-03-03', [
    { account: payable, debit: '1000.00', party: 'Board Member Phi' },
    { account: 'Cash', credit: '1000.00' },
  ]);
  D.phiGift = await gift('Board Member Phi', '2026-04-04', '500.00');
  const r = await read('get_1099_totals', { year: 2026 });
  const phi = r.reportable.find((p: Any) => p.party === 'Board Member Phi');
  t.equal(phi?.total, '1000.00', 'paid 1,000: the 500 gift is not a refund');
  t.ok(phi, 'and still reportable (MISC 10: 600)');
  t.notOk(
    JSON.stringify(phi?.documents ?? []).includes(D.phiGift),
    'the gift entry is not one of its documents'
  );
  t.ok(
    contribution(
      await read('get_donor_contributions', { year: 2026 }),
      'Board Member Phi',
      D.phiGift
    ),
    'and it is their contribution'
  );
});

test('v3 must 1: a gift paid across a year end takes its value in return once, by share (lead)', async (t) => {
  await write('create_party', { name: 'Donor Chi', role: 'Customer' });
  D.chi = await invoice(
    'Donor Chi',
    '2026-12-01',
    'Festival Sponsorship',
    '1000.00',
    null
  );
  await write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.chi,
    value: '120.00',
    description: '2 festival tickets',
  });
  await pay(D.chi, '2026-12-15', '500.00');
  await pay(D.chi, '2027-01-10', '500.00');
  const year = async (y: number) => {
    const r = await read('get_donor_contributions', {
      year: y,
      party: 'Donor Chi',
    });
    const c = contribution(r, 'Donor Chi', D.chi);
    const d = donor(r, 'Donor Chi');
    return [
      c?.amount,
      c?.valueInReturn,
      c?.deductible,
      d.total,
      d.valueInReturn,
      d.deductible,
      c?.valueInReturnTotal,
    ];
  };
  t.deepEqual(
    await year(2026),
    ['500.00', '60.00', '440.00', '500.00', '60.00', '440.00', '120.00'],
    '2026: 500 / 60 / 440'
  );
  t.deepEqual(
    await year(2027),
    ['500.00', '60.00', '440.00', '500.00', '60.00', '440.00', '120.00'],
    '2027: 500 / 60 / 440 (the two years: 1,000 / 120 / 880)'
  );

  await write('create_party', { name: 'Donor Psi', role: 'Customer' });
  D.psi = await invoice(
    'Donor Psi',
    '2026-01-05',
    'Festival Sponsorship',
    '1000.00',
    null
  );
  await write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: D.psi,
    value: '100.00',
    description: 'a dinner',
  });
  await pay(D.psi, '2026-02-01', '333.33');
  await pay(D.psi, '2027-02-01', '333.33');
  await pay(D.psi, '2028-02-01', '333.34');
  const values: string[] = [];
  for (const y of [2026, 2027, 2028]) {
    const r = await read('get_donor_contributions', {
      year: y,
      party: 'Donor Psi',
    });
    values.push(contribution(r, 'Donor Psi', D.psi)?.valueInReturn);
  }
  t.deepEqual(
    values,
    ['33.33', '33.34', '33.33'],
    'thirds of 100 by received to date: 33.33, then 66.67 − 33.33, the last the remainder'
  );
  t.equal(
    values.reduce((a, v) => a + Math.round(Number(v) * 100), 0),
    10000,
    'they add up to 100.00 exactly'
  );
  const part = await read('get_donor_contributions', {
    year: 2026,
    party: 'Donor Psi',
  });
  t.deepEqual(
    [
      contribution(part, 'Donor Psi', D.psi)?.amount,
      contribution(part, 'Donor Psi', D.psi)?.pledged,
    ],
    ['333.33', '666.67'],
    'part-paid: the same share rule, the rest pledged'
  );
});

test('v3: a refund (Pay) on a credit note is money out (verifier M11)', async (t) => {
  // create_draft_payment takes no return: drafted as the till drafts a
  // refund (Pay, for the credit note), as testInvoiceSettlements does.
  const receivable = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Receivable', isGroup: false },
      orderBy: 'name',
    })) as Any[]
  )[0].name as string;
  const doc = fyo.doc.getNewDoc('Payment', {
    party: 'Donor Kappa',
    date: '2026-05-12',
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: 'Cash',
    paymentAccount: receivable,
    amount: fyo.pesa('100'),
  });
  await doc.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: D.kappaCn,
    amount: fyo.pesa('100'),
  });
  await doc.sync();
  const refund = {
    payment: { name: doc.name as string, paymentType: doc.paymentType },
  };
  t.equal(refund.payment.paymentType, 'Pay', 'a refund pays out');
  await post([{ schemaName: 'Payment', name: refund.payment.name }]);
  const s = await settlementsOf(fyo, [D.kappa, D.kappaCn]);
  t.deepEqual(
    s.map((x) => [x.date, String(x.amount)]),
    [
      ['2026-05-01', '40000'],
      ['2026-05-12', '-10000'],
    ],
    'the receipt in, the refund out'
  );
  const r = await read('get_donor_contributions', {
    year: 2026,
    party: 'Donor Kappa',
  });
  t.deepEqual(
    [donor(r, 'Donor Kappa').total, donor(r, 'Donor Kappa').deductible],
    ['300.00', '260.00'],
    'Kappa still 300 / 260'
  );
});

test("91b item 6: a later year's credit note against an earlier gift is an adjustment there, not 0 (lead)", async (t) => {
  await write('create_party', { name: 'Donor Tau', role: 'Customer' });
  const inv = await write('create_draft_sales_invoice', {
    party: 'Donor Tau',
    date: '2026-03-01',
    items: [
      { item: 'Festival Sponsorship', quantity: 4, rate: '100.00', tax: null },
    ],
  });
  await post([{ schemaName: 'SalesInvoice', name: inv.name }]);
  await pay(inv.name, '2026-03-01', '400.00');
  const cn = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    date: '2027-02-01',
    lines: [{ item: 'Festival Sponsorship', quantity: 1 }],
  });
  await post([{ schemaName: 'SalesInvoice', name: cn.name }]);

  const r26 = await read('get_donor_contributions', {
    year: 2026,
    party: 'Donor Tau',
  });
  t.equal(
    contribution(r26, 'Donor Tau', inv.name)?.amount,
    '400.00',
    '2026 keeps the 400 received'
  );
  const r27 = await read('get_donor_contributions', {
    year: 2027,
    party: 'Donor Tau',
  });
  const o = donor(r27, 'Donor Tau');
  t.equal(o?.contributions.length, 0, '2027: no contribution');
  const a = o?.adjustments.find((x: Any) => x.name === inv.name);
  t.deepEqual(
    [a?.amount, a?.inLetter, a?.returnedInFull, a?.date],
    ['-100.00', false, false, '2027-02-01'],
    '2027: -100.00, an adjustment on the credit note date, not in the letter'
  );
  // 91b v2 (Product/UX S3 1): the row names the credit note, and the gift
  // and its year it is on.
  t.deepEqual(
    [
      a?.laterYear?.gift,
      a?.laterYear?.giftYear,
      a?.laterYear?.creditNotes?.map((x: Any) => [x.name, x.date, x.amount]),
    ],
    [inv.name, 2026, [[cn.name, '2027-02-01', '-100.00']]],
    'a credit note on the 2026 gift, named, dated and linked'
  );
  t.deepEqual(
    [o?.total, o?.deductible],
    ['-100.00', '0.00'],
    'the card nets it'
  );
  const c27 = await read('get_donor_acknowledgment_check', { year: 2027 });
  t.notOk(
    listed(
      [...c27.missingAcknowledgments, ...c27.missingDisclosures],
      inv.name
    ),
    'in no check'
  );
});

test('91b item 7: P1 compares the account too (verifier v3m3)', async (t) => {
  const je = await gift('Donor Beta', '2026-08-01', '25.00');
  const posted = await fyo.doc.getDoc('JournalEntry', je, {
    skipDocumentCache: true,
  });
  await ((posted.accounts as Any[])[1] as Any).set(
    'account',
    'Gift Shop Sales'
  );
  const edited = await posted.sync().then(
    () => null,
    (e: Error) => e
  );
  fyo.doc.removeFromCache('JournalEntry', je);
  const stored = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account'],
    filters: { parent: je, party: 'Donor Beta' },
  })) as Any[];
  t.ok(
    edited?.message?.includes('a party is allowed only on'),
    `a posted gift line moved in place to Gift Shop Sales, party kept, is refused (${
      edited?.message ?? 'saved'
    })`
  );
  t.equal(stored[0]?.account, 'Individual Gifts', 'the stored line is kept');
});

test('91b items 3, 4 and v2 S4 1, 3: entries with no donor, what the letter misses, pledges, made for', async (t) => {
  const r = await read('get_donor_contributions', { year: 2026 });
  // Item 3: the entries with no donor, by name.
  t.equal(
    r.unattributed.entries?.length,
    r.unattributed.count,
    'each entry with no donor is listed'
  );
  t.ok(
    r.unattributed.entries?.every(
      (e: Any) =>
        e.schemaName === 'JournalEntry' &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
        typeof e.amount === 'string' &&
        typeof e.name === 'string'
    ),
    'with document, date and amount'
  );
  // v2 S4 1: a part-paid invoice's pledge names its invoice.
  const l = donor(r, 'Donor Lambda');
  t.ok(
    l.pledges.some((x: Any) => x.name === D.lambda && x.pledged === '400.00'),
    'the part-paid invoice is named with its 400 pledged'
  );
  // v2 S4 3: a letter made for an earlier amount.
  const cn2 = await write('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    invoiceType: 'SalesInvoice',
    invoice: D.kappa,
    date: '2026-06-01',
    lines: [{ item: 'Festival Sponsorship', quantity: 1 }],
  });
  await post([{ schemaName: 'SalesInvoice', name: cn2.name }]);
  const k = contribution(
    await read('get_donor_contributions', { year: 2026, party: 'Donor Kappa' }),
    'Donor Kappa',
    D.kappa
  );
  t.deepEqual(
    [k?.amount, k?.acknowledged, k?.madeFor?.amount],
    ['200.00', false, '300.00'],
    'Kappa: 200 now, made for 300, changed since'
  );

  // Item 4: the letter needs the address and the EIN.
  t.deepEqual(
    r.letterMissing,
    ['ein'],
    'an address, no EIN: the EIN is missing'
  );
  const bad = await fails('update_accounting_settings', { ein: '12-345678' });
  t.equal(bad.details?.field, 'ein', 'an EIN is 9 digits');
  const set = await write('update_accounting_settings', { ein: '123456789' });
  t.equal(set.after.ein, '12-3456789', 'stored as XX-XXXXXXX');
  t.ok(set.auditRecord, 'recorded (SettingChanged)');
  t.deepEqual(
    (await read('get_donor_contributions', { year: 2026 })).letterMissing,
    [],
    'nothing missing'
  );
  const letter = await write('print_donor_letter', {
    party: 'Donor Kappa',
    year: 2026,
  });
  t.equal(letter.letter.organization.ein, '12-3456789', 'the letter has it');
  // S4 4: a US letter's dates and dollars.
  t.ok(
    /^[A-Z][a-z]+ \d{1,2}, \d{4}$/.test(letter.letter.date),
    `the date as a US letter writes it (${letter.letter.date})`
  );
  t.equal(letter.letter.rows[0]?.received, '$200.00', 'dollars, not "200.00"');
  t.equal(letter.letter.rows[0]?.date, 'May 1, 2026');
  t.notOk(
    letter.letter.intro.includes('Amounts are in'),
    'no "Amounts are in USD"'
  );
  const cleared = await write('update_accounting_settings', { ein: null });
  t.equal(cleared.after.ein, null, 'null clears it');
  t.deepEqual(
    (await read('get_donor_contributions', { year: 2026 })).letterMissing,
    ['ein'],
    'and it is missing again'
  );
  // 91b v4 (verifier note): through the file, not the cache: no taxId row
  // is stored, and a fresh read still finds it missing.
  t.notOk(
    (
      await fyo.db.getSingleValues({
        fieldname: 'taxId',
        parent: 'AccountingSettings',
      })
    ).length,
    'no taxId row is stored'
  );
  fyo.doc.removeFromCache('AccountingSettings', 'AccountingSettings');
  await fyo.doc.getDoc('AccountingSettings');
  t.deepEqual(
    (await read('get_donor_contributions', { year: 2026 })).letterMissing,
    ['ein'],
    'read again from the file: still missing'
  );
});

test('views and the approver POSTs', async (t) => {
  const v = await view('donors', { year: '2026' });
  t.equal(v.status, 200);
  t.ok(donor(v.payload.donors, 'Festival Sponsor'), 'the donors view');
  t.equal((await view('donor-check', { year: '2026' })).status, 200);
  t.equal(
    (await view('donors', { year: '2026' }, AGENT_TOKEN)).status,
    403,
    'the agent token is refused'
  );

  const h0 = await frozenHash();
  const p = await approverPost('contribution-value', {
    schemaName: 'SalesInvoice',
    name: D.sponsor,
    value: '120.00',
    description: '2 festival tickets',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'checked',
  });
  t.equal(p.status, 200, 'the Human sets a value');
  // Issue 360: another one, only tried: it can be confirmed with a passkey.
  const [one, two] = await triedTwice(fyo, () =>
    approverPost('contribution-value', {
      schemaName: 'SalesInvoice',
      name: D.sponsor,
      value: '121.00',
      description: '2 festival tickets',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    })
  );
  t.equal(one.length, 1, 'it says what changes');
  t.deepEqual(two, one, 'the same at one signed time');
  const l = await approverPost('donor-letter', {
    party: 'Donor Beta',
    year: 2026,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'year-end letter',
  });
  t.equal(l.status, 200, 'the Human produces a letter');
  t.ok(l.payload.letter.pdfBase64.startsWith('JVBER'));
  keep('donor-letter-beta-two-gifts.pdf', l.payload.letter.pdfBase64);
  t.notOk(
    listed(
      (await read('get_donor_acknowledgment_check', { year: 2026 }))
        .missingAcknowledgments,
      D.beta400
    ),
    'the 400 is covered now'
  );
  t.equal(
    await frozenHash(),
    h0,
    'the POSTs post nothing and touch no approval'
  );
  t.equal(
    (
      await approverPost(
        'donor-letter',
        { party: 'Donor Beta', year: 2026 },
        AGENT_TOKEN
      )
    ).status,
    403,
    'the agent token is refused'
  );
});

test('teardown', async () => {
  await closeTestFyo(fyo, __filename);
});
