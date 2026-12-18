/**
 * Task vn12 (issue 116, piece 5): a micro-enterprise's CIT return. A1 is
 * its own B02-DNSN's line 03 (Circular 58), the prior year's revenue its
 * line 01; given only for a year micro all year, on Circular 58, in one tax
 * group paying CIT on taxable income (2 or 4); refused otherwise, saying
 * why. Synthetic companies; the figures are written out by hand.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { pinClock } from 'tests/pinClock';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  citIncomeForm,
  operatingProfit,
  vndStatementForm,
} from 'agent-tools/cit/incomeStatement';
import { formatUnits } from 'agent-tools/decimal';
import { booksCurrency } from 'models/regionalModels/vn/vndFigures';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

pinClock('2029-03-15T12:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-microcitreturn-0123';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

const opened: Fyo[] = [];
const CUSTOMER = 'KH Thuế Mẫu (synthetic)';

async function company(
  organizationType = 'micro',
  currency?: string
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'DN Siêu Nhỏ Thuế Mẫu (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
    ...(currency ? { currency } : {}),
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const settings = (fyo: Fyo, body: Any) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Chủ DN Mẫu',
        approverKind: 'human',
        reason: 'lựa chọn của chủ',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const group = (fyo: Fyo, vat: string, cit: string, effectiveFrom: string) =>
  settings(fyo, { microTaxGroup: { vat, cit, effectiveFrom } });

/** The first leaf account under `code`. */
async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
    filters: { isGroup: false },
  })) as { name: string; accountNumber: string }[];
  const row = rows
    .filter((r) => String(r.accountNumber ?? '').startsWith(code))
    .sort((a, b) => a.accountNumber.localeCompare(b.accountNumber))[0];
  if (!row) throw new Error(`no leaf under ${code}`);
  return row.name;
}

async function pair(
  fyo: Fyo,
  date: string,
  debit: string,
  credit: string,
  amount: number
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    userRemark: 'synthetic',
    accounts: [
      { account: await leaf(fyo, debit), debit: fyo.pesa(amount) },
      { account: await leaf(fyo, credit), credit: fyo.pesa(amount) },
    ],
  });
  await je.sync();
  await je.submit();
}

/** 2027: 100,000,000 of sales, 30,000,000 of costs: A1 70,000,000. */
async function year2027(fyo: Fyo) {
  await pair(fyo, '2027-02-10', '1111', '5113', 100_000_000);
  await pair(fyo, '2027-05-12', '642', '1111', 30_000_000);
}

const cit = (fyo: Fyo, year: number) =>
  invokeAgentTool(fyo, 'get_cit_return', { year }).then((r) => r.result as Any);

async function refusal(fyo: Fyo, year: number) {
  try {
    await cit(fyo, year);
    return null;
  } catch (e) {
    return e as { code?: string; message: string; details?: Any };
  }
}

const a1 = (r: Any) => r.indicators.find((i: Any) => i.id === 'A1');

test('group 2: A1 is B02-DNSN line 03; 2026 is still on Circular 132', async (t) => {
  const A = await company();
  await year2027(A);
  t.equal(
    (await group(A, 'revenuePercent', 'taxableIncome', '2027-01-01')).status,
    200,
    'group 2 from 2027'
  );
  const r = await cit(A, 2027);
  t.deepEqual(
    [a1(r).value, a1(r).from],
    ['70000000.00', 'B02-DNSN line 03'],
    'A1: 100,000,000 − 30,000,000, from the company’s own B02-DNSN'
  );
  const no = await refusal(A, 2026);
  t.deepEqual(
    [no?.code, no?.details?.reason],
    ['BUSINESS_RULE_VIOLATION', 'CIT_RETURN_TT132_YEAR'],
    `2026 began before 1 July 2026: ${no?.message}`
  );
  t.ok(no?.message.includes('From 2027'), 'it says when it starts');
  t.end();
});

