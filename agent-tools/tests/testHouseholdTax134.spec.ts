/**
 * Pacioli (#134, task hh2): a Vietnamese household business's VAT and PIT
 * as a % of revenue, a preview (regional/vnHouseholdTax.ts,
 * agent-tools/householdTax.ts): the 2026 rate table and its citations, the
 * owner's sector groups and allowance spread (audited, the owner's only),
 * the cumulative figures (the crossing quarter, the spread chosen or
 * Pacioli's default, lines with no group), S2a-HKD's tax rows,
 * get_household_tax and get_household_tax_status.quarter, and the refused
 * years.
 *
 * Synthetic companies, all names and figures made up (shared rule 9):
 * - **Tạp Hóa Thử**: a shop with a food stall. Invoices (each one line):
 *   goods ("Bán tạp hóa") 300 m and food ("Quán ăn") 100 m in Q1 and Q2;
 *   goods 200 m on 14/08 (the year at 1.0 bn: not over), food 100 m on
 *   20/08 (1.1 bn: over), a repair ("Sửa xe") 35 m on 05/09; goods 100 m
 *   in Q4. Year: goods 900 m, food 300 m, repair 35 m = 1.235 bn.
 * - **Đại Lý Thử**: an insurance agent, 3.2 bn of commission in Q1.
 *
 * Worked by hand (the reading of L-1):
 * - setup 1: goods → goods (1 %, 0.5 %), food → production (3 %, 1.5 %),
 *   repair with no group, no spread chosen (Pacioli's default: highest PIT
 *   rate first). Q3: the year to 30/09 is 1.135 bn, over; to 30/06 0.8 bn,
 *   not. VAT Q3 = 1 % × 800 m + 3 % × 300 m = 8 m + 9 m = 17 m (the year's
 *   revenue so far: the catch-up). The allowance at 30/09: production
 *   300 m, goods 700 m; PIT = 0.5 % × (800 − 700) m = 0.5 m (at 30/06 the
 *   allowance covers all: 0). Q4: VAT 1 % × 100 m = 1 m; PIT 0.5 % ×
 *   (900 − 700) m − 0.5 m = 0.5 m. The repair: no figure, incomplete.
 * - setup 2: the repair → services (5 %, 2 %), the owner's spread 1 bn on
 *   goods. At 30/09: goods takes 800 m, 200 m left goes highest PIT rate
 *   first: services 35 m, production 165 m. PIT Q3 = 1.5 % × (300 − 165) m
 *   = 2,025,000. VAT Q3 = 8 m + 1.75 m + 9 m = 18.75 m, complete.
 * - the agent: VAT unconfirmed (no figure); PIT 5 % × (3.2 − 1) bn = 110 m;
 *   over 3 bn, so the income method from next year.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { companyToday } from 'models/companyTimeZone';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import {
  HOUSEHOLD_GAZETTE,
  HOUSEHOLD_THRESHOLDS,
  HOUSEHOLD_EINVOICE_REGISTRATION_DAYS,
} from 'regional/vnHousehold';
import {
  HOUSEHOLD_INCOME_BANDS,
  HOUSEHOLD_INCOME_METHOD_YEARS,
  HOUSEHOLD_PIT_REDUCTION,
  HOUSEHOLD_PIT_THRESHOLD,
  HOUSEHOLD_REVENUE_METHOD_LIMIT,
  HOUSEHOLD_SECTOR_GROUP_ROWS,
  HOUSEHOLD_SETTLEMENT_FORM,
  HOUSEHOLD_TAX_CHECKED,
  HOUSEHOLD_TAX_SOURCES,
} from 'regional/vnHouseholdTax';
import {
  HOUSEHOLD_MONTHLY_ABOVE,
  HOUSEHOLD_RETURN_DUE,
} from 'regional/vnHouseholdReturns';
import { HOUSEHOLD_OPENING_LIST_REVENUE } from 'regional/vnHouseholdOpeningList';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import {
  GROUPS_BY_PIT,
  householdTaxCard,
  householdTaxSetupSettings,
  parseQuarter,
  quarterOf,
  spreadAllowance,
  taxAt,
} from '../householdTax';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-household-tax-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 134';
let seq = 0;
const opened: Fyo[] = [];

interface Co {
  fyo: Fyo;
  code: (c: string) => Promise<string>;
  read: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  refusal: (tool: string, input: Record<string, unknown>) => Promise<string>;
}

async function company(name: string, organizationType = 'household') {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: name,
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: VN_CHART,
      organizationType,
    },
    fyo
  );
  const code = async (c: string) => {
    const a = await getAccountByCode(fyo, c);
    if (!a) throw new Error(`no account ${c}`);
    return typeof a === 'string' ? a : (a as Any).name;
  };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `hh2-${tool}-${++seq}`,
      agentId: 'household-agent',
      reason: 'household tax test',
      ...input,
    });
  const refusal = async (tool: string, input: Record<string, unknown>) => {
    try {
      await invokeAgentTool(fyo, tool, input);
    } catch (e) {
      const x = e as Any;
      return `${String(x.code ?? '')}${
        x.details?.reason ? `/${String(x.details.reason)}` : ''
      } ${String(x.message)}`;
    }
    return '(not refused)';
  };
  return { fyo, code, read, write, refusal } as Co;
}

async function items(co: Co, list: [string, string, '5111' | '5113'][]) {
  for (const [item, line, account] of list)
    await co.fyo.doc
      .getNewDoc('Item', {
        name: item,
        rate: co.fyo.pesa(1),
        for: 'Sales',
        itemType: account === '5113' ? 'Service' : 'Product',
        incomeAccount: await co.code(account),
        businessLine: line,
      })
      .sync();
  await co.fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await co.code('131'),
    })
    .sync();
}

/** One invoice of one line, posted through an approved batch. */
async function sale(co: Co, date: string, item: string, millions: number) {
  const inv = await co.write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date,
    items: [{ item, quantity: 1, rate: M(millions), tax: null }],
  });
  const req = await co.write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: inv.name }],
  });
  await decideBatch(
    co.fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await co.write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

const settings = (fyo: Fyo, body: unknown) =>
  handleApprovalsRequest(
    {
      method: body === undefined ? 'GET' : 'POST',
      action: 'settings',
      query: {},
      body,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

/**
 * #152 (found by ck1's shifted-clock runs): Settings shows the setup of the
 * company's current year (approverHttp: householdTaxSetupSettings at
 * companyToday), and this spec writes 2026. From
 * 2027-01-01 the route shows an empty 2027. So: the route must give what
 * the helper gives on the company's today (checked on any day), and the
 * 2026 setup is read through that same helper on 2026's last day.
 */
async function setupOf2026(t: test.Test, fyo: Fyo) {
  const route = (await settings(fyo, undefined)).payload.settings
    .householdTaxSetup;
  const now = (await householdTaxSetupSettings(fyo, await companyToday(fyo)))
    .householdTaxSetup;
  t.deepEqual(route, now, "Settings reads the setup of the company's today");
  return (await householdTaxSetupSettings(fyo, '2026-12-31'))
    .householdTaxSetup as Any;
}

const setup = (fyo: Fyo, householdTaxSetup: unknown, reason = 'chủ hộ chọn') =>
  settings(fyo, {
    householdTaxSetup,
    approverId: 'Chủ Hộ',
    approverKind: 'human',
    reason,
  });

const brief = (tax: Any) =>
  (tax.groups as Any[]).map((g) => [g.group, g.revenue, g.vat, g.pit]);

/* ------------------------------------------------------------------ */

let shop: Co;

test('the 2026 rate table: seven groups, each citing VAT48 12(2), TT69 Appendix I and PIT109 7(3)', (t) => {
  t.deepEqual(
    HOUSEHOLD_SECTOR_GROUP_ROWS.map((r) => [r.key, r.vatPercent, r.pitPercent]),
    [
      ['goods', '1', '0.5'],
      ['services', '5', '2'],
      ['leasing', '5', '5'],
      ['agents', '5', '5'],
      ['production', '3', '1.5'],
      ['digital', '5', '5'],
      ['other', '2', '1'],
    ],
    'the rates as read'
  );
  t.ok(
    HOUSEHOLD_SECTOR_GROUP_ROWS.every(
      (r) =>
        /Law 48\/2024 Art\. 12\(2\)\(b[1-4]\)/.test(r.vatBasis) &&
        /Circular 69\/2025 Appendix I\.[1-4]/.test(r.vatBasis) &&
        /Law 109\/2025 Art\. 7\(3\)\([bcdđe]\)/.test(r.pitBasis)
    ),
    'every row cites its letter in each text'
  );
  t.ok(
    HOUSEHOLD_SECTOR_GROUP_ROWS.every(
      (r) => r.words.en && r.words.vi && r.words.pl
    ),
    'every group has its words in en, vi and pl'
  );
  t.deepEqual(
    HOUSEHOLD_SECTOR_GROUP_ROWS.filter((r) => r.vatUnconfirmed).map(
      (r) => r.key
    ),
    ['agents'],
    "only the agents' VAT is unconfirmed (VN-Q4b)"
  );
  t.deepEqual(
    HOUSEHOLD_TAX_CHECKED,
    { from: '2026-01-01', through: '2027-12-31' },
    'checked for 2026 and 2027 (task vn12)'
  );
  t.ok(
    [
      HOUSEHOLD_TAX_SOURCES.vat,
      HOUSEHOLD_TAX_SOURCES.vatGroups,
      HOUSEHOLD_TAX_SOURCES.pit,
      HOUSEHOLD_TAX_SOURCES.decree,
    ].every((x) =>
      x.kind === 'primary'
        ? /^https:\/\/congbaocdn\.chinhphu\.vn\//.test(x.url)
        : /^https:\/\/expertis\.vn\/van-ban\//.test(x.url)
    ),
    'each text with the address it was read at (task hh6: signed on the Gazette)'
  );
  t.deepEqual(
    GROUPS_BY_PIT.slice(0, 3),
    ['leasing', 'agents', 'digital'],
    'the 5 % PIT groups first, in table order'
  );
  t.deepEqual(
    [quarterOf('2026-08-20'), parseQuarter('2026-Q4'), parseQuarter('2026-Q5')],
    [
      {
        quarter: '2026-Q3',
        from: '2026-07-01',
        to: '2026-09-30',
        due: '2026-10-31',
      },
      {
        quarter: '2026-Q4',
        from: '2026-10-01',
        to: '2026-12-31',
        due: '2027-01-31',
      },
      null,
    ],
    "a quarter's days and due date (Decree 68 Art. 8(3)(a): the next quarter's first month's last day)"
  );
  t.end();
});

test('task vs1: every figure as the signed texts give it (team/task/vs1/plan.md §1)', (t) => {
  // Rows 1–16: the rates by group, VAT48 Art. 12(2)(b), TT69 App. I, PIT109 Art. 7(3).
  t.deepEqual(
    Object.fromEntries(
      HOUSEHOLD_SECTOR_GROUP_ROWS.map((r) => [
        r.key,
        [r.vatPercent, r.pitPercent],
      ])
    ),
    {
      goods: ['1', '0.5'],
      services: ['5', '2'],
      leasing: ['5', '5'],
      agents: ['5', '5'],
      production: ['3', '1.5'],
      digital: ['5', '5'],
      other: ['2', '1'],
    },
    'rows 1–16: VAT and PIT % by group'
  );
  // Rows 17–28: the thresholds and limits.
  t.deepEqual(
    [
      HOUSEHOLD_THRESHOLDS.map((r) => [r.amount, r.from, r.inForce]),
      HOUSEHOLD_PIT_THRESHOLD,
      HOUSEHOLD_REVENUE_METHOD_LIMIT,
      HOUSEHOLD_INCOME_METHOD_YEARS,
      HOUSEHOLD_INCOME_BANDS.map((b) => [b.above, b.percent]),
      [
        HOUSEHOLD_PIT_REDUCTION.percent,
        HOUSEHOLD_PIT_REDUCTION.fromYear,
        HOUSEHOLD_PIT_REDUCTION.throughYear,
        HOUSEHOLD_PIT_REDUCTION.revenueLimit,
      ],
      HOUSEHOLD_SETTLEMENT_FORM.exemptUpTo,
      HOUSEHOLD_MONTHLY_ABOVE,
      HOUSEHOLD_OPENING_LIST_REVENUE,
      HOUSEHOLD_EINVOICE_REGISTRATION_DAYS,
      HOUSEHOLD_RETURN_DUE.bkstkUnder.date,
    ],
    [
      [
        [500_000_000, '2026-01-01', false],
        [1_000_000_000, '2026-01-01', true],
      ],
      1_000_000_000,
      3_000_000_000,
      2,
      [
        [0, '15'],
        [3_000_000_000, '17'],
        [50_000_000_000, '20'],
      ],
      ['30', 2026, 2027, 10_000_000_000],
      50_000,
      50_000_000_000,
      3_000_000_000,
      30,
      '2026-07-31',
    ],
    'rows 17–35: thresholds, bands, the reduction, the exemption, monthly, opening list, e-invoices, 01/BK-STK'
  );
  // The sources: Law 48/2024 found on the Gazette; the tax list all signed.
  t.deepEqual(
    [
      HOUSEHOLD_TAX_SOURCES.vat.url,
      HOUSEHOLD_TAX_SOURCES.vat.kind,
      HOUSEHOLD_TAX_SOURCES.kind,
      'notFound' in HOUSEHOLD_TAX_SOURCES,
      HOUSEHOLD_TAX_SOURCES.agentsVat.url,
    ],
    [
      HOUSEHOLD_GAZETTE.vat48,
      'primary',
      'primary',
      false,
      HOUSEHOLD_GAZETTE.nd181,
    ],
    'VAT48 and ND181 are the signed PDFs; nothing in the tax list is secondary'
  );
  t.ok(
    /Công báo No\. 1527\+1528, 29\/12\/2024/.test(
      HOUSEHOLD_TAX_SOURCES.vat.text
    ) &&
      /Art\. 12\(2\)/.test(HOUSEHOLD_TAX_SOURCES.vat.text) &&
      /Art\. 9\(1\)\(a\)/.test(HOUSEHOLD_TAX_SOURCES.agentsVat.text),
    'each source names its issue and article'
  );
  // L-2: the digital row's VAT basis names all three sub-rows.
  t.equal(
    HOUSEHOLD_SECTOR_GROUP_ROWS.find((r) => r.key === 'digital')?.vatBasis,
    'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2(e), (h) and (m)',
    "L-2: the digital row's VAT basis"
  );
  // L-1 (a): the agents keep no VAT figure; the note cites Decree 181.
  const note = HOUSEHOLD_SECTOR_GROUP_ROWS.find(
    (r) => r.key === 'agents'
  )?.vatUnconfirmed;
  t.ok(
    note &&
      /Decree 181\/2025 Art\. 9\(1\)\(a\)/.test(note.en) &&
      /Nghị định 181\/2025 Điều 9 khoản 1 điểm a/.test(note.vi) &&
      /dekret 181\/2025 art\. 9 ust\. 1 lit\. a/.test(note.pl) &&
      [note.en, note.vi, note.pl].every((w) => /5 ?%/.test(w)),
    "L-1: the agents' note cites Decree 181/2025 Art. 9(1)(a) in en, vi and pl"
  );
  // L-3: the 50,000 exemption's source.
  t.deepEqual(
    [
      HOUSEHOLD_SETTLEMENT_FORM.exemptBasis,
      HOUSEHOLD_SETTLEMENT_FORM.exemptUrl,
    ],
    ['Decree 252/2026/NĐ-CP Art. 32(2)(b)', HOUSEHOLD_GAZETTE.nd252],
    'L-3: the exemption read on Decree 252/2026'
  );
  t.end();
});

test('setup: a household shop and its year of invoices', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  shop = await company('Tạp Hóa Thử');
  await items(shop, [
    ['Hàng Tạp Hóa Thử', 'Bán tạp hóa', '5111'],
    ['Cơm Phần Thử', 'Quán ăn', '5113'],
    ['Sửa Xe Thử', 'Sửa xe', '5113'],
  ]);
  for (const [date, item, m] of [
    ['2026-02-10', 'Hàng Tạp Hóa Thử', 300],
    ['2026-03-10', 'Cơm Phần Thử', 100],
    ['2026-05-10', 'Hàng Tạp Hóa Thử', 300],
    ['2026-06-10', 'Cơm Phần Thử', 100],
    ['2026-08-14', 'Hàng Tạp Hóa Thử', 200],
    ['2026-08-20', 'Cơm Phần Thử', 100],
    ['2026-09-05', 'Sửa Xe Thử', 35],
    ['2026-11-10', 'Hàng Tạp Hóa Thử', 100],
  ] as const)
    await sale(shop, date, item, m);
  const th = await shop.read('get_household_threshold', { asOf: '2026-12-31' });
  t.deepEqual(
    [th.revenueToDate, th.crossedOn],
    [M(1235), '2026-08-20'],
    '1.235 bn for the year, over 1 bn on 20/08'
  );
});

test('no sector group yet: no figure, every line named, the totals incomplete', async (t) => {
  const q3 = await shop.read('get_household_tax', { quarter: '2026-Q3' });
  t.equal(q3.preview, true, 'a preview');
  t.deepEqual(q3.groups, [], 'no group');
  t.deepEqual(
    (q3.unassigned as Any[]).map((u) => [u.businessLine, u.revenue]),
    [
      ['Bán tạp hóa', M(200)],
      ['Quán ăn', M(100)],
      ['Sửa xe', M(35)],
    ],
    "each line with the quarter's revenue"
  );
  t.deepEqual(
    [q3.totals.vat, q3.totals.complete],
    [M(0), false],
    'no VAT worked out, incomplete'
  );
  const noGroup = (q3.notes as Any[]).find((n) => n.key === 'noGroup');
  t.ok(
    noGroup &&
      /Circular 69\/2025 Art\. 5\(2\)/.test(noGroup.words.en) &&
      /Thông tư 69\/2025 Điều 5 khoản 2/.test(noGroup.words.vi) &&
      /"Sửa xe"/.test(noGroup.words.pl),
    'the note names the lines and states Circular 69 Art. 5(2), in en, vi and pl'
  );
  const spread = (q3.notes as Any[]).find((n) => n.key === 'defaultSpread');
  t.ok(
    spread &&
      /Pacioli’s default/.test(spread.words.en) &&
      /page Household books and tax/.test(spread.words.en),
    "never saved: the spread is said to be Pacioli's default, with the way to choose"
  );
  t.deepEqual(
    [q3.allowance.mode, q3.allowance.chosen, q3.noLine],
    ['default', false, null],
    'nothing saved; every line is named (no revenue without a line)'
  );
});

test("the owner's setup: refused when wrong, nothing changed; an agent can't set it", async (t) => {
  const bad = async (body: unknown, re: RegExp, what: string) => {
    const r = await setup(shop.fyo, body);
    t.ok(
      r.status === 400 && re.test(JSON.stringify(r.payload)),
      `${what} (${r.status})`
    );
  };
  const line = (businessLine: string, sectorGroup: string) => ({
    businessLine,
    sectorGroup,
  });
  await bad(
    { year: 2028, lines: [line('Bán tạp hóa', 'goods')] },
    /YEAR_NOT_IN_TABLE/,
    'a year outside the table'
  );
  await bad(
    { year: 2025, lines: [line('Bán tạp hóa', 'goods')] },
    /YEAR_NOT_IN_TABLE/,
    'nor 2025'
  );
  await bad(
    { year: 2026, lines: [line('Bán tạp hóa', 'retail')] },
    /not a sector group/,
    'a group not in the table'
  );
  await bad(
    {
      year: 2026,
      lines: [line('Bán tạp hóa', 'goods'), line('Bán tạp hóa', 'other')],
    },
    /named twice/,
    'a line twice'
  );
  await bad(
    { year: 2026, lines: [line('(chưa phân ngành nghề)', 'goods')] },
    /takes no group/,
    'revenue with no line takes no group'
  );
  await bad(
    {
      year: 2026,
      lines: [line('Bán tạp hóa', 'goods'), line('Quán ăn', 'production')],
      allowances: [
        { sectorGroup: 'goods', amount: '700000000' },
        { sectorGroup: 'production', amount: '400000000' },
      ],
    },
    /ALLOWANCE_OVER_LIMIT/,
    'allowances over 1 bn (Decree 68 Art. 4(3))'
  );
  await bad(
    {
      year: 2026,
      lines: [line('Bán tạp hóa', 'goods')],
      allowances: [{ sectorGroup: 'leasing', amount: '100000000' }],
    },
    /No business line is in the group/,
    'an allowance for a group no line is in'
  );
  await bad(
    {
      year: 2026,
      lines: [line('Bán tạp hóa', 'goods')],
      allowanceMode: 'lowestTax',
      allowances: [{ sectorGroup: 'goods', amount: '100000000' }],
    },
    /lowest-tax spread takes no amounts/,
    'the lowest-tax spread with amounts'
  );
  await bad(
    { year: 2026, lines: [line('Bán tạp hóa', 'goods')], allowanceMode: 'own' },
    /needs the amounts/,
    'own amounts without amounts'
  );
  await bad(
    {
      year: 2026,
      lines: [line('Bán tạp hóa', 'goods')],
      allowanceMode: 'even',
    },
    /not an allowance spread/,
    'a spread that is not one'
  );
  const none = await setupOf2026(t, shop.fyo);
  t.deepEqual(
    [none.year, none.setBy, none.history.length, none.allowanceMode],
    [2026, null, 0, null],
    'nothing was recorded'
  );
  t.deepEqual(
    (none.lines as Any[]).map((l) => [
      l.businessLine,
      l.revenueYearToDate,
      l.sectorGroup,
    ]),
    [
      ['Bán tạp hóa', M(900), null],
      ['Quán ăn', M(300), null],
      ['Sửa xe', M(35), null],
    ],
    "the form's lines come from the items, each with the year's revenue"
  );
  t.ok(
    /FORBIDDEN|agent/i.test(
      await shop.refusal('set_household_tax_setup', {
        year: 2026,
        lines: [line('Bán tạp hóa', 'goods')],
      })
    ),
    'no agent tool sets it'
  );
});

test("setup 1, the lowest-tax spread saved: the crossing quarter carries the year's VAT; the repair has no figure", async (t) => {
  const r = await setup(shop.fyo, {
    year: 2026,
    lines: [
      { businessLine: 'Bán tạp hóa', sectorGroup: 'goods' },
      { businessLine: 'Quán ăn', sectorGroup: 'production' },
    ],
  });
  t.deepEqual(
    [r.status, r.payload.householdTaxSetupRequest?.changed],
    [200, true],
    'the owner sets it'
  );
  const apa = r.payload.householdTaxSetupRequest.actionId;
  t.ok(apa, 'recorded');
  t.deepEqual(
    [r.payload.changed, r.payload.actionId, r.payload.actionIds],
    [true, apa, [apa]],
    'usu1: the top level says changed and names the action'
  );
  const again = await setup(shop.fyo, {
    year: 2026,
    lines: [
      { businessLine: 'Quán ăn', sectorGroup: 'production' },
      { businessLine: 'Bán tạp hóa', sectorGroup: 'goods' },
    ],
    allowances: [],
  });
  t.equal(
    again.payload.householdTaxSetupRequest?.changed,
    false,
    'the same again (in another order): nothing added'
  );
  t.deepEqual(
    [again.payload.changed, again.payload.actionId, again.payload.actionIds],
    [false, null, []],
    'usu1: nor does the top level say otherwise'
  );
  const q2 = await shop.read('get_household_tax', { quarter: '2026-Q2' });
  t.deepEqual(
    [q2.totals.vat, q2.totals.pit, (q2.notes as Any[]).map((n) => n.key)],
    [M(0), M(0), ['under']],
    'Q2: 0.8 bn for the year so far, under: no VAT or PIT'
  );
  const q3 = await shop.read('get_household_tax', { quarter: '2026-Q3' });
  t.deepEqual(
    brief(q3),
    [
      ['goods', M(200), M(8), M(0.5)],
      ['production', M(100), M(9), M(0)],
    ],
    "Q3: VAT on the year's revenue so far (8 m + 9 m), PIT on goods above its allowance"
  );
  t.deepEqual(
    (q3.allowance.used as Any[]).map((a) => [a.group, a.amount]),
    [
      ['goods', M(700)],
      ['production', M(300)],
    ],
    'the allowance: production (1.5 %) first, then goods (0.5 %)'
  );
  t.deepEqual(
    [
      q3.totals.vat,
      q3.totals.pit,
      q3.totals.complete,
      q3.allowance.chosen,
      q3.allowance.mode,
    ],
    [M(17), M(0.5), false, true, 'lowestTax'],
    'totals; incomplete (the repair); the lowest-tax spread, as the owner saved it'
  );
  t.deepEqual(
    [q3.vatSpan, q3.flags],
    [
      { from: '2026-01-01', to: '2026-09-30' },
      {
        under: false,
        catchUp: true,
        backUnder: false,
        overLimit: false,
        mustSwitch: false,
        methodUnsure: false,
      },
    ],
    'the VAT column covers the year so far (Product/UX Q4)'
  );
  t.deepEqual(
    (q3.unassigned as Any[]).map((u) => [u.businessLine, u.revenue]),
    [['Sửa xe', M(35)]],
    'the repair: no group, no figure'
  );
  const keys = (q3.notes as Any[]).map((n) => n.key);
  t.ok(
    ['noGroup', 'catchUp', 'lowestTaxChosen'].every((k) => keys.includes(k)) &&
      !keys.includes('defaultSpread'),
    `the notes say so: ${keys.join(', ')}`
  );
  t.ok(
    /20\/08\/2026/.test(
      (q3.notes as Any[]).find((n) => n.key === 'catchUp').words.vi
    ),
    'the catch-up names the day the year passed 1 bn'
  );
  t.deepEqual(
    [q3.quarter, q3.due.date],
    ['2026-Q3', '2026-10-31'],
    'due by 31/10'
  );
  t.ok(
    /accountant/.test(q3.reading.en) && /kế toán/.test(q3.reading.vi),
    'the reading says it is not checked by an accountant'
  );
  const q4 = await shop.read('get_household_tax', { quarter: '2026-Q4' });
  t.deepEqual(
    brief(q4),
    [
      ['goods', M(100), M(1), M(0.5)],
      ['production', M(0), M(0), M(0)],
    ],
    'Q4: 1 % × 100 m; PIT 0.5 % × (900 − 700) m less Q3’s 0.5 m'
  );
  t.deepEqual(
    q4.vatSpan,
    { from: '2026-10-01', to: '2026-12-31' },
    'after the crossing, the VAT column is the quarter'
  );
  const year = await shop.read('get_household_tax', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [year.totals.vat, year.totals.pit],
    [M(18), M(1)],
    'the year = the quarters added up'
  );
});

test("setup 2, the owner's spread: honoured, the rest carried highest PIT rate first; complete", async (t) => {
  const r = await setup(shop.fyo, {
    year: 2026,
    lines: [
      { businessLine: 'Bán tạp hóa', sectorGroup: 'goods' },
      { businessLine: 'Quán ăn', sectorGroup: 'production' },
      { businessLine: 'Sửa xe', sectorGroup: 'services' },
    ],
    allowances: [{ sectorGroup: 'goods', amount: '1000000000' }],
  });
  t.equal(r.status, 200, 'set');
  const q3 = await shop.read('get_household_tax', { quarter: '2026-Q3' });
  t.deepEqual(
    brief(q3),
    [
      ['goods', M(200), M(8), M(0)],
      ['services', M(35), M(1.75), M(0)],
      ['production', M(100), M(9), M(2.025)],
    ],
    'goods takes 800 m; the 200 m left: services 35 m, production 165 m'
  );
  t.deepEqual(
    [q3.totals.vat, q3.totals.pit, q3.totals.complete, q3.allowance.mode],
    [M(18.75), M(2.025), true, 'own'],
    'complete; the owner’s amounts'
  );
  t.ok(
    (q3.notes as Any[]).some((n) => n.key === 'chosenSpread'),
    "the note says the spread is the owner's"
  );
  const s = await setupOf2026(t, shop.fyo);
  t.deepEqual(
    [s.history.length, s.setBy.approverId, s.allowanceMode, s.allowances],
    [2, 'Chủ Hộ', 'own', [{ sectorGroup: 'goods', amount: M(1000) }]],
    'two rows on record, the latest in force'
  );
  t.deepEqual(
    s.lowestTaxSplit,
    [
      { sectorGroup: 'services', amount: M(35) },
      { sectorGroup: 'production', amount: M(300) },
      { sectorGroup: 'goods', amount: M(665) },
    ],
    "today's lowest-tax split, to fill the owner's amounts"
  );
  const acts = (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        action: 'actions',
        query: {},
        body: undefined,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => shop.fyo }
    )) as Any
  ).payload.actions as Any[];
  t.equal(
    acts.filter((x) => x.action === 'set_household_tax_setup').length,
    2,
    'each change is an approver action on record'
  );
});

