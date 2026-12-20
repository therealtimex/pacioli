/**
 * Task vn12 (issue 116, piece 4): a micro-enterprise's VAT and CIT as a % of
 * revenue. One synthetic company worked out by hand (the figures are written
 * out here, not recomputed): each kind's rate, a return that follows its
 * sale's kind across a year, agents without a VAT figure, revenue still to
 * sort, the owner's choice and its refusals, and Circular 58's books showing
 * the same figures as the function.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { pinClock } from 'tests/pinClock';
import { getTestFyo } from 'tests/helpers';
import { knexOf } from './dbFailures';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { revenueVouchers } from 'agent-tools/books/revenue';
import { invokeAgentTool } from 'agent-tools/invoke';
import { microRevenueTax, microShares } from 'agent-tools/microRevenueTax';
import { microRevenueTaxPage } from 'agent-tools/microRevenueTaxPage';
import { handleViewRequest } from 'agent-tools/viewHttp';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

pinClock('2028-03-15T12:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-microrevenue-0123456';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

const opened: Fyo[] = [];
const CUSTOMER = 'KH Mẫu (synthetic)';

async function company(organizationType = 'micro'): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'DN Siêu Nhỏ Mẫu (synthetic)',
    bankName: 'NH Mẫu',
    country: 'Vietnam',
    organizationType,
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

const kinds = (fyo: Fyo, year: number, lines: Record<string, string>) =>
  settings(fyo, {
    microBusinessKinds: {
      year,
      lines: Object.entries(lines).map(([businessLine, kind]) => ({
        businessLine,
        kind,
      })),
    },
  });

async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  return rows[0].name;
}

async function item(fyo: Fyo, name: string, line: string | null) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name,
      rate: fyo.pesa(1000),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: await leaf(fyo, '5113'),
      ...(line ? { businessLine: line } : {}),
    })
    .sync();
}

async function sale(
  fyo: Fyo,
  date: string,
  items: [string, number][],
  returnAgainst?: string
): Promise<string> {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    account: await leaf(fyo, '131'),
    date,
    ...(returnAgainst
      ? { returnAgainst, returnReason: 'Khách trả lại (synthetic)' }
      : {}),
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

const figures = (r: Awaited<ReturnType<typeof microRevenueTax>>) =>
  r.kinds.map((k) => [k.kind, k.revenue, k.vat.amount, k.cit.amount]);

let A: Fyo;
let december: string;

test('each kind at its own rate, worked out by hand; agents have no VAT figure; the rest is to sort', async (t) => {
  A = await company();
  await A.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await leaf(A, '131'),
    })
    .sync();
  for (const [name, line] of [
    ['Rau', 'Rau củ'],
    ['Cắt tóc', 'Làm đẹp'],
    ['Phở', 'Quán ăn'],
    ['Thuê xe', 'Cho thuê'],
    ['Vé số', 'Đại lý vé số'],
    ['Trò chơi', 'Ứng dụng'],
    ['Khác', 'Việc khác'],
    ['Mới', 'Ngành mới'],
    ['Không ngành', null],
  ] as const)
    await item(A, name, line);
  const saved = await kinds(A, 2027, {
    'Rau củ': 'goods',
    'Làm đẹp': 'services',
    'Quán ăn': 'production',
    'Cho thuê': 'leasing',
    'Đại lý vé số': 'agents',
    'Ứng dụng': 'digital',
    'Việc khác': 'other',
  });
  t.equal(saved.status, 200, 'the owner sorted seven lines');
  t.equal(saved.payload.microBusinessKindsRequest.changed, true);
  // Sweep 12-19 item 40: a kinds-only save is counted in the answer itself.
  const savedAction = saved.payload.microBusinessKindsRequest.actionId;
  t.ok(savedAction, 'the save recorded an action');
  t.deepEqual(
    [saved.payload.changed, saved.payload.actionId, saved.payload.actionIds],
    [true, savedAction, [savedAction]],
    'the answer says changed, with that action'
  );

  await sale(A, '2027-10-05', [
    ['Rau', 100_000_000],
    ['Cắt tóc', 20_000_000],
    ['Phở', 50_000_000],
    ['Thuê xe', 10_000_000],
    ['Vé số', 8_000_000],
    ['Trò chơi', 6_000_000],
    ['Khác', 4_000_000],
  ]);
  // After the first sale: a group can't start before the books do.
  const set = await settings(A, {
    microTaxGroup: {
      vat: 'revenuePercent',
      cit: 'revenuePercent',
      effectiveFrom: '2027-01-01',
    },
  });
  t.equal(set.status, 200, 'group 1 from 2027');
  december = await sale(A, '2027-12-20', [['Cắt tóc', 2_000_000]]);
  const q4 = await microRevenueTax(A, '2027-10-01', '2027-12-31');
  t.deepEqual(
    figures(q4),
    [
      ['goods', '100000000.00', '1000000.00', '300000.00'],
      ['services', '22000000.00', '1100000.00', '330000.00'],
      ['leasing', '10000000.00', '500000.00', '400000.00'],
      ['agents', '8000000.00', null, '320000.00'],
      ['production', '50000000.00', '1500000.00', '600000.00'],
      ['digital', '6000000.00', '300000.00', '240000.00'],
      ['other', '4000000.00', '80000.00', '20000.00'],
    ],
    'VAT 1/5/5/–/3/5/2 %, CIT 0.3/1.5/4/4/1.2/4/0.5 %'
  );
  t.deepEqual(q4.totals, {
    revenue: '200000000.00',
    vat: '4480000.00',
    cit: '2210000.00',
    vatComplete: false,
    citComplete: true,
  });

  await sale(A, '2027-11-02', [
    ['Mới', 3_000_000],
    ['Không ngành', 1_000_000],
  ]);
  const more = await microRevenueTax(A, '2027-10-01', '2027-12-31');
  t.deepEqual(
    more.toSort.map((r) => [r.line, r.revenue]),
    [
      ['Ngành mới', '3000000.00'],
      [null, '1000000.00'],
    ],
    'a line with no kind, then revenue with no line'
  );
  t.deepEqual(
    [more.totals.cit, more.totals.citComplete],
    ['2210000.00', false],
    'the tax leaves them out and says it is incomplete'
  );
  t.end();
});

test('a return follows its sale: the kind its line had in the sale’s year', async (t) => {
  // In 2028 the owner calls hairdressing something else.
  await kinds(A, 2028, { 'Làm đẹp': 'other', 'Rau củ': 'goods' });
  await sale(A, '2028-01-10', [['Cắt tóc', 5_000_000]]);
  await sale(A, '2028-01-15', [['Cắt tóc', 2_000_000]], december);
  const q1 = await microRevenueTax(A, '2028-01-01', '2028-03-31');
  t.deepEqual(
    figures(q1),
    [
      ['services', '-2000000.00', '-100000.00', '-30000.00'],
      ['other', '5000000.00', '100000.00', '25000.00'],
    ],
    '2027’s sale was a service, so its return takes 5 % and 1.5 % back'
  );
  t.end();
});

test('the revenue book shows the function’s own figures, the kinds and their lines', async (t) => {
  const book = (await invokeAgentTool(A, 'get_accounting_book', {
    book: 'VN-S1-DNSN',
    fromDate: '2027-10-01',
    toDate: '2027-12-31',
  })) as Any;
  const result = book.result ?? book.data ?? book;
  const sections = result.sections as Any[];
  const tax = await microRevenueTax(A, '2027-10-01', '2027-12-31');
  const row = (s: Any, kind: string) =>
    s.rows.find((r: Any) => r.kind === kind).cells.amount;
  for (const [i, k] of tax.kinds.entries()) {
    const s = sections[i];
    t.ok(
      s.heading.includes(k.words.vi) && s.heading.includes(k.businessLines[0]),
      `${k.kind}: the heading names the kind and its line`
    );
    t.equal(
      row(s, 'groupVat'),
      k.vat.amount ?? 'chưa có số',
      `${k.kind}: VAT, or a few words`
    );
    t.equal(
      s.rows.find((r: Any) => r.kind === 'groupVat').cells.description,
      k.vat.amount === null ? `Thuế GTGT. ${k.vat.noFigure!.vi}` : 'Thuế GTGT',
      `${k.kind}: why there is no VAT is in the description, which wraps`
    );
    t.equal(row(s, 'groupCit'), k.cit.amount, `${k.kind}: CIT`);
  }
  t.ok(sections[0].heading.endsWith('(GTGT 1%, TNDN 0,3%)'), 'with its rates');
  t.equal(
    row(sections[7], 'groupVat'),
    'Chưa xác định tỷ lệ % của ngành nghề này',
    'a line with no kind says its rate is not set'
  );
  const agents = sections[tax.kinds.findIndex((k) => k.kind === 'agents')];
  t.ok(
    agents.heading.endsWith('(TNDN 4%)'),
    'agents: no VAT rate in the heading, as there is no figure'
  );
  t.deepEqual(
    result.checks.map((c: Any) => c.ties),
    [true, true, true],
    'the book still ties to the ledger'
  );
  const due = (s: Any[]) =>
    s[s.length - 1].rows.map((r: Any) => [r.kind, r.cells.amount]);
  t.deepEqual(
    due(sections),
    [
      ['taxWorkedOutPart', '4480000.00'],
      ['taxNotBooked', ''],
      ['payable', '0.00'],
      ['taxWorkedOutPart', '2210000.00'],
      ['taxNotBooked', ''],
      ['payable', '0.00'],
    ],
    'the groups’ tax added up, the page’s own totals, and that the ledger holds another amount'
  );
  t.deepEqual(
    [tax.totals.vat, tax.totals.cit],
    ['4480000.00', '2210000.00'],
    'the same as the function'
  );
  t.notOk(
    JSON.stringify(sections).includes('hộ kinh doanh'),
    'no word about a household'
  );
  t.end();
});

test('a return whose sale isn’t in the books, or whose line had no kind that year, is to sort', async (t) => {
  const q3 = { from: '2028-01-01', to: '2028-03-31' };
  const first = await sale(A, '2027-12-28', [['Mới', 700_000]]);
  await sale(A, '2028-02-01', [['Mới', 700_000]], first);
  const r = await microRevenueTax(A, q3.from, q3.to);
  t.deepEqual(
    r.toSort,
    [{ line: 'Ngành mới', year: 2027, revenue: '-700000.00' }],
    'it goes by 2027’s kinds, and 2027 has none for the line'
  );
  t.equal(r.totals.vatComplete, false);
  const vouchers = await revenueVouchers(A, q3.from, q3.to);
  const name = vouchers.find((v) => v.net.float === -2_000_000)!.referenceName;
  // A sale the books don't hold (an import that lost it).
  const knex = await knexOf(A);
  await knex.raw('PRAGMA foreign_keys = OFF');
  await knex('SalesInvoice')
    .where({ name })
    .update({ returnAgainst: 'SINV-GONE' });
  const lost = (await microShares(A, vouchers)).get(
    vouchers.find((v) => v.referenceName === name)!
  )!;
  t.deepEqual(
    lost.map((x) => [x.line, x.kind, x.year]),
    [['Làm đẹp', null, null]],
    'its sale is unknown: no kind is guessed'
  );
  await knex('SalesInvoice')
    .where({ name })
    .update({ returnAgainst: december });
  await knex.raw('PRAGMA foreign_keys = ON');
  t.end();
});

test('the agent’s read: cut where the group changes, only the taxes on revenue, what the owner must know beside them', async (t) => {
  const entry = A.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2028-02-10',
    userRemark: 'Lãi tiền gửi (synthetic)',
    accounts: [
      { account: await leaf(A, '1111'), debit: A.pesa(90_000) },
      { account: await leaf(A, '515'), credit: A.pesa(90_000) },
    ],
  });
  await entry.sync();
  await entry.submit();
  const groups = [
    ['2028-02-01', 'deduction', 'revenuePercent'],
    ['2028-03-01', 'deduction', 'taxableIncome'],
  ];
  for (const [effectiveFrom, vat, cit] of groups) {
    const r = await settings(A, { microTaxGroup: { vat, cit, effectiveFrom } });
    t.equal(r.status, 200, `the group from ${effectiveFrom}`);
  }
  const out = (await invokeAgentTool(A, 'get_micro_revenue_tax', {
    quarter: '2028-Q1',
  })) as Any;
  const read = out.result ?? out.data ?? out;
  t.deepEqual(
    read.spans.map((x: Any) => [
      x.fromDate,
      x.group,
      x.vatOnRevenue,
      x.citOnRevenue,
      !!x.tax,
      x.financialIncome,
    ]),
    [
      ['2028-01-01', 1, true, true, true, null],
      ['2028-02-01', 3, false, true, true, '90000.00'],
      ['2028-03-01', 4, false, false, false, null],
    ],
    'group 1, then 3 (CIT only, with 515 beside it), then 4 (neither)'
  );
  t.deepEqual(
    read.spans.map((x: Any) => Object.keys(x.notes)),
    [
      ['vatCondition', 'citConditions', 'citExempt'],
      ['citConditions', 'citExempt', 'interest'],
      ['noGroup'],
    ],
    'the conditions go with the tax they are for'
  );
  t.equal(
    read.spans[1].tax.totals.cit,
    '0.00',
    'the interest is not in the figure'
  );
  const book = (await invokeAgentTool(A, 'get_accounting_book', {
    book: 'VN-S3a-DNSN',
    fromDate: '2028-02-01',
    toDate: '2028-02-29',
  })) as Any;
  t.ok((book.result ?? book.data ?? book).sections, 'S3a reads those days');
  const view = async (query: Record<string, string>) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'micro-revenue-tax',
        params: {},
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => A }
    )) as { status: number; payload: Any };
  const page = (await view({})).payload.microRevenueTax;
  t.deepEqual(
    [page.quarter, page.to, page.wholeQuarter, page.quarters.length],
    ['2028-Q1', '2028-03-15', false, 5],
    'the page opens on this quarter, to today, and goes back to the first group’s'
  );
  t.deepEqual(
    page.kinds.map((k: Any) => k.year),
    [2028, 2027],
    'with this year’s and last year’s lines for the form'
  );
  t.notOk('due' in page.quarters[0], 'no due date taken from a household');
  const future = (await view({ quarter: '2028-Q2' })).payload.microRevenueTax;
  t.deepEqual(
    [future.quarter, future.askedIgnored],
    ['2028-Q1', '2028-Q2'],
    'a future quarter gives today’s and says so'
  );
  t.end();
});

test('the owner’s choice: saved once, refused where it can’t be kept', async (t) => {
  const same = await kinds(A, 2028, { 'Làm đẹp': 'other', 'Rau củ': 'goods' });
  t.equal(same.payload.microBusinessKindsRequest.changed, false, 'no new row');
  t.deepEqual(
    [same.payload.changed, same.payload.actionId, same.payload.actionIds],
    [false, null, []],
    'the same kinds again: the answer says nothing changed (item 40)'
  );
  const before = figures(await microRevenueTax(A, '2028-01-01', '2028-03-31'));
  for (const [body, words, name] of [
    [
      { year: 2028, lines: [{ businessLine: 'X', kind: 'toys' }] },
      'toys',
      'an unknown kind',
    ],
    [
      { year: 2028, lines: [{ businessLine: ' ', kind: 'goods' }] },
      'businessLine',
      'a line with no name',
    ],
    [
      {
        year: 2028,
        lines: [
          { businessLine: 'X', kind: 'goods' },
          { businessLine: 'X', kind: 'other' },
        ],
      },
      'twice',
      'a line named twice',
    ],
    [
      { year: 2025, lines: [{ businessLine: 'X', kind: 'goods' }] },
      '2026',
      'a year before Circular 58',
    ],
  ] as const) {
    const r = await settings(A, { microBusinessKinds: body });
    t.ok(
      r.status >= 400 && JSON.stringify(r.payload).includes(words),
      `${name} is refused`
    );
  }
  t.deepEqual(
    figures(await microRevenueTax(A, '2028-01-01', '2028-03-31')),
    before,
    'nothing changed'
  );
  const shown = (await settings(A, { requireSecondApprover: false })).payload
    .settings.microBusinessKinds;
  t.deepEqual(
    shown.lines
      .filter((l: Any) => l.kind || l.lastYearKind)
      .map((l: Any) => [l.businessLine, l.kind]),
    [
      ['Làm đẹp', 'other'],
      ['Rau củ', 'goods'],
    ],
    'the settings give the year’s kinds'
  );
  const other = await company('tt133');
  const no = await kinds(other, 2028, { X: 'goods' });
  t.ok(
    no.status >= 400 && JSON.stringify(no.payload).includes('NOT_MICRO'),
    'a company that is not micro is refused'
  );
  t.end();
});

test('the book: booked as worked out, no sentence; S2a has the VAT only, S3a the CIT only', async (t) => {
  const B = await company();
  await B.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await leaf(B, '131'),
    })
    .sync();
  await item(B, 'Rau', 'Rau củ');
  await kinds(B, 2027, { 'Rau củ': 'goods' });
  await sale(B, '2027-04-05', [['Rau', 10_000_000]]);
  for (const [effectiveFrom, vat, cit] of [
    ['2027-01-01', 'revenuePercent', 'revenuePercent'],
    ['2027-07-01', 'revenuePercent', 'taxableIncome'],
    ['2027-10-01', 'deduction', 'revenuePercent'],
  ])
    t.equal(
      (await settings(B, { microTaxGroup: { vat, cit, effectiveFrom } }))
        .status,
      200
    );
  const book = async (id: string, fromDate: string, toDate: string) => {
    const b = (await invokeAgentTool(B, 'get_accounting_book', {
      book: id,
      fromDate,
      toDate,
    })) as Any;
    const s = (b.result ?? b.data ?? b).sections as Any[];
    return s[s.length - 1].rows.map((r: Any) => [r.kind, r.cells.amount]);
  };
  const entry = B.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2027-06-30',
    userRemark: 'Thuế quý 2 (synthetic)',
    accounts: [
      { account: await leaf(B, '6422'), debit: B.pesa(100_000) },
      { account: await leaf(B, '33311'), credit: B.pesa(100_000) },
    ],
  });
  await entry.sync();
  await entry.submit();
  t.deepEqual(
    await book('VN-S1-DNSN', '2027-04-01', '2027-06-30'),
    [
      ['taxWorkedOut', '100000.00'],
      ['payable', '100000.00'],
      ['taxWorkedOut', '30000.00'],
      ['taxNotBooked', ''],
      ['payable', '0.00'],
    ],
    'VAT booked as worked out: nothing to say; CIT not booked: said'
  );
  await sale(B, '2027-08-05', [['Rau', 20_000_000]]);
  await sale(B, '2027-11-05', [['Rau', 30_000_000]]);
  t.deepEqual(
    (await book('VN-S2a-DNSN', '2027-07-01', '2027-09-30')).slice(0, 2),
    [
      ['taxWorkedOut', '200000.00'],
      ['taxNotBooked', ''],
    ],
    'S2a: 1 % of 20 million'
  );
  t.deepEqual(
    (await book('VN-S3a-DNSN', '2027-10-01', '2027-12-31')).slice(0, 2),
    [
      ['taxWorkedOut', '90000.00'],
      ['taxNotBooked', ''],
    ],
    'S3a: 0.3 % of 30 million'
  );
  const interest = B.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2027-11-30',
    userRemark: 'Lãi tiền gửi (synthetic)',
    accounts: [
      { account: await leaf(B, '1111'), debit: B.pesa(5_000) },
      { account: await leaf(B, '515'), credit: B.pesa(5_000) },
    ],
  });
  await interest.sync();
  await interest.submit();
  const q4 = ['2027-10-01', '2027-12-31'] as const;
  t.deepEqual(
    (await book('VN-S3a-DNSN', ...q4)).slice(0, 3),
    [
      ['taxWorkedOutPart', '90000.00'],
      ['taxNotCounted', '5000.00'],
      ['taxNotBooked', ''],
    ],
    'with interest on 515: the same CIT, not called complete, 515 beside it'
  );
  const whole = await microRevenueTax(B, ...q4);
  t.deepEqual(
    [
      whole.totals.cit,
      whole.totals.citComplete,
      whole.totals.vatComplete,
      whole.financialIncome,
    ],
    ['90000.00', false, true, '5000.00'],
    'the page and the agent’s tool say the same; VAT isn’t concerned'
  );
  const july = B.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2027-07-31',
    userRemark: 'Lãi tiền gửi quý 3 (synthetic)',
    accounts: [
      { account: await leaf(B, '1111'), debit: B.pesa(7_000) },
      { account: await leaf(B, '515'), credit: B.pesa(7_000) },
    ],
  });
  await july.sync();
  await july.submit();
  const q3 = (await invokeAgentTool(B, 'get_micro_revenue_tax', {
    quarter: '2027-Q3',
  })) as Any;
  const [group2] = (q3.result ?? q3.data ?? q3).spans;
  t.deepEqual(
    [group2.group, group2.financialIncome, Object.keys(group2.notes)],
    [2, null, ['vatCondition']],
    'group 2: only the VAT is on revenue, so nothing is said about interest'
  );
  t.deepEqual(
    (await book('VN-S2a-DNSN', '2027-07-01', '2027-09-30')).map(
      (r: Any) => r[0]
    ),
    ['taxWorkedOut', 'taxNotBooked', 'payable', 'paid', 'closingPayable'],
    'nor in S2a'
  );
  t.end();
});

/** A company with the 2027 kinds and both taxes on revenue from 2027. */
async function january2027(fyo: Fyo, t: test.Test) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await leaf(fyo, '131'),
    })
    .sync();
  await item(fyo, 'Quần áo', 'Thời trang');
  await item(fyo, 'Sửa đồ', 'Dịch vụ may');
  await kinds(fyo, 2027, { 'Thời trang': 'goods', 'Dịch vụ may': 'services' });
  // Posted first: the books start with the first year that has an entry.
  await sale(fyo, '2027-01-05', [['Quần áo', 30_000_000]]);
  await sale(fyo, '2027-01-06', [['Sửa đồ', 8_000_000]]);
  const group = await settings(fyo, {
    microTaxGroup: {
      vat: 'revenuePercent',
      cit: 'revenuePercent',
      effectiveFrom: '2027-01-01',
    },
  });
  t.equal(group.status, 200, 'both taxes on revenue from 2027');
}

