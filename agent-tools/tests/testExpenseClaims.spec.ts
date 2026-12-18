/**
 * Employee expense claims (#44) on a synthetic TT133 company (VND):
 * create_draft_employee_advance, create_draft_expense_claim,
 * create_draft_advance_return, create_draft_reimbursement and
 * get_expense_claims. Receipts that are VAT invoices come in a later round
 * (lead tools-task r32).
 *
 * Every party, amount and file here is made up (shared rule 9). The drafts
 * post through the spec's own approval path (request_batch_approval, a
 * human decision, submit_batch).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { withDbTransaction } from 'models/dbTransaction';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool, serialized } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setSourcesDir, sourceFilesFor } from '../sources/store';
import { draftPurchaseVatInvoice } from '../tools/vatInvoiceImports';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-expenseclaims-0123';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });
const sources = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-claims-'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>, key?: string) =>
  read(tool, {
    idempotencyKey: key ?? `claims-${tool}-${++seq}`,
    agentId: 'claims-agent',
    reason: 'expense claims test',
    ...input,
  });
async function refusal(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await write(tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const fieldsOf = (e: AgentToolError) =>
  ((e.details?.issues as Any[]) ?? [{ field: e.details?.field }]).map(
    (i) => i.field as string
  );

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
  if (out.posted !== docs.length) throw new Error(JSON.stringify(out));
}

/** Debit − credit of the live ledger on an account (for a party). */
async function ledger(account: string, party?: string): Promise<number> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['party', 'debit', 'credit'],
    filters: { account, reverted: false },
  })) as { party: string | null; debit: string; credit: string }[];
  return rows
    .filter((r) => party === undefined || r.party === party)
    .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
}

/** [account, debit − credit, party] per line of a serialized entry. */
function lines(je: Any) {
  return je.accounts.map((r: Any) => [
    r.account,
    Number(r.debit) - Number(r.credit),
    r.party ?? null,
  ]);
}

/** create_draft_journal_entry returns the entry itself. */
const jeDrafts = (out: Any) => [{ schemaName: 'JournalEntry', name: out.name }];

/** [account, debit − credit, party] per line of a stored entry. */
async function storedLines(name: string) {
  const doc = await fyo.doc.getDoc('JournalEntry', name);
  return (doc.accounts as Any[]).map((r) => [
    r.account,
    r.debit.float - r.credit.float,
    r.party || null,
  ]);
}

const EMP = 'NV001 An';
const EMP2 = 'NV002 Bình';
const EMP3 = 'NV003 Chi';
let cash = '';
let bank = '';
let png: Buffer;
let pdf: Buffer;
const b64 = (b: Buffer) => b.toString('base64');

test('setup: employees, a sources folder', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  setSourcesDir(sources);
  cash = accountName('1111');
  bank = accountName('1121');
  for (const name of [EMP, EMP2, EMP3])
    await write('create_party', { name, role: 'Supplier' });
  png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64'
  );
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]).drawText('parking 300000');
  pdf = Buffer.from(await doc.save());
  t.pass('ok');
});

/* ------------------------------------------------------------------ */

test('advance: Dr 141 (the employee) / Cr cash, then posted', async (t) => {
  const out = await write('create_draft_employee_advance', {
    employee: EMP,
    date: '2026-07-01',
    amount: '5000000',
    bankAccount: '1111',
    reference: 'TU-2026-07',
  });
  t.equal(out.journalEntry.entryType, 'Cash Entry', 'a Cash Entry');
  t.deepEqual(
    lines(out.journalEntry),
    [
      [accountName('141'), 5000000, EMP],
      [cash, -5000000, null],
    ],
    'Dr 141 with the employee as party / Cr 1111'
  );
  await post(out.drafts);
  t.equal(await ledger(accountName('141'), EMP), 5000000, '141 for NV001');

  const missing = await refusal('create_draft_employee_advance', {
    employee: 'NV999',
    date: '2026-07-01',
    amount: '1',
    bankAccount: '1111',
  });
  t.deepEqual(
    [missing.code, fieldsOf(missing)],
    ['NOT_FOUND', ['employee']],
    'an employee that is not a party'
  );
  const typed = await refusal('create_draft_employee_advance', {
    employee: EMP,
    date: '2026-07-01',
    amount: '1',
    bankAccount: '1111',
    advanceAccount: '131',
  });
  t.match(
    typed.message,
    /Receivable account; the employee's advance goes on an untyped account/,
    'a typed receivable is refused as the advance account'
  );
  const notBank = await refusal('create_draft_employee_advance', {
    employee: EMP,
    date: '2026-07-01',
    amount: '1',
    bankAccount: '6422',
  });
  t.deepEqual(fieldsOf(notBank), ['bankAccount'], 'an expense is not a bank');
  const decimals = await refusal('create_draft_employee_advance', {
    employee: EMP,
    date: '2026-07-01',
    amount: '100.5',
    bankAccount: '1111',
  });
  t.deepEqual(fieldsOf(decimals), ['amount'], 'below the đồng');
});

/* ------------------------------------------------------------------ */

const claim1 = () => ({
  employee: EMP,
  date: '2026-07-15',
  reference: 'CP-2026-07',
  receipts: [
    {
      date: '2026-07-03',
      description: 'taxi to client',
      expenseAccount: '6422',
      amount: '1100000',
      source: {
        fileName: 'taxi.png',
        mediaType: 'image/png',
        contentBase64: b64(png),
      },
    },
    {
      date: '2026-07-04',
      description: 'parking',
      expenseAccount: '6422',
      amount: '300000',
      source: {
        fileName: 'parking.pdf',
        mediaType: 'application/pdf',
        contentBase64: b64(pdf),
      },
    },
    {
      date: '2026-07-05',
      description: 'meals with client',
      expenseAccount: '6421',
      amount: '450000',
    },
  ] as Any[],
});
let claim: Any;