test("S2a-HKD's tax rows carry the figures, by sector group; the book ties", async (t) => {
  const b = await shop.read('get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2026-07-01',
    toDate: '2026-09-30',
  });
  const rows = (s: Any, kind: string) =>
    s.rows.find((r: Any) => r.kind === kind)?.cells.amount;
  t.deepEqual(
    (b.sections as Any[]).map((s) => [
      s.heading,
      rows(s, 'groupTotal') ?? null,
      rows(s, 'groupVat') ?? rows(s, 'payableVat'),
      rows(s, 'groupPit') ?? rows(s, 'payablePit'),
    ]),
    [
      [
        '1. Nhóm ngành nghề: Phân phối, cung cấp hàng hóa (GTGT 1%, TNCN 0,5%)',
        M(200),
        M(8),
        M(0),
      ],
      [
        '2. Nhóm ngành nghề: Dịch vụ, xây dựng không bao thầu nguyên vật liệu (cả lưu trú) (GTGT 5%, TNCN 2%)',
        M(35),
        M(1.75),
        M(0),
      ],
      [
        '3. Nhóm ngành nghề: Sản xuất, vận tải, dịch vụ gắn với hàng hóa, ăn uống, xây dựng có bao thầu nguyên vật liệu (GTGT 3%, TNCN 1,5%)',
        M(100),
        M(9),
        M(2.025),
      ],
      ['Tổng số thuế phải nộp', null, M(18.75), M(2.025)],
    ],
    'three groups, each with its VAT and PIT, then the totals payable'
  );
  t.equal(
    (b.sections as Any[]).find((s) => s.key === 'payable').credit,
    M(20.775),
    "the payable section's total"
  );
  t.ok(
    (b.checks as Any[]).every((c) => c.ties) &&
      (b.checks as Any[]).some((c) => c.id === 'household-tax-revenue'),
    `every check ties, the groups' revenue = the book's (${(b.checks as Any[])
      .map((c) => c.id)
      .join(', ')})`
  );
  // Verifier hh2 v1 S2-2: Q4, goods' revenue takes more of the owner's
  // 1 bn, so production owes PIT with no revenue of its own in Q4. Its
  // rows are in the book, and the groups add up to the payable rows.
  const q4 = await shop.read('get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
  });
  const groupsOf = (q4.sections as Any[]).filter((x) =>
    String(x.key).startsWith('sector|')
  );
  t.deepEqual(
    groupsOf.map((x) => [
      x.key,
      rows(x, 'groupTotal'),
      rows(x, 'groupVat'),
      rows(x, 'groupPit'),
    ]),
    [
      ['sector|goods', M(100), M(1), M(0)],
      ['sector|production', '0.00', M(0), M(1.5)],
    ],
    'Q4: production has its rows (no revenue, PIT 1.5 m)'
  );
  const sum = (kind: string) =>
    groupsOf.reduce((a, x) => a + Number(rows(x, kind)), 0);
  const pay = (q4.sections as Any[]).find((x) => x.key === 'payable');
  t.deepEqual(
    [sum('groupVat'), sum('groupPit')],
    [
      Number(pay.rows.find((r: Any) => r.kind === 'payableVat').cells.amount),
      Number(pay.rows.find((r: Any) => r.kind === 'payablePit').cells.amount),
    ],
    'the groups add up to the payable rows'
  );
  t.ok(
    (q4.checks as Any[]).every((c) => c.ties),
    'every check still ties'
  );
  const q4tax = await shop.read('get_household_tax', { quarter: '2026-Q4' });
  const moved = (q4tax.notes as Any[]).find((n) => n.key === 'allowanceMoved');
  t.ok(
    moved &&
      /Sản xuất/.test(moved.words.vi) &&
      !/Phân phối/.test(moved.words.vi) &&
      /earlier revenue/.test(moved.words.en),
    'a note says why production owes PIT with no Q4 revenue (verifier v1 S3)'
  );
  const s2b = await shop.read('get_accounting_book', {
    book: 'VN-S2b-HKD',
    fromDate: '2026-07-01',
    toDate: '2026-09-30',
  });
  t.deepEqual(
    (s2b.sections as Any[])
      .map((s) => s.rows.map((r: Any) => r.kind))
      .flat()
      .filter((k: string) => /Pit/.test(k)),
    [],
    'S2b-HKD: VAT only'
  );
  t.equal(
    (s2b.sections as Any[]).find((s) => s.key === 'payable').credit,
    M(18.75),
    "S2b-HKD's VAT payable"
  );
  const old = await shop.read('get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2025-07-01',
    toDate: '2025-09-30',
  });
  t.equal(
    (old.sections as Any[]).find((s) => s.key === 'payable').credit,
    'Năm ngoài bảng thuế suất (có năm 2026 và 2027)',
    'a year outside the table: the book says so, no figure'
  );
});

