/**
 * Pacioli (#31): US 1099 contractor totals, on a synthetic US company
 * (preview, needs local review).
 *
 * 2026, by hand:
 * - Payee Alpha (1099-NEC 1a, TIN 987-65-4321): paid 1,500.00 (10 Mar) and
 *   1,000.00 (15 Jun); a 700.00 payment (5 Jul) posted then cancelled; a
 *   refund of 200.00 from Alpha (a journal entry, Dr Cash, 20 Aug). Total
 *   1,500 + 1,000 − 200 = 2,300.00 ≥ 2,000: reportable. Its December
 *   invoice (800.00, 1 Dec) is paid on 5 January 2027: in 2027, not 2026.
 * - Payee Beta (1099-MISC 1, rents, TIN 876-54-3210): paid 500.00 (10 Feb)
 *   and 300.00 by a journal entry through Cash (1 Mar); a 100.00 contra
 *   (Dr its payable, Cr an expense, no Cash) doesn't count. 800.00 < 2,000:
 *   below the threshold.
 * - Royalty Gamma (1099-MISC 2, royalties, no TIN): paid 15.00 (2 Apr).
 *   15 ≥ 10 (box 2's threshold, not 2,000): reportable, TIN_MISSING.
 * - Plain Supplier (not a payee): paid 400.00: in nonPayeesPaid.
 *
 * 2027 has no IRS table: thresholds are required per box in use.
 *
 * The TINs must appear in full nowhere an agent or the log can read:
 * every read tool's answer, the AgentToolCall rows, the AuditRecords, the
 * views, the CSV, and the server's log (a server run at the end).
 *
 * All names, TINs and figures are made up (shared rule 9).
 */
import { createHmac } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Money } from 'pesa';
import { resolveSetupWizardOptions } from 'server/core';
import { startServer } from 'server/app';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { getFyo } from 'server/core';
import { DatabaseManager } from 'backend/database/manager';
import { DATABASE_ERROR_MESSAGE } from 'utils/sqlError';
import { withDbTransaction } from 'models/dbTransaction';
import Observable from 'fyo/utils/observable';
import { journalPartyAmounts, THRESHOLDS_1099 } from 'reports/us/form1099';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { ensureRedactionKey } from '../secretInputs';
import { hashRequest } from '../store';
import { FORM_1099_CSV_COLUMNS } from '../tools/us1099';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-us1099-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TIN_A = '987654321';
const TIN_B = '876543210';
/** Every form a full TIN could take in output. */
/** TINs given in calls a database error fails (lead r31). */
const TIN_STUB = '111223333';
const TIN_TRIGGER = '222334444';
const LEAKS = [TIN_A, TIN_B, '987-65-4321', '876-54-3210', '98-7654321', '87-6543210', TIN_STUB, TIN_TRIGGER];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
/** Everything the tools answered or refused with, scanned at the end. */
const seen: unknown[] = [];
const read = async (tool: string, input: Record<string, unknown>) => {
  try {
    const out = (await invokeAgentTool(fyo, tool, input)).result as Any;
    seen.push(out);
    return out;
  } catch (e) {
    seen.push(e);
    throw e;
  }
};
const who = { agentId: 'us1099-agent', reason: 'US 1099 test' };
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, { idempotencyKey: key ?? `us1099-${tool}-${++seq}`, ...who, ...input });
async function fails(tool: string, input: Record<string, unknown>, key?: string) {
  try {
    await write(tool, input, key);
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
    { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'ok' },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length) throw new Error(JSON.stringify(out.stoppedAt));
}
const leaf = async (filters: Record<string, unknown>) =>
  ((await fyo.db.getAllRaw('Account', { fields: ['name'], filters: { isGroup: false, ...filters }, orderBy: 'name' })) as Any[])[0]
    .name as string;
let payable = '';
let expense = '';
async function bill(party: string, date: string, amount: string) {
  const b = await write('create_draft_purchase_invoice', {
    party,
    date,
    items: [{ item: 'Contract Work', quantity: 1, rate: amount, tax: null }],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: b.name }]);
  return b.name as string;
}
async function pay(invoice: string, date: string, amount: string) {
  const p = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice,
    amount,
    date,
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  await post([{ schemaName: 'Payment', name: p.payment.name }]);
  return p.payment.name as string;
}
async function journal(date: string, lines: Record<string, unknown>[]) {
  const j = await write('create_draft_journal_entry', { date, userRemark: '1099 test', lines });
  await post([{ schemaName: 'JournalEntry', name: j.name }]);
  return j.name as string;
}
const totals = (input: Record<string, unknown>) => read('get_1099_totals', input);
const row = (r: Any, party: string) =>
  [...r.reportable, ...r.belowThreshold].find((p: Any) => p.party === party);

const D: Record<string, string> = {};
/** The company's redaction key as stored, read from the database. */
const storedKey = async (f = fyo) =>
  ((await f.db.getSingleValues({ fieldname: 'redactionKey', parent: 'Misc' }))[0]?.value as string | undefined) ?? null;
const keyedHash = (key: string, input: Record<string, unknown>) =>
  hashRequest('set_party_1099', {
    ...input,
    tin: `hmac-sha256:${createHmac('sha256', key).update(`set_party_1099\0tin\0${input.tin as string}`).digest('hex')}`,
  });
let firstKey = '';