test('a claim: Dr each receipt / Cr the open advance', async (t) => {
  claim = await write('create_draft_expense_claim', claim1());
  t.equal(claim.state, 'awaiting approval');
  t.deepEqual(
    lines(claim.journalEntry),
    [
      [accountName('6422'), 1100000, null],
      [accountName('6422'), 300000, null],
      [accountName('6421'), 450000, null],
      [accountName('141'), -1850000, EMP],
    ],
    'one line per receipt; the advance covers them all'
  );
  t.equal(claim.journalEntry.referenceNumber, 'CP-2026-07');
  t.equal(
    claim.journalEntry.userRemark,
    'Đề nghị thanh toán chi phí CP-2026-07 (NV001 An): taxi to client; parking; meals with client',
    "the remark: the claim, the employee and each receipt's description"
  );
  t.deepEqual(claim.settled, { advance: '1850000', payable: '0' });
  t.deepEqual(
    (await sourceFilesFor(fyo, 'JournalEntry', claim.journalEntry.name)).map(
      (f) => f.fileName
    ),
    ['parking.pdf', 'taxi.png'],
    "the receipts' files on the entry"
  );
  t.deepEqual(
    claim.warnings.map((w: Any) => [w.code, w.receipt]),
    [['SOURCE_MISSING', 2]],
    'the receipt without a file is named'
  );

  // The log keeps the files as hash and size.
  const [logged] = (await fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request'],
    filters: { tool: 'create_draft_expense_claim' },
  })) as { request: string }[];
  t.notOk(
    logged.request.includes(b64(pdf).slice(0, 60)),
    'no file content in the log'
  );
  t.ok(logged.request.includes('"sha256"'), 'its hash instead');

  const again = await write('create_draft_expense_claim', claim1());
  t.deepEqual(
    [again.duplicate, again.drafts],
    [true, claim.drafts],
    'the same claim again (another key): the same draft'
  );
  const other = claim1();
  other.receipts[2].amount = '460000';
  const conflict = await refusal('create_draft_expense_claim', other);
  t.deepEqual(
    [conflict.code, fieldsOf(conflict)],
    ['CONFLICT', ['reference']],
    'a different claim under the same reference'
  );
  const otherFile = claim1();
  otherFile.receipts[0].source.contentBase64 = b64(
    Buffer.concat([png, Buffer.from([0])])
  );
  t.equal(
    (await refusal('create_draft_expense_claim', otherFile)).code,
    'CONFLICT',
    'another file for a receipt is another claim'
  );

  await post(claim.drafts);
  t.equal(
    await ledger(accountName('141'), EMP),
    3150000,
    '141: 5,000,000 − 1,850,000'
  );
  const view = await read('get_expense_claims', {
    employee: EMP,
    status: 'all',
  });
  const c = view.employees[0].claims[0];
  t.deepEqual(
    [view.employees[0].openAdvance, c.state, c.receipts, c.total, c.date],
    ['3150000', 'posted', 3, '1850000', '2026-07-15'],
    'the view: the open advance, the claim posted'
  );
});

test('two draft claims cannot settle one advance twice; the payable takes the rest', async (t) => {
  const plain = (reference: string, amount: string) => ({
    employee: EMP,
    date: '2026-07-20',
    reference,
    receipts: [
      {
        date: '2026-07-18',
        description: 'hotel',
        expenseAccount: '6422',
        amount,
      },
    ],
  });
  const a = await write(
    'create_draft_expense_claim',
    plain('CP-2026-08', '2000000')
  );
  const b = await write(
    'create_draft_expense_claim',
    plain('CP-2026-09', '1500000')
  );
  t.deepEqual(
    lines(a.journalEntry).slice(1),
    [[accountName('141'), -2000000, EMP]],
    'A: 2,000,000 from the advance'
  );
  t.deepEqual(
    lines(b.journalEntry).slice(1),
    [
      [accountName('141'), -1150000, EMP],
      [accountName('3388'), -350000, EMP],
    ],
    "B: the 1,150,000 left of the advance after A's draft, 350,000 owed on 3388"
  );
  const view = await read('get_expense_claims', { employee: EMP });
  t.deepEqual(
    [
      view.employees[0].inDraft,
      view.employees[0].claims.filter((c: Any) => c.state !== 'posted').length,
    ],
    [{ advance: '-3150000', owed: '350000' }, 2],
    'the view shows what the drafts would do, and the two claims awaiting approval'
  );
  await post([...a.drafts, ...b.drafts]);
  t.deepEqual(
    [
      await ledger(accountName('141'), EMP),
      await ledger(accountName('3388'), EMP),
    ],
    [0, -350000],
    'the advance used up; 350,000 owed'
  );

  const over = await refusal('create_draft_reimbursement', {
    employee: EMP,
    date: '2026-07-25',
    bankAccount: '1121',
    amount: '400000',
  });
  t.deepEqual(
    [over.code, over.details?.owed],
    ['BUSINESS_RULE_VIOLATION', '350000'],
    'more than is owed: refused'
  );
  const pay = await write('create_draft_reimbursement', {
    employee: EMP,
    date: '2026-07-25',
    bankAccount: '1121',
  });
  t.deepEqual(
    lines(pay.journalEntry),
    [
      [accountName('3388'), 350000, EMP],
      [bank, -350000, null],
    ],
    'the reimbursement: all that is owed, Dr 3388 (the employee) / Cr bank'
  );
  t.equal(pay.journalEntry.entryType, 'Bank Entry');
  const second = await refusal('create_draft_reimbursement', {
    employee: EMP,
    date: '2026-07-25',
    bankAccount: '1121',
  });
  t.equal(
    second.code,
    'BUSINESS_RULE_VIOLATION',
    'nothing left once a draft pays it'
  );
  await post(pay.drafts);
  t.equal(await ledger(accountName('3388'), EMP), 0, 'owed: 0');
  const open = await read('get_expense_claims', {});
  t.notOk(
    open.employees.some((x: Any) => x.employee === EMP),
    'NV001 is no longer open'
  );
});