test('get_household_tax_status gives the quarter as a preview; a year outside the table is refused', async (t) => {
  const s = await shop.read('get_household_tax_status', { asOf: '2026-08-31' });
  t.deepEqual(
    [s.quarter.quarter, s.quarter.preview, s.quarter.totals.vat],
    ['2026-Q3', true, M(18.75)],
    'the quarter of asOf, a preview'
  );
  const old = await shop.read('get_household_tax_status', {
    asOf: '2028-01-15',
  });
  t.deepEqual(
    [
      old.quarter,
      old.quarterRefused.reason,
      /2028/.test(old.quarterRefused.words.vi),
    ],
    [null, 'YEAR_NOT_IN_TABLE', true],
    'outside the table: no quarter, the refusal in words'
  );
  t.ok(
    /YEAR_NOT_IN_TABLE/.test(
      await shop.refusal('get_household_tax', { quarter: '2028-Q1' })
    ),
    'get_household_tax refuses 2028'
  );
  t.ok(
    /YEAR_NOT_IN_TABLE/.test(
      await shop.refusal('get_household_tax', {
        fromDate: '2025-10-01',
        toDate: '2025-12-31',
      })
    ),
    'and 2025'
  );
  t.ok(
    /not a quarter/.test(
      await shop.refusal('get_household_tax', { quarter: '2026-3' })
    ),
    'a quarter written wrong'
  );
  const sme = await company('Công ty Thử 134', 'tt133');
  t.ok(
    /NOT_HOUSEHOLD/.test(
      await sme.refusal('get_household_tax', { quarter: '2026-Q1' })
    ),
    'not a household: refused'
  );
});

