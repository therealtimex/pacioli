/**
 * Pacioli (task vn12, Refs #112 #188 #189): households across 31/12/2026 and
 * 01/01/2027. Synthetic companies, made-up figures.
 *
 * Worked by hand:
 * - **Hộ Giao Năm** (PIT on revenue, goods 1 % / 0.5 %): 600 m on
 *   10/03/2026 and 600 m on 31/12/2026, so 2026 is 1,200 m and passes 1 bn
 *   on its last day: Q4 2026 VAT 1 % x 1,200 = 12 m, PIT 0.5 % x 200 = 1 m.
 *   500 m on 01/01/2027: Q1 2027 is 500 m, no tax. 700 m on 10/04/2027:
 *   1,200 m, so Q2 2027 is 12 m and 1 m again, less 30 % (0.3 m) = 0.7 m.
 * - **Hộ Bốn Tỷ**: 4,000 m in 2026 (between the two limits); 2,000 m in
 *   Q1 2027: on revenue, VAT 20 m and PIT 0.5 % x 1,000 = 5 m; on income,
 *   provisional PIT 0.5 % x 2,000 = 10 m.
 * - **Hộ Mười Hai Tỷ**: 12,000 m in 2026 (over both).
 * - **Hộ Quyết Toán** (PIT on income from 2026): goods 2,000 m and costs
 *   1,400 m in 2026: 600 x 15 % = 90 m, settled in March 2027.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  householdTaxStatusCorrectable,
  householdTaxStatusHistory,
  setHouseholdTaxStatus,
} from 'agent-tools/household';
import { householdIncomeSettlement } from 'agent-tools/householdIncomeTax';
import {
  householdReturn,
  householdReturnsCalendar,
  householdReturnsCard,
} from 'agent-tools/householdReturns';
import { householdTax, householdTaxCard } from 'agent-tools/householdTax';
import { listApproverActions } from 'agent-tools/selfApproval';
import { householdMethodRule } from 'regional/vnHouseholdTax';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

pinClock('2026-12-16T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-household-2027-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 2027';
const opened: Fyo[] = [];

async function company(
  name: string,
  from = '2026-01-01',
  to = '2026-12-31'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'NH Thử',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'household',
    fiscalYearStart: from,
    fiscalYearEnd: to,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await leaf(fyo, '131'),
    })
    .sync();
  return fyo;
}

/** The posting account for a code: itself, or its first leaf. */
async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  if (!rows.length) throw new Error(`no account ${code}`);
  let name = rows[0].name;
  for (;;) {
    if (!(await fyo.getValue(ModelNameEnum.Account, name, 'isGroup')))
      return name;
    const kids = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { parentAccount: name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    name = kids[0].name;
  }
}

/** A posted journal entry; lines are [code, + debit / − credit, millions]. */
async function journal(
  fyo: Fyo,
  date: string,
  remark: string,
  lines: [string, number][]
) {
  const accounts = [];
  for (const [code, v] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v * 1_000_000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1_000_000 : 0),
    });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    userRemark: remark,
    accounts,
  });
  await je.sync();
  await je.submit();
}

async function item(fyo: Fyo, name: string, line: string, account: string) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name,
      rate: fyo.pesa(1),
      for: 'Sales',
      itemType: account === '5113' ? 'Service' : 'Product',
      incomeAccount: await leaf(fyo, account),
      businessLine: line,
    })
    .sync();
}

/** One posted invoice of one line, in millions. */
async function sale(fyo: Fyo, date: string, name: string, millions: number) {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: new Date(`${date}T10:00:00`),
  });
  await inv.append('items', {
    item: name,
    quantity: 1,
    rate: fyo.pesa(millions * 1_000_000),
  });
  await inv.sync();
  await inv.submit();
}

