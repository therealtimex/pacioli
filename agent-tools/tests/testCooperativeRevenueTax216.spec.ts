/** #216: hand-worked cooperative CIT on revenue and owner-only choices. */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { pinClock } from 'tests/pinClock';
import { getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { cooperativeRevenueTax } from 'agent-tools/cooperativeRevenueTax';
import { invokeAgentTool } from 'agent-tools/invoke';
import { handleViewRequest } from 'agent-tools/viewHttp';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

pinClock('2028-03-15T12:00:00+07:00');
const TOKEN = 'test-approver-token-cooperative-0123456';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const opened: Fyo[] = [];
async function company(type = 'cooperative') {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'HTX Mẫu (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType: type,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}
async function leaf(fyo: Fyo, code: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  return rows[0].name;
}
async function item(fyo: Fyo, name: string, line: string) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name,
      rate: fyo.pesa(1000),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: await leaf(fyo, '5113'),
      businessLine: line,
    })
    .sync();
}
async function sale(
  fyo: Fyo,
  date: string,
  items: [string, number][],
  returnAgainst?: string
) {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: 'KH Mẫu',
    account: await leaf(fyo, '131'),
    date,
    ...(returnAgainst ? { returnAgainst, returnReason: 'Trả lại' } : {}),
    items: items.map(([name, amount]) => ({
      item: name,
      quantity: returnAgainst ? -1 : 1,
      rate: fyo.pesa(amount),
    })),
  });
  await inv.sync();
  await inv.submit();
  return inv.name!;
}
const choice = (
  year: number,
  eligible: boolean | null,
  lines: {
    businessLine: string;
    kind: string;
    exempt?: boolean;
    exemptReason?: string;
    exemptBasis?: string;
  }[]
) => ({
  year,
  eligible,
  interest: [],
  lines: lines.map((l) => ({ exempt: false, ...l })),
});
async function save(fyo: Fyo, value: ReturnType<typeof choice>) {
  return handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        cooperativeRevenueChoice: value,
        approverId: 'Chủ HTX Mẫu',
        approverKind: 'human',
        reason: 'Phân loại theo sổ và xác nhận điều kiện',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: any }>;
}

test('cooperative-choice-only settings response reports the saved action and an unchanged repeat', async (t) => {
  const fyo = await company();
  const input = choice(2027, true, []);
  const first = await save(fyo, input);
  const firstId = first.payload.cooperativeRevenueChoiceRequest?.actionId;
  t.equal(first.status, 200, 'first choice accepted');
  t.equal(first.payload.changed, true, 'aggregate says the choice changed');
  t.ok(firstId, 'choice records an action');
  t.equal(first.payload.actionId, firstId, 'aggregate first action is the choice action');
  t.deepEqual(first.payload.actionIds, [firstId], 'aggregate action list includes the choice action once');

  const repeated = await save(fyo, input);
  t.equal(repeated.status, 200, 'same choice accepted');
  t.deepEqual(
    [repeated.payload.cooperativeRevenueChoiceRequest?.changed, repeated.payload.changed, repeated.payload.actionId, repeated.payload.actionIds],
    [false, false, null, []],
    'unchanged choice reports no new action at both levels'
  );
  const rows = await fyo.db.getAllRaw('CooperativeRevenueChoice', {
    fields: ['name'], filters: { year: '2027' },
  });
  t.equal(rows.length, 1, 'unchanged repeat appends no choice row');
  t.end();
});

