/**
 * Issue 235 round 1: get_tax_calendar's payments (02-spec-tax-cash.md §4.4;
 * acceptance checks 4 (the combined entry, on its own fixture), 5 (the FCT
 * bullet) and 10), on a synthetic Circular 133 company in VND (rule 9:
 * every name, code and amount is made up).
 *
 * - A foreign contractor is paid on 2026-08-20 with create_draft_payment:
 *   one voucher withholds its VAT (33311) and CIT (3334).
 * - Its tax is paid to the State the documented way (JOURNAL_RECIPES §
 *   "foreign contractor's tax"): the VAT by a journal entry Dr 33311 / Cr
 *   bank whose links name the withholding voucher; the CIT by Dr 3334 / Cr
 *   bank, which the owner names in fctPayments on the CIT quarters page.
 *   No FCT_VAT_PAYMENT_UNNAMED (lead, item 10).
 * - A second withholding, then a 33311 payment that links nothing: counted
 *   as the company's own VAT, and FCT_VAT_PAYMENT_UNNAMED says so.
 * - An entry paying the contractor's VAT with a 1331 line pays neither
 *   queue.
 * - July VAT 180m output, 120m input, paid by one entry Dr 33311 180 /
 *   Cr 1331 120 / Cr bank 60: a payment of 60 with offset 120, tie 0.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { setFctChoices } from '../fctChoices';
import { taxCalendar } from '../finance/taxCalendar';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-tax-calendar-235-pay1';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = {
  agentId: 'tax-calendar-agent',
  reason: 'tax calendar 235 payments',
};
let seq = 0;
const k = (label: string) => `tc235p-${label}-${++seq}`;
const BANK = '1121-02';
const ALPHA = 'Alpha Consulting Pte (synthetic)';
const SALES_HEAD =
  'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người mua,Tên người mua,Giá trị chưa có thuế,Thuế suất,Thuế GTGT';
const PURCHASE_HEAD =
  'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người bán,Tên người bán,Giá trị chưa có thuế,Thuế suất,Thuế GTGT';

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function write(tool: string, input: Record<string, unknown>) {
  return run(tool, { idempotencyKey: k(tool), ...who, ...input });
}
async function post(documents: Any[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  return out.posted as number;
}
async function journal(
  date: string,
  lines: Record<string, string>[],
  links?: Any[]
) {
  const je = await write('create_draft_journal_entry', {
    date,
    lines,
    ...(links ? { links } : {}),
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
async function calendar(
  asOf: string,
  extra: Record<string, unknown> = {}
): Promise<Any> {
  return taxCalendar(
    { fyo } as Any,
    { asOf, horizon: '13weeks', vatFrequency: 'monthly', ...extra } as Any
  );
}
const all = (r: Any) => [...r.obligations, ...r.credits, ...r.unknown];
const byId = (r: Any) => Object.fromEntries(all(r).map((o: Any) => [o.id, o]));
const codes = (r: Any) => (r.issues as Any[]).map((i) => i.code);
/** A document's credit (− debit) on an account, from the ledger. */
async function credit(name: string, code: string) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['credit', 'debit'],
    filters: {
      referenceName: name,
      account: accountName(code),
      reverted: false,
    },
  })) as { credit: unknown; debit: unknown }[];
  return rows.reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0);
}

let voucher = '';
let vat = 0;
let cit = 0;
test('setup: a foreign contractor billed and paid; its tax withheld', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: ALPHA, role: 'Supplier' });
  await write('create_item', {
    name: 'Contract work',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
  });
  await write('set_party_foreign_contractor', {
    party: ALPHA,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
  });
  const pi = await write('create_draft_purchase_invoice', {
    party: ALPHA,
    date: '2026-08-05',
    payableAccount: accountName('331'),
    items: [
      { item: 'Contract work', quantity: 1, rate: '100000000', tax: null },
    ],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
  const pay = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: pi.name,
    amount: '100000000',
    date: '2026-08-20',
    cashAccount: accountName(BANK),
    paymentMethod: 'Cash',
  });
  voucher = pay.journalEntry.name;
  t.equal(
    await post([{ schemaName: 'JournalEntry', name: voucher }]),
    1,
    'voucher posted'
  );
  vat = await credit(voucher, '33311');
  cit = await credit(voucher, '3334');
  t.ok(vat > 0 && cit > 0, `withheld VAT ${vat} and CIT ${cit}`);
  t.end();
});