const approve = (fyo: Fyo, body: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Chủ Hộ Thử',
        approverKind: 'human',
        reason: 'chủ hộ chọn (thử)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const status = (fyo: Fyo, s: string, effectiveFrom: string) =>
  approve(fyo, { householdTaxStatus: { status: s, effectiveFrom } });

const groups = (fyo: Fyo, lines: [string, string][], year = 2026) =>
  approve(fyo, {
    householdTaxSetup: {
      year,
      lines: lines.map(([businessLine, sectorGroup]) => ({
        businessLine,
        sectorGroup,
      })),
    },
  });

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const x = e as Any;
    return `${String(x.code ?? '')}/${String(x.details?.reason ?? '')}`;
  }
  return '(not refused)';
};

const keys = (x: Any) => (x.notes as Any[]).map((n) => n.key);
const line = (s: Any, code: string) =>
  (s.lines as Any[]).find((l) => l.code === code);
const q = (fyo: Fyo, quarter: string) =>
  read(fyo, 'get_household_tax', { quarter });
const noteOf = (x: Any, key: string) =>
  (x.notes as Any[]).find((n) => n.key === key)?.words;

/** The status through the server's own function, on a given company day. */
const statusOn = (
  fyo: Fyo,
  today: string,
  s: string,
  effectiveFrom: string,
  correction = false
) =>
  setHouseholdTaxStatus(fyo, {
    status: s,
    effectiveFrom,
    approverId: 'Chủ Hộ Thử',
    approverKind: 'human',
    reason: 'đổi lại (thử)',
    correction,
    today,
  });

/** A household with goods, on a status from 2026, with one sale. */
async function shop(name: string, s: string, sales: [string, number][]) {
  const fyo = await company(name);
  await item(fyo, 'Hàng Thử', 'Bán hàng', '5111');
  await status(fyo, s, '2026-01-01');
  for (const y of [2026, 2027]) await groups(fyo, [['Bán hàng', 'goods']], y);
  for (const [day, m] of sales) await sale(fyo, day, 'Hàng Thử', m);
  return fyo;
}

let edge: Fyo;
let four: Fyo;

test('31/12/2026 and 01/01/2027: each year on its own revenue', async (t) => {
  edge = await shop('Hộ Giao Năm', 'revenuePercent', [
    ['2026-03-10', 600],
    ['2026-12-31', 600],
    ['2027-01-01', 500],
    ['2027-04-10', 700],
  ]);
  const q4 = await q(edge, '2026-Q4');
  t.deepEqual(
    [q4.totals.vat, q4.totals.pit, q4.yearToDate.crossedOn],
    [M(12), M(1), '2026-12-31'],
    'Q4 2026: the last day counts in 2026'
  );
  const q1 = await q(edge, '2027-Q1');
  t.deepEqual(
    [q1.yearToDate.revenue, q1.totals.vat, q1.totals.pit],
    [M(500), M(0), M(0)],
    'Q1 2027: starts again from 01/01/2027'
  );
  t.ok(
    /30\/04\/2027/.test(noteOf(q1, 'lastYearOver')?.vi ?? ''),
    'last year was over: ask before Q1 is due (Decree 68 Art. 8(1)(b))'
  );
  const q2 = await q(edge, '2027-Q2');
  t.deepEqual(
    [q2.totals.vat, q2.totals.pit, q2.reduction.amount, q2.reduction.net],
    [M(12), M(1), M(0.3), M(0.7)],
    'Q2 2027: the same rates, allowance and 30 %'
  );
  t.notOk(keys(q2).includes('lastYearOver'), 'over now: no such note');
  // Only the first quarter's return is in question, and only from 2027.
  const quiet = await shop('Hộ Năm Trước', 'revenuePercent', [
    ['2025-06-10', 1200],
    ['2026-06-10', 1200],
  ]);
  const said = async (quarter: string) =>
    keys(await q(quiet, quarter)).includes('lastYearOver');
  t.deepEqual(
    [await said('2026-Q1'), await said('2027-Q1'), await said('2027-Q3')],
    [false, true, false],
    'said in Q1 2027; not in 2026, not in Q3'
  );
  const on = async (asOf: string) => {
    const x = await read(edge, 'get_household_threshold', { asOf });
    return [x.year, x.status, x.revenueToDate, x.threshold.amount];
  };
  t.deepEqual(
    [await on('2026-12-31'), await on('2027-01-01')],
    [
      [2026, 'crossed', M(1200), M(1000)],
      [2027, 'overAllYear', M(500), M(1000)],
    ],
    'the threshold on both days'
  );
  t.end();
});