const totals = (r: Awaited<ReturnType<typeof microRevenueTax>>) => [
  r.totals.vat,
  r.totals.cit,
  r.totals.vatComplete,
  r.toSort.length,
];

test('a December sale returned in January: the page offers the sale’s year when it can have kinds', async (t) => {
  const C = await company();
  await january2027(C, t);
  const dec = await sale(C, '2026-12-20', [['Quần áo', 10_000_000]]);
  await sale(C, '2027-01-12', [['Quần áo', 10_000_000]], dec);
  const page = await microRevenueTaxPage(C, '2028-03-15', '2027-Q1');
  t.deepEqual(
    page.kinds.map((k) => k.year),
    [2027, 2026],
    'the quarter’s own year, then the sale’s'
  );
  t.deepEqual(
    totals(await microRevenueTax(C, '2027-01-01', '2027-03-31')),
    ['700000.00', '210000.00', false, 1],
    'before 2026’s kinds: the return is to sort'
  );
  t.equal((await kinds(C, 2026, { 'Thời trang': 'goods' })).status, 200);
  t.deepEqual(
    totals(await microRevenueTax(C, '2027-01-01', '2027-03-31')),
    ['600000.00', '180000.00', true, 0],
    'by hand: 1 % and 0.3 % of 20 million goods, 5 % and 1.5 % of 8 million'
  );
  t.deepEqual(
    (await microRevenueTaxPage(C, '2028-03-15', '2027-Q1')).kinds.map(
      (k) => k.year
    ),
    [2027],
    'nothing left to sort: the quarter’s year only'
  );
  t.deepEqual(
    (await microRevenueTaxPage(C, '2028-03-15', '2027-Q3')).kinds.map(
      (k) => k.year
    ),
    [2027],
    'a quarter of a year before today’s has its own year’s kinds'
  );
  // Before Circular 58 no year has kinds: a 2025 sale's return takes 2026's.
  const old = await sale(C, '2025-12-20', [['Quần áo', 4_000_000]]);
  await sale(C, '2026-01-10', [['Quần áo', 4_000_000]], old);
  const vouchers = await revenueVouchers(C, '2026-01-10', '2026-01-10');
  t.deepEqual(
    [...(await microShares(C, vouchers)).values()]
      .flat()
      .map((x) => [x.line, x.kind, x.year]),
    [['Thời trang', 'goods', 2026]],
    'a 2025 sale returned in 2026 goes by 2026’s kinds'
  );
  t.end();
});