test('the remainder of an advance: back in cash, and through salary', async (t) => {
  const adv = await write('create_draft_employee_advance', {
    employee: EMP2,
    date: '2026-07-02',
    amount: '2000000',
    bankAccount: '1121',
  });
  t.equal(
    adv.journalEntry.entryType,
    'Bank Entry',
    'from the bank: a Bank Entry'
  );
  await post(adv.drafts);
  const c = await write('create_draft_expense_claim', {
    employee: EMP2,
    date: '2026-07-10',
    reference: 'CP-2026-10',
    receipts: [
      {
        date: '2026-07-09',
        description: 'printing',
        expenseAccount: '6422',
        amount: '500000',
      },
    ],
  });
  await post(c.drafts);

  const tooMuch = await refusal('create_draft_advance_return', {
    employee: EMP2,
    date: '2026-07-11',
    amount: '1600000',
    how: 'cash',
    account: '1111',
  });
  t.deepEqual(
    [tooMuch.code, tooMuch.details?.openAdvance],
    ['BUSINESS_RULE_VIOLATION', '1500000'],
    'more than the open advance: refused'
  );
  const noAccount = await refusal('create_draft_advance_return', {
    employee: EMP2,
    date: '2026-07-11',
    amount: '1',
    how: 'bank',
  });
  t.deepEqual(
    fieldsOf(noAccount),
    ['account'],
    'bank: the account is required'
  );
  const back = await write('create_draft_advance_return', {
    employee: EMP2,
    date: '2026-07-11',
    amount: '1000000',
    how: 'cash',
    account: '1111',
  });
  t.deepEqual(
    lines(back.journalEntry),
    [
      [cash, 1000000, null],
      [accountName('141'), -1000000, EMP2],
    ],
    'cash: Dr 1111 / Cr 141 (the employee)'
  );
  t.equal(back.journalEntry.entryType, 'Cash Entry');
  const sal = await write('create_draft_advance_return', {
    employee: EMP2,
    date: '2026-07-12',
    amount: '500000',
    how: 'salary',
  });
  t.deepEqual(
    lines(sal.journalEntry),
    [
      [accountName('3341'), 500000, null],
      [accountName('141'), -500000, EMP2],
    ],
    "salary: Dr the chart's 334 leaf (3341) / Cr 141, the employee on 141 only"
  );
  t.deepEqual(
    sal.warnings.map((w: Any) => [w.code, w.amount, w.salaryAccount]),
    [['REDUCE_NEXT_SALARY_PAYMENT', '500000', accountName('3341')]],
    'the warning: pay 500,000 less in the next salary payment'
  );
  const none = await refusal('create_draft_advance_return', {
    employee: EMP2,
    date: '2026-07-12',
    amount: '1',
    how: 'cash',
    account: '1111',
  });
  t.equal(
    none.details?.openAdvance,
    '0',
    'the drafts already credit all of it'
  );
  const draftListed = await read('get_expense_claims', { employee: EMP2 });
  t.deepEqual(
    draftListed.employees[0].salaryDeductions.map((d: Any) => d.status),
    ['Draft'],
    'a draft deduction is listed too'
  );
  await post([...back.drafts, ...sal.drafts]);
  t.equal(await ledger(accountName('141'), EMP2), 0, '141 for NV002: 0');

  const listed = await read('get_expense_claims', { employee: EMP2 });
  t.deepEqual(
    listed.employees[0].salaryDeductions.map((d: Any) => [
      d.code,
      d.amount,
      d.status,
    ]),
    [['REDUCE_NEXT_SALARY_PAYMENT', '500000', 'Submitted']],
    'posted: listed until a salary payment is posted after it'
  );
  // A salary payment before it doesn't count; one after it does.
  const early = await write('create_draft_journal_entry', {
    date: '2026-07-05',
    entryType: 'Bank Entry',
    lines: [
      { account: '3341', debit: '100000' },
      { account: '1121', credit: '100000' },
    ],
  });
  await post(jeDrafts(early));
  t.equal(
    (await read('get_expense_claims', { employee: EMP2 })).employees[0]
      .salaryDeductions.length,
    1,
    'a salary payment dated before the deduction: still listed'
  );
  // A later debit to 3341 that isn't paid out (Dr 3341 / Cr 3383, a
  // payroll deduction booked) doesn't count either (verifier-2 r34 note 2).
  const withheld = await write('create_draft_journal_entry', {
    date: '2026-07-20',
    entryType: 'Journal Entry',
    lines: [
      { account: '3341', debit: '100000' },
      { account: '3383', credit: '100000' },
    ],
  });
  await post(jeDrafts(withheld));
  t.equal(
    (await read('get_expense_claims', { employee: EMP2 })).employees[0]
      .salaryDeductions.length,
    1,
    'a later debit to 3341 with no bank or cash credit: still listed'
  );
  const payroll = await write('create_draft_journal_entry', {
    date: '2026-07-31',
    entryType: 'Bank Entry',
    lines: [
      { account: '3341', debit: '7000000' },
      { account: '1121', credit: '7000000' },
    ],
  });
  await post(jeDrafts(payroll));
  const gone = await read('get_expense_claims', {
    employee: EMP2,
    status: 'all',
  });
  t.deepEqual(
    gone.employees[0].salaryDeductions,
    [],
    'paid after it: no longer listed'
  );
});

test('a bank-paid advance through create_draft_from_bank_line (lead r32)', async (t) => {
  const csv = [
    'Date,Description,Amount',
    '2026-07-21,Tam ung NV003,-800000',
  ].join('\r\n');
  await write('import_bank_statement', {
    account: '1121',
    content: csv,
    mapping: { date: 'Date', description: 'Description', amount: 'Amount' },
  });
  const [line] = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: ['name'],
    filters: { status: 'Unreconciled' },
  })) as { name: string }[];
  const out = await write('create_draft_from_bank_line', {
    line: line.name,
    type: 'JournalEntry',
    account: '141',
    party: EMP3,
  });
  const je = { name: out.draft.name as string };
  t.equal(out.draft.schemaName, 'JournalEntry');
  t.deepEqual(
    (await storedLines(je.name)).sort(),
    [
      [accountName('141'), 800000, EMP3],
      [bank, -800000, null],
    ].sort(),
    'the bank line drafts Dr 141 (the employee) / Cr bank'
  );
  await post([{ schemaName: 'JournalEntry', name: je.name }]);
  const view = await read('get_expense_claims', { employee: EMP3 });
  t.equal(
    view.employees[0].openAdvance,
    '800000',
    'the view reads it as an open advance'
  );
});