test('the VAT cut is said beside 2026’s VAT, never in 2027 (issue 188)', async (t) => {
  const q4 = await q(edge, '2026-Q4');
  const words = noteOf(q4, 'vatCut');
  t.ok(
    /a fifth/.test(words?.en) &&
      /31\/12\/2026/.test(words?.en) &&
      /issued elsewhere/.test(words?.en) &&
      /một phần năm/.test(words?.vi) &&
      /jedna piąta/.test(words?.pl),
    'full rate, up to a fifth, the invoice issued elsewhere'
  );
  t.notOk(/20 ?% too/.test(words?.en), 'never "20 % too high"');
  t.notOk(keys(await q(edge, '2026-Q1')).includes('vatCut'), 'no VAT, no note');
  t.notOk(keys(await q(edge, '2027-Q2')).includes('vatCut'), '2027: no note');
  const ret = async (quarter: string, day: string) =>
    keys(await householdReturn(edge, { quarter }, day));
  t.deepEqual(
    [
      (await ret('2026-Q4', '2027-01-10')).includes('vatCut'),
      (await ret('2027-Q2', '2027-07-10')).includes('vatCut'),
    ],
    [true, false],
    'on 01/CNKD: 2026 only'
  );
  const book = async (id: string, fromDate: string, toDate: string) =>
    (
      (await read(edge, 'get_accounting_book', { book: id, fromDate, toDate }))
        .sections as Any[]
    )
      .flatMap((s) => s.rows)
      .filter((r) => r.kind === 'payableVatCut').length;
  t.deepEqual(
    [
      await book('VN-S2a-HKD', '2026-10-01', '2026-12-31'),
      await book('VN-S2b-HKD', '2026-10-01', '2026-12-31'),
      await book('VN-S2a-HKD', '2027-04-01', '2027-06-30'),
    ],
    [1, 1, 0],
    'in the books (so the CSV and the print): 2026 only'
  );
  t.end();
});

test('2028 stays refused everywhere', async (t) => {
  const no = (tool: string, input: Record<string, unknown>) =>
    refusal(read(edge, tool, input));
  for (const [tool, input] of [
    ['get_household_tax', { quarter: '2028-Q1' }],
    ['get_household_threshold', { asOf: '2028-01-01' }],
  ] as [string, Record<string, unknown>][])
    t.match(await no(tool, input), /YEAR_NOT_IN_TABLE/, tool);
  const card = await householdTaxCard(edge, '2028-01-10', '2028-Q1');
  t.equal(card.refused?.reason, 'YEAR_NOT_IN_TABLE', 'the tax card');
  t.match(
    await refusal(householdReturnsCalendar(edge, 2028, '2028-02-01')),
    /YEAR_NOT_IN_TABLE/,
    'the returns'
  );
  t.end();
});