test('setup: a US company, suppliers and their 2026 payments', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Tenninetynine Synthetic Inc',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  payable = await leaf({ accountType: 'Payable' });
  expense = await leaf({ rootType: 'Expense' });
  await write('create_item', {
    name: 'Contract Work',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await leaf({ rootType: 'Income' }),
    expenseAccount: expense,
    rate: '100.00',
    tax: null,
  });
  for (const name of ['Payee Alpha', 'Payee Beta', 'Royalty Gamma', 'Plain Supplier']) {
    await write('create_party', { name, role: 'Supplier' });
  }
  await write('create_party', { name: 'Customer Delta', role: 'Customer' });
  await write('update_accounting_settings', { enablePartialPayment: true });

  D.a1 = await bill('Payee Alpha', '2026-03-01', '1500.00');
  D.pa1 = await pay(D.a1, '2026-03-10', '1500.00');
  D.a2 = await bill('Payee Alpha', '2026-06-01', '1000.00');
  D.pa2 = await pay(D.a2, '2026-06-15', '1000.00');
  D.a3 = await bill('Payee Alpha', '2026-07-01', '700.00');
  D.pa3 = await pay(D.a3, '2026-07-05', '700.00');
  D.a4 = await bill('Payee Alpha', '2026-12-01', '800.00');
  D.pa4 = await pay(D.a4, '2027-01-05', '800.00');
  D.ja = await journal('2026-08-20', [
    { account: 'Cash', debit: '200.00' },
    { account: payable, credit: '200.00', party: 'Payee Alpha' },
  ]);
  D.b1 = await bill('Payee Beta', '2026-02-01', '900.00');
  D.pb1 = await pay(D.b1, '2026-02-10', '500.00');
  D.jb = await journal('2026-03-01', [
    { account: payable, debit: '300.00', party: 'Payee Beta' },
    { account: 'Cash', credit: '300.00' },
  ]);
  D.jc = await journal('2026-03-02', [
    { account: payable, debit: '100.00', party: 'Payee Beta' },
    { account: expense, credit: '100.00' },
  ]);
  D.g1 = await bill('Royalty Gamma', '2026-04-01', '15.00');
  D.pg1 = await pay(D.g1, '2026-04-02', '15.00');
  D.s1 = await bill('Plain Supplier', '2026-05-01', '400.00');
  D.ps1 = await pay(D.s1, '2026-05-02', '400.00');

  // A December 2025 payment to Alpha, cancelled now: its reversal rows are
  // dated the cancel day, another year, so only the live-row filter keeps it
  // out of 2025.
  D.a0 = await bill('Payee Alpha', '2025-12-10', '600.00');
  D.pa0 = await pay(D.a0, '2025-12-20', '600.00');

  // The 5 July payment to Alpha, and the 2025 one, cancelled (their own approvals).
  for (const name of [D.pa3, D.pa0]) {
    const creq = await write('request_approval', { schemaName: 'Payment', name, action: 'cancel' });
    await decideApproval(
      fyo,
      creq.approval.id,
      { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'ok' },
      APPROVER_TOKEN
    );
    await write('cancel_document', { schemaName: 'Payment', name });
    t.ok(
      Boolean(((await fyo.db.getAllRaw('Payment', { fields: ['cancelled'], filters: { name } })) as Any[])[0].cancelled),
      `${name} is cancelled`
    );
  }
  const reversal = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date'],
    filters: { referenceName: D.pa0, reverted: true },
    orderBy: 'date',
  })) as Any[];
  t.ok(
    reversal.some((e) => !String(e.date instanceof Date ? e.date.toISOString() : e.date).startsWith('2025')),
    "the 2025 payment's reversal rows are dated the cancel day, not in 2025"
  );
});

test('the redaction key: made in a step of its own, before the first secret call (core-dev-2 #31 note 2)', async (t) => {
  t.equal(await storedKey(), null, 'no key before the first call with a secret');
  const inside = (await withDbTransaction(fyo, () => ensureRedactionKey(fyo)).catch((e: unknown) => e)) as AgentToolError;
  t.ok(inside instanceof AgentToolError, 'it is not made inside a transaction: an AgentToolError (agent-dev r74 note 1)');
  t.equal(inside.code, 'EXECUTION_ERROR');
  t.ok(inside.message.includes('outside a database transaction') && inside.message.includes('call the tool again'), 'saying what to do');
  t.equal(await storedKey(), null, 'and nothing was stored');

  // The first secret call is refused: the key is made and committed first.
  const first = { idempotencyKey: 'us1099-first-refused', ...who, party: 'Plain Supplier', is1099Payee: true, form: 'NEC', box: '1a', tin: '12345' };
  t.equal((await fails('set_party_1099', first, first.idempotencyKey)).details?.field, 'tin', 'the first secret call is refused');
  firstKey = (await storedKey()) as string;
  t.ok(/^[0-9a-f]{64}$/.test(firstKey), 'the key is stored all the same: 32 random bytes as hex');
  const [row] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['requestHash'],
    filters: { name: first.idempotencyKey },
  })) as Any[];
  t.equal(row.requestHash, keyedHash(firstKey, first), "the refused call's hash is taken with the stored key");

  // A transaction that rolls back, and the document cache emptied as a
  // rollback does (and singles reloaded, core-dev-2's ledger fix 1b): the
  // key stays.
  await withDbTransaction(fyo, async () => {
    await ensureRedactionKey(fyo);
    throw new Error('rolled back');
  }).catch(() => undefined);
  fyo.doc.docs = new Observable();
  t.equal(await storedKey(), firstKey, 'after a rollback the stored key is the same');
  t.equal(await ensureRedactionKey(fyo), firstKey, 'and so is the one calls use');
  // The same call again matches the stored hash, so it runs again (a
  // refused call is retried, not replayed) and is refused the same way; a
  // different TIN under the same key would not match.
  const again = await fails('set_party_1099', first, first.idempotencyKey);
  t.deepEqual([again.code, again.details?.field], ['VALIDATION_ERROR', 'tin'], 'the same call again: its hash matches, it runs and is refused again');
  const other = await fails('set_party_1099', { ...first, tin: '54321' }, first.idempotencyKey);
  t.equal(other.code, 'IDEMPOTENCY_KEY_REUSED', 'another TIN under that key does not match');
});

