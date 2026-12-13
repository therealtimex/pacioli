/**
 * Pacioli (task rsn): a reason on credit and debit notes.
 *
 * - create_draft_credit_note refuses without `returnReason`
 *   (VALIDATION_ERROR naming it) and stores the one given; the core refuses
 *   a new return without one.
 * - The reason is in the approved content: changing it after approval makes
 *   the approval stale (fail-before: a return had no reason to sign).
 * - A return stored without one stays valid: it saves, posts, prints and
 *   cancels as before, and its content hashes as before.
 * - The print shows "Reason: …" under "Returns: <invoice>", in en, vi, pl.
 *
 * A synthetic US company; all names and figures are made up (rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { postingContent } from 'models/posting/postingContent';
import { RETURN_REASON_REQUIRED } from 'models/baseModels/Invoice/returnReason';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { factLinePlaces, getPdfEngine } from '../print/pdfEngine';
import { printModel } from '../print/printModel';
import type { PrintLanguage } from '../print/language';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-rsn-reason-01';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const SI = 'SalesInvoice';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `rsn-${tool}-${++seq}`,
    agentId: 'rsn-agent',
    reason: 'rsn test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} did not fail`);
}
async function approve(schemaName: string, name: string, action = 'submit') {
  const req = await write('request_approval', { schemaName, name, action });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  return req.approval.id as string;
}
async function post(schemaName: string, name: string) {
  await approve(schemaName, name);
  return write('submit_document', { schemaName, name });
}
async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Any[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    out[r.account] =
      (out[r.account] ?? 0) + fyo.pesa(r.debit).sub(fyo.pesa(r.credit)).float;
  }
  return out;
}
async function printed(name: string, language?: PrintLanguage) {
  const model = await printModel(fyo, SI, name, 'name', language);
  return { model, texts: (await getPdfEngine().render(model)).texts };
}
async function sale(date: string, quantity = 3) {
  const inv = await write('create_draft_sales_invoice', {
    party: 'RR Customer',
    date,
    items: [{ item: 'RR Widget', quantity, rate: '100.00', tax: null }],
  });
  await post(SI, inv.name);
  return inv.name as string;
}

test('setup: a US company, a customer, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Return Reason Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'RR Customer', role: 'Customer' });
  await write('create_item', {
    name: 'RR Widget',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

test('create_draft_credit_note: refused without a reason, naming returnReason; stores the one given', async (t) => {
  const inv = await sale('2026-03-02');
  const base = { invoiceType: SI, invoice: inv, date: '2026-03-05' };
  for (const [label, extra] of [
    ['missing', {}],
    ['blank', { returnReason: '   ' }],
  ] as const) {
    const err = await fails('create_draft_credit_note', { ...base, ...extra });
    t.equal(err.code, 'VALIDATION_ERROR', `${label}: VALIDATION_ERROR`);
    t.equal(err.details?.field, 'returnReason', `${label}: names returnReason`);
  }
  t.equal(
    (await fyo.db.getAllRaw(SI, { filters: { returnAgainst: inv } })).length,
    0,
    'nothing was saved'
  );

  const note = await write('create_draft_credit_note', {
    ...base,
    returnReason: '  1 unit returned damaged  ',
    lines: [{ item: 'RR Widget', quantity: 1 }],
  });
  t.equal(note.returnReason, '1 unit returned damaged', 'returned, trimmed');
  const [raw] = (await fyo.db.getAllRaw(SI, {
    fields: ['returnReason'],
    filters: { name: note.name },
  })) as Any[];
  t.equal(raw.returnReason, '1 unit returned damaged', 'stored on the note');

  // Debit notes take it the same way (the same tool).
  await write('create_party', { name: 'RR Supplier', role: 'Supplier' });
  const bill = await write('create_draft_purchase_invoice', {
    party: 'RR Supplier',
    date: '2026-03-02',
    items: [{ item: 'RR Widget', quantity: 2, rate: '40.00', tax: null }],
  });
  await post('PurchaseInvoice', bill.name);
  const missing = await fails('create_draft_credit_note', {
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    date: '2026-03-06',
  });
  t.equal(missing.details?.field, 'returnReason', 'a debit note needs one too');
  const dn = await write('create_draft_credit_note', {
    invoiceType: 'PurchaseInvoice',
    invoice: bill.name,
    date: '2026-03-06',
    returnReason: 'Price agreed lower after delivery',
  });
  t.equal(dn.returnReason, 'Price agreed lower after delivery');
});

test('the core refuses a new return without a reason', async (t) => {
  const inv = await fyo.doc.getDoc(SI, await sale('2026-03-10'));
  for (const reason of [undefined, '', '  ']) {
    const ret = (await (inv as Any).getReturnDoc()) as Any;
    if (reason !== undefined) await ret.set('returnReason', reason);
    try {
      await ret.sync();
      t.fail(`saved with ${JSON.stringify(reason)}`);
    } catch (err) {
      t.equal(
        (err as Error).message,
        RETURN_REASON_REQUIRED,
        `refused with ${JSON.stringify(reason ?? null)}`
      );
    }
  }
  const ret = (await (inv as Any).getReturnDoc()) as Any;
  await ret.set('returnReason', 'Order cancelled by the customer');
  await ret.sync();
  t.ok(ret.name, 'saved with a reason');
  t.equal(
    (await fyo.db.getAllRaw(SI, { filters: { returnAgainst: inv.name! } }))
      .length,
    1,
    'only the one with a reason was saved'
  );
});

test('the reason is approved: changing it after approval makes the approval stale; the posting is unchanged', async (t) => {
  const inv = await sale('2026-03-12', 2);
  const note = await write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: inv,
    date: '2026-03-13',
    returnReason: 'Wrong colour sent',
  });
  const req = await write('request_approval', { schemaName: SI, name: note.name });
  t.equal(
    req.approval.snapshot.returnReason,
    'Wrong colour sent',
    'the approver is shown the reason'
  );
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );

  const doc = await fyo.doc.getDoc(SI, note.name);
  await doc.set('returnReason', 'Customer changed their mind');
  await doc.sync();
  const stale = await fails('submit_document', { schemaName: SI, name: note.name });
  t.equal(stale.code, 'APPROVAL_STALE', 'a changed reason: the approval is stale');

  await post(SI, note.name);
  t.deepEqual(
    await ledger(note.name),
    { Debtors: -200, Sales: 200 },
    'posts the return as any note: Dr Sales 200, Cr Debtors 200'
  );
});

test('a return stored without a reason stays valid: saves, posts, prints, cancels; hashes as before', async (t) => {
  const inv = await sale('2026-03-15', 1);
  const note = await write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: inv,
    date: '2026-03-16',
    returnReason: 'set, then cleared to look stored before the field',
  });
  await fyo.db.update(SI, { name: note.name, returnReason: null });
  fyo.doc.removeFromCache(SI, note.name);

  const old = await fyo.doc.getDoc(SI, note.name);
  t.equal(old.returnReason ?? null, null, 'no reason stored');
  t.notOk(
    'returnReason' in postingContent(old),
    'its approved content has no reason key, so it hashes as before'
  );
  await old.sync();
  t.pass('it saves');

  await post(SI, note.name);
  t.deepEqual(await ledger(note.name), { Debtors: -100, Sales: 100 }, 'it posts');
  const { model, texts } = await printed(note.name);
  t.notOk('returnReason' in model, 'no reason in its print model');
  t.ok(texts.includes(`Returns: ${inv}`), 'it prints, with the invoice it returns');
  t.notOk(
    texts.some((x) => x.startsWith('Reason:')),
    'and no Reason line'
  );

  await approve(SI, note.name, 'cancel');
  await write('cancel_document', { schemaName: SI, name: note.name });
  const [raw] = (await fyo.db.getAllRaw(SI, {
    fields: ['cancelled'],
    filters: { name: note.name },
  })) as Any[];
  t.ok(raw.cancelled, 'it cancels');
});

test('the print: "Reason: …" right under "Returns: <invoice>", in en, vi and pl; a long one wraps', async (t) => {
  const inv = await sale('2026-03-20', 1);
  const note = await write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: inv,
    date: '2026-03-21',
    returnReason: 'Damaged in transit',
  });
  for (const [lang, returns, reason] of [
    ['en', 'Returns', 'Reason'],
    ['vi', 'Trả lại cho', 'Lý do'],
    ['pl', 'Korekta do', 'Powód'],
  ] as const) {
    const { texts } = await printed(note.name, lang);
    const at = texts.indexOf(`${returns}: ${inv}`);
    t.ok(at >= 0, `${lang}: the invoice it returns`);
    t.equal(texts[at + 1], `${reason}: Damaged in transit`, `${lang}: the reason under it`);
  }

  const long =
    'The customer returned the whole order because the goods arrived two weeks late and the season had ended; agreed by phone with the owner';
  const doc = await fyo.doc.getDoc(SI, note.name);
  await doc.set('returnReason', `${long}\nSecond line`);
  await doc.sync();
  const { texts } = await printed(note.name);
  const at = texts.indexOf(`Returns: ${inv}`);
  const lines: string[] = [];
  for (let i = at + 1; i < texts.length && !texts[i].startsWith('Currency'); i++) {
    if (lines.length && !long.includes(texts[i]) && texts[i] !== 'Second line') break;
    lines.push(texts[i]);
  }
  t.ok(lines.length >= 3, `wrapped over ${lines.length} lines`);
  t.ok(lines[0].startsWith('Reason: The customer'), 'starts with the label');
  t.equal(
    lines.join(' ').replace(/^Reason: /, '').replace(' Second line', ''),
    long,
    'every word printed, in order'
  );
  t.equal(lines[lines.length - 1], 'Second line', "the owner's line break kept");
});

test('the print: one line right-aligned like every fact; a wrapped reason a left-aligned block in the facts column (Product/UX S3-1)', (t) => {
  t.deepEqual(
    factLinePlaces(['Reason: Damaged in transit'], 500, 230),
    [{ text: 'Reason: Damaged in transit', x: 500, right: true }],
    'one line: right-aligned'
  );
  t.deepEqual(
    factLinePlaces(['Reason: The customer', 'returned it'], 500, 230),
    [
      { text: 'Reason: The customer', x: 270, right: false },
      { text: 'returned it', x: 270, right: false },
    ],
    'wrapped: every line starts at the column\'s left edge'
  );
  t.end();
});

test('teardown', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