test('the returns page in January and February 2027; 01/BK-STK isn’t asked for every year', async (t) => {
  const jan = await householdReturnsCard(edge, '2027-01-10', undefined, false);
  t.deepEqual([jan.year, jan.tableOnly], [2026, null], '2026’s are due first');
  const feb = await householdReturnsCard(edge, '2027-02-15', undefined, false);
  t.deepEqual([feb.year, feb.tableOnly], [2027, null], 'then 2027’s');
  const bk = async (fyo: Fyo, year: number, day: string) =>
    (await householdReturnsCalendar(fyo, year, day)).entries.find(
      (e) => e.form === '01/BK-STK'
    );
  t.equal((await bk(edge, 2026, '2026-12-16'))?.due, '2026-07-31', '2026');
  t.ok(
    /sent once/.test((await bk(edge, 2027, '2027-02-15'))?.dueWords.en ?? ''),
    '2027, no account recorded as notified: once, not yearly'
  );
  const bank = await read(edge, 'get_household_bank_accounts_notice', {});
  for (const [i, r] of (bank.rows as Any[]).entries())
    await invokeAgentTool(edge, 'set_household_payment_account', {
      account: r.account,
      kind: 'bank',
      number: '0000 0000 2027',
      holder: 'Chủ Hộ Thử',
      institution: 'Ngân hàng Mẫu',
      notifiedOn: '2026-07-20',
      idempotencyKey: `vn12-notified-${i}`,
      agentId: 'household-agent',
      reason: 'thử',
    });
  t.equal(
    await bk(edge, 2027, '2027-02-15'),
    undefined,
    'every account notified: no row in 2027'
  );
  t.ok(await bk(edge, 2026, '2026-12-16'), '2026 keeps its row');
  const fresh = await company('Hộ Mới 2027');
  await journal(fresh, '2027-01-05', 'Doanh thu', [
    ['1111', 10],
    ['5111', -10],
  ]);
  t.ok(
    /With the year’s first return/.test(
      (await bk(fresh, 2027, '2027-02-15'))?.dueWords.en ?? ''
    ),
    'a household new in 2027: with its first return'
  );
  t.end();
});

test('the method limit by year (issue 189): 3 bn, then unsure to 10 bn', async (t) => {
  const bn = 1_000_000_000;
  t.deepEqual(
    [
      householdMethodRule(2026, 3 * bn),
      householdMethodRule(2026, 3 * bn + 1),
      householdMethodRule(2027, 3 * bn),
      householdMethodRule(2027, 3 * bn + 1),
      householdMethodRule(2027, 10 * bn),
      householdMethodRule(2027, 10 * bn + 1),
    ],
    ['choice', 'income', 'choice', 'unsure', 'unsure', 'income'],
    'at each edge'
  );
  four = await shop('Hộ Bốn Tỷ', 'revenuePercent', [
    ['2026-06-10', 4000],
    ['2027-02-10', 2000],
  ]);
  for (const quarter of ['2026-Q4', '2027-Q1']) {
    const x = await q(four, quarter);
    const w = noteOf(x, 'methodUnsure');
    t.ok(
      /Revenue for 2026 .* PIT for 2027/.test(w?.en) &&
        /Law 33\/2026/.test(w?.en) &&
        /hasn’t read its signed text/.test(w?.en) &&
        /accountant/.test(w?.en),
      `${quarter}: unsure, no method of Pacioli’s own`
    );
    t.deepEqual(
      [x.flags.overLimit, x.flags.mustSwitch, x.flags.methodUnsure],
      [false, false, true],
      `${quarter}: nothing is a must`
    );
  }
  t.equal(
    (await status(four, 'revenuePercent', '2027-01-01')).status,
    200,
    'PIT on revenue from 2027: not refused at 4 bn'
  );
  const big = await shop('Hộ Mười Hai Tỷ', 'revenuePercent', [
    ['2026-06-10', 12000],
  ]);
  const b = await q(big, '2026-Q4');
  t.ok(
    /over 10 billion .* must be/.test(noteOf(b, 'overLimit')?.en) &&
      !keys(b).includes('methodUnsure'),
    '12 bn: on income, whichever limit holds'
  );
  const no = await status(big, 'revenuePercent', '2027-01-01');
  t.deepEqual(
    [no.payload.details?.reason, /10 tỷ/.test(no.payload.details?.words?.vi)],
    ['REVENUE_METHOD_ENDED', true],
    '12 bn: refused, naming 10 billion'
  );
  const y = await q(big, '2027-Q1');
  t.equal(y.flags.mustSwitch, true, '12 bn, in 2027: must be on income');
  t.end();
});

