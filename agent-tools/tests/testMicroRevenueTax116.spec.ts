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
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import { microRevenueTax } from 'agent-tools/microRevenueTax';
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
      k.vat.amount ?? k.vat.noFigure!.vi,
      `${k.kind}: VAT, or why there is none`
    );
    t.equal(row(s, 'groupPit'), k.cit.amount, `${k.kind}: CIT`);
  }
  t.ok(sections[0].heading.endsWith('(GTGT 1%, TNDN 0,3%)'), 'with its rates');
  t.equal(
    row(sections[7], 'groupVat'),
    'Chưa xác định tỷ lệ % của ngành nghề này',
    'a line with no kind says its rate is not set'
  );
  t.ok(
    result.checks.every((c: Any) => c.ok !== false),
    'the book still ties to the ledger'
  );
  t.notOk(
    JSON.stringify(sections).includes('hộ kinh doanh'),
    'no word about a household'
  );
  t.end();
});

test('the owner’s choice: saved once, refused where it can’t be kept', async (t) => {
  const same = await kinds(A, 2028, { 'Làm đẹp': 'other', 'Rau củ': 'goods' });
  t.equal(same.payload.microBusinessKindsRequest.changed, false, 'no new row');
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

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