test('the next year’s checks read B02-DNSN line 01 for the year before', async (t) => {
  const A = opened[0];
  await pair(A, '2028-03-01', '1111', '5113', 5_000_000);
  const r = await cit(A, 2028);
  const prior = r.exemption?.priorYearRevenue;
  t.deepEqual(
    [prior?.total, prior?.netRevenue, prior?.from],
    [
      '100000000',
      undefined,
      'B02-DNSN 2027, line 01 (point a: net revenue and income: goods and services net of deductions, financial revenue and other income together)',
    ],
    'one line: B02-DNSN gives the three together'
  );
  t.deepEqual(
    [a1(r).value, a1(r).from],
    ['5000000.00', 'B02-DNSN line 03'],
    '2028’s own A1'
  );
  t.end();
});

test('group 4 too; groups 1 and 3 pay CIT on revenue: no return', async (t) => {
  const B = await company();
  await year2027(B);
  await group(B, 'deduction', 'taxableIncome', '2027-01-01');
  t.equal(a1(await cit(B, 2027)).value, '70000000.00', 'group 4: given');

  for (const [vat, n] of [
    ['revenuePercent', 1],
    ['deduction', 3],
  ] as const) {
    const C = await company();
    await year2027(C);
    await group(C, vat, 'revenuePercent', '2027-01-01');
    const no = await refusal(C, 2027);
    t.deepEqual(
      [no?.details?.reason, no?.details?.group],
      ['CIT_RETURN_CIT_ON_REVENUE', n],
      `group ${n}: ${no?.message}`
    );
    t.ok(
      no?.message.includes('Tax on revenue page'),
      'it says where its CIT is'
    );
  }
  t.end();
});

test('no group, CIT on revenue for part of the year, a company that became micro in the year: refused; groups 2 to 4 is one return', async (t) => {
  const D = await company();
  await year2027(D);
  t.equal(
    (await refusal(D, 2027))?.details?.reason,
    'CIT_RETURN_NO_TAX_GROUP',
    'no group set'
  );
  await group(D, 'revenuePercent', 'taxableIncome', '2027-01-01');
  const later = await group(D, 'deduction', 'taxableIncome', '2027-07-01');
  t.equal(later.status, 200, 'group 4 from July');
  t.equal(
    a1(await cit(D, 2027)).value,
    '70000000.00',
    'groups 2 and 4 both pay CIT on taxable income: one return for the year'
  );
  t.equal(
    (await group(D, 'revenuePercent', 'revenuePercent', '2027-10-01')).status,
    200,
    'group 1 from October'
  );
  const changed = await refusal(D, 2027);
  t.deepEqual(
    [changed?.details?.reason, changed?.details?.groups],
    ['CIT_RETURN_TAX_GROUP_CHANGED', [1, 2, 4]],
    `CIT on revenue for part of the year: ${changed?.message}`
  );

  const E = await company('tt133');
  await E.doc
    .getNewDoc('OrganizationTypeChange', {
      effectiveFrom: '2027-07-01',
      fromType: 'tt133',
      toType: 'micro',
      approverId: 'chu',
      reason: 'thử',
    } as Any)
    .sync();
  await E.singles.AccountingSettings!.setAndSync('organizationType', 'micro');
  await year2027(E);
  const moved = await refusal(E, 2027);
  t.equal(
    moved?.details?.reason,
    'CIT_RETURN_TYPE_CHANGED',
    `micro from July: ${moved?.message}`
  );
  t.end();
});

test('a Circular 133 company is unchanged: A1 is B02-DNN line 50', async (t) => {
  const F = await company('tt133');
  await year2027(F);
  const r = await cit(F, 2027);
  t.deepEqual([a1(r).value, a1(r).from], ['70000000.00', 'B02-DNN line 50']);
  t.end();
});