test('a change from 01/01/2027 can be taken back through 30/04/2027 (issue 189)', async (t) => {
  const H = await shop('Hộ Đổi Lại', 'revenuePercent', [
    ['2026-06-10', 4000],
    ['2027-02-10', 2000],
  ]);
  await statusOn(H, '2026-12-16', 'taxableIncome', '2027-01-01');
  const on = await q(H, '2027-Q1');
  t.deepEqual(
    [on.pitMethod, on.totals.vat, on.totals.pit],
    ['taxableIncome', M(20), M(10)],
    'Q1 2027 on income: provisional 10 m'
  );
  for (const quarter of ['2026-Q4', '2027-Q1'])
    t.ok(
      /30\/04\/2027/.test(
        noteOf(await q(H, quarter), 'methodTakeBack')?.en ?? ''
      ),
      `${quarter}: the notice says it, with the day`
    );
  const plain = await status(H, 'revenuePercent', '2027-01-01');
  t.equal(
    plain.payload.details?.reason,
    'INCOME_METHOD_LOCKED',
    'not as a correction: the lock, as before'
  );
  const locked = async (H2: Fyo, today: string) =>
    statusOn(H2, today, 'revenuePercent', '2027-01-01').then(
      () => 'taken',
      (e: Any) => [
        e.details.reason,
        e.details.correctable ?? false,
        /taken back by the owner until 2027-04-30/.test(e.message),
      ]
    );
  t.deepEqual(
    [await locked(H, '2027-01-15'), await locked(H, '2027-05-01')],
    [
      ['INCOME_METHOD_LOCKED', true, true],
      ['INCOME_METHOD_LOCKED', false, false],
    ],
    'the lock names the take-back while it is open (the verifier, v12 S4)'
  );
  const other = await status(H, 'notSubject', '2027-01-01');
  t.ok(
    other.payload.details?.correctable === true &&
      /30\/04\/2027/.test(other.payload.details?.words?.en),
    'a second row that day: the way out in words'
  );
  t.match(
    await refusal(
      statusOn(H, '2027-05-01', 'revenuePercent', '2027-01-01', true)
    ),
    /CORRECTION_TOO_LATE/,
    '01/05/2027: too late'
  );
  t.equal((await householdTaxStatusHistory(H)).length, 2, 'nothing written');
  const back = await statusOn(
    H,
    '2027-04-30',
    'revenuePercent',
    '2027-01-01',
    true
  );
  t.deepEqual(
    [back.changed, back.corrects],
    [true, 2],
    '30/04/2027: taken back'
  );
  const after = await q(H, '2027-Q1');
  t.deepEqual(
    [after.pitMethod, after.totals.vat, after.totals.pit],
    ['revenue', M(20), M(5)],
    'the figures already shown follow the corrected status'
  );
  t.notOk(keys(after).includes('methodTakeBack'), 'nothing left to take back');
  const act = (await listApproverActions(H)).find(
    (a) => a.action === 'correct_household_tax_status'
  );
  t.deepEqual(
    [act?.approverId, act?.reason],
    ['Chủ Hộ Thử', 'đổi lại (thử)'],
    'the same audit record'
  );
  t.end();
});