test('refusals, by receipt and field; nothing created', async (t) => {
  const before = await fyo.db.count('JournalEntry');
  const invoicesBefore = await fyo.db.count('PurchaseInvoice');
  const e = await refusal('create_draft_expense_claim', {
    employee: EMP,
    date: '2026-07-15',
    reference: 'CP-2026-99',
    receipts: [
      {
        date: '2026-07-16',
        description: 'card 4111111111111111',
        expenseAccount: '1111',
        amount: '10.5',
      },
      {
        date: '2026-07-01',
        description: 'lunch',
        expenseAccount: '6422',
        amount: '110000',
        source: {
          fileName: 'a.png',
          mediaType: 'image/png',
          contentBase64: b64(png),
        },
      },
      {
        date: '2026-07-01',
        description: 'dinner',
        expenseAccount: '6422',
        amount: '120000',
        source: {
          fileName: 'a.png',
          mediaType: 'image/png',
          contentBase64: b64(png),
        },
      },
      {
        date: '2026-07-01',
        description: 'page',
        expenseAccount: '642',
        amount: '1000',
        source: {
          fileName: 'b.png',
          mediaType: 'text/html',
          contentBase64: b64(Buffer.from('<html></html>')),
        },
      },
    ],
  });
  t.equal(e.code, 'VALIDATION_ERROR');
  t.deepEqual(
    [...new Set(fieldsOf(e))].sort(),
    [
      'receipts[0].amount',
      'receipts[0].date',
      'receipts[0].description',
      'receipts[0].expenseAccount',
      'receipts[2].source.fileName',
      'receipts[3].expenseAccount',
      'receipts[3].source.mediaType',
    ].sort(),
    'each problem named by receipt and field (an asset account, decimals, the date, digits, the same file name, a group, HTML)'
  );
  const bad = await refusal('create_draft_expense_claim', {
    employee: EMP,
    date: '2026-07-15',
    reference: 'CP 2026',
    receipts: [
      {
        date: '2026-07-01',
        description: 'x',
        expenseAccount: '6422',
        amount: '1',
      },
    ],
  });
  t.deepEqual(fieldsOf(bad), ['reference'], 'a reference with a space');
  const vat = await refusal('create_draft_expense_claim', {
    employee: EMP,
    date: '2026-07-15',
    reference: 'CP-2026-98',
    receipts: [
      {
        date: '2026-07-01',
        description: 'x',
        expenseAccount: '6422',
        amount: '1',
        vatInvoice: {
          sellerTaxId: '0109990009',
          series: '1C26TXX',
          number: '1',
          lines: [{ rate: '10', net: '1000', vat: '100' }],
        },
      },
    ],
  });
  t.deepEqual(
    fieldsOf(vat),
    ['receipts[0].amount'],
    "a VAT invoice whose net + VAT isn't the amount"
  );
  // #96 (lead r175 Q3; r179 Q3a: it stays refused): cash collected can't
  // be netted with a VAT-invoice receipt; the refusal names the receipt and
  // the two ways round it.
  const netted = await refusal('create_draft_expense_claim', {
    employee: EMP,
    date: '2026-07-15',
    reference: 'CP-2026-97',
    receipts: [
      {
        date: '2026-07-01',
        description: 'taxi',
        expenseAccount: '6422',
        amount: '100000',
      },
      {
        date: '2026-07-01',
        description: 'hotel',
        expenseAccount: '6422',
        amount: '1100',
        vatInvoice: {
          sellerTaxId: '0109990009',
          series: '1C26TXX',
          number: '2',
          lines: [{ rate: '10', net: '1000', vat: '100' }],
        },
      },
    ],
    collected: [{ description: 'float back', amount: '1000', account: '1111' }],
  });
  t.deepEqual(
    [netted.code, fieldsOf(netted), netted.details?.receipts],
    ['BUSINESS_RULE_VIOLATION', ['collected'], [1]],
    '#96: collected with a VAT-invoice receipt: refused on collected'
  );
  t.equal(
    netted.message,
    "collected: can't be netted on a claim with a VAT-invoice receipt (receipt 1): file it as two claims, the VAT invoices in one and the other receipts with `collected` in the other; or leave `collected` out and record the cash with its own entry (create_draft_journal_entry)",
    'it names the receipt and what to do instead: two claims, or the cash in its own entry'
  );
  t.equal(await fyo.db.count('JournalEntry'), before, 'nothing was created');
  t.equal(await fyo.db.count('PurchaseInvoice'), invoicesBefore, 'no invoice');
});

test('the view against an independent ledger sum, and its CSV', async (t) => {
  const view = await read('get_expense_claims', {
    status: 'all',
    format: 'csv',
  });
  t.deepEqual(
    view.employees.map((e: Any) => e.employee),
    [EMP, EMP2, EMP3],
    'every employee with a claim or an advance'
  );
  for (const e of view.employees as Any[]) {
    t.equal(
      Number(e.openAdvance),
      await ledger(accountName('141'), e.employee),
      `${e.employee}: 141`
    );
    t.equal(
      Number(e.owed),
      0 - (await ledger(accountName('3388'), e.employee)) || 0,
      `${e.employee}: 3388`
    );
  }
  t.equal(
    view.csv.split('\n')[0],
    'employee,openAdvance,owed,draftAdvance,draftOwed,claimsNotPosted,salaryDeductionPending,advanceCancelled',
    'the CSV header'
  );
  t.equal(
    view.csv.trim().split('\n').length,
    view.employees.length + 1,
    'a row per employee'
  );
  const asOf = await read('get_expense_claims', {
    employee: EMP,
    status: 'all',
    asOf: '2026-07-10',
  });
  t.equal(
    asOf.employees[0].openAdvance,
    '5000000',
    'asOf: before the claim posted'
  );
});

