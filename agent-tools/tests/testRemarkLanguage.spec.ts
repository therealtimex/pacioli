/**
 * Task lr1: the remark Pacioli writes on a draft is in the company's print
 * language (Vietnam vi, Poland pl, otherwise en), its amounts, dates and
 * percents formatted for that language; en is unchanged byte for byte.
 * The VN tools' own specs (coop, FCT, expense claims, micro opening) pin
 * their vi remarks; this one pins the helpers, the FCT remark in all three
 * languages, a core remark, and one tool's remark in en and pl. Synthetic
 * data only.
 */
import test from 'tape';
import { disposalRemark } from 'models/fixedAssets/fixedAssets';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import {
  remarkAmount,
  remarkDate,
  remarkLanguage,
  remarkMonth,
  remarkNumber,
  remarkPercent,
} from 'utils/remarks';
import { handleApprovalsRequest } from '../approverHttp';
import { parseUnits } from '../decimal';
import { FctDrafted, FctExchange, fctRemark } from '../fct/fctVoucher';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const NBSP = ' ';
const u = (x: string) => parseUnits(x)!;

test('the language follows the company country, as prints do', (t) => {
  const of = (country: unknown) =>
    remarkLanguage({ singles: { AccountingSettings: { country } } });
  t.deepEqual(
    [
      of('Vietnam'),
      of('vn'),
      of('Poland'),
      of(' PL '),
      of('United States'),
      of('Singapore'),
      of('India'),
      of(null),
      of(42),
      remarkLanguage({ singles: {} }),
    ],
    ['vi', 'vi', 'pl', 'pl', 'en', 'en', 'en', 'en', 'en', 'en']
  );
  t.end();
});

test('amounts at the currency minor unit, in the language format', (t) => {
  t.deepEqual(
    [
      remarkAmount('vi', '1200000.00', 'VND'),
      remarkAmount('vi', '1200000', 'VND'),
      remarkAmount('vi', '2000', 'USD', true),
      remarkAmount('vi', '-1234.5', 'USD'),
      remarkAmount('pl', '1200.5', 'PLN'),
      remarkAmount('pl', '1234567.89', 'PLN', true),
      remarkAmount('pl', '1200000.00', 'VND'),
    ],
    [
      '1.200.000',
      '1.200.000',
      '2.000,00 USD',
      '-1.234,50',
      `1${NBSP}200,50`,
      `1${NBSP}234${NBSP}567,89 PLN`,
      `1${NBSP}200${NBSP}000`,
    ],
    'k113 FU 7: 1.200.000, never ₫ 1.200.000,00'
  );
  t.deepEqual(
    [
      remarkNumber('vi', '25400'),
      remarkNumber('vi', '25400.5'),
      remarkNumber('pl', '4.2875'),
    ],
    ['25.400', '25.400,5', '4,2875'],
    'a rate keeps its own decimals'
  );
  t.end();
});

test('dates, months and percents', (t) => {
  t.deepEqual(
    [
      remarkDate('vi', '2026-11-02'),
      remarkDate('pl', '2026-11-02'),
      remarkDate('vi', '2026-11-02T00:00:00'),
      remarkDate('vi', 'not a date'),
      remarkMonth('vi', '2026-11'),
      remarkMonth('pl', '2026-11'),
      remarkMonth('vi', '2026-Q4'),
      remarkPercent('vi', '30.5%'),
      remarkPercent('pl', '100%'),
    ],
    [
      '02/11/2026',
      '02.11.2026',
      '02/11/2026',
      'not a date',
      '11/2026',
      '11.2026',
      '2026-Q4',
      '30,5%',
      '100%',
    ]
  );
  t.end();
});

/** Worked example B of p111 (borne tax, a foreign invoice, an exchange loss). */
const B = {
  drafted: true,
  party: 'Beta Leasing Ltd (synthetic)',
  defaults: {
    priceIncludesTax: false,
    borneTaxAccount: '6422 - Chi phí quản lý doanh nghiệp',
  },
  base: u('50800000'),
  vat: u('2822222'),
  cit: u('1411111'),
  tax: u('4233333'),
  paid: u('50800000'),
} as unknown as FctDrafted;
const foreignB = { currency: 'USD', amount: '2000.00', rate: '25400' };
const lossB = {
  from: '25000',
  book: u('50000000'),
  amount: u('800000'),
  gain: false,
  account: '635 - Chi phí tài chính',
} as unknown as FctExchange;