test('four cooperative rates, exemption, missing line and owner eligibility', async (t) => {
  const fyo = await company();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'KH Mẫu',
      role: 'Customer',
      defaultAccount: await leaf(fyo, '131'),
    })
    .sync();
  for (const [name, line] of [
    ['S', 'Dịch vụ'],
    ['E', 'Giáo dục'],
    ['G', 'Hàng hóa'],
    ['O', 'Khác'],
    ['X', 'Miễn'],
    ['U', 'Chưa phân loại'],
  ] as const)
    await item(fyo, name, line);
  const saved = await save(
    fyo,
    choice(2027, true, [
      { businessLine: 'Dịch vụ', kind: 'services' },
      { businessLine: 'Giáo dục', kind: 'educationHealthArts' },
      { businessLine: 'Hàng hóa', kind: 'goods' },
      { businessLine: 'Khác', kind: 'other' },
      {
        businessLine: 'Miễn',
        kind: 'goods',
        exempt: true,
        exemptReason: 'Nông nghiệp hợp tác xã',
        exemptBasis: 'Decree 320/2025 Art. 4(1)',
      },
    ])
  );
  t.equal(saved.status, 200, 'owner choice saved');
  await sale(fyo, '2027-11-05', [
    ['S', 100_000_000],
    ['E', 20_000_000],
    ['G', 50_000_000],
    ['O', 10_000_000],
    ['X', 15_000_000],
    ['U', 5_000_000],
  ]);
  const r = await cooperativeRevenueTax(fyo, '2027-10-01', '2027-12-31');
  t.deepEqual(
    r.rows.map((x) => [x.kind, x.percent, x.amount]),
    [
      ['services', '5', '5000000.00'],
      ['educationHealthArts', '2', '400000.00'],
      ['goods', '1', '500000.00'],
      ['other', '2', '200000.00'],
    ],
    '5/2/1/2 percent, 6.1m by hand'
  );
  t.equal(r.totals.citSubtotal, '6100000.00');
  t.equal(
    r.totals.complete,
    false,
    '5m unclassified, so subtotal is incomplete'
  );
  t.equal(r.exempt[0].revenue, '15000000.00', '15m exempt by owner statement');
  t.equal(r.toSort[0].revenue, '5000000.00');
  const tool = (await invokeAgentTool(fyo, 'get_cooperative_revenue_tax', {
    quarter: '2027-Q4',
  })) as any;
  t.equal(
    (tool.result ?? tool.data ?? tool).totals.citSubtotal,
    '6100000.00',
    'agent read agrees with calculation'
  );
  const view = (await handleViewRequest(
    {
      method: 'GET',
      route: 'cooperative-revenue-tax',
      params: {},
      query: { quarter: '2027-Q4' },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: any };
  t.equal(view.status, 200, 'owner view served');
  t.equal(
    view.payload.cooperativeRevenueTax.tax.totals.citSubtotal,
    '6100000.00',
    'owner view agrees with agent read'
  );
  t.equal(view.payload.cooperativeRevenueTax.quarter, '2027-Q4', 'requested quarter retained');
  t.equal(view.payload.cooperativeRevenueTax.choices[0].saved.eligible, true, 'owner choice for selected year is available to the page');
  const other = await company('tt133');
  try {
    await cooperativeRevenueTax(other, '2027-10-01', '2027-12-31');
    t.fail('enterprise refused');
  } catch {
    t.pass('enterprise refused');
  }
  t.end();
});

test('a return follows the sale year and eligibility must be attested', async (t) => {
  const fyo = await company();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'KH Mẫu',
      role: 'Customer',
      defaultAccount: await leaf(fyo, '131'),
    })
    .sync();
  await item(fyo, 'S', 'Dịch vụ');
  t.equal(
    (
      await save(
        fyo,
        choice(2027, true, [{ businessLine: 'Dịch vụ', kind: 'services' }])
      )
    ).status,
    200
  );
  t.equal(
    (
      await save(
        fyo,
        choice(2028, null, [{ businessLine: 'Dịch vụ', kind: 'goods' }])
      )
    ).status,
    200
  );
  const original = await sale(fyo, '2027-12-20', [['S', 10_000_000]]);
  await sale(fyo, '2028-01-09', [['S', 10_000_000]], original);
  const r = await cooperativeRevenueTax(fyo, '2028-01-01', '2028-03-31');
  t.equal(
    r.rows.find((x) => x.kind === 'services')!.revenue,
    '-10000000.00',
    'return uses original year'
  );
  t.equal(r.rows.find((x) => x.kind === 'services')!.amount, null, 'no row tax before annual attestation');
  t.deepEqual(r.yearsUsed, [2027, 2028], 'the original sale year stays available for audited corrections');
  t.equal(r.totals.complete, false, 'year eligibility missing');
  t.end();
});