test('a sale of a TT133 year returned in the first micro year goes by the return’s year', async (t) => {
  const D = await company('tt133');
  await D.doc
    .getNewDoc('OrganizationTypeChange', {
      effectiveFrom: '2027-01-01',
      fromType: 'tt133',
      toType: 'micro',
      approverId: 'chu',
      reason: 'thử',
    } as Any)
    .sync();
  await D.singles.AccountingSettings!.setAndSync('organizationType', 'micro');
  await january2027(D, t);
  const dec = await sale(D, '2026-12-20', [['Quần áo', 10_000_000]]);
  await sale(D, '2027-01-12', [['Quần áo', 10_000_000]], dec);
  t.deepEqual(
    totals(await microRevenueTax(D, '2027-01-01', '2027-03-31')),
    ['600000.00', '180000.00', true, 0],
    '2026 can have no kinds, so the return takes 2027’s'
  );
  t.deepEqual(
    (await microRevenueTaxPage(D, '2028-03-15', '2027-Q1')).kinds.map(
      (k) => k.year
    ),
    [2027],
    'no button for 2026'
  );
  const no = await kinds(D, 2026, { 'Thời trang': 'goods' });
  t.ok(
    no.status >= 400 && JSON.stringify(no.payload).includes('NOT_MICRO'),
    '2026 is still refused'
  );
  t.end();
});