test('an agent: VAT not confirmed (no figure), PIT on the excess at 5 %; over 3 bn; PIT on income under taxableIncome', async (t) => {
  const agent = await company('Đại Lý Thử');
  await items(agent, [['Hoa Hồng Bảo Hiểm Thử', 'Đại lý bảo hiểm', '5113']]);
  await sale(agent, '2026-02-15', 'Hoa Hồng Bảo Hiểm Thử', 3200);
  // 20 m of revenue by a journal entry: no item, so no business line.
  const je = await agent.write('create_draft_journal_entry', {
    date: '2026-03-20',
    userRemark: 'synthetic revenue with no item',
    lines: [
      { account: await agent.code('1111'), debit: M(20) },
      { account: await agent.code('5113'), credit: M(20) },
    ],
  });
  const req = await agent.write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: je.name }],
  });
  await decideBatch(
    agent.fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  await agent.write('submit_batch', { batchId: req.batch.id });
  const r = await setup(agent.fyo, {
    year: 2026,
    lines: [{ businessLine: 'Đại lý bảo hiểm', sectorGroup: 'agents' }],
  });
  t.equal(r.status, 200, 'set');
  const q1 = await agent.read('get_household_tax', { quarter: '2026-Q1' });
  t.deepEqual(
    brief(q1),
    [['agents', M(3200), null, M(110)]],
    'VAT null; PIT 5 % × 2.2 bn'
  );
  t.deepEqual(
    [
      q1.totals.complete,
      (q1.notes as Any[]).map((n) => n.key).includes('methodUnsure'),
    ],
    [false, true],
    'incomplete (VAT unconfirmed); over 3 bn: next year’s method unsure (#189)'
  );
  t.deepEqual(
    [q1.unassigned, q1.noLine?.revenue],
    [[], M(20)],
    'revenue with no business line: its own amount, not a line to choose'
  );
  t.ok(
    /agent/.test(
      (q1.notes as Any[]).find((n) => n.key === 'noLine')?.words.en ?? ''
    ),
    'its note says the agent gives those items a line first (Product/UX S2-3)'
  );
  const form = await setupOf2026(t, agent.fyo);
  t.deepEqual(
    [form.lines.map((l: Any) => l.businessLine), form.noLineRevenue],
    [['Đại lý bảo hiểm'], M(20)],
    'the form: no row for it, its amount apart'
  );
  t.ok(
    /Insurance and lottery agents .*Decree 181\/2025/.test(
      q1.groups[0].vatUnconfirmed.en
    ),
    'the group says why'
  );
  const book = await agent.read('get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2026-01-01',
    toDate: '2026-03-31',
  });
  const agents = (book.sections as Any[])[0].rows.find(
    (x: Any) => x.kind === 'groupVat'
  ).cells;
  t.ok(
    /^Thuế GTGT\. .*Nghị định 181\/2025.*chưa đưa số thuế GTGT/.test(
      agents.description
    ) && agents.amount === 'chưa có số',
    "S2a-HKD's VAT row: the sentence in the description, which wraps; a short amount (Product/UX vn12-9 S2-2)"
  );
  t.ok(
    (book.sections as Any[])[0].heading.endsWith('(TNCN 5%)'),
    'its heading names no VAT rate, since the row gives no figure'
  );
  const paper = (
    await agent.read('print_accounting_book', {
      book: 'VN-S2a-HKD',
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
    })
  ).model as Any;
  const last = (s: string) =>
    (paper.rows as Any[]).find((r) => r.cells.includes(s))?.cells.slice(-1)[0];
  t.deepEqual(
    [last('Tổng số thuế GTGT phải nộp'), last('Tổng số thuế TNCN phải nộp')],
    [
      '0 (chưa đủ: còn doanh thu chưa có thuế suất)',
      '110.000.000 (chưa đủ: còn doanh thu chưa có thuế suất)',
    ],
    'on paper a total marked incomplete is written like the other amounts'
  );
  await settings(agent.fyo, {
    householdTaxStatus: {
      status: 'taxableIncome',
      effectiveFrom: '2026-01-01',
    },
    approverId: 'Chủ Hộ',
    approverKind: 'human',
    reason: 'thu nhập',
  });
  const income = await agent.read('get_household_tax', { quarter: '2026-Q1' });
  // #136 (task hh4): the income method's provisional PIT, the lead's L-2.
  t.deepEqual(
    [
      income.pitMethod,
      income.groups[0].pit,
      income.totals.pit,
      income.reduction.amount,
      income.reduction.net,
    ],
    ['taxableIncome', M(160), M(160), M(48), M(112)],
    'PIT on taxable income: the provisional, 5 % × 3.2 bn with no allowance; 30 % off it (Decree 398/2026)'
  );
  t.deepEqual(
    (income.notes as Any[])
      .map((n) => n.key)
      .filter((k) => ['pitOnIncome', 'provisionalOnIncome'].includes(k)),
    ['provisionalOnIncome'],
    'and it says so'
  );
});