test('set_party_1099: payees, the checks, and no TIN in any answer', async (t) => {
  const a = await write('set_party_1099', { party: 'Payee Alpha', is1099Payee: true, form: 'NEC', box: '1a', tin: '987-65-4321' });
  t.deepEqual(
    [a.is1099Payee, a.form1099, a.box1099, a.tinLast4, a.changed],
    [true, 'NEC', '1a', '4321', true],
    'Alpha: NEC 1a, the TIN as its last four'
  );
  t.equal(
    ((await fyo.db.getAllRaw('Party', { fields: ['tin'], filters: { name: 'Payee Alpha' } })) as Any[])[0].tin,
    TIN_A,
    'stored as 9 digits, dashes dropped'
  );
  await write('set_party_1099', { party: 'Payee Beta', is1099Payee: true, form: 'MISC', box: '1', tin: TIN_B });
  await write('set_party_1099', { party: 'Royalty Gamma', is1099Payee: true, form: 'MISC', box: '2' });

  const short = await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true, form: 'NEC', box: '1a', tin: '98765432' });
  t.equal(short.details?.field, 'tin', 'an 8-digit TIN is refused on tin');
  t.notOk(/\d{4}/.test(short.message), 'the refusal names no digits of it');
  t.equal(
    (await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true, form: 'NEC', box: '2' })).details?.field,
    'box',
    "a box of another form is refused"
  );
  t.equal(
    (await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true, form: 'MISC', box: '1a' })).details?.field,
    'box',
    '1a is not a MISC box'
  );
  // NFC (master fc4cd35d composes every tool string) leaves full-width
  // digits as they are (only NFKC would fold them): not a TIN, and the
  // refused call's stored request keeps them masked.
  const wide = '\uFF19\uFF18\uFF17\uFF16\uFF15\uFF14\uFF13\uFF12\uFF11';
  const wideKey = 'us1099-wide-digits-0001';
  t.equal(
    (await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true, form: 'NEC', box: '1a', tin: wide }, wideKey)).details?.field,
    'tin',
    'full-width digits are refused on tin'
  );
  const [wideRow] = (await fyo.db.getAllRaw('AgentToolCall', { fields: ['request'], filters: { name: wideKey } })) as Any[];
  t.equal(JSON.parse(wideRow.request).tin, `*****${wide.slice(-4)}`, 'and masked in the stored request');
  for (const tin of ['9876543210', '98765432A', '987 65 432']) {
    t.equal(
      (await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true, form: 'NEC', box: '1a', tin })).details?.field,
      'tin',
      `a TIN must be 9 digits: ${tin.length} characters refused`
    );
  }
  t.equal(
    (await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true })).details?.field,
    'form',
    'a payee needs its form'
  );
  t.equal(
    (await fails('set_party_1099', { party: 'Customer Delta', is1099Payee: true, form: 'NEC', box: '1a' })).details?.field,
    'is1099Payee',
    'a customer is not a payee'
  );

  // The core refuses the same on every path (the UI, an import).
  const doc = await fyo.doc.getDoc('Party', 'Plain Supplier');
  await doc.set('is1099Payee', true);
  await doc.set('form1099', 'NEC');
  await doc.set('box1099', '1a');
  await doc.set('tin', '12-3456789');
  let coreMessage = '';
  try {
    await doc.sync();
  } catch (e) {
    coreMessage = (e as Error).message;
  }
  t.ok(coreMessage.startsWith('tin:'), 'the core refuses a TIN with a dash, on tin');
  t.notOk(coreMessage.includes('3456789'), 'and does not repeat it');
  await doc.load();

  const same = await write('set_party_1099', { party: 'Payee Alpha', is1099Payee: true, form: 'NEC', box: '1a', tin: TIN_A });
  t.equal(same.changed, false, 'the same TIN again is no change');

  const party = await read('get_contacts', { party: 'Payee Alpha' }).catch(() => null);
  if (party) seen.push(party);
  const audit = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'targetName', 'before', 'after'],
    filters: { kind: 'Party1099Changed' },
    orderBy: 'name',
  })) as Any[];
  t.deepEqual(
    audit.map((r) => r.targetName).sort(),
    ['Payee Alpha', 'Payee Beta', 'Royalty Gamma'],
    'one Party1099Changed per change'
  );
  t.equal(JSON.parse(audit.find((r) => r.targetName === 'Payee Alpha').after).tinLast4, '4321', 'the audit keeps the last four');
});