test('the withholding is an FCT obligation, due within 10 days', async (t) => {
  const r = await calendar('2026-08-25');
  const o = byId(r)[`vn-fct-${voucher}`];
  t.deepEqual(
    [
      Number(o.amount),
      o.vat !== undefined,
      o.date.used,
      o.status,
      o.queue,
      o.layer,
    ],
    [vat + cit, true, '2026-08-31', 'unpaid', 'vn-fct', 1],
    '10 days after 08-20 is Sunday 08-30: the next working day'
  );
  t.notOk(
    codes(r).includes('FCT_VAT_PAYMENT_UNNAMED'),
    'no payment yet: no issue'
  );
  t.end();
});

let vatPay = '';
let citPay = '';
test('check 5: the contractor’s tax paid the documented way', async (t) => {
  const a = await journal(
    '2026-08-28',
    [
      { account: '33311', debit: String(vat) },
      { account: BANK, credit: String(vat) },
    ],
    [{ schemaName: 'JournalEntry', name: voucher }]
  );
  const b = await journal('2026-08-28', [
    { account: '3334', debit: String(cit) },
    { account: BANK, credit: String(cit) },
  ]);
  vatPay = a.name;
  citPay = b.name;
  t.equal(await post([a, b]), 2, 'posted');
  // The owner names the CIT payment on the CIT quarters page.
  await setFctChoices(fyo, {
    year: '2026',
    fctPayments: [citPay],
    approverId: 'owner-1',
    approverKind: 'human',
    reason: 'the contractor’s CIT',
  });
  const r = await calendar('2026-08-31');
  const o = byId(r)[`vn-fct-${voucher}`];
  t.deepEqual(
    [o.status, o.payments.map((p: Any) => p.name).sort()],
    ['paid', [vatPay, citPay].sort()],
    'both payments are the contractor’s'
  );
  t.notOk(
    codes(r).includes('FCT_VAT_PAYMENT_UNNAMED'),
    'no FCT_VAT_PAYMENT_UNNAMED'
  );
  const own = all(r).filter((x: Any) => x.queue === 'vn-vat');
  t.notOk(
    own.some((x: Any) => x.payments.some((p: Any) => p.name === vatPay)),
    'never allocated to the company’s own VAT'
  );
  const fct = r.ties.find((x: Any) => x.queue === 'vn-fct');
  t.ok(!fct || fct.ties, 'the FCT part ties');
  t.ok(
    r.ties.find((x: Any) => x.queue === 'vn-vat').ties,
    'the own VAT tie holds'
  );
  t.end();
});

test('an unnamed 33311 payment while the contractor’s VAT is unpaid', async (t) => {
  const pi = await write('create_draft_purchase_invoice', {
    party: ALPHA,
    date: '2026-09-05',
    payableAccount: accountName('331'),
    items: [
      { item: 'Contract work', quantity: 1, rate: '50000000', tax: null },
    ],
  });
  await post([{ schemaName: 'PurchaseInvoice', name: pi.name }]);
  const pay = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: pi.name,
    amount: '50000000',
    date: '2026-09-10',
    cashAccount: accountName(BANK),
    paymentMethod: 'Cash',
  });
  const second = pay.journalEntry.name;
  t.equal(
    await post([{ schemaName: 'JournalEntry', name: second }]),
    1,
    'voucher posted'
  );
  const vat2 = await credit(second, '33311');
  const plain = await journal('2026-09-15', [
    { account: '33311', debit: String(vat2) },
    { account: BANK, credit: String(vat2) },
  ]);
  t.equal(await post([plain]), 1, 'the unnamed payment posted');
  const r = await calendar('2026-09-16');
  const issue = (r.issues as Any[]).find(
    (i) => i.code === 'FCT_VAT_PAYMENT_UNNAMED'
  );
  t.ok(issue, 'FCT_VAT_PAYMENT_UNNAMED');
  t.deepEqual(issue?.entries, [plain.name], 'naming the payment');
  t.match(
    String(issue?.message),
    /link the voucher that withheld it/,
    'in the lead’s words'
  );
  // Issue 390: nothing of the company's own VAT was due.
  t.deepEqual(
    [issue?.countedAs, Number(issue?.amount)],
    ['contractors', Number(vat2)],
    'and which tax it counts as'
  );
  const own = r.ties.find((x: Any) => x.queue === 'vn-vat');
  t.deepEqual(
    [own.overpaid, own.difference],
    [undefined, '0.00'],
    'the own VAT tie holds, and nothing of it is paid too much'
  );
  const o = byId(r)[`vn-fct-${second}`];
  t.deepEqual(
    [o.status, o.payments.map((p: Any) => [p.name, Number(p.amount)])],
    ['partlyPaid', [[plain.name, Number(vat2)]]],
    'the second withholding: its VAT is paid, its CIT still owed (due 09-21)'
  );
  t.end();
});