test('the FCT remark in en (as before), vi (Product/UX) and pl', (t) => {
  t.equal(
    fctRemark(B, 'PINV-1002', foreignB, lossB),
    "Payment of PINV-1002 to Beta Leasing Ltd (synthetic): USD 2,000.00 at 25,400, 50,800,000 paid in full. At the invoice's rate of 25,000 that's 50,000,000, so the 800,000 difference is an exchange loss on 635 - Chi phí tài chính. Foreign contractor tax this company bears, on 6422 - Chi phí quản lý doanh nghiệp: VAT 2,822,222 and CIT 1,411,111, 4,233,333 in all (a preview).",
    'en: PRODUCTUX-2 S3-1/S4-1, byte for byte'
  );
  t.equal(
    fctRemark(B, 'PINV-1002', foreignB, lossB, 'en'),
    fctRemark(B, 'PINV-1002', foreignB, lossB),
    'en is the default'
  );
  t.equal(
    fctRemark(B, 'PINV-1002', foreignB, lossB, 'vi'),
    'Thanh toán PINV-1002 cho Beta Leasing Ltd (synthetic): 2.000,00 USD theo tỷ giá 25.400, trả đủ 50.800.000. Theo tỷ giá trên hóa đơn 25.000 thì số này là 50.000.000, nên chênh lệch 800.000 là lỗ tỷ giá, ghi vào 635 - Chi phí tài chính. Thuế nhà thầu công ty này chịu, ghi vào 6422 - Chi phí quản lý doanh nghiệp: GTGT 2.822.222 và TNDN 1.411.111, tổng cộng 4.233.333 (bản xem trước).',
    'vi: PRODUCTUX-1 R2 and PRODUCTUX-2 S3-1/S4-1, word for word'
  );
  t.equal(
    fctRemark(B, 'PINV-1002', foreignB, { ...lossB, gain: true }, 'pl'),
    `Płatność za PINV-1002 dla Beta Leasing Ltd (synthetic): 2${NBSP}000,00 USD po kursie 25${NBSP}400, zapłacono w całości 50${NBSP}800${NBSP}000. Po kursie z faktury 25${NBSP}000 to 50${NBSP}000${NBSP}000, więc różnica 800${NBSP}000 to dodatnia różnica kursowa na 635 - Chi phí tài chính. Podatek zagranicznego kontrahenta ponoszony przez tę firmę, na 6422 - Chi phí quản lý doanh nghiệp: VAT 2${NBSP}822${NBSP}222 i CIT 1${NBSP}411${NBSP}111, razem 4${NBSP}233${NBSP}333 (podgląd).`,
    'pl, with a gain'
  );
  const oneTax = { ...B, cit: 0n, tax: u('2822222') } as FctDrafted;
  t.equal(
    fctRemark(oneTax, 'PINV-1002', null, null, 'vi'),
    'Thanh toán PINV-1002 cho Beta Leasing Ltd (synthetic): trả đủ 50.800.000. Thuế nhà thầu công ty này chịu, ghi vào 6422 - Chi phí quản lý doanh nghiệp: GTGT 2.822.222 (bản xem trước).',
    'S4-1: only a tax above 0, and no total for one tax'
  );
  t.end();
});

test('a core remark: the disposal, and the books still know it as ours', (t) => {
  const asset = { name: 'FA-0001', assetName: 'Máy in (synthetic)' };
  t.deepEqual(
    [
      disposalRemark(asset),
      disposalRemark(asset, 'vi'),
      disposalRemark(asset, 'pl'),
    ],
    [
      'Disposal of FA-0001 (Máy in (synthetic))',
      'Thanh lý FA-0001 (Máy in (synthetic))',
      'Likwidacja FA-0001 (Máy in (synthetic))',
    ]
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* One tool, end to end: create_draft_settlement's own remark           */
/* ------------------------------------------------------------------ */

const APPROVER_TOKEN = 'test-approver-token-lr1-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

const who = { agentId: 'lr1-agent', reason: 'remark language test' };
let seq = 0;
const k = (label: string) => `lr1-remark-${label}-${++seq}`;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> => (await invokeAgentTool(fyo, tool, input)).result;

async function post(schemaName: string, name: string) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
  });
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return run('submit_document', {
    idempotencyKey: k('s'),
    ...who,
    schemaName,
    name,
  });
}

/** A posted invoice and the same amount on the party's account. */
async function owedAndOnAccount(party: string) {
  const inv = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party,
    date: '2026-06-01',
    items: [{ item: 'Lr1 Service', quantity: 1, rate: '100', tax: 'GST-18' }],
  });
  await post('SalesInvoice', inv.name);
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-06-02',
    userRemark: 'on account',
    lines: [
      { account: 'Cash', debit: '118' },
      { account: 'Debtors', credit: '118', party },
    ],
  });
  await post('JournalEntry', je.name);
  return inv.name as string;
}

const settle = (party: string, invoice: string) =>
  run('create_draft_settlement', {
    idempotencyKey: k('st'),
    ...who,
    party,
    date: '2026-06-30',
    invoices: [{ schemaName: 'SalesInvoice', name: invoice }],
  });

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const name of ['Lr1 Customer A', 'Lr1 Customer B'])
    await run('create_party', {
      idempotencyKey: k('p'),
      ...who,
      name,
      role: 'Customer',
    });
  await run('create_item', {
    idempotencyKey: k('i'),
    ...who,
    name: 'Lr1 Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '100',
  });
  t.equal(remarkLanguage(fyo), 'en', 'the test company is en');
  t.end();
});

test('create_draft_settlement: en as before, pl for a Polish company', async (t) => {
  const a = await owedAndOnAccount('Lr1 Customer A');
  const en = await settle('Lr1 Customer A', a);
  t.equal(
    en.userRemark,
    `Settles ${a} from the amount on Lr1 Customer A's account`,
    'en, byte for byte'
  );

  const b = await owedAndOnAccount('Lr1 Customer B');
  const settings = fyo.singles.AccountingSettings!;
  const country = settings.country;
  settings.country = 'Poland';
  try {
    t.equal(remarkLanguage(fyo), 'pl');
    const pl = await settle('Lr1 Customer B', b);
    t.equal(
      pl.userRemark,
      `Rozlicza ${b} kwotą z konta Lr1 Customer B`,
      'pl: the stored remark'
    );
  } finally {
    settings.country = country;
  }
  const stored = (await fyo.db.getAllRaw('JournalEntry', {
    fields: ['userRemark'],
    filters: { userRemark: ['like', 'Settles %'] },
  })) as { userRemark: string }[];
  t.deepEqual(
    stored.map((r) => r.userRemark),
    [`Settles ${a} from the amount on Lr1 Customer A's account`],
    'the earlier draft keeps its en remark: nothing is rewritten'
  );
});

closeTestFyo(fyo, __filename);