test('the tool-call log: the TIN masked, the hash keyed (lead r28)', async (t) => {
  const key = 'us1099-log-alpha-0001';
  const input = { party: 'Payee Beta', is1099Payee: true, form: 'MISC', box: '1', tin: '876-54-3299' };
  await write('set_party_1099', input, key);
  const [callRow] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request', 'requestHash', 'response', 'error'],
    filters: { name: key },
  })) as Any[];
  const request = JSON.parse(callRow.request);
  t.equal(request.tin, '*******3299', 'the stored request keeps the TIN masked (the input as given, dashes too)');
  t.notOk(String(callRow.request).includes('876-54-3299'), 'not in the stored request');

  const plain = hashRequest('set_party_1099', { idempotencyKey: key, ...who, ...input });
  const digitsOnly = hashRequest('set_party_1099', { idempotencyKey: key, ...who, ...input, tin: '876543299' });
  t.notEqual(callRow.requestHash, plain, 'the hash is not the plain hash of the request (which a 10^9 search would reverse)');
  t.notEqual(callRow.requestHash, digitsOnly, 'nor of its digits');
  const k = (await storedKey()) as string;
  t.equal(k, firstKey, 'the key made before the first call, unchanged');
  const keyed = hashRequest('set_party_1099', {
    idempotencyKey: key,
    ...who,
    ...input,
    tin: `hmac-sha256:${createHmac('sha256', k).update(`set_party_1099\0tin\0${input.tin}`).digest('hex')}`,
  });
  t.equal(callRow.requestHash, keyed, 'the hash takes the TIN as an HMAC keyed by Misc.redactionKey');

  const replay = await invokeAgentTool(fyo, 'set_party_1099', { idempotencyKey: key, ...who, ...input });
  t.equal(replay.idempotency?.replayed, true, 'the same call again replays');
  const reused = await fails('set_party_1099', { ...input, tin: '876-54-1299' }, key);
  t.equal(reused.code, 'IDEMPOTENCY_KEY_REUSED', 'another TIN under the same key is refused, even with the same last four');
  await write('set_party_1099', { party: 'Payee Beta', is1099Payee: true, form: 'MISC', box: '1', tin: TIN_B });

  const k2 = await fails('set_party_1099', { party: 'Payee Beta', is1099Payee: true, tin: '87654' }, 'us1099-log-bad-0001');
  t.equal(k2.details?.field, 'tin');
  const [failed] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request', 'error'],
    filters: { name: 'us1099-log-bad-0001' },
  })) as Any[];
  t.equal(JSON.parse(failed.request).tin, '*****', 'a value shorter than 8 (a typo) is all masked');
  t.notOk(String(failed.error).includes('87654'), 'the stored error does not repeat it');
});

test('get_1099_totals 2026: payments by payment date, refunds netted, cancelled out, per-box thresholds', async (t) => {
  const r = await totals({ year: 2026 });
  t.deepEqual(
    r.reportable.map((p: Any) => [p.party, p.form, p.box, p.total, p.threshold, p.tinLast4]),
    [
      ['Payee Alpha', 'NEC', '1a', '2300.00', '2000.00', '4321'],
      ['Royalty Gamma', 'MISC', '2', '15.00', '10.00', null],
    ],
    'reportable: Alpha (1,500 + 1,000 − 200) and Gamma (15.00 ≥ box 2 royalties $10)'
  );
  t.deepEqual(
    r.belowThreshold.map((p: Any) => [p.party, p.form, p.box, p.total, p.threshold]),
    [['Payee Beta', 'MISC', '1', '800.00', '2000.00']],
    'below: Beta, 500 + 300 by a journal entry through Cash; its contra not counted'
  );
  const alpha = row(r, 'Payee Alpha');
  t.deepEqual(
    alpha.documents.map((d: Any) => [d.referenceType, d.name, d.date, d.amount]),
    [
      ['Payment', D.pa1, '2026-03-10', '1500.00'],
      ['Payment', D.pa2, '2026-06-15', '1000.00'],
      ['JournalEntry', D.ja, '2026-08-20', '-200.00'],
    ],
    "Alpha's documents: the cancelled 5 July payment is not there; the January 2027 payment is not in 2026"
  );
  t.deepEqual([alpha.payments, alpha.refunds], [2, '200.00'], 'two payments, 200.00 refunded');
  t.deepEqual(
    row(r, 'Payee Beta').documents.map((d: Any) => d.name),
    [D.pb1, D.jb],
    "Beta: the payment and the journal entry through Cash; not the contra"
  );
  t.deepEqual(r.nonPayeesPaid, ['Plain Supplier'], 'a supplier paid that is not a payee');
  t.deepEqual(r.nonPayeeTotals, [{ party: 'Plain Supplier', total: '400.00' }], 'usu1: and what it was paid');
  t.deepEqual(
    r.warnings.map((w: Any) => [w.code, w.party]),
    [['TIN_MISSING', 'Royalty Gamma']],
    'a reportable payee without a TIN'
  );
  t.deepEqual(
    Object.entries(r.thresholds).map(([k, v]: Any) => [k, v.amount]),
    [['NEC-1a', '2000.00'], ['MISC-1', '2000.00'], ['MISC-2', '10.00']],
    'the thresholds of the boxes in use, from the table'
  );
  t.ok(r.thresholds['MISC-2'].source.includes('12/2026'), 'citing the instructions revision');
  t.ok(r.note.includes('check') && r.note.includes('IRS instructions'), 'preview: check against the IRS instructions before filing');
  t.deepEqual(
    THRESHOLDS_1099[2026],
    { 'NEC-1a': '2000.00', 'MISC-1': '2000.00', 'MISC-2': '10.00', 'MISC-3': '2000.00', 'MISC-6': '2000.00', 'MISC-10': '600.00' },
    'the 2026 table (IRS instructions, revision 12/2026)'
  );

  const given = await totals({ year: 2026, thresholds: { 'MISC-1': '500.00' } });
  t.deepEqual(
    given.reportable.map((p: Any) => p.party),
    ['Payee Alpha', 'Payee Beta', 'Royalty Gamma'],
    'a given threshold overrides the table (Beta at 500.00)'
  );
  t.equal(given.thresholds['MISC-1'].source, 'given');

  const csv = await totals({ year: 2026, format: 'csv' });
  const lines = csv.csv.trim().split('\n');
  t.equal(lines[0], FORM_1099_CSV_COLUMNS.join(','), 'the CSV columns');
  t.deepEqual(
    lines.slice(1).map((l: string) => l.split(',').slice(0, 8)),
    [
      ['Payee Alpha', '1099-NEC', '1a', 'Nonemployee compensation', '*****4321', '2300.00', '2000.00', 'Y'],
      ['Royalty Gamma', '1099-MISC', '2', 'Royalties', '', '15.00', '10.00', 'Y'],
      ['Payee Beta', '1099-MISC', '1', 'Rents', '*****3210', '800.00', '2000.00', 'N'],
    ],
    'one row per payee, reportable first, the TIN as its last four'
  );
});