test('micro from 2028, Circular 133 in 2027: 2028’s A1 from B02-DNSN, the checks from 2027’s own B02-DNN', async (t) => {
  const G = await company('tt133');
  await year2027(G);
  await G.doc
    .getNewDoc('OrganizationTypeChange', {
      effectiveFrom: '2028-01-01',
      fromType: 'tt133',
      toType: 'micro',
      approverId: 'chu',
      reason: 'thử',
    } as Any)
    .sync();
  await G.singles.AccountingSettings!.setAndSync('organizationType', 'micro');
  await group(G, 'revenuePercent', 'taxableIncome', '2028-01-01');
  await pair(G, '2028-03-01', '1111', '5113', 5_000_000);
  const r = await cit(G, 2028);
  t.deepEqual(
    [
      a1(r).from,
      r.exemption?.priorYearRevenue?.total,
      r.exemption?.priorYearRevenue?.netRevenue,
      String(r.exemption?.priorYearRevenue?.from).slice(0, 29),
    ],
    [
      'B02-DNSN line 03',
      '100000000',
      '100000000',
      'B02-DNN 2027, lines 10 + 21 +',
    ],
    'each year by its own form'
  );
  t.end();
});

const quarters = (fyo: Fyo, year: number) =>
  invokeAgentTool(fyo, 'get_cit_quarters', { year }).then(
    (r) => r.result as Any,
    (e) => e as { code?: string; message: string; details?: Any }
  );

test('get_cit_quarters (Product/UX S2-3): a micro-enterprise’s quarters for the years its return is given; refused as the return is', async (t) => {
  const [A, B] = opened;
  const given = await quarters(B, 2027);
  t.equal(given.year, 2027, 'group 4, 2027: read');
  t.equal(given.quarters.length, 4, 'four quarters');
  const tt132 = await quarters(A, 2026);
  t.equal(
    tt132.details?.reason,
    'CIT_RETURN_TT132_YEAR',
    `2026: ${tt132.message}`
  );
  t.ok(
    tt132.message.includes('no provisional CIT by quarter for 2026'),
    'it names the quarters, not the return'
  );
  const C = opened[2];
  const onRevenue = await quarters(C, 2027);
  t.deepEqual(
    [onRevenue.details?.reason, onRevenue.details?.group],
    ['CIT_RETURN_CIT_ON_REVENUE', 1],
    `group 1: ${onRevenue.message}`
  );
  const F = await company('tt133');
  t.equal((await quarters(F, 2026)).year, 2026, 'Circular 133: as before');
  t.end();
});

test('the lead (Product/UX’s note): a micro-enterprise’s prior year on Circular 132 isn’t read as B02-DNSN; nothing booked there is said as before', async (t) => {
  const H = await company();
  await pair(H, '2026-09-01', '1111', '5113', 1_200_000_000);
  await year2027(H);
  await group(H, 'revenuePercent', 'taxableIncome', '2027-01-01');
  const r = await cit(H, 2027);
  t.equal(a1(r).value, '70000000.00', '2027’s A1 as before');
  t.deepEqual(
    [
      r.exemption?.priorYearRevenue,
      r.exemption?.withinThreshold,
      r.exemption?.priorTt132?.length,
    ],
    [null, null, 1],
    'no revenue read for 2026, no answer to the exemption, the year named'
  );
  const said = r.issues.find(
    (i: Any) => i.code === 'CIT_EXEMPTION_PRIOR_TT132'
  );
  t.ok(
    said?.message.includes('no B02-DNSN for it') &&
      said?.message.includes('statements filed for 2026'),
    `said, with where to look: ${said?.message}`
  );
  const rate = r.issues.find((i: Any) => i.code === 'CIT_RATE_CHECK');
  t.deepEqual(
    [rate?.why, rate?.priorYearTotal, rate?.pointsTo],
    ['tt132', null, null],
    'the rate check can’t tell either, and says why'
  );
  const q = await quarters(H, 2027);
  t.ok(
    q.issues.some((i: Any) => i.code === 'CIT_EXEMPTION_PRIOR_TT132'),
    'the quarters say it too'
  );
  const A = await cit(opened[0], 2027);
  t.deepEqual(
    [
      A.issues.some((i: Any) => i.code === 'CIT_EXEMPTION_CHECK'),
      A.exemption?.priorYearRevenue,
    ],
    [
      true,
      {
        total: '0',
        from: 'the books for 2026 (a fiscal year on Circular 132, with no B02-DNSN): nothing booked',
      },
    ],
    'nothing booked in 2026: said as before (a company new in 2027), not named B02-DNSN'
  );
  t.end();
});