test('a credit note from a year outside the revenue method is withheld', async (t) => {
  const fyo = await company();
  await fyo.doc.getNewDoc(ModelNameEnum.Party, {
    name: 'KH Mẫu', role: 'Customer', defaultAccount: await leaf(fyo, '131'),
  }).sync();
  await item(fyo, 'S216', 'Dịch vụ');
  t.equal((await save(fyo, choice(2027, null, [{ businessLine: 'Dịch vụ', kind: 'services' }]))).status, 200);
  t.equal((await save(fyo, choice(2028, true, [{ businessLine: 'Dịch vụ', kind: 'services' }]))).status, 200);
  const original = await sale(fyo, '2027-12-20', [['S216', 10_000_000]]);
  await sale(fyo, '2028-01-09', [['S216', 10_000_000]], original);
  let r = await cooperativeRevenueTax(fyo, '2028-01-01', '2028-03-31');
  t.equal(r.rows[0].revenue, '0.00', 'missing original-year method cannot reduce taxable services');
  t.equal(r.totals.citSubtotal, '0.00', 'no negative CIT');
  t.equal(r.withheldReturns[0].originalSale, original, 'original sale named');
  t.equal(r.withheldReturns[0].reasonCode, 'methodMissing');
  t.equal(r.totals.complete, false, 'method mismatch blocks completeness');
  t.equal((await save(fyo, choice(2027, false, [{ businessLine: 'Dịch vụ', kind: 'services' }]))).status, 200);
  r = await cooperativeRevenueTax(fyo, '2028-01-01', '2028-03-31');
  t.equal(r.rows[0].revenue, '0.00', 'declined original-year method also cannot reduce taxable services');
  t.equal(r.withheldReturns[0].reasonCode, 'profitMethod', 'reason distinguishes a declined method');
  t.equal(r.totals.complete, false);
  t.end();
});

test('offsetting unidentified 515 vouchers remain separate incomplete gaps', async (t) => {
  const fyo = await company();
  const cash = await leaf(fyo, '1111');
  const financial = await leaf(fyo, '515');
  for (const [date, debit515] of [['2027-11-30', false], ['2027-12-01', true]] as const) {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry', date, userRemark: '515 offset synthetic',
      accounts: debit515
        ? [{ account: financial, debit: fyo.pesa(100) }, { account: cash, credit: fyo.pesa(100) }]
        : [{ account: cash, debit: fyo.pesa(100) }, { account: financial, credit: fyo.pesa(100) }],
    });
    await doc.sync();
    await doc.submit();
  }
  t.equal((await save(fyo, choice(2027, true, []))).status, 200);
  const r = await cooperativeRevenueTax(fyo, '2027-10-01', '2027-12-31');
  t.equal(r.financialIncomeToSort, '0.00', 'the net happens to be zero');
  t.equal(r.financialUnsorted.length, 2, 'both references remain visible');
  t.deepEqual(r.financialUnsorted.map((x) => x.revenue).sort(), ['-100.00', '100.00']);
  t.equal(r.totals.complete, false, 'unidentified vouchers, not their sum, determine completeness');
  t.end();
});

test('515 stays unsorted until the owner identifies its voucher as interest', async (t) => {
  const fyo = await company();
  const journal = async (date: string, amount: number) => {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date,
      userRemark: '515 synthetic',
      accounts: [
        { account: await leaf(fyo, '1111'), debit: fyo.pesa(amount) },
        { account: await leaf(fyo, '515'), credit: fyo.pesa(amount) },
      ],
    });
    await doc.sync();
    await doc.submit();
    return doc.name!;
  };
  const first = await journal('2027-11-30', 100_000);
  await journal('2027-12-01', 20_000);
  t.equal((await save(fyo, choice(2027, true, []))).status, 200);
  let r = await cooperativeRevenueTax(fyo, '2027-10-01', '2027-12-31');
  t.equal(r.financialIncomeToSort, '120000.00');
  t.equal(r.totals.citSubtotal, '0.00');
  t.equal(r.totals.complete, false);
  const write = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        cooperativeRevenueChoice: {
          ...choice(2027, true, []),
          interest: [
            {
              date: '2027-11-30',
              referenceType: 'JournalEntry',
              referenceName: first,
            },
          ],
        },
        approverId: 'Chủ HTX Mẫu',
        approverKind: 'human',
        reason: 'Xác nhận lãi tiền gửi',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: any };
  t.equal(write.status, 200, 'audited owner update');
  const history = await fyo.db.getAllRaw('CooperativeRevenueChoice', { fields: ['name','actionId'], filters: { year:'2027' } }) as {name:string;actionId:string}[];
  t.equal(history.length, 2, 'each changed year choice is appended');
  t.ok(history.every(x => x.actionId), 'each history row names an approver action');
  r = await cooperativeRevenueTax(fyo, '2027-10-01', '2027-12-31');
  t.equal(
    r.rows[0].revenue,
    '100000.00',
    'identified interest enters services'
  );
  t.equal(r.rows[0].amount, '5000.00', '5 percent on identified interest');
  t.equal(r.financialIncomeToSort, '20000.00', 'other 515 stays to sort');
  t.equal(r.totals.complete, false);
  t.end();
});

test.onFinish(async () => {
  for (const fyo of opened) await fyo.close();
});