test('a company that became micro during 2026: a 2026 sale returned in 2027 goes by 2026’s kinds (verdict v28 S4, mutant P3)', async (t) => {
  const F = await company('tt133');
  await F.doc
    .getNewDoc('OrganizationTypeChange', {
      effectiveFrom: '2026-07-01',
      fromType: 'tt133',
      toType: 'micro',
      approverId: 'chu',
      reason: 'thử',
    } as Any)
    .sync();
  await F.singles.AccountingSettings!.setAndSync('organizationType', 'micro');
  await january2027(F, t);
  const dec = await sale(F, '2026-12-20', [['Quần áo', 10_000_000]]);
  await sale(F, '2027-01-12', [['Quần áo', 10_000_000]], dec);
  t.deepEqual(
    totals(await microRevenueTax(F, '2027-01-01', '2027-03-31')),
    ['700000.00', '210000.00', false, 1],
    'micro on 31 December 2026, so 2026 can have kinds: before them, the return is to sort'
  );
  t.equal(
    (await kinds(F, 2026, { 'Thời trang': 'goods' })).status,
    200,
    '2026’s kinds saved'
  );
  t.deepEqual(
    totals(await microRevenueTax(F, '2027-01-01', '2027-03-31')),
    ['600000.00', '180000.00', true, 0],
    'by 2026’s kinds: as the December sale in the test above'
  );
  t.end();
});