test("the page's tax card: its own quarter, the next due by default, none in the future", async (t) => {
  const keys = (c: Any) => (c.quarters as Any[]).map((q) => q.quarter);
  const oct15 = await householdTaxCard(shop.fyo, '2026-10-15');
  t.deepEqual(
    [
      oct15.quarter.key,
      oct15.quarter.inProgress,
      oct15.quarter.dueDate,
      keys(oct15),
    ],
    [
      '2026-Q3',
      false,
      '2026-10-31',
      ['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4'],
    ],
    '15/10: Q3, due 31/10; options to today’s quarter'
  );
  t.equal(oct15.tax!.totals.vat, M(18.75), "Q3's figures");
  const nov1 = await householdTaxCard(shop.fyo, '2026-11-01');
  t.deepEqual(
    [
      nov1.quarter.key,
      nov1.quarter.inProgress,
      nov1.quarter.asOf,
      nov1.tax!.toDate,
    ],
    ['2026-Q4', true, '2026-11-01', '2026-11-01'],
    '01/11: Q4, in progress, worked out to today'
  );
  const jan20 = await householdTaxCard(shop.fyo, '2027-01-20');
  t.deepEqual(
    [jan20.quarter.key, keys(jan20).slice(-2)],
    ['2026-Q4', ['2026-Q4', '2027-Q1']],
    '20/01/2027: Q4 2026 (due 31/01) by default'
  );
  const q128 = await householdTaxCard(shop.fyo, '2028-01-20', '2028-Q1');
  t.deepEqual(
    [q128.tax, q128.refused?.reason, /2028/.test(q128.refused?.words.en ?? '')],
    [null, 'YEAR_NOT_IN_TABLE', true],
    'a 2028 quarter: said, no figures'
  );
  t.equal(q128.setup, null, 'no form for a year the table lacks');
  // Product/UX hh2 ask 2 S3-4: an address the select never gives doesn't
  // fail the page.
  for (const [asked, why] of [
    ['2027-Q1', 'a future quarter'],
    ['2026-Q9', 'not a quarter'],
  ]) {
    const c = await householdTaxCard(shop.fyo, '2026-10-15', asked);
    t.deepEqual(
      [c.quarter.key, c.askedIgnored, !!c.tax],
      ['2026-Q3', asked, true],
      `${why} in the address: the next due instead, said`
    );
  }
  const q425 = await householdTaxCard(shop.fyo, '2026-10-15', '2025-Q4');
  t.deepEqual(
    [
      q425.quarter.key,
      q425.refused?.reason,
      q425.setup,
      q425.quarters[0].quarter,
      q425.quarters[0].inTable,
    ],
    ['2025-Q4', 'YEAR_NOT_IN_TABLE', null, '2025-Q4', false],
    'a 2025 quarter: refused like 2027, no crash; the select shows it'
  );
});