test('check 4: one entry offsets 120 and pays 60 (July, paid before any other 33311 debit)', async (t) => {
  const s = await write('import_sales_invoices', {
    layout: 'vat-list',
    content:
      [
        SALES_HEAD,
        '1C26TLP,1,2026-07-10,9900000701,Công ty Khách Mẫu B,1800000000,10%,180000000',
      ].join('\n') + '\n',
    account: '5113-05',
  });
  const p = await write('import_purchase_invoices', {
    layout: 'vat-list',
    content:
      [
        PURCHASE_HEAD,
        'C26NCB,21,2026-07-12,9900000702,Công ty Cung cấp Mẫu B,1200000000,10%,120000000',
      ].join('\n') + '\n',
    account: '64227',
  });
  const combined = await journal('2026-08-15', [
    { account: '33311', debit: '180000000' },
    { account: '1331', credit: '120000000' },
    { account: BANK, credit: '60000000' },
  ]);
  t.equal(
    await post([
      ...s.drafts.map((d: Any) => ({
        schemaName: 'SalesInvoice',
        name: d.name,
      })),
      ...p.drafts.map((d: Any) => ({
        schemaName: 'PurchaseInvoice',
        name: d.name,
      })),
      combined,
    ]),
    3,
    'posted'
  );
  const r = await calendar('2026-08-16');
  const oct = byId(r)['vn-vat-2026-07'];
  t.deepEqual(
    [
      oct.amount,
      oct.status,
      oct.payments.map((x: Any) => [x.name, x.amount, x.offset]),
    ],
    ['60000000.00', 'paid', [[combined.name, '60000000.00', '120000000.00']]],
    'paid 60 with offset 120 on the payment row'
  );
  const tie = r.ties.find((x: Any) => x.queue === 'vn-vat');
  t.equal(tie.difference, '0.00', 'the VAT tie shows 0');
  t.end();
});

test('an FCT VAT payment with a 1331 line pays neither queue', async (t) => {
  const odd = await journal(
    '2026-11-20',
    [
      { account: '33311', debit: '1000000' },
      { account: '1331', credit: '400000' },
      { account: BANK, credit: '600000' },
    ],
    [{ schemaName: 'JournalEntry', name: voucher }]
  );
  t.equal(await post([odd]), 1, 'posted');
  const r = await calendar('2026-11-21');
  const paidBy = all(r).flatMap((o: Any) => o.payments.map((p: Any) => p.name));
  t.notOk(
    paidBy.includes(odd.name),
    'not a payment of the contractor’s tax nor of the own VAT'
  );
  t.end();
});

test('check 10: missing facts and refusals', async (t) => {
  const q = await calendar('2026-11-16', { vatFrequency: 'quarterly' });
  t.deepEqual(
    q.choices.vatFrequency,
    { value: 'quarterly', from: 'argument' },
    'the call’s frequency wins'
  );
  const q3 = byId(q)['vn-vat-2026-Q3'];
  t.deepEqual(
    [q3?.basis, q3?.method, q3?.amount, q3?.date.used, q3?.date.lawDay],
    ['owed', 'returnTool', '60000000.00', '2026-11-02', '2026-10-31'],
    'Q3 from get_vat_return 2026-Q3: the last day of the next month (Saturday 31 Oct → Monday 2 Nov)'
  );
  let e: unknown = null;
  try {
    await calendar('2026-11-16', {
      stated: [{ label: 'VAT', amount: '1', layer: 1, account: '33311' }],
    });
  } catch (x) {
    e = x;
  }
  t.ok(
    e instanceof AgentToolError &&
      (e.details as Any).reason === 'STATED_ACCOUNT_COVERED',
    'a stated obligation on 33311 is refused'
  );
  const st = await calendar('2026-11-16', {
    stated: [
      {
        label: 'Land rent',
        amount: '5000000',
        layer: 3,
        dueDate: '2026-12-01',
      },
    ],
  });
  const sObl = byId(st)['stated-1'];
  t.deepEqual(
    [sObl.basis, sObl.date.basis, sObl.date.used, sObl.source],
    ['stated', 'stated', '2026-12-01', 'stated in the call (stated[0])'],
    'a stated obligation'
  );
  let bad: unknown = null;
  try {
    await calendar('2026-13-01');
  } catch (x) {
    bad = x;
  }
  t.ok(bad instanceof AgentToolError, 'an asOf that is not a date is refused');
  t.end();
});

test('teardown', async (t) => {
  await closeTestFyo(fyo, __filename);
  t.end();
});