test('get_1099_totals 2025: a cancelled payment whose reversal is in another year', async (t) => {
  const r = await totals({ year: 2025, thresholds: { 'NEC-1a': '2000.00', 'MISC-1': '2000.00', 'MISC-2': '10.00' } });
  t.deepEqual(r.reportable, [], 'nobody reportable in 2025');
  t.deepEqual(
    [row(r, 'Payee Alpha').total, row(r, 'Payee Alpha').documents],
    ['0.00', []],
    "Alpha's December 2025 payment, cancelled in another year, is not counted"
  );
  t.deepEqual(r.nonPayeesPaid, []);
});

test('get_1099_totals 2027: the January payment, and no IRS table', async (t) => {
  const refused = await read('get_1099_totals', { year: 2027 }).catch((e) => e as AgentToolError);
  t.equal((refused as AgentToolError).code, 'VALIDATION_ERROR', '2027 without thresholds is refused');
  t.equal((refused as AgentToolError).details?.field, 'thresholds');
  t.ok(
    (refused as AgentToolError).message.startsWith('thresholds: ') &&
      !(refused as AgentToolError).message.startsWith('thresholds: thresholds'),
    'the field named once'
  );
  t.ok(
    ['NEC-1a', 'MISC-1', 'MISC-2'].every((k) => (refused as AgentToolError).message.includes(k)),
    'naming each box in use'
  );
  const partial = await read('get_1099_totals', { year: 2027, thresholds: { 'NEC-1a': '2000.00' } }).catch(
    (e) => e as AgentToolError
  );
  t.ok(
    (partial as AgentToolError).message.includes('MISC-1') && !(partial as AgentToolError).message.includes('NEC-1a,'),
    'a missing box is still refused'
  );
  const r = await totals({ year: 2027, thresholds: { 'NEC-1a': '2000.00', 'MISC-1': '2000.00', 'MISC-2': '10.00' } });
  t.deepEqual(
    row(r, 'Payee Alpha').documents.map((d: Any) => [d.name, d.date, d.amount]),
    [[D.pa4, '2027-01-05', '800.00']],
    "the December 2026 invoice's January payment counts in 2027"
  );
  t.deepEqual(r.reportable, [], 'nobody reaches a threshold in 2027');
});

test('get_1099_totals 2028: journal entries, other parties offset (#62, lead r34)', async (t) => {
  const liabilities = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountType'],
    filters: { isGroup: false, rootType: 'Liability' },
    orderBy: 'name',
  })) as Any[];
  const withholding = liabilities.find((a) => a.accountType !== 'Payable' && a.name !== payable)?.name as string;
  t.ok(withholding, `a liability account for the withholding: ${withholding}`);
  // verifier-2's case: a reclass between two suppliers beside a bank charge,
  // and the same reclass back.
  const reclass = await journal('2028-03-01', [
    { account: payable, debit: '5000.00', party: 'Payee Alpha' },
    { account: payable, credit: '5000.00', party: 'Plain Supplier' },
    { account: expense, debit: '10.00' },
    { account: 'Cash', credit: '10.00' },
  ]);
  const back = await journal('2028-03-02', [
    { account: payable, debit: '5000.00', party: 'Plain Supplier' },
    { account: payable, credit: '5000.00', party: 'Payee Alpha' },
    { account: expense, debit: '10.00' },
    { account: 'Cash', credit: '10.00' },
  ]);
  // A payment netted against another supplier.
  const netted = await journal('2028-04-01', [
    { account: payable, debit: '1000.00', party: 'Payee Beta' },
    { account: 'Cash', credit: '600.00' },
    { account: payable, credit: '400.00', party: 'Plain Supplier' },
  ]);
  // Withholding: a row without a party.
  const withheld = await journal('2028-05-01', [
    { account: payable, debit: '1000.00', party: 'Royalty Gamma' },
    { account: 'Cash', credit: '760.00' },
    { account: withholding, credit: '240.00' },
  ]);
  // Two payees paid in one entry, one supplier's 300 netted: shared 1,000 : 500.
  const shared = await journal('2028-06-01', [
    { account: payable, debit: '1000.00', party: 'Payee Alpha' },
    { account: payable, debit: '500.00', party: 'Payee Beta' },
    { account: 'Cash', credit: '1200.00' },
    { account: payable, credit: '300.00', party: 'Plain Supplier' },
  ]);

  // Thresholds given for 2028 (no IRS table): Alpha's exactly at its total,
  // Beta's one cent above, Gamma's exactly at its total.
  const r = await totals({ year: 2028, thresholds: { 'NEC-1a': '800.00', 'MISC-1': '1000.01', 'MISC-2': '1000.00' } });
  const docs = (party: string) =>
    row(r, party).documents.map((d: Any) => [d.name, d.amount]);
  t.deepEqual(docs('Payee Alpha'), [[shared, '800.00']], 'Alpha: the reclass and its reverse count nothing; 1,000 less its share of 300');
  t.ok(![reclass, back].some((n) => JSON.stringify(r).includes(`"${n}"`)), 'the reclasses are listed nowhere');
  t.deepEqual(
    docs('Payee Beta'),
    [[netted, '600.00'], [shared, '400.00']],
    'Beta: the netted payment counts its net (1,000 − 400); 500 less its share of 300'
  );
  t.deepEqual(docs('Royalty Gamma'), [[withheld, '1000.00']], 'Gamma: withholding has no party, so the payment stays gross');
  t.deepEqual(r.nonPayeesPaid, [], 'Plain Supplier: every row of it offset by a payee, so it was paid nothing');
  t.deepEqual(
    r.reportable.map((p: Any) => [p.party, p.total, p.threshold]),
    [
      ['Payee Alpha', '800.00', '800.00'],
      ['Royalty Gamma', '1000.00', '1000.00'],
    ],
    'a total exactly at its threshold is reportable ("$2,000 or more")'
  );
  t.deepEqual(
    r.belowThreshold.map((p: Any) => [p.party, p.total, p.threshold]),
    [['Payee Beta', '1000.00', '1000.01']],
    'one cent short is not'
  );
});