test('every other start date still locks as before', async (t) => {
  for (const [i, from] of [
    '2026-07-01',
    '2026-12-31',
    '2027-01-02',
    '2027-04-01',
  ].entries()) {
    const H = await shop(`Hộ Khóa ${i}`, 'revenuePercent', [
      ['2026-06-10', 1500],
    ]);
    await statusOn(H, '2026-12-16', 'taxableIncome', from);
    t.match(
      await refusal(statusOn(H, '2027-01-15', 'revenuePercent', from, true)),
      /CORRECTION_TOO_LATE/,
      `${from}: no taking back on a later day`
    );
    t.match(
      await refusal(statusOn(H, '2027-01-15', 'revenuePercent', '2027-06-01')),
      /INCOME_METHOD_LOCKED/,
      `${from}: the 2 years hold`
    );
  }
  // The income method since 2026, recorded again from 01/01/2027.
  const R = await shop('Hộ Khóa Từ 2026', 'taxableIncome', [
    ['2026-06-10', 4000],
  ]);
  await statusOn(R, '2026-12-16', 'taxableIncome', '2027-01-01');
  t.match(
    await refusal(
      statusOn(R, '2027-01-15', 'revenuePercent', '2027-01-01', true)
    ),
    /INCOME_METHOD_LOCKED/,
    'the 2026 run still locks'
  );
  t.notOk(
    keys(await q(R, '2027-Q1')).includes('methodTakeBack'),
    'so the notice doesn’t offer it'
  );
  t.deepEqual(
    (await householdTaxStatusCorrectable(R, undefined, '2027-01-15'))?.to,
    ['notSubject'],
    'nor Settings: only what the server would take (follow-up 4)'
  );
  t.deepEqual(
    await statusOn(R, '2027-01-15', 'revenuePercent', '2027-01-01').then(
      () => null,
      (e: Any) => [
        e.details.reason,
        e.details.correctable ?? false,
        /taken back/.test(e.message),
      ]
    ),
    ['INCOME_METHOD_LOCKED', false, false],
    'nor the lock’s own refusal'
  );
  const C = await shop('Hộ Đổi Lại Được', 'revenuePercent', [
    ['2026-06-10', 4000],
  ]);
  await statusOn(C, '2026-12-16', 'taxableIncome', '2027-01-01');
  t.deepEqual(
    (await householdTaxStatusCorrectable(C, undefined, '2027-01-15'))?.to,
    ['notSubject', 'revenuePercent'],
    'a change from 2027 only: back to PIT on revenue too'
  );
  const extra = await approve(four, {
    householdTaxStatus: {
      status: 'notSubject',
      effectiveFrom: '2027-05-01',
      today: '2027-01-01',
    },
  });
  t.notEqual(extra.status, 200, 'a request can’t name its own day');
  t.end();
});

test('2027 with no groups saved: last year’s are there to open the form with, and no figure uses them (follow-up 2)', async (t) => {
  const N = await company('Hộ Nhóm Năm Trước');
  await item(N, 'Hàng Thử', 'Bán hàng', '5111');
  await item(N, 'Suất Ăn Thử', 'Suất ăn', '5113');
  await item(N, 'Sửa Xe Thử', 'Sửa xe', '5113');
  await status(N, 'revenuePercent', '2026-01-01');
  const own = await approve(N, {
    householdTaxSetup: {
      year: 2026,
      lines: [
        { businessLine: 'Bán hàng', sectorGroup: 'goods' },
        { businessLine: 'Suất ăn', sectorGroup: 'production' },
      ],
      allowanceMode: 'own',
      allowances: [{ sectorGroup: 'goods', amount: '1000000000' }],
    },
  });
  t.equal(own.status, 200, '2026: groups, and an allowance split of its own');
  await sale(N, '2027-01-10', 'Hàng Thử', 1200);
  const setup = async (day: string) =>
    ((await householdTaxCard(N, day, undefined)) as Any).setup;
  const s = await setup('2027-02-10');
  t.deepEqual(
    [
      s.year,
      s.lastYear,
      s.lines.map((l: Any) => [l.businessLine, l.sectorGroup, l.lastYearGroup]),
    ],
    [
      2027,
      2026,
      [
        ['Bán hàng', null, 'goods'],
        ['Suất ăn', null, 'production'],
        ['Sửa xe', null, null],
      ],
    ],
    'last year’s, apart from this year’s'
  );
  t.deepEqual(
    [s.allowanceMode, s.allowances, s.setBy],
    [null, [], null],
    'the split isn’t carried over, and nothing reads as saved'
  );
  const q1 = await q(N, '2027-Q1');
  t.deepEqual(
    [q1.totals.vat, keys(q1).includes('noGroup')],
    [M(0), true],
    'no tax from last year’s groups'
  );
  await groups(N, [['Bán hàng', 'goods']], 2027);
  const after = await setup('2027-02-10');
  t.deepEqual(
    [after.lastYear, after.lines.map((l: Any) => l.lastYearGroup)],
    [null, [null, null, null]],
    'saved: this year’s own, nothing from last year'
  );
  t.equal((await q(N, '2027-Q1')).totals.vat, M(12), 'and the tax: 1 %');
  t.equal((await setup('2026-12-20')).lastYear, null, '2026: its own');
  t.end();
});