test('a claim posted, then cancelled: its own state, and filed again corrected (verifier-2 r34 item 1)', async (t) => {
  const EMP4 = 'NV004 Dung';
  await write('create_party', { name: EMP4, role: 'Supplier' });
  const claim = (amount: string) => ({
    employee: EMP4,
    date: '2026-08-05',
    reference: 'CP-2026-40',
    receipts: [
      {
        date: '2026-08-04',
        description: 'courier',
        expenseAccount: '6422',
        amount,
      },
    ],
  });
  const first = await write('create_draft_expense_claim', claim('200000'));
  await post(first.drafts);
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: first.journalEntry.name,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'wrong amount',
    },
    APPROVER_TOKEN
  );
  await write('cancel_document', {
    schemaName: 'JournalEntry',
    name: first.journalEntry.name,
  });

  const all = await read('get_expense_claims', {
    employee: EMP4,
    status: 'all',
    format: 'csv',
  });
  const c = all.employees[0].claims[0];
  t.deepEqual(
    [c.reference, c.state, c.next, c.documents[0].status],
    ['CP-2026-40', 'cancelled', null, 'Cancelled'],
    'the view: cancelled, no next step'
  );
  t.equal(
    all.csv.trim().split('\n')[1].split(',')[5],
    '0',
    'CSV: not counted in claimsNotPosted'
  );
  t.deepEqual(
    (await read('get_expense_claims', { employee: EMP4 })).employees,
    [],
    'nothing open: the employee is out of the open list'
  );

  const corrected = await write('create_draft_expense_claim', claim('210000'));
  t.deepEqual(
    [corrected.created, corrected.duplicate, corrected.state],
    [true, false, 'awaiting approval'],
    'the corrected claim under the same reference: a new draft'
  );
  t.notEqual(corrected.journalEntry.name, first.journalEntry.name);
  const again = await write('create_draft_expense_claim', claim('210000'));
  t.deepEqual(
    [again.created, again.duplicate, again.journalEntry.name],
    [false, true, corrected.journalEntry.name],
    'sent again: the corrected draft'
  );
  const old = await refusal('create_draft_expense_claim', claim('200000'));
  t.deepEqual(
    [old.code, (old.details?.existing as Any)?.name],
    ['CONFLICT', corrected.journalEntry.name],
    'the cancelled version again: a conflict with the corrected draft, not a duplicate of the cancelled one'
  );
  const open = await read('get_expense_claims', { employee: EMP4 });
  t.deepEqual(
    open.employees[0].claims.map((x: Any) => [x.reference, x.total, x.state]),
    [['CP-2026-40', '210000', 'awaiting approval']],
    'the view: the corrected claim only'
  );
  await post(corrected.drafts);
  t.equal(
    await ledger(accountName('3388'), EMP4),
    -210000,
    '3388 for NV004: the corrected 210,000 only'
  );
  t.equal(
    (await read('get_expense_claims', { employee: EMP4 })).employees[0].owed,
    '210000'
  );
});