test('pure: the spread and the year’s tax to a day', async (t) => {
  const p = (n: number) => shop.fyo.pesa(n * 1_000_000);
  const B = p(1000);
  const s = (m: Map<string, Any>) =>
    Object.fromEntries([...m].map(([k, v]) => [k, v.float / 1e6]));
  t.deepEqual(
    s(
      spreadAllowance(
        new Map([
          ['goods', p(300)],
          ['services', p(500)],
        ]),
        B,
        null
      )
    ),
    { services: 500, goods: 300 },
    'under the allowance: all covered'
  );
  t.deepEqual(
    s(
      spreadAllowance(
        new Map([
          ['goods', p(900)],
          ['services', p(500)],
        ]),
        B,
        new Map([['goods', p(400)]])
      )
    ),
    { goods: 500, services: 500 },
    'chosen 400 on goods, the rest to services (2 %) first, then back to goods'
  );
  t.deepEqual(
    s(
      spreadAllowance(
        new Map([
          ['goods', p(900)],
          ['services', p(500)],
        ]),
        B,
        new Map([['services', p(500)]])
      )
    ),
    { services: 500, goods: 500 },
    'services covered by the choice take no more: the rest is for goods'
  );
  t.deepEqual(
    s(
      spreadAllowance(
        new Map([
          ['goods', p(-50)],
          ['other', p(1200)],
        ]),
        B,
        null
      )
    ),
    { other: 1000 },
    'a negative group takes none'
  );
  const back = taxAt(new Map([['goods', p(990)]]), p(990), B, null, 0);
  const over = taxAt(new Map([['goods', p(1010)]]), p(1010), B, null, 0);
  t.deepEqual(
    [
      back.over,
      back.vat.get('goods')?.float,
      over.vat.get('goods')?.float,
      over.pit.get('goods')?.float,
    ],
    [false, 0, 10_100_000, 50_000],
    'at 990 m nothing; at 1.01 bn VAT on all of it, PIT on the 10 m above'
  );
  t.equal(
    taxAt(new Map([['goods', p(1001)]]), p(1001), B, null, 0).pit.get('goods')
      ?.float,
    5000,
    'whole đồng'
  );
  const exactly = taxAt(new Map([['goods', p(1000)]]), p(1000), B, null, 0);
  t.deepEqual(
    [exactly.over, exactly.vat.get('goods')?.float],
    [false, 0],
    'exactly 1 bn is not over it (Decree 68 Art. 3: "trên 1 tỷ")'
  );
  const neg = taxAt(
    new Map([
      ['goods', p(-50)],
      ['other', p(1200)],
    ]),
    p(1150),
    B,
    null,
    0
  );
  t.deepEqual(
    [neg.pit.get('goods')?.float, neg.pit.get('other')?.float],
    [0, 2_000_000],
    'a group whose returns exceed its sales: no negative PIT'
  );
  t.end();
});