test('from February 2027 the year can be chosen, and a 2026 return brings 2026’s list (follow-up 3)', async (t) => {
  const at = async (asked?: string, today = '2027-02-10') => {
    const c = (await householdReturnsCard(edge, today, asked, false)) as Any;
    return [c.year, c.calendar.year, c.openedKey, c.askedIgnored];
  };
  const c = (await householdReturnsCard(
    edge,
    '2027-02-10',
    undefined,
    false
  )) as Any;
  const key = (y: number) => c.years.find((x: Any) => x.year === y)?.key;
  t.deepEqual(
    [c.year, c.years.map((x: Any) => x.year), c.openedKey],
    [2027, [2026, 2027], key(2027)],
    'opens on 2027, 2026 beside it'
  );
  t.deepEqual(
    await at(key(2026)),
    [2026, 2026, key(2026), null],
    'what 2026 opens on: its list'
  );
  t.deepEqual(await at('2026-Q4'), [2026, 2026, '2026-Q4', null], 'Q4 2026');
  t.deepEqual(
    await at('2026-bkstk'),
    [2026, 2026, '2026-bkstk', null],
    'and its bank list'
  );
  for (const bad of ['2026-Q9', '2026-qtt', '2025-Q4', 'x'])
    t.deepEqual(
      await at(bad),
      [2027, 2027, key(2027), bad],
      `${bad}: ignored, back on 2027’s list`
    );
  const dec = (await householdReturnsCard(
    edge,
    '2026-12-20',
    undefined,
    false
  )) as Any;
  t.deepEqual(
    dec.years.map((x: Any) => x.year),
    [2026],
    'December 2026: one year, no choice'
  );
  t.end();
});

test('the 2026 settlement made in 2027; the status carries on; 2027’s meals sentence', async (t) => {
  const S = await company('Hộ Quyết Toán');
  await item(S, 'Hàng Thử', 'Bán hàng', '5111');
  await item(S, 'Suất Ăn Thử', 'Suất ăn', '5113');
  await status(S, 'taxableIncome', '2026-01-01');
  for (const y of [2026, 2027])
    await groups(
      S,
      [
        ['Bán hàng', 'goods'],
        ['Suất ăn', 'production'],
      ],
      y
    );
  await sale(S, '2026-05-10', 'Hàng Thử', 2000);
  await journal(S, '2026-12-31', 'Giá vốn', [
    ['632', 1400],
    ['1561', -1400],
  ]);
  await sale(S, '2027-01-01', 'Suất Ăn Thử', 1200);
  const made = (await householdIncomeSettlement(S, 2026, '2027-03-10')) as Any;
  t.deepEqual(
    [
      line(made, '09').amount,
      line(made, '11').amount,
      line(made, '13').amount,
      made.period.inProgress,
      made.due.date,
    ],
    [M(2000), M(600), M(90), false, '2027-03-31'],
    '2026 only: 01/01/2027 stays out; due 31/03/2027'
  );
  const q1 = await q(S, '2027-Q1');
  t.deepEqual(
    [q1.status, q1.totals.vat, q1.totals.pit],
    ['taxableIncome', M(36), M(18)],
    'the status from 2026 is in force in 2027 (3 % and 1.5 % of 1,200 m)'
  );
  t.ok(keys(q1).includes('mealsExempt'), 'the meals exemption is said');
  t.notOk(
    keys(q1).includes('lastYearOver'),
    'already over 1 billion in Q1: the tax is worked out, nothing to ask'
  );
  // The same meals in 2026, with PIT on them: nothing is said.
  const M26 = await company('Hộ Suất Ăn 2026');
  await item(M26, 'Suất Ăn Thử', 'Suất ăn', '5113');
  await status(M26, 'revenuePercent', '2026-01-01');
  await groups(M26, [['Suất ăn', 'production']]);
  await sale(M26, '2026-05-10', 'Suất Ăn Thử', 1200);
  const q2 = await q(M26, '2026-Q2');
  t.deepEqual(
    [q2.totals.pit, keys(q2).includes('mealsExempt')],
    [M(3), false],
    'not in 2026, though there is PIT on the meals (1.5 % of 200 m)'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