test('verifier v33 S2-1 (the lead’s b): a micro-enterprise keeping its books in another currency is refused plainly by both tools, before any read', async (t) => {
  const U = await company('micro', 'USD');
  t.equal(
    booksCurrency(U),
    'USD',
    'books in USD'
  );
  await group(U, 'revenuePercent', 'taxableIncome', '2027-01-01');
  for (const [tool, what] of [
    ['get_cit_return', '03/TNDN'],
    ['get_cit_quarters', 'provisional CIT by quarter'],
  ]) {
    const no = await invokeAgentTool(U, tool, { year: 2027 }).then(
      () => null,
      (e) => e as { code?: string; message: string; details?: Any }
    );
    t.deepEqual(
      [no?.code, no?.details?.reason, no?.details?.currency],
      ['BUSINESS_RULE_VIOLATION', 'CIT_RETURN_FOREIGN_BOOKS', 'USD'],
      `${tool}: ${no?.message}`
    );
    t.ok(
      no?.message.includes(`keeps its books in USD`) &&
        no?.message.includes(`gives no ${what} for 2027`) &&
        no?.message.includes("Ask the company's accountant"),
      `${tool}: what it is, why, and who prepares it`
    );
  }
  t.end();
});

test('verifier v33 S4-1: a change to CIT on revenue dated 31 December still changes the year', async (t) => {
  const K = await company();
  await year2027(K);
  await group(K, 'revenuePercent', 'taxableIncome', '2027-01-01');
  await group(K, 'revenuePercent', 'revenuePercent', '2027-12-31');
  const no = await refusal(K, 2027);
  t.deepEqual(
    [no?.details?.reason, no?.details?.groups],
    ['CIT_RETURN_TAX_GROUP_CHANGED', [1, 2]],
    `group 1 from 31 December: ${no?.message}`
  );
  t.end();
});

test('the interest cap’s profit for B02-DNSN: B02-DNN line 30’s accounts', (t) => {
  t.equal(
    formatUnits(
      operatingProfit([
        { accountNumber: '5113', credit: '100', debit: '0' },
        { accountNumber: '5151', credit: '7', debit: '0' },
        { accountNumber: '632', credit: '0', debit: '40' },
        { accountNumber: '6352', credit: '0', debit: '5' },
        { accountNumber: '6422', credit: '1', debit: '21' },
        { accountNumber: '711', credit: '50', debit: '0' },
        { accountNumber: '811', credit: '0', debit: '9' },
        { accountNumber: '821', credit: '0', debit: '3' },
      ]),
      0
    ),
    '42',
    '100 + 7 − 40 − 5 − 20: 511 + 515 − 632 − 635 − 642; 711, 811 and 821 left out'
  );
  t.end();
});

test('books in another currency: the VND statement has B02-DNN’s codes, so a micro-enterprise’s figures are read by them', async (t) => {
  const own = await citIncomeForm(opened[0], 2027);
  const vnd = vndStatementForm(own);
  t.deepEqual(
    [own.form, own.profitLine, own.revenueLines],
    ['VN-B02-DNSN', '03', ['01']],
    'its own form'
  );
  t.deepEqual(
    [vnd.name, vnd.profitLine, vnd.revenueLines],
    ['B02-DNSN (in VND)', '50', ['10', '21', '31']],
    'read from the VND statement by B02-DNN’s lines, named as its own'
  );
  const tt133 = await citIncomeForm(await company('tt133'), 2027);
  t.equal(vndStatementForm(tt133), tt133, 'another type: unchanged');
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