test('get_1099_totals 2029: a party\'s own correction offsets nobody (#62, verifier-2 r29)', async (t) => {
  const paid = await journal('2029-02-01', [
    { account: payable, debit: '1000.00', party: 'Payee Alpha' },
    { account: 'Cash', credit: '1000.00' },
    { account: payable, debit: '500.00', party: 'Payee Beta' },
    { account: payable, credit: '500.00', party: 'Payee Beta' },
  ]);
  const r = await totals({ year: 2029, thresholds: { 'NEC-1a': '2000.00', 'MISC-1': '2000.00', 'MISC-2': '10.00' } });
  t.deepEqual(
    row(r, 'Payee Alpha').documents.map((d: Any) => [d.name, d.amount]),
    [[paid, '1000.00']],
    'Alpha: the 1,000 paid in cash, whole'
  );
  t.deepEqual(
    [row(r, 'Payee Beta').total, row(r, 'Payee Beta').documents],
    ['0.00', []],
    'Beta: its rows net to nothing, so it was paid nothing and lists no document'
  );
  t.deepEqual(r.nonPayeesPaid, [], 'and no one else was paid');
});

test('get_1099_totals 2030: a supplier not marked, its total less its refunds (usu1)', async (t) => {
  // Paid 400.00, 100.25 back through Cash, then 50.00: as a payee's total.
  await journal('2030-02-01', [
    { account: payable, debit: '400.00', party: 'Plain Supplier' },
    { account: 'Cash', credit: '400.00' },
  ]);
  await journal('2030-03-01', [
    { account: payable, credit: '100.25', party: 'Plain Supplier' },
    { account: 'Cash', debit: '100.25' },
  ]);
  await journal('2030-04-01', [
    { account: payable, debit: '50.00', party: 'Plain Supplier' },
    { account: 'Cash', credit: '50.00' },
  ]);
  const thresholds = { 'NEC-1a': '2000.00', 'MISC-1': '2000.00', 'MISC-2': '10.00' };
  const r = await totals({ year: 2030, thresholds });
  t.deepEqual(
    [r.nonPayeesPaid, r.nonPayeeTotals],
    [['Plain Supplier'], [{ party: 'Plain Supplier', total: '349.75' }]],
    '400.00 − 100.25 + 50.00'
  );
  // Only a refund in a year: not paid, so not listed.
  await journal('2031-03-01', [
    { account: payable, credit: '20.00', party: 'Plain Supplier' },
    { account: 'Cash', debit: '20.00' },
  ]);
  const only = await totals({ year: 2031, thresholds });
  t.deepEqual([only.nonPayeesPaid, only.nonPayeeTotals], [[], []], 'a refund alone lists nobody');
});

test('journalPartyAmounts: the amounts add up to the cash paid out (#62, verifier-2 r29, 2,000 seeded entries)', async (t) => {
  // mulberry32: the same entries on every run.
  let seed = 0x1099;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const cents = () => Math.floor(rand() * 500000) + 1;
  const m = (c: number) => fyo.pesa((c / 100).toFixed(2));
  const zero = fyo.pesa(0);
  const bad: string[] = [];
  let bothSides = 0;
  for (let i = 0; i < 2000; i++) {
    const parties = ['A', 'B', 'C', 'D'].slice(0, 2 + Math.floor(rand() * 3));
    const rows: { party: string; debit: Money; credit: Money }[] = [];
    const net = new Map<string, number>();
    for (const party of parties) {
      const side = rand();
      const d = side < 0.7 ? cents() : 0;
      const c = side >= 0.4 ? cents() : 0;
      if (d && c) bothSides++;
      if (d) rows.push({ party, debit: m(d), credit: zero });
      if (c) rows.push({ party, debit: zero, credit: m(c) });
      net.set(party, d - c);
    }
    // The cash row balances the entry: the cash paid out is the parties' net.
    const cashOut = [...net.values()].reduce((a, b) => a + b, 0);
    const out = journalPartyAmounts(rows, zero);
    let sum = 0;
    for (const [party, amount] of out) {
      const a = Math.round(amount.float * 100);
      const n = net.get(party) as number;
      sum += a;
      if (a !== 0 && Math.sign(a) !== Math.sign(n)) bad.push(`#${i} ${party}: ${a} against its net ${n}`);
      if (Math.abs(a) > Math.abs(n)) bad.push(`#${i} ${party}: ${a} past its net ${n}`);
    }
    if (Math.abs(sum - cashOut) > parties.length) bad.push(`#${i}: the amounts ${sum} for cash ${cashOut}`);
  }
  t.ok(bothSides > 500, `${bothSides} parties with rows on both sides`);
  t.deepEqual(bad.slice(0, 5), [], 'each entry: the amounts add up to the cash (a cent a party), none past or against its net');
  // verifier-2's first counterexample, by hand.
  const ex = journalPartyAmounts(
    [
      { party: 'A', debit: zero, credit: fyo.pesa('1044.75') },
      { party: 'B', debit: fyo.pesa('4219.94'), credit: zero },
      { party: 'B', debit: zero, credit: fyo.pesa('2351.94') },
      { party: 'C', debit: fyo.pesa('1396.59'), credit: zero },
    ],
    zero
  );
  const total = [...ex.values()].reduce((a, b) => a.add(b), zero);
  t.equal(total.round(2), '2219.84', 'the counterexample: 2,219.84 paid, 2,219.84 counted');
  t.deepEqual(
    [...ex].map(([p, a]) => [p, a.round(2)]),
    [['A', '0.00'], ['B', '1270.19'], ['C', '949.65']],
    'B and C share the 1,044.75 A offsets by their nets (1,868.00 and 1,396.59)'
  );
});