test("Product/UX hh2 ask 2 S2-1: the agent gives an item its business line (create_item, update_item); the owner's form lists it", async (t) => {
  const co = await company('Hộ Thử Mặt Hàng (synthetic)');
  const made = await co.write('create_item', {
    name: 'Rửa xe máy',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: await co.code('5113'),
    expenseAccount: await co.code('632'),
    tax: null,
    businessLine: '  Rửa xe  ',
  });
  t.equal(made.businessLine, 'Rửa xe', 'create_item: the line, trimmed');
  const lines = async () =>
    (
      (await settings(co.fyo, undefined)).payload.settings.householdTaxSetup
        .lines as Any[]
    ).map((l) => l.businessLine);
  t.deepEqual(await lines(), ['Rửa xe'], "the owner's form has its row");
  const moved = await co.write('update_item', {
    name: 'Rửa xe máy',
    businessLine: 'Dịch vụ xe',
  });
  t.deepEqual(
    [moved.changed, moved.before.businessLine, moved.after.businessLine],
    [true, 'Rửa xe', 'Dịch vụ xe'],
    'update_item: changed, in the audit before and after'
  );
  t.deepEqual(await lines(), ['Dịch vụ xe'], 'the form follows');
  const same = await co.write('update_item', {
    name: 'Rửa xe máy',
    businessLine: 'Dịch vụ xe',
  });
  t.equal(same.changed, false, 'the same line again: nothing changed');
  const cleared = await co.write('update_item', {
    name: 'Rửa xe máy',
    businessLine: null,
  });
  t.deepEqual(
    [cleared.after.businessLine, cleared.item.businessLine],
    [null, null],
    'null clears it'
  );
  t.ok(
    /businessLine/.test(
      await co.refusal('update_item', {
        idempotencyKey: 'hh2-none',
        agentId: 'household-agent',
        reason: 'x',
        name: 'Rửa xe máy',
      })
    ),
    'nothing given: the refusal lists businessLine among the fields'
  );
  t.end();
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
  t.end();
});