test('VAT invoices (lead r38): two batches, the bảng kê, each invoice settled once', async (t) => {
  const EMP5 = 'NV005 Em';
  await write('create_party', { name: EMP5, role: 'Supplier' });
  const hotel = {
    sellerTaxId: '0109990001',
    sellerName: 'Khách sạn Thử',
    series: '1C26TKS',
    number: '0000123',
    lines: [{ rate: '10', net: '1000000', vat: '100000' }],
  };
  const claim = {
    employee: EMP5,
    date: '2026-09-04',
    reference: 'CP-2026-50',
    receipts: [
      {
        date: '2026-09-03',
        description: 'hotel',
        expenseAccount: '6422',
        amount: '1100000',
        vatInvoice: hotel,
        source: {
          fileName: 'hotel-0903.pdf',
          mediaType: 'application/pdf',
          contentBase64: b64(pdf),
        },
      },
      {
        date: '2026-09-03',
        description: 'taxi',
        expenseAccount: '6422',
        amount: '200000',
      },
    ],
  };

  // Issue 240: one invoice twice in a claim, once without its template
  // digit and in lower case: refused, nothing drafted.
  const invoicesBefore = await fyo.db.count('PurchaseInvoice');
  const sameTwice = await refusal('create_draft_expense_claim', {
    ...claim,
    reference: 'CP-2026-58',
    receipts: [
      claim.receipts[0],
      {
        date: '2026-09-03',
        description: 'hotel, again',
        expenseAccount: '6422',
        amount: '1100000',
        vatInvoice: { ...hotel, series: 'c26tks' },
      },
    ],
  });
  t.deepEqual(
    [fieldsOf(sameTwice), await fyo.db.count('PurchaseInvoice')],
    [['receipts[1].vatInvoice'], invoicesBefore],
    `1C26TKS and c26tks in one claim: one invoice, refused (${sameTwice.message})`
  );

  // Lead r38: the claim line is an expense, never stock or another asset.
  const stock = await refusal('create_draft_expense_claim', {
    ...claim,
    reference: 'CP-2026-59',
    receipts: [{ ...claim.receipts[0], expenseAccount: '1561' }],
  });
  t.deepEqual(
    fieldsOf(stock),
    ['receipts[0].expenseAccount'],
    'a VAT receipt on 1561: refused'
  );

  const out = await write('create_draft_expense_claim', claim);
  const inv = out.invoices[0];
  t.deepEqual(
    [inv.seller !== null, inv.series, inv.number, inv.grandTotal],
    [true, '1C26TKS', '123', '1100000'],
    'receipt 0: a purchase invoice to the seller, as printed'
  );
  t.deepEqual(
    lines(out.journalEntry),
    [
      [accountName('6422'), 200000, null],
      [accountName('3388'), -200000, EMP5],
    ],
    'receipt 1: the entry, as before'
  );
  t.deepEqual(
    [out.state, out.drafts.map((d: Any) => d.schemaName)],
    ['awaiting approval', ['PurchaseInvoice', 'JournalEntry']],
    'two drafts, the invoice first'
  );
  t.deepEqual(
    out.warnings.map((w: Any) => [w.code, w.receipt]),
    [['SOURCE_MISSING', 1]],
    'only the taxi has no file'
  );
  const pi = await fyo.doc.getDoc('PurchaseInvoice', inv.name);
  t.deepEqual(
    [
      (pi.items as Any[]).map((i) => i.account),
      Number((pi.taxes as Any[])[0].amount.float),
    ],
    [[accountName('6422')], 100000],
    'its line on 6422, its VAT as printed'
  );
  t.deepEqual(
    (await sourceFilesFor(fyo, 'PurchaseInvoice', inv.name)).map(
      (f: Any) => f.fileName
    ),
    ['hotel-0903.pdf'],
    'the receipt file is on the invoice'
  );

  const early = await refusal('settle_expense_claim', {
    employee: EMP5,
    reference: 'CP-2026-50',
    date: '2026-09-05',
  });
  t.deepEqual(
    [early.code, (early.details?.drafts as Any[]).map((d) => d.name)],
    ['BUSINESS_RULE_VIOLATION', [inv.name]],
    'settle before the invoice posts: refused, naming it'
  );

  await post(out.drafts);
  const again = await write('create_draft_expense_claim', claim);
  t.deepEqual(
    [again.duplicate, again.state, again.next],
    [
      true,
      'awaiting settlement',
      'settle_expense_claim: its VAT invoices are posted; draft the entry that settles them',
    ],
    'posted: awaiting settlement'
  );

  const settle = await write('settle_expense_claim', {
    employee: EMP5,
    reference: 'CP-2026-50',
    date: '2026-09-05',
  });
  const seller = inv.seller;
  t.deepEqual(
    lines(settle.settlement),
    [
      [accountName('331'), 1100000, seller],
      [accountName('3388'), -1100000, EMP5],
    ],
    'Dr 331 (the seller) / Cr 3388 (the employee)'
  );
  t.deepEqual(
    settle.settlement.accounts[0].against?.name,
    inv.name,
    'against the invoice'
  );
  const twice = await write('settle_expense_claim', {
    employee: EMP5,
    reference: 'CP-2026-50',
    date: '2026-09-05',
  });
  t.deepEqual(
    [twice.duplicate, twice.settlement.name],
    [true, settle.settlement.name],
    'settle again: the same entry'
  );
  await post(settle.drafts);
  t.deepEqual(
    [
      await ledger(accountName('331'), seller),
      await ledger(accountName('3388'), EMP5),
      (await read('get_expense_claims', { employee: EMP5, status: 'all' }))
        .employees[0].claims[0].state,
    ],
    [0, -1300000, 'posted'],
    'the seller settled; 1,300,000 owed to the employee; posted'
  );
  const list = await read('get_vat_invoice_list', {
    kind: 'purchase',
    fromDate: '2026-09-01',
    toDate: '2026-09-30',
  });
  const row = (list.rows as Any[]).find((r) => r.invoice === inv.name);
  t.deepEqual(
    [row?.invoiceSeries, row?.invoiceNumber, row?.taxId, Number(row?.vat)],
    ['1C26TKS', '123', '0109990001', 100000],
    'in the bảng kê mua vào'
  );

  // The same VAT invoice in another claim: refused, nothing created.
  const count = await fyo.db.count('JournalEntry');
  const other = await refusal('create_draft_expense_claim', {
    ...claim,
    reference: 'CP-2026-51',
    receipts: [claim.receipts[0]],
  });
  t.deepEqual(
    [other.code, fieldsOf(other), (other.details?.claim as Any)?.reference],
    ['CONFLICT', ['receipts[0].vatInvoice'], 'CP-2026-50'],
    'the same invoice claimed twice: refused, naming the claim'
  );
  t.equal(await fyo.db.count('JournalEntry'), count, 'nothing created');

  // An invoice already in the books (as an import would leave it): the
  // claim takes it (duplicate), settles it once; a second claim can't.
  const imported = await serialized(() =>
    withDbTransaction(fyo, () =>
      draftPurchaseVatInvoice(
        fyo,
        {
          vendor: { taxId: '0109990002', name: 'Nhà hàng Thử' },
          series: '1C26TNH',
          number: '45',
          date: '2026-09-06',
          account: '6422',
          lines: [{ rate: '8', net: '500000', vat: '40000' }],
        },
        { agentId: 'import-agent', key: 'claims-import-45' }
      )
    )
  );
  await post([imported.draft]);
  const meal = {
    date: '2026-09-06',
    description: 'client dinner',
    expenseAccount: '6422',
    amount: '540000',
    vatInvoice: {
      sellerTaxId: '0109990002',
      series: '1C26TNH',
      number: '00045',
      lines: [{ rate: '8', net: '500000', vat: '40000' }],
    },
  };
  const c2 = await write('create_draft_expense_claim', {
    employee: EMP5,
    date: '2026-09-07',
    reference: 'CP-2026-52',
    receipts: [meal],
  });
  t.deepEqual(
    [
      c2.invoices[0].name,
      c2.journalEntry,
      c2.drafts,
      c2.state,
      c2.warnings.map((w: Any) => w.code),
    ],
    [
      imported.draft.name,
      null,
      [],
      'awaiting settlement',
      ['SOURCE_MISSING', 'VAT_INVOICE_IN_BOOKS'],
    ],
    'already posted: used, not drafted again; straight to settlement'
  );
  const dup = await refusal('create_draft_expense_claim', {
    employee: EMP2,
    date: '2026-09-07',
    reference: 'CP-2026-53',
    receipts: [meal],
  });
  t.deepEqual(
    [dup.code, (dup.details?.claim as Any)?.reference],
    ['CONFLICT', 'CP-2026-52'],
    "another employee's claim of it: refused"
  );
  const s2 = await write('settle_expense_claim', {
    employee: EMP5,
    reference: 'CP-2026-52',
    date: '2026-09-08',
  });
  await post(s2.drafts);
  t.equal(
    await ledger(accountName('331'), c2.invoices[0].seller),
    0,
    'settled once'
  );

  // One the company already paid the seller, and one a draft payment names.
  const paidOne = async (n: string, taxId: string) => {
    const d = await serialized(() =>
      withDbTransaction(fyo, () =>
        draftPurchaseVatInvoice(
          fyo,
          {
            vendor: { taxId, name: `Cửa hàng ${n}` },
            series: '1C26TCH',
            number: n,
            date: '2026-09-09',
            account: '6422',
            lines: [{ rate: '10', net: '100000', vat: '10000' }],
          },
          { agentId: 'import-agent', key: `claims-import-${n}` }
        )
      )
    );
    await post([d.draft]);
    const pay = await write('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: d.draft.name,
      amount: '110000',
      date: '2026-09-10',
      cashAccount: cash,
      paymentMethod: 'Cash',
    });
    return { invoice: d.draft, payment: pay };
  };
  const receiptOf = (n: string, taxId: string) => ({
    date: '2026-09-09',
    description: 'supplies',
    expenseAccount: '6422',
    amount: '110000',
    vatInvoice: {
      sellerTaxId: taxId,
      series: '1C26TCH',
      number: n,
      lines: [{ rate: '10', net: '100000', vat: '10000' }],
    },
  });
  const paid = await paidOne('7', '0109990003');
  await post([{ schemaName: 'Payment', name: paid.payment.payment.name }]);
  const already = await refusal('create_draft_expense_claim', {
    employee: EMP5,
    date: '2026-09-11',
    reference: 'CP-2026-54',
    receipts: [receiptOf('7', '0109990003')],
  });
  t.ok(
    already.code === 'CONFLICT' && /already settled/.test(already.message),
    'paid to the seller already: refused'
  );
  const pending = await paidOne('8', '0109990004');
  const named = await refusal('create_draft_expense_claim', {
    employee: EMP5,
    date: '2026-09-11',
    reference: 'CP-2026-55',
    receipts: [receiptOf('8', '0109990004')],
  });
  t.ok(
    named.code === 'CONFLICT' && /draft Payment/.test(named.message),
    'a draft payment names it: refused'
  );
});