test('515 stands in S1 and S3a also when no kind has a CIT figure', async (t) => {
  const E = await company();
  const entry = E.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2027-02-10',
    userRemark: 'Lãi tiền gửi (synthetic)',
    accounts: [
      { account: await leaf(E, '1111'), debit: E.pesa(7_000) },
      { account: await leaf(E, '515'), credit: E.pesa(7_000) },
    ],
  });
  await entry.sync();
  await entry.submit();
  t.equal(
    (
      await settings(E, {
        microTaxGroup: {
          vat: 'revenuePercent',
          cit: 'revenuePercent',
          effectiveFrom: '2027-01-01',
        },
      })
    ).status,
    200
  );
  t.equal(
    (
      await settings(E, {
        microTaxGroup: {
          vat: 'deduction',
          cit: 'revenuePercent',
          effectiveFrom: '2027-04-01',
        },
      })
    ).status,
    200,
    'group 3 from Q2'
  );
  const april = E.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2027-05-10',
    userRemark: 'Lãi tiền gửi quý 2 (synthetic)',
    accounts: [
      { account: await leaf(E, '1111'), debit: E.pesa(9_000) },
      { account: await leaf(E, '515'), credit: E.pesa(9_000) },
    ],
  });
  await april.sync();
  await april.submit();
  for (const [id, fromDate, toDate, interest] of [
    ['VN-S1-DNSN', '2027-01-01', '2027-03-31', '7000.00'],
    ['VN-S3a-DNSN', '2027-04-01', '2027-06-30', '9000.00'],
  ]) {
    const b = (await invokeAgentTool(E, 'get_accounting_book', {
      book: id,
      fromDate,
      toDate,
    })) as Any;
    const rows = ((b.result ?? b.data ?? b).sections as Any[]).flatMap(
      (s: Any) => s.rows.map((r: Any) => [r.kind, r.cells.amount])
    );
    t.deepEqual(
      rows.filter(
        (r: Any) => r[0] === 'taxNotCounted' || r[0] === 'taxWorkedOut'
      ),
      [['taxNotCounted', interest]],
      `${id}: interest only, no figure, 515 beside`
    );
  }
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