test('the tools: registered, set_party_1099 names its secret', async (t) => {
  t.equal(AGENT_TOOLS.get_1099_totals.kind, 'read');
  t.equal(AGENT_TOOLS.set_party_1099.kind, 'write');
  t.deepEqual((AGENT_TOOLS.set_party_1099 as Any).secretInputs, ['tin'], 'set_party_1099 names tin a secret input');
});

test('the views: 1099-totals behind the approver token', async (t) => {
  const view = async (q: Record<string, string>) => {
    const res = await handleViewRequest(
      {
        method: 'GET',
        route: '1099-totals',
        query: q,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    );
    seen.push(res.payload);
    return res;
  };
  const ok = await view({ year: '2026' });
  t.equal(ok.status, 200);
  t.deepEqual(
    (ok.payload as Any).form1099.reportable.map((p: Any) => p.party),
    ['Payee Alpha', 'Royalty Gamma'],
    'the view is the tool'
  );
  const t2027 = await view({ year: '2027', 't.NEC-1a': '2000.00', 't.MISC-1': '2000.00', 't.MISC-2': '10.00' });
  t.equal(t2027.status, 200, 'thresholds by query (t.<box>)');
  t.equal((await view({ year: '2027' })).status, 400, '2027 without them: 400');
  for (const route of ['agent-actions', 'contacts']) {
    const res = await handleViewRequest(
      {
        method: 'GET',
        route,
        query: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      } as Any,
      { getFyo: () => fyo } as Any
    );
    t.equal(res.status, 200, `${route} answers`);
    seen.push(res.payload);
  }
});

/** Console output while `fn` runs, kept off the terminal. */
async function captured(fn: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = [];
  const originals = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(originals) as (keyof typeof originals)[]) {
    console[k] = (...args: unknown[]) => {
      lines.push(
        args
          .map((a) => (a instanceof Error ? `${a.name}: ${a.message}\n${a.stack ?? ''}` : typeof a === 'string' ? a : JSON.stringify(a)))
          .join(' ')
      );
    };
  }
  try {
    await fn();
  } finally {
    Object.assign(console, originals);
  }
  return lines;
}

/** The knex instance under fyo.db (as testDiscardDraft does). */
async function knexOf(): Promise<Any> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

const callError = async (key: string) =>
  String(((await fyo.db.getAllRaw('AgentToolCall', { fields: ['error'], filters: { name: key } })) as Any[])[0]?.error ?? '');
const storedTin = async (party: string) =>
  ((await fyo.db.getAllRaw('Party', { fields: ['tin'], filters: { name: party } })) as Any[])[0].tin ?? null;

test('a database error saving the payee: a fixed message, no TIN (agent-dev r71, lead r31)', async (t) => {
  // 1. As knex writes it by default: the query with its bound values.
  const update = fyo.db.update.bind(fyo.db);
  const key1 = 'us1099-db-stub-0001';
  let e1: AgentToolError | undefined;
  (fyo.db as Any).update = async (schemaName: string, ...rest: unknown[]) => {
    if (schemaName === 'Party') {
      throw Object.assign(
        new Error(`update \`Party\` set \`tin\` = '${TIN_STUB}' where \`name\` = 'Plain Supplier' - SQLITE_BUSY: database is locked`),
        { code: 'SQLITE_BUSY' }
      );
    }
    return (update as Any)(schemaName, ...rest);
  };
  try {
    await captured(async () => {
      e1 = await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true, form: 'NEC', box: '1a', tin: TIN_STUB }, key1);
    });
  } finally {
    (fyo.db as Any).update = update;
  }
  t.equal(e1?.code, 'EXECUTION_ERROR');
  t.match(String(e1?.message), /^Another program is using .* look whether the entry is there already, and try again\.$/, 'with the fixed message');
  t.notOk(JSON.stringify({ m: e1?.message, d: e1?.details }).includes(TIN_STUB), 'the TIN is not in the answer');
  t.notOk((await callError(key1)).includes(TIN_STUB), 'nor in AgentToolCall.error');
  t.ok((await callError(key1)).includes('EXECUTION_ERROR'), 'which is the fixed error');
  t.equal(await storedTin('Plain Supplier'), null, 'nothing saved');

  // 2. A real query error (a trigger aborts the Party update): knex's
  // message now keeps placeholders (compileSqlOnError: false), so the log
  // has no TIN either.
  const knex = await knexOf();
  await knex.raw(
    `CREATE TRIGGER zz_us1099_fail BEFORE UPDATE ON Party WHEN new.tin = '${TIN_TRIGGER}'
     BEGIN SELECT RAISE(ABORT, 'payee save refused by a test trigger'); END`
  );
  const key2 = 'us1099-db-trigger-0001';
  let e2: AgentToolError | undefined;
  let log: string[] = [];
  try {
    log = await captured(async () => {
      e2 = await fails('set_party_1099', { party: 'Plain Supplier', is1099Payee: true, form: 'NEC', box: '1a', tin: TIN_TRIGGER }, key2);
    });
  } finally {
    await knex.raw('DROP TRIGGER zz_us1099_fail');
  }
  t.deepEqual([e2?.code, e2?.message], ['EXECUTION_ERROR', DATABASE_ERROR_MESSAGE], 'EXECUTION_ERROR with the fixed message');
  t.notOk(JSON.stringify({ m: e2?.message, d: e2?.details }).includes(TIN_TRIGGER), 'the TIN is not in the answer');
  t.notOk((await callError(key2)).includes(TIN_TRIGGER), 'nor in AgentToolCall.error');
  const logged = log.join('\n');
  t.ok(logged.includes('payee save refused by a test trigger'), 'the database error is logged');
  t.ok(/update `Party` set .*`tin` = \?/.test(logged), 'with the query and its placeholders');
  t.notOk(logged.includes(TIN_TRIGGER), 'and not the TIN');
  t.comment(`logged: ${(logged.split('\n').find((l) => l.includes('test trigger')) ?? '').slice(0, 300)}`);
  t.equal(await storedTin('Plain Supplier'), null, 'nothing saved');
});