test('an advance cancelled under a drafted claim (lead r40): flagged, incomplete, redrafted on 3388', async (t) => {
  const EMP6 = 'NV006 Phúc';
  await write('create_party', { name: EMP6, role: 'Supplier' });
  const cancelDoc = async (name: string) => {
    const req = await write('request_approval', {
      schemaName: 'JournalEntry',
      name,
      action: 'cancel',
    });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'paid in error',
      },
      APPROVER_TOKEN
    );
    await write('cancel_document', { schemaName: 'JournalEntry', name });
  };
  const adv = await write('create_draft_employee_advance', {
    employee: EMP6,
    date: '2026-10-01',
    amount: '1000000',
    bankAccount: '1111',
  });
  await post(adv.drafts);
  const claim = {
    employee: EMP6,
    date: '2026-10-05',
    reference: 'CP-2026-60',
    receipts: [
      {
        date: '2026-10-04',
        description: 'parking',
        expenseAccount: '6422',
        amount: '600000',
      },
    ],
  };
  const first = await write('create_draft_expense_claim', claim);
  t.deepEqual(
    lines(first.journalEntry).slice(1),
    [[accountName('141'), -600000, EMP6]],
    'drafted against the open advance: Cr 141'
  );
  await cancelDoc(adv.journalEntry.name);

  const view = await read('get_expense_claims', {
    employee: EMP6,
    format: 'csv',
  });
  const e = view.employees[0];
  const c = e.claims[0];
  t.deepEqual(
    [
      c.state,
      c.flags.map((f: Any) => [f.code, f.beyond, f.advances, f.journalEntry]),
    ],
    [
      'incomplete',
      [
        [
          'ADVANCE_CANCELLED',
          '600000',
          [adv.journalEntry.name],
          first.journalEntry.name,
        ],
      ],
    ],
    'the claim: incomplete, flagged with the advance and the amount beyond it'
  );
  t.match(
    c.next,
    /discard the claim's drafts and draft it again/,
    'says what to do'
  );
  t.deepEqual(
    [e.openAdvance, e.flags.length],
    ['0', 1],
    'the employee: open advance 0, the flag'
  );
  t.equal(
    view.csv.trim().split('\n')[1].split(',').slice(-1)[0],
    '600000',
    'CSV: advanceCancelled'
  );
  const again = await write('create_draft_expense_claim', claim);
  t.deepEqual(
    [again.duplicate, again.state, again.flags[0]?.code],
    [true, 'incomplete', 'ADVANCE_CANCELLED'],
    'the same claim again: incomplete, flagged'
  );

  // Discard it and draft it again: the payable takes it.
  await write('discard_draft', {
    schemaName: 'JournalEntry',
    name: first.journalEntry.name,
  });
  const redraft = await write('create_draft_expense_claim', claim);
  t.deepEqual(
    [redraft.created, lines(redraft.journalEntry).slice(1), redraft.flags],
    [true, [[accountName('3388'), -600000, EMP6]], []],
    'redrafted: Cr 3388, no flag'
  );
  t.deepEqual(
    (
      await read('get_expense_claims', { employee: EMP6 })
    ).employees[0].claims.map((x: Any) => [x.state, x.flags.length]),
    [['awaiting approval', 0]],
    'the view: awaiting approval, no flag'
  );

  // A VAT claim whose entry credits a cancelled advance: settle refuses.
  const EMP7 = 'NV007 Quang';
  await write('create_party', { name: EMP7, role: 'Supplier' });
  const adv7 = await write('create_draft_employee_advance', {
    employee: EMP7,
    date: '2026-10-01',
    amount: '300000',
    bankAccount: '1111',
  });
  await post(adv7.drafts);
  const vat7 = await write('create_draft_expense_claim', {
    employee: EMP7,
    date: '2026-10-06',
    reference: 'CP-2026-61',
    receipts: [
      {
        date: '2026-10-06',
        description: 'tools',
        expenseAccount: '6422',
        amount: '110000',
        vatInvoice: {
          sellerTaxId: '0109990011',
          sellerName: 'Cửa hàng Dụng cụ Thử',
          series: '1C26TDC',
          number: '61',
          lines: [{ rate: '10', net: '100000', vat: '10000' }],
        },
      },
      {
        date: '2026-10-06',
        description: 'taxi',
        expenseAccount: '6422',
        amount: '250000',
      },
    ],
  });
  await post(
    vat7.drafts.filter((d: Any) => d.schemaName === 'PurchaseInvoice')
  );
  await cancelDoc(adv7.journalEntry.name);
  const refused = await refusal('settle_expense_claim', {
    employee: EMP7,
    reference: 'CP-2026-61',
    date: '2026-10-07',
  });
  t.deepEqual(
    [refused.code, (refused.details?.flag as Any)?.beyond],
    ['CONFLICT', '250000'],
    'settle_expense_claim refuses a flagged claim'
  );

  // Posted anyway: a negative open advance shows as the flag, never bare.
  await post([{ schemaName: 'JournalEntry', name: vat7.journalEntry.name }]);
  const after = (
    await read('get_expense_claims', { employee: EMP7, status: 'all' })
  ).employees[0];
  t.deepEqual(
    [after.openAdvance, after.flags.map((f: Any) => [f.code, f.beyond])],
    ['0', [['ADVANCE_CANCELLED', '250000']]],
    'posted: openAdvance 0 and the flag for 250,000, not -250000'
  );
});

