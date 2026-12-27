/**
 * Issue 235 round 1: get_tax_calendar on the spec's Vietnamese example
 * (research/advisory/02-spec-tax-cash.md §7.1; acceptance checks 1, 4, 11,
 * 12, 13). A synthetic trading company on Circular 99 (BHTN on 3386),
 * books in VND, calendar year; rule 9: every name, code and amount is made
 * up.
 *
 * 2026: revenue 1,643m by journal entry; December sales 1,800m + VAT 180m,
 * purchases 1,200m + VAT 120m ([40] = 60m); a December payroll of 200m
 * (insurance 64m: employer 43m + employee 21m; PIT 43.5m); CIT set aside
 * 70m in each of Q1–Q3 (paid) and 90m in Q4 (unpaid). Profit before tax
 * 2,000m, so E1 = 400m and I1 = 190m.
 * January 2027 to the 12th: sales 700m + VAT 70m, purchases 520m + VAT
 * 52m (18m so far). To the 18th: + sales 310m (31m) and purchases 230m
 * (23m): 26m so far; the December VAT paid (60m) and set off (120m).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { taxCalendar } from '../finance/taxCalendar';
import { setTaxFilingFrequency } from '../taxFilingFrequency';
import { money, sum, u } from '../finance/tax/common';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-tax-calendar-235-0123';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

let fyo: Fyo;
let bank = '';
const who = { agentId: 'tax-calendar-agent', reason: 'tax calendar 235 test' };
let seq = 0;
const k = (label: string) => `tc235-${label}-${++seq}`;
const SALES_HEAD =
  'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người mua,Tên người mua,Giá trị chưa có thuế,Thuế suất,Thuế GTGT';
const PURCHASE_HEAD =
  'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người bán,Tên người bán,Giá trị chưa có thuế,Thuế suất,Thuế GTGT';

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function post(documents: Any[]) {
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents,
  });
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
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return out.posted as number;
}
async function journal(date: string, lines: Record<string, string>[]) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines: lines.map((l) =>
      l.account === 'BANK' ? { ...l, account: bank } : l
    ),
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
async function sales(rows: string[]) {
  const out = await run('import_sales_invoices', {
    idempotencyKey: k('si'),
    ...who,
    layout: 'vat-list',
    content: [SALES_HEAD, ...rows].join('\n') + '\n',
    account: '5113',
  });
  return (out.drafts as Any[]).map((d) => ({
    schemaName: 'SalesInvoice',
    name: d.name,
  }));
}
async function purchases(rows: string[]) {
  const out = await run('import_purchase_invoices', {
    idempotencyKey: k('pi'),
    ...who,
    layout: 'vat-list',
    content: [PURCHASE_HEAD, ...rows].join('\n') + '\n',
    account: '6427',
  });
  return (out.drafts as Any[]).map((d) => ({
    schemaName: 'PurchaseInvoice',
    name: d.name,
  }));
}
async function calendar(
  asOf: string,
  extra: Record<string, unknown> = {}
): Promise<Any> {
  return taxCalendar(
    { fyo } as Any,
    {
      asOf,
      horizon: '13weeks',
      vatFrequency: 'monthly',
      ...extra,
    } as Any
  );
}
const byId = (r: Any) =>
  Object.fromEntries(
    [...r.obligations, ...r.credits, ...r.unknown].map((o: Any) => [o.id, o])
  );
const M = (millions: string) =>
  `${millions.replace('.', '')}${
    millions.includes('.') ? '00000' : '000000'
  }.00`;

test('setup: a Circular 99 company with 2026 and early 2027 posted', async (t) => {
  fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty Mẫu Lịch Thuế',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  const banks = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  bank = banks[0].name;
  const docs: Any[] = [
    await journal('2026-03-10', [
      { account: 'BANK', debit: '1643000000' },
      { account: '5113', credit: '1643000000' },
    ]),
  ];
  for (const [d, pay] of [
    ['2026-03-31', '2026-04-20'],
    ['2026-06-30', '2026-07-20'],
    ['2026-09-30', '2026-10-20'],
  ]) {
    docs.push(
      await journal(d, [
        { account: '82111', debit: '70000000' },
        { account: '3334', credit: '70000000' },
      ]),
      await journal(pay, [
        { account: '3334', debit: '70000000' },
        { account: 'BANK', credit: '70000000' },
      ])
    );
  }
  docs.push(
    await journal('2026-12-31', [
      { account: '82111', debit: '90000000' },
      { account: '3334', credit: '90000000' },
    ]),
    // Round 3: 183m paid ahead for rent (242), no tax: cash 1,250m at
    // 2027-01-12, as §7.1 has it.
    await journal('2026-12-20', [
      { account: '242', debit: '183000000' },
      { account: 'BANK', credit: '183000000' },
    ]),
    // The December payroll: gross 200m; employer insurance 43m (BHXH 35,
    // BHYT 6, BHTN 2), employee 21m (16, 3, 2); PIT 43.5m.
    await journal('2026-12-31', [
      { account: '6427', debit: '243000000' },
      { account: '3341', credit: '135500000' },
      { account: '3383', credit: '51000000' },
      { account: '3384', credit: '9000000' },
      { account: '3386', credit: '4000000' },
      { account: '3335', credit: '43500000' },
    ]),
    ...(await sales([
      '1C26TLT,1,2026-12-10,9900000501,Công ty Khách Mẫu A,1800000000,10%,180000000',
      '1C27TLT,2,2027-01-08,9900000501,Công ty Khách Mẫu A,700000000,10%,70000000',
    ])),
    ...(await purchases([
      'C26NCC,11,2026-12-12,9900000601,Công ty Cung cấp Mẫu,1200000000,10%,120000000',
      'C27NCC,12,2027-01-09,9900000601,Công ty Cung cấp Mẫu,520000000,10%,52000000',
    ]))
  );
  t.equal(await post(docs), docs.length, 'all posted');
});

let at12: Any;
test('check 1: the calendar at 2027-01-12 (§7.1)', async (t) => {
  at12 = await calendar('2027-01-12');
  const o = byId(at12);
  const pick = (id: string) =>
    o[id] && [
      o[id].amount,
      o[id].basis,
      o[id].method,
      o[id].date.used,
      o[id].status,
    ];
  t.deepEqual(
    pick('vn-vat-2026-12'),
    [M('60'), 'owed', 'returnTool', '2027-01-20', 'unpaid'],
    'VAT Dec: [40] 60m, due 20 Jan'
  );
  t.deepEqual(
    pick('vn-vat-2027-01'),
    [M('18'), 'accruing', 'ledgerMovement', '2027-02-22', 'unpaid'],
    'VAT Jan so far: 18m, 22 Feb'
  );
  t.equal(
    o['vn-vat-2027-01'].date.lawDay,
    '2027-02-20',
    'the law’s day, a Saturday'
  );
  t.deepEqual(
    pick('vn-insurance-2026-12'),
    [M('64'), 'owed', 'ledgerMovement', '2027-01-31', 'unpaid'],
    'insurance Dec 64m'
  );
  t.equal(
    o['vn-insurance-2026-12'].date.onWeekend,
    true,
    'a Sunday, not moved'
  );
  t.deepEqual(
    pick('vn-pit-2026-Q4'),
    [M('43.5'), 'owed', 'ledgerMovement', '2027-02-01', 'unpaid'],
    'PIT Q4 43.5m'
  );
  t.deepEqual(
    pick('vn-cit-2026-Q4'),
    [M('90'), 'estimated', 'returnTool', '2027-02-01', 'unpaid'],
    'CIT Q4 90m'
  );
  t.deepEqual(
    pick('vn-cit-final-2026'),
    [M('100'), 'estimated', 'returnTool', '2027-03-31', 'unpaid'],
    'CIT final remainder 100m'
  );
  t.equal(o['vn-cit-final-2026'].i1, M('190'), 'from I1 190m');
  for (const q of ['Q1', 'Q2', 'Q3'])
    t.equal(o[`vn-cit-2026-${q}`]?.status, 'paid', `CIT ${q} paid`);
  const unpaid = at12.obligations
    .filter((x: Any) => x.unpaid !== '0.00')
    .map((x: Any) => x.id)
    .sort();
  t.deepEqual(
    unpaid,
    [
      'vn-cit-2026-Q4',
      'vn-cit-final-2026',
      'vn-insurance-2026-12',
      'vn-pit-2026-Q4',
      'vn-vat-2026-12',
      'vn-vat-2027-01',
    ],
    'the six obligations of §7.1 are the unpaid ones'
  );
  const line = at12.citEightyPercent;
  t.deepEqual(
    [
      line.target,
      line.paid,
      line.unpaid,
      line.toReach,
      line.by,
      line.interestFrom,
    ],
    [M('320'), M('210'), M('90'), M('20'), '2027-02-01', '2027-02-02'],
    'the 80% line: target 320m, 20m more by 1 Feb'
  );
  t.ok(
    at12.ties.every((x: Any) => x.ties),
    `every queue ties: ${JSON.stringify(at12.ties.filter((x: Any) => !x.ties))}`
  );
  const vat = at12.ties.find((x: Any) => x.queue === 'vn-vat');
  t.equal(vat.balance, M('78'), 'VAT tie netted: 250 − 172 = 78');
  t.end();
});

test('check 2: spendable cash at 2027-01-12 (§7.1, §4.5)', async (t) => {
  const sp = at12.spendable;
  t.deepEqual(
    [sp.cash, sp.layers.map((l: Any) => l.amount), sp.total, sp.spendable],
    [M('1250'), [M('78'), M('107.5'), M('190')], M('375.5'), M('874.5')],
    'cash 1,250m less 78 / 107.5 / 190: 874.5m'
  );
  t.deepEqual(
    sp.layers.map((l: Any) => l.obligations.map((o: Any) => o.id).sort()),
    [
      ['vn-vat-2026-12', 'vn-vat-2027-01'],
      ['vn-insurance-2026-12', 'vn-pit-2026-Q4'],
      ['vn-cit-2026-Q4', 'vn-cit-final-2026'],
    ],
    'each layer by name'
  );
  t.deepEqual(
    [
      sp.dueWithin30.amount,
      sp.dueWithin30.until,
      sp.dueWithin30.obligations.sort(),
    ],
    [
      M('257.5'),
      '2027-02-11',
      [
        'vn-cit-2026-Q4',
        'vn-insurance-2026-12',
        'vn-pit-2026-Q4',
        'vn-vat-2026-12',
      ],
    ],
    'due within 30 days: 60 + 64 + 43.5 + 90'
  );
  t.deepEqual(
    sp.sentence.parts.map((p: Any) => [p.kind, p.amount]),
    [
      ['cash', M('1250')],
      ['tax', M('375.5')],
      ['spendable', M('874.5')],
      ['dueWithin30', M('257.5')],
    ],
    'the sentence’s parts are the figures'
  );
  t.equal(
    sp.sentence.en,
    'Of cash of 1,250,000,000, 375,500,000 is tax already owed or building up, leaving 874,500,000 to spend; 257,500,000 of the tax is due within 30 days.',
    'in words'
  );
  t.ok(
    /^Trong 1\.250\.000\.000 tiền hiện có/.test(sp.sentence.vi),
    sp.sentence.vi
  );
  t.end();
});

const GOLDEN = path.join(__dirname, 'golden', 'cashForecast235-off.json');
const forecast = async (extra: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(fyo, 'get_cash_forecast', {
      asOf: '2027-01-12',
      horizon: '13weeks',
      ...extra,
    })
  ).result as Any;

test('check 9 setup: a recurring payroll template paying 3383', async (t) => {
  // Dr 3341 100m (net wages) / Dr 3383 20m (insurance) / Cr bank 120m,
  // monthly on the 25th from 2027-01-25.
  await fyo.doc
    .getNewDoc('RecurringTemplate', {
      name: 'Lương và bảo hiểm hằng tháng (mẫu)',
      documentType: 'JournalEntry',
      body: JSON.stringify({
        lines: [
          { account: '3341', debit: '100000000.00' },
          { account: '3383', debit: '20000000.00' },
          { account: bank, credit: '120000000.00' },
        ],
      }),
      frequency: 'monthly',
      interval: 1,
      startDate: new Date('2027-01-25T00:00:00Z'),
      dayOfMonth: 25,
    })
    .sync();
  t.end();
});

test('check 3 (option off): the forecast as before, byte for byte', async (t) => {
  const off = JSON.stringify(await forecast(), null, 2);
  if (process.env.GOLDEN_235) {
    fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
    fs.writeFileSync(GOLDEN, off + '\n');
  }
  t.equal(
    off + '\n',
    fs.readFileSync(GOLDEN, 'utf8'),
    'option absent: the answer captured on the base commit (57370839)'
  );
  t.equal(
    JSON.stringify(await forecast({ tax: false }), null, 2),
    off,
    'tax: false is option absent'
  );
  t.end();
});

test('check 3: the forecast with tax (§7.1: weeks 2, 3, 4, 7, 12)', async (t) => {
  const r = await forecast({
    tax: true,
    taxFacts: { vatFrequency: 'monthly' },
  });
  t.deepEqual(
    r.rows.map((w: Any) => w.payments.bySource.tax),
    [
      '0.00',
      M('60'),
      M('64'),
      M('133.5'),
      '0.00',
      '0.00',
      M('18'),
      '0.00',
      '0.00',
      '0.00',
      '0.00',
      M('100'),
      '0.00',
    ],
    'VAT Dec in week 2, insurance week 3, PIT + CIT Q4 week 4, VAT Jan week 7, the CIT remainder week 12'
  );
  const item = r.rows[1].payments.items.find((i: Any) => i.source === 'tax');
  t.deepEqual(
    [
      item.tax,
      item.obligation,
      item.kind,
      item.basis,
      item.method,
      item.expected,
    ],
    [true, 'vn-vat-2026-12', 'VAT', 'owed', 'returnTool', '2027-01-20'],
    'a tax item: its obligation, kind, basis and method'
  );
  t.match(String(item.rule), /Art\. 10/, 'and its rule');
  t.deepEqual(
    [
      r.tax.check.total,
      r.tax.check.datedObligations,
      r.tax.check.ofWhichInLayers,
      r.tax.check.ties,
    ],
    [M('375.5'), M('375.5'), M('375.5'), true],
    'the consistency check: 375.5m, the layers’ total'
  );
  t.equal(r.tax.spendable.spendable, M('874.5'), 'spendable, as the calendar');
  t.ok(
    r.cannotKnow.includes(
      "net wages and loan repayments with no recurring template; tax obligations the calendar can't size or date (see tax.unknown and tax.undated)"
    ) &&
      !r.cannotKnow.includes(
        'payroll, tax payments and loan repayments with no recurring template'
      ) &&
      r.cannotKnow.includes('tax on sales, purchases and payroll after asOf'),
    'cannotKnow: the line replaced, one added'
  );
  // check 9: the template keeps 100m in recurring, 20m is the calendar's.
  t.deepEqual(
    r.recurring.replacedByTaxCalendar.map((x: Any) => [
      x.period,
      x.removed,
      x.kept,
      x.whole,
    ]),
    [
      ['2027-01-25', M('20'), M('100'), false],
      ['2027-02-25', M('20'), M('100'), false],
      ['2027-03-25', M('20'), M('100'), false],
    ],
    'check 9: 20m of each run is the calendar’s'
  );
  t.deepEqual(
    [r.rows[2].payments.bySource.recurring, r.rows[2].payments.bySource.tax],
    [M('100'), M('64')],
    'week 3: the template’s 100m and the insurance 64m, the 3383 cash once'
  );
  const off = await forecast();
  t.equal(
    off.rows[2].payments.bySource.recurring,
    M('120'),
    'without tax: the template’s whole 120m'
  );
  t.notOk(
    'replacedByTaxCalendar' in off.recurring,
    'and no replacedByTaxCalendar'
  );
  t.end();
});

test('check 13: every rule date has its source; choices say where', async (t) => {
  for (const o of at12.obligations)
    if (o.date.basis === 'rule')
      t.ok(o.date.source, `${o.id}: ${o.date.source}`);
  t.deepEqual(at12.choices.vatFrequency, {
    value: 'monthly',
    from: 'argument',
  });
  t.equal(
    at12.choices.citYear.value,
    2026,
    'the CIT year whose Q4 is next due'
  );
  t.end();
});

test('check 10: no VAT frequency → VAT unknown with the fact', async (t) => {
  const r = await taxCalendar(
    { fyo } as Any,
    { asOf: '2027-01-12', horizon: '13weeks' } as Any
  );
  const vat = r.unknown.find((x: Any) => x.id === 'vn-vat');
  t.ok(vat, 'VAT is unknown');
  t.match(String(vat?.reason), /has not saved the VAT filing frequency/);
  const asked = (x: Any) =>
    x.issues.filter((i: Any) => i.code === 'VAT_FREQUENCY_NOT_SAVED').length;
  t.deepEqual([asked(r), asked(at12)], [1, 0], 'and the calendar asks for it');
  t.deepEqual(r.choices.vatFrequency, { value: null, from: 'none' });
  t.end();
});

test('check 10 (round 4): the owner’s saved frequency; the argument wins', async (t) => {
  const who = {
    approverId: 'Owner (synthetic)',
    approverKind: 'human' as const,
    reason: 'synthetic: how the company files',
  };
  const bare = async (): Promise<Any> =>
    taxCalendar(
      { fyo } as Any,
      { asOf: '2027-01-12', horizon: '13weeks' } as Any
    );
  const vat = (r: Any) =>
    r.obligations
      .filter((o: Any) => o.kind === 'VAT' && o.queue === 'vn-vat')
      .map((o: Any) => [o.id, o.amount, o.date.used]);
  const saved = await setTaxFilingFrequency(
    fyo,
    { stretches: [{ from: '2026-07', months: 1 }] },
    who
  );
  t.match(
    saved.words,
    /^Saved: VAT is filed monthly from 2026-07 \(it was not saved\)/
  );
  const r = await bare();
  t.deepEqual(
    [
      r.choices.vatFrequency.from,
      r.choices.vatFrequency.words,
      r.choices.vatFrequency.actionId,
    ],
    ['saved', 'monthly from 2026-07', saved.actionId],
    'saved: from the VAT return page'
  );
  const passed = await calendar('2027-01-12');
  t.deepEqual(
    vat(r).filter((x: Any) => x[0] >= 'vn-vat-2026-07'),
    vat(passed).filter((x: Any) => x[0] >= 'vn-vat-2026-07'),
    'the months it covers: as monthly passed in the call'
  );
  t.ok(
    r.assumptions.some((a: string) =>
      /saved from 2026-07: VAT before it is in the opening item/.test(a)
    ),
    'earlier months: the opening item, said'
  );
  t.ok(r.ties.find((x: Any) => x.queue === 'vn-vat').ties, 'the VAT tie holds');
  t.equal(
    (await calendar('2027-01-12', { vatFrequency: 'quarterly' })).choices
      .vatFrequency.from,
    'argument',
    'a frequency passed in the call wins'
  );
  await setTaxFilingFrequency(
    fyo,
    {
      stretches: [
        { from: '2026-07', months: 3 },
        { from: '2027-01', months: 1 },
      ],
    },
    who
  );
  const q = await bare();
  t.deepEqual(
    vat(q),
    [
      ['vn-vat-2026-Q4', M('60'), '2027-02-01'],
      ['vn-vat-2027-01', M('18'), '2027-02-22'],
    ],
    'quarterly to December, then monthly: Q4 (Q3 had no VAT) due 31 January, a Sunday, moved; January due 20 February, a Saturday, moved'
  );
  t.ok(q.ties.find((x: Any) => x.queue === 'vn-vat').ties, 'the tie holds');
  await setTaxFilingFrequency(fyo, { stretches: [] }, who);
  t.ok(
    (await bare()).unknown.some((x: Any) => x.id === 'vn-vat'),
    'cleared: unknown again'
  );
  t.end();
});

test('check 4: the December VAT paid on 01-18 and the offset', async (t) => {
  const more = [
    ...(await sales([
      '1C27TLT,3,2027-01-15,9900000501,Công ty Khách Mẫu A,310000000,10%,31000000',
    ])),
    ...(await purchases([
      'C27NCC,13,2027-01-16,9900000601,Công ty Cung cấp Mẫu,230000000,10%,23000000',
    ])),
    await journal('2027-01-18', [
      { account: '33311', debit: '60000000' },
      { account: 'BANK', credit: '60000000' },
    ]),
  ];
  t.equal(await post(more), 3, 'posted');
  const r12 = byId(await calendar('2027-01-12'));
  t.equal(
    r12['vn-vat-2026-12'].status,
    'unpaid',
    'at 01-12 the Dec VAT is still unpaid'
  );
  const r18 = await calendar('2027-01-18');
  const o = byId(r18);
  t.equal(o['vn-vat-2026-12'].status, 'paid', 'at 01-18 it is paid');
  t.equal(o['vn-vat-2027-01'].amount, M('26'), 'Jan so far: 101 − 75 = 26m');
  t.ok(
    r18.ties.find((x: Any) => x.queue === 'vn-vat').ties,
    'the VAT tie holds'
  );
  t.equal(
    await post([
      await journal('2027-01-18', [
        { account: '33311', debit: '120000000' },
        { account: '1331', credit: '120000000' },
      ]),
    ]),
    1,
    'the offset posted'
  );
  const after = await calendar('2027-01-18');
  const a = byId(after);
  t.deepEqual(
    [
      a['vn-vat-2026-12'].status,
      a['vn-vat-2027-01'].amount,
      a['vn-vat-2026-12'].corrections.length,
    ],
    ['paid', M('26'), 0],
    'no status changes and no correction'
  );
  const vat = after.ties.find((x: Any) => x.queue === 'vn-vat');
  t.deepEqual(
    [vat.difference, vat.balance],
    ['0.00', M('26')],
    'the VAT tie still 0'
  );
  t.end();
});

test('as at: a CIT payment after asOf counts only from its day', async (t) => {
  t.equal(
    await post([
      await journal('2027-01-25', [
        { account: '3334', debit: '90000000' },
        { account: 'BANK', credit: '90000000' },
      ]),
    ]),
    1,
    'the Q4 CIT paid on 01-25'
  );
  t.equal(
    byId(await calendar('2027-01-18'))['vn-cit-2026-Q4'].status,
    'unpaid',
    'at 01-18: unpaid'
  );
  const r = await calendar('2027-01-25');
  t.equal(byId(r)['vn-cit-2026-Q4'].status, 'paid', 'at 01-25: paid');
  t.ok(
    r.ties.find((x: Any) => x.queue === 'vn-cit').ties,
    'the 3334 tie holds'
  );
  t.end();
});

test('spendable: a part-paid obligation counts what is left', async (t) => {
  t.equal(
    await post([
      await journal('2027-01-26', [
        { account: '3383', debit: '30000000' },
        { account: 'BANK', credit: '30000000' },
      ]),
    ]),
    1,
    '30m of insurance paid on 01-26'
  );
  const r = await calendar('2027-01-26');
  const part = r.obligations.filter(
    (o: Any) => Number(o.paid) > 0 && Number(o.unpaid) > 0
  );
  t.ok(part.length > 0, `part-paid: ${part.map((o: Any) => o.id).join(', ')}`);
  for (const l of r.spendable.layers) {
    const ids = new Map(l.obligations.map((o: Any) => [o.id, o.unpaid]));
    t.equal(
      l.amount,
      money(sum(l.obligations.map((o: Any) => u(o.unpaid)))),
      `layer ${l.layer}: the obligations' unpaid amounts`
    );
    for (const o of part.filter((x: Any) => x.layer === l.layer))
      t.equal(
        ids.get(o.id),
        o.unpaid,
        `${o.id}: its unpaid ${o.unpaid}, not ${o.amount}`
      );
  }
  t.end();
});

test('check 11: read-only: counts unchanged around a call', async (t) => {
  const tables = [
    'AccountingLedgerEntry',
    'JournalEntry',
    'SalesInvoice',
    'PurchaseInvoice',
    'Payment',
    'AgentApproval',
    'AuditRecord',
  ];
  const count = async () =>
    Promise.all(
      tables.map(async (s) =>
        fyo.schemaMap[s]
          ? (await fyo.db.getAllRaw(s, { fields: ['name'] })).length
          : -1
      )
    );
  const singles = JSON.stringify(
    await fyo.db.getAllRaw('SingleValue', {
      fields: ['parent', 'fieldname', 'value'],
    })
  );
  const before = await count();
  await calendar('2027-01-18');
  await run('get_tax_calendar', {
    asOf: '2027-01-12',
    horizon: '12months',
    vatFrequency: 'monthly',
  });
  t.deepEqual(
    await count(),
    before,
    'ledger, documents, approvals and audit rows unchanged'
  );
  t.equal(
    JSON.stringify(
      await fyo.db.getAllRaw('SingleValue', {
        fields: ['parent', 'fieldname', 'value'],
      })
    ),
    singles,
    'settings unchanged'
  );
  t.end();
});

test('check 12: the same bytes in Ho Chi Minh City and Los Angeles', async (t) => {
  const was = process.env.TZ;
  process.env.TZ = 'Asia/Ho_Chi_Minh';
  const a = JSON.stringify(await calendar('2027-01-12'));
  process.env.TZ = 'America/Los_Angeles';
  const b = JSON.stringify(await calendar('2027-01-12'));
  process.env.TZ = was;
  t.equal(a, b, 'identical');
  t.end();
});

test('verifier r3 W3: a template paying less cash than its covered debits: only the cash comes out', async (t) => {
  // Dr 3383 50m / Cr 3341 30m (not covered) / Cr bank 20m: the cash is
  // 20m, below the 50m debited to the covered account; 20m comes out,
  // the template is whole (nothing kept), never 50m.
  const name = 'Bảo hiểm trừ lương (mẫu)';
  await fyo.doc
    .getNewDoc('RecurringTemplate', {
      name,
      documentType: 'JournalEntry',
      body: JSON.stringify({
        lines: [
          { account: '3383', debit: '50000000.00' },
          { account: '3341', credit: '30000000.00' },
          { account: bank, credit: '20000000.00' },
        ],
      }),
      frequency: 'monthly',
      interval: 1,
      startDate: new Date('2027-01-28T00:00:00Z'),
      dayOfMonth: 28,
    })
    .sync();
  const r = await forecast({
    tax: true,
    taxFacts: { vatFrequency: 'monthly' },
  });
  t.deepEqual(
    r.recurring.replacedByTaxCalendar
      .filter((x: Any) => x.template === name)
      .map((x: Any) => [x.period, x.removed, x.kept, x.whole]),
    [
      ['2027-01-28', M('20'), '0.00', true],
      ['2027-02-28', M('20'), '0.00', true],
      ['2027-03-28', M('20'), '0.00', true],
    ],
    'the cash paid, 20m, and nothing kept'
  );
  t.ok(
    r.rows.every((w: Any) =>
      w.payments.items.every((i: Any) => i.template !== name)
    ),
    'in no row'
  );
  await fyo.db.delete('RecurringTemplate', name);
  t.end();
});

test('teardown', async (t) => {
  await closeCore();
  await fyo.close();
  t.end();
});