test('no full TIN anywhere: every read tool, the log, the audit (lead r28)', async (t) => {
  // Every read tool, with nothing and with this fixture's names.
  for (const [name, tool] of Object.entries(AGENT_TOOLS)) {
    if (tool.kind !== 'read') continue;
    for (const input of [{}, { party: 'Payee Alpha' }, { year: 2026 }, { fromDate: '2026-01-01', toDate: '2026-12-31' }]) {
      await read(name, input).catch(() => undefined);
    }
  }
  const rows = {
    AgentToolCall: await fyo.db.getAllRaw('AgentToolCall', { fields: ['*'] as Any }),
    AuditRecord: await fyo.db.getAllRaw('AuditRecord', { fields: ['*'] as Any }),
  };
  const text = (v: unknown) =>
    v instanceof Error ? `${v.message} ${JSON.stringify((v as Any).details ?? {})}` : JSON.stringify(v);
  const key = (await storedKey()) as string;
  t.ok(key, 'the redaction key is scanned for too');
  for (const leak of [...LEAKS, key]) {
    t.notOk(seen.some((v) => text(v).includes(leak)), `${leak}: in no tool answer, refusal or view`);
    t.notOk(JSON.stringify(rows.AgentToolCall).includes(leak), `${leak}: in no AgentToolCall row`);
    t.notOk(JSON.stringify(rows.AuditRecord).includes(leak), `${leak}: in no AuditRecord`);
  }
  t.ok(seen.length > 100, `${seen.length} answers scanned`);
});

test('the server: its log and answers carry no full TIN', async (t) => {
  const AGENT_TOKEN = 'test-agent-token-us1099-0123456789ab';
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-us1099-'));
  const logged: string[] = [];
  const originals = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(originals) as (keyof typeof originals)[]) {
    console[k] = (...args: unknown[]) => {
      logged.push(args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
  }
  const bodies: string[] = [];
  let serverKey = '';
  try {
    const server = await startServer({
      port: 0,
      dbPath: path.join(dir, 'us1099.books.db'),
      newCompany: { companyName: 'Tenninetynine Server Inc', country: 'United States' },
    });
    const call = async (tool: string, body: Record<string, unknown>) => {
      const res = await fetch(`${server.url}/api/agent-tools/${tool}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${AGENT_TOKEN}` },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      bodies.push(text);
      return { status: res.status, text };
    };
    const w = { agentId: 'us1099-server', reason: 'server log check' };
    await call('create_party', { idempotencyKey: 'us1099-srv-party-01', ...w, name: 'Server Payee', role: 'Supplier' });
    const set = await call('set_party_1099', { idempotencyKey: 'us1099-srv-set-0001', ...w, party: 'Server Payee', is1099Payee: true, form: 'NEC', box: '1a', tin: '987-65-4321' });
    t.equal(set.status, 200, 'set over HTTP');
    const bad = await call('set_party_1099', { idempotencyKey: 'us1099-srv-bad-0001', ...w, party: 'Server Payee', is1099Payee: true, tin: '987-65-432' });
    t.equal(bad.status, 400, 'a bad TIN over HTTP: 400');
    const reused = await call('set_party_1099', { idempotencyKey: 'us1099-srv-set-0001', ...w, party: 'Server Payee', is1099Payee: true, form: 'NEC', box: '1a', tin: '876-54-3210' });
    t.equal(reused.status, 409, 'another TIN under the same key: 409');
    await call('get_1099_totals', { year: 2026 });
    await call('list_agent_actions', {});
    serverKey = (await storedKey(getFyo() as Any)) as string;
    await server.close();
  } finally {
    Object.assign(console, originals);
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  t.ok(/^[0-9a-f]{64}$/.test(serverKey), "the server's company has its own key");
  for (const leak of [...LEAKS, serverKey]) {
    t.notOk(logged.join('\n').includes(leak), `${leak}: not in the server log (${logged.length} lines)`);
    t.notOk(bodies.join('\n').includes(leak), `${leak}: in no HTTP answer`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

closeTestFyo(fyo, __filename);