test('two draft claims on one advance: only the later one goes beyond it (verifier-2 r41 note 1)', async (t) => {
  const EMP8 = 'NV008 Sơn';
  await write('create_party', { name: EMP8, role: 'Supplier' });
  const advance = async (amount: string) => {
    const a = await write('create_draft_employee_advance', {
      employee: EMP8,
      date: '2026-10-01',
      amount,
      bankAccount: '1111',
    });
    await post(a.drafts);
    return a.journalEntry.name as string;
  };
  await advance('1000000');
  const small = await advance('300000');
  const claim = (reference: string, date: string, amount: string) =>
    write('create_draft_expense_claim', {
      employee: EMP8,
      date,
      reference,
      receipts: [
        { date, description: 'site visit', expenseAccount: '6422', amount },
      ],
    });
  await claim('CP-2026-70', '2026-10-05', '500000');
  await claim('CP-2026-71', '2026-10-07', '600000');
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: small,
    action: 'cancel',
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'paid twice',
    },
    APPROVER_TOKEN
  );
  await write('cancel_document', { schemaName: 'JournalEntry', name: small });
  const e = (await read('get_expense_claims', { employee: EMP8 })).employees[0];
  t.deepEqual(
    e.claims.map((c: Any) => [
      c.reference,
      c.state,
      c.flags.map((f: Any) => f.beyond),
    ]),
    [
      ['CP-2026-70', 'awaiting approval', []],
      ['CP-2026-71', 'incomplete', ['100000']],
    ],
    'the earlier claim fits the 1,000,000 left; the later one goes 100,000 beyond'
  );
  t.equal(e.openAdvance, '1000000', 'the advance still posted');
});

test('an invoice already in the books on 1561, then claimed: refused (verifier-2 r38 note 1)', async (t) => {
  const stocked = await serialized(() =>
    withDbTransaction(fyo, () =>
      draftPurchaseVatInvoice(
        fyo,
        {
          vendor: { taxId: '0109990012', name: 'Kho Thử' },
          series: '1C26TKH',
          number: '12',
          date: '2026-10-08',
          account: '1561',
          lines: [{ rate: '10', net: '200000', vat: '20000' }],
        },
        { agentId: 'import-agent', key: 'claims-import-1561' }
      )
    )
  );
  await post([stocked.draft]);
  const out = await refusal('create_draft_expense_claim', {
    employee: EMP,
    date: '2026-10-09',
    reference: 'CP-2026-62',
    receipts: [
      {
        date: '2026-10-08',
        description: 'stock bought',
        expenseAccount: '6422',
        amount: '220000',
        vatInvoice: {
          sellerTaxId: '0109990012',
          series: '1C26TKH',
          number: '12',
          lines: [{ rate: '10', net: '200000', vat: '20000' }],
        },
      },
    ],
  });
  t.ok(
    out.code === 'CONFLICT' &&
      fieldsOf(out).includes('receipts[0].vatInvoice') &&
      /not an expense account/.test(out.message),
    'the invoice in the books on 1561: a claim takes expense receipts only'
  );
});

test('close', (t) => {
  setSourcesDir(null);
  fs.rmSync(sources, { recursive: true, force: true });
  t.notOk(fs.existsSync(sources), 'the sources folder is removed');
  t.end();
});

test('#96 a volunteer in Vietnamese books: 141 only when named', async (t) => {
  const VOL = 'TNV01 Hoa (sample)';
  await write('create_party', { name: VOL, role: 'Customer' });
  const adv = await write('create_draft_employee_advance', {
    employee: VOL,
    date: '2026-09-01',
    amount: '200000',
    bankAccount: '1111',
  });
  await post(adv.drafts);
  const claim = (reference: string, extra: Record<string, unknown> = {}) => ({
    volunteer: VOL,
    date: '2026-09-05',
    reference,
    receipts: [
      {
        date: '2026-09-04',
        description: 'nuoc uong',
        expenseAccount: '6422',
        amount: '50000',
        noReceipt: true,
        noReceiptReason: 'mua o cho',
      },
    ],
    ...extra,
  });
  const plain = await write('create_draft_expense_claim', claim('TNV-2026-01'));
  t.deepEqual(
    lines(plain.journalEntry).slice(1),
    [[accountName('3388'), -50000, VOL]],
    'a volunteer with an open 141: the claim credits 3388 only (141 not named)'
  );
  const named = await write(
    'create_draft_expense_claim',
    claim('TNV-2026-02', { advanceAccount: '141' })
  );
  t.deepEqual(
    lines(named.journalEntry).slice(1),
    [[accountName('141'), -50000, VOL]],
    '141 named: the open advance first'
  );
  t.equal(
    plain.journalEntry.userRemark,
    `Đề nghị thanh toán chi phí của tình nguyện viên TNV-2026-01 (${VOL}): nuoc uong (không có hóa đơn, chứng từ: mua o cho)`,
    'the remark says volunteer and why there is no receipt'
  );
});

closeTestFyo(fyo, __filename);
