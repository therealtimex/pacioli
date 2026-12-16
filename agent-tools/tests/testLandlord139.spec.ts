/**
 * Pacioli (#139, task hh5): a Vietnamese individual landlord (organization
 * type landlord): the property master and lease register
 * (agent-tools/rentalProperties.ts, master data with an AuditRecord each),
 * the owner's choices for a year (filing once or twice, the allowance
 * spread: the approver surface only), and the 01/BĐS and 01/BK-BĐS preview
 * (agent-tools/landlordTax.ts, regional/vnLandlordTax.ts).
 *
 * Synthetic companies, all names and figures made up (shared rule 9):
 * - **Nhà Cho Thuê Thử**, a landlord, three properties:
 *   - Nhà Phố Thử: a house, Phường Mẫu Một, Thành phố Hồ Chí Minh, 100 %.
 *     Lease L1 to Chị Thuê Thử (individual), 2025-07-01..2027-06-30, 40 m
 *     a month; compensation 20 m on 2026-09-15.
 *   - Căn Hộ Thử: an apartment, Phường Mẫu Hai, Hà Nội, the owner's share
 *     50 %. Lease L2 to Công Ty Thuê Thử (organization, files nothing),
 *     2026-01-01..2027-12-31, 730 m every 24 months (two years paid
 *     ahead), spread by days.
 *   - Mặt Bằng Thử: a shop, Phường Mẫu Một, Thành phố Hồ Chí Minh, 100 %.
 *     Lease L3 to Công Ty Thuê Hộ Thử (organization, files for the
 *     landlord: Decree 68/2026 Art. 8(3)(đ)), 2026, 50 m a month, its
 *     contract deducting 600 m.
 * - **Nhà Trọ Nhỏ Thử**, a landlord with one lease, 30 m a month in 2026.
 *
 * Worked by hand (VND has no minor unit):
 * - The year's rent: L1 480 m (H1 240, H2 240); L2 730 m × 181/730 = 181 m
 *   in H1 and 184 m in H2, × 50 % = 90.5 m and 92 m (182.5 m); L3 600 m;
 *   compensation 20 m. 1,282.5 m: over 1 billion (Decree 141/2026).
 * - The allowance: L3's contract takes 600 m; 400 m is left for L1 and L2.
 *   Pacioli's default (by start, H1 before H2): H1 L1 240, L2 90.5 (330.5
 *   used, 69.5 carried), H2 L1 69.5, L2 0.
 * - The year: [10] 662.5 m, [11] 400 m, [12] 5 % × 662.5 = 33.125 m, [13]
 *   5 % × 262.5 = 13.125 m, [14] 20 m, [15] 1 m, [16] 14.125 m, [19]
 *   47.25 m. Rows: L1 [09] 480, [10] 309.5, [11] 20, [12] 24, [13]
 *   5 % × 190.5 = 9.525 m; L2 [09] 182.5, [10] 90.5, [12] 9.125, [13]
 *   5 % × 92 = 4.6 m.
 * - H1: [10] 330.5 m, [11] 330.5 m, [12] 16.525 m, [13] 0, [19] 16.525 m,
 *   due 31/07/2026, 69.5 m carried. H2: [10] 332 m, [11] 69.5 m, [12]
 *   16.6 m, [13] 5 % × 262.5 = 13.125 m, [14] 20 m, [15] 1 m, [16]
 *   14.125 m, [19] 30.725 m, due 31/01/2027.
 * - The owner's own spread (182.5 m on L2): the capped pool first (L2 H1
 *   90.5, H2 92), the 217.5 m left by start (L1 H1). H1 [11] 308 m, [13]
 *   5 % × 22.5 = 1.125 m, 92 m carried; the year's rows: L1 [10] 217.5,
 *   [13] 5 % × 282.5 = 14.125 m; L2 [10] 182.5, [13] 0; the year's [13]
 *   still 13.125 m.
 * - L3 (tenant-filed): VAT 30 m, PIT 0 (its 600 m deducted), never on
 *   01/BĐS.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { VN_CHART } from 'tests/vietnam';
import {
  groupDong,
  LANDLORD_PIT_PERCENT,
  LANDLORD_TAX_SOURCES,
  LANDLORD_THRESHOLD,
  LANDLORD_VAT_PERCENT,
  landlordDue,
} from 'regional/vnLandlordTax';
import { ORGANIZATION_TYPES } from 'models/organizationType';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import {
  addMonths,
  daysBetween,
  leaseRentIn,
  leaseSchedule,
} from '../rentalProperties';

// The figures are 2026's (the one year in the table) and the tools'
// default year is the company's today: the file runs on 2026's clock.
pinClock('2026-10-15T12:00:00+07:00');

const APPROVER_TOKEN = 'test-approver-token-landlord-139-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
let seq = 0;
const opened: Fyo[] = [];

interface Co {
  fyo: Fyo;
  read: (tool: string, input?: Record<string, unknown>) => Promise<Any>;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  /** A write tool's refusal (`asRead`: a read tool's, no write fields). */
  refusal: (
    tool: string,
    input: Record<string, unknown>,
    asRead?: boolean
  ) => Promise<Any>;
}

async function company(name: string, organizationType = 'landlord') {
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
  const read = async (tool: string, input: Record<string, unknown> = {}) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `hh5-${tool}-${++seq}`,
      agentId: 'landlord-agent',
      reason: 'landlord test',
      ...input,
    });
  const refusal = async (
    tool: string,
    input: Record<string, unknown>,
    asRead = false
  ) => {
    try {
      await invokeAgentTool(
        fyo,
        tool,
        asRead
          ? input
          : {
              idempotencyKey: `hh5-refused-${++seq}`,
              agentId: 'landlord-agent',
              reason: 'landlord test',
              ...input,
            }
      );
    } catch (e) {
      const x = e as Any;
      return {
        code: String(x.code ?? ''),
        reason: x.details?.reason ?? null,
        message: String(x.message),
        words: x.details?.words ?? null,
        field: x.details?.field ?? null,
      };
    }
    return { code: '(not refused)' };
  };
  return { fyo, read, write, refusal } as Co;
}

async function parties(co: Co, names: string[]) {
  const a = await getAccountByCode(co.fyo, '131');
  const account = typeof a === 'string' ? a : (a as Any).name;
  for (const name of names)
    await co.fyo.doc
      .getNewDoc('Party', { name, role: 'Customer', defaultAccount: account })
      .sync();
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

const ownerYear = (fyo: Fyo, landlordYear: unknown) =>
  settings(fyo, {
    landlordYear,
    approverId: 'Chủ Nhà Thử',
    approverKind: 'human',
    reason: 'chủ nhà chọn',
  });

const view = (fyo: Fyo, query: Record<string, string>) =>
  handleViewRequest(
    {
      method: 'GET',
      route: 'landlord',
      params: {},
      query,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const lines = (tax: Any) => tax.lines as Record<string, string>;
const row = (tax: Any, lease: string) =>
  (tax.appendix.rows as Any[]).find((r) => r.lease === lease);

/* ------------------------------------------------------------------ */

let co: Co;
const L: Record<'L1' | 'L2' | 'L3', string> = { L1: '', L2: '', L3: '' };

test('the type: landlord is Vietnamese, on the hidden TT133 chart', (t) => {
  const type = ORGANIZATION_TYPES.find((x) => x.value === 'landlord');
  t.ok(type, 'landlord is an organization type');
  t.equal(type?.countryCode, 'vn');
  t.equal(type?.chart, 'vn');
  t.equal(type?.hiddenChart, true, 'its chart is kept underneath');
  t.end();
});

test('the table: 5 % VAT, 5 % PIT, 1 billion, due 31/7 and 31/1, from the signed texts', (t) => {
  t.equal(LANDLORD_VAT_PERCENT, 5);
  t.equal(LANDLORD_PIT_PERCENT, 5);
  t.equal(LANDLORD_THRESHOLD.amount, 1_000_000_000);
  t.equal(landlordDue(2026, 'H1'), '2026-07-31');
  t.equal(landlordDue(2026, 'H2'), '2027-01-31');
  t.equal(landlordDue(2026, 'year'), '2027-01-31');
  const src = LANDLORD_TAX_SOURCES as Any;
  t.equal(src.kind, 'primary', 'read from the signed texts');
  const cited = Object.values(src).filter(
    (x: Any) => x && typeof x === 'object' && 'url' in x
  ) as Any[];
  t.ok(cited.length >= 5, 'every rule cites a source');
  t.ok(
    cited.every((x) => /^https:\/\/congbaocdn\.chinhphu\.vn\//.test(x.url)),
    'each a signed PDF in the Official Gazette'
  );
  t.end();
});

test('groupDong: whole đồng grouped as the page writes them', (t) => {
  t.deepEqual(groupDong('69500000.00'), {
    en: '69,500,000',
    vi: '69.500.000',
    pl: '69\u00a0500\u00a0000',
  });
  t.deepEqual(
    groupDong('1234.00'),
    { en: '1,234', vi: '1.234', pl: '1234' },
    'Polish groups from five digits'
  );
  t.deepEqual(groupDong('0.00'), { en: '0', vi: '0', pl: '0' });
  t.deepEqual(groupDong('-12345'), {
    en: '-12,345',
    vi: '-12.345',
    pl: '-12\u00a0345',
  });
  t.end();
});

test('the schedule: months from the same start, a short last period pro rata, several years in one period', (t) => {
  t.equal(addMonths('2026-01-31', 1), '2026-02-28');
  t.equal(addMonths('2026-01-31', 2), '2026-03-31', "a 31st doesn't drift");
  t.equal(daysBetween('2026-01-01', '2026-12-31'), 365);
  t.equal(daysBetween('2026-02-01', '2026-01-31'), 0);
  const fyo = getTestFyo();
  const short = leaseSchedule(fyo, {
    fromDate: '2026-01-01',
    toDate: '2026-03-15',
    rent: '31000000',
    rentEvery: 1,
  });
  t.deepEqual(
    short.map((p) => [p.from, p.to, p.amount.float, p.short]),
    [
      ['2026-01-01', '2026-01-31', 31_000_000, false],
      ['2026-02-01', '2026-02-28', 31_000_000, false],
      ['2026-03-01', '2026-03-15', 15_000_000, true],
    ],
    'March: 15 of 31 days'
  );
  const ahead = {
    fromDate: '2026-01-01',
    toDate: '2027-12-31',
    rent: '730000000',
    rentEvery: 24,
  };
  t.equal(leaseSchedule(fyo, ahead).length, 1, 'one period of 24 months');
  t.equal(
    leaseRentIn(
      fyo,
      { ...ahead, spreadPrepaid: true },
      '2026-01-01',
      '2026-06-30'
    ).float,
    181_000_000,
    'spread: 181 of 730 days in H1'
  );
  t.equal(
    leaseRentIn(
      fyo,
      { ...ahead, spreadPrepaid: false },
      '2026-01-01',
      '2026-06-30'
    ).float,
    730_000_000,
    'not spread: all when due'
  );
  t.end();
});

test('setup: a landlord, its tenants and properties (an AuditRecord each, no approval)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  co = await company('Nhà Cho Thuê Thử');
  await parties(co, [
    'Chị Thuê Thử',
    'Công Ty Thuê Thử',
    'Công Ty Thuê Hộ Thử',
  ]);
  const p1 = await co.write('create_rental_property', {
    name: 'Nhà Phố Thử',
    address: '1 Đường Mẫu',
    ward: 'Phường Mẫu Một',
    province: 'Thành phố Hồ Chí Minh',
    propertyType: 'house',
  });
  t.equal(p1.property.ownerShare, 100, 'the owner’s share: 100 by default');
  t.equal(p1.property.countryCode, 'vn', "the company's country by default");
  await co.write('create_rental_property', {
    name: 'Căn Hộ Thử',
    address: '2 Phố Mẫu, tầng 3',
    ward: 'Phường Mẫu Hai',
    province: 'Hà Nội',
    propertyType: 'apartment',
    ownerShare: '50',
  });
  await co.write('create_rental_property', {
    name: 'Mặt Bằng Thử',
    address: '3 Đường Mẫu',
    ward: 'Phường Mẫu Một',
    province: 'Thành phố Hồ Chí Minh',
    propertyType: 'commercial',
  });
  const audits = await co.fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'targetName'],
    filters: { kind: 'RentalPropertyAdded' },
  });
  t.equal(audits.length, 3, 'three RentalPropertyAdded records');
  t.equal(
    (await co.fyo.db.getAllRaw('AgentApproval', { fields: ['name'] })).length,
    0,
    'no approval asked'
  );
  const dup = await co.refusal('create_rental_property', {
    name: 'Nhà Phố Thử',
    address: 'x',
    province: 'x',
    propertyType: 'house',
  });
  t.equal(dup.code, 'CONFLICT', 'a name that exists: CONFLICT');
  t.end();
});

test('lodging is refused: a business, not a lease (in en, vi and pl)', async (t) => {
  const p = await co.refusal('create_rental_property', {
    name: 'Homestay Thử',
    address: '4 Đường Mẫu',
    province: 'Lâm Đồng',
    propertyType: 'shortTerm',
  });
  t.equal(p.code, 'BUSINESS_RULE_VIOLATION');
  t.equal(p.reason, 'LODGING_NOT_A_LEASE');
  t.match(p.words.en, /business, not a lease: use a household business/);
  t.match(p.words.vi, /hộ kinh doanh/);
  t.ok(p.words.pl.length > 20, 'Polish words');
  const changed = await co.refusal('update_rental_property', {
    name: 'Nhà Phố Thử',
    propertyType: 'shortTerm',
  });
  t.equal(changed.reason, 'LODGING_NOT_A_LEASE', 'nor made one later');
  const lease = await co.refusal('create_lease', {
    property: 'Nhà Phố Thử',
    tenant: 'Chị Thuê Thử',
    tenantKind: 'individual',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    rent: '1000000',
    rentEvery: 1,
    lodging: true,
  });
  t.equal(lease.reason, 'LODGING_NOT_A_LEASE', 'lodging on a lease too');
  t.end();
});

test('leases: recorded, with their refusals', async (t) => {
  const l1 = await co.write('create_lease', {
    property: 'Nhà Phố Thử',
    tenant: 'Chị Thuê Thử',
    tenantKind: 'individual',
    fromDate: '2025-07-01',
    toDate: '2027-06-30',
    rent: M(40),
    rentEvery: 1,
    deposit: M(80),
  });
  L.L1 = l1.lease.name;
  t.equal(l1.lease.contractValueUsed, M(960), '24 months × 40 m');
  const l2 = await co.write('create_lease', {
    property: 'Căn Hộ Thử',
    tenant: 'Công Ty Thuê Thử',
    tenantKind: 'organization',
    fromDate: '2026-01-01',
    toDate: '2027-12-31',
    rent: M(730),
    rentEvery: 24,
  });
  L.L2 = l2.lease.name;
  t.equal(l2.lease.spreadPrepaid, true, 'spread by default');
  t.equal(l2.lease.severalYears, true);
  const individual = await co.refusal('create_lease', {
    property: 'Mặt Bằng Thử',
    tenant: 'Chị Thuê Thử',
    tenantKind: 'individual',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    rent: M(50),
    rentEvery: 1,
    tenantFiles: true,
  });
  t.equal(
    individual.reason,
    'INDIVIDUAL_TENANT_CANNOT_FILE',
    'an individual tenant can’t file for you'
  );
  const loose = await co.refusal('create_lease', {
    property: 'Mặt Bằng Thử',
    tenant: 'Công Ty Thuê Hộ Thử',
    tenantKind: 'organization',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    rent: M(50),
    rentEvery: 1,
    contractAllowance: M(600),
  });
  t.notEqual(
    loose.code,
    '(not refused)',
    'contractAllowance needs tenantFiles'
  );
  const l3 = await co.write('create_lease', {
    property: 'Mặt Bằng Thử',
    tenant: 'Công Ty Thuê Hộ Thử',
    tenantKind: 'organization',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    rent: M(50),
    rentEvery: 1,
    tenantFiles: true,
    contractAllowance: M(600),
  });
  L.L3 = l3.lease.name;
  const over = await co.refusal('create_lease', {
    property: 'Mặt Bằng Thử',
    tenant: 'Công Ty Thuê Hộ Thử',
    tenantKind: 'organization',
    fromDate: '2026-07-01',
    toDate: '2026-12-31',
    rent: M(10),
    rentEvery: 1,
    tenantFiles: true,
    contractAllowance: M(500),
  });
  t.equal(
    over.reason,
    'ALLOWANCE_OVER_LIMIT',
    'tenants’ contract amounts over 1 billion in a year'
  );
  const back = await co.refusal('create_lease', {
    property: 'Nhà Phố Thử',
    tenant: 'Chị Thuê Thử',
    tenantKind: 'individual',
    fromDate: '2026-02-01',
    toDate: '2026-01-31',
    rent: M(1),
    rentEvery: 1,
  });
  t.notEqual(back.code, '(not refused)', 'toDate before fromDate');
  const comp = await co.write('add_lease_compensation', {
    lease: L.L1,
    date: '2026-09-15',
    amount: M(20),
    note: 'phạt chậm trả',
  });
  t.equal(comp.lease.compensation.length, 1, 'compensation recorded');
  const kinds = (
    await co.fyo.db.getAllRaw('AuditRecord', { fields: ['kind'] })
  ).map((r) => r.kind as string);
  t.equal(kinds.filter((k) => k === 'LeaseAdded').length, 3, 'LeaseAdded ×3');
  t.equal(kinds.filter((k) => k === 'LeaseChanged').length, 1, 'LeaseChanged');
  const list = await co.read('list_leases');
  t.deepEqual(
    (list.leases as Any[]).map((l) => l.name),
    [L.L1, L.L2, L.L3],
    'by start'
  );
  t.end();
});

test("the year by Pacioli's defaults: twice a year, the allowance by start", async (t) => {
  const tax = await co.read('get_landlord_tax', { year: 2026 });
  t.equal(tax.preview, true);
  t.equal(tax.yearRevenue, M(1282.5), 'every lease and the compensation');
  t.equal(tax.over, true);
  t.equal(tax.box, 'over');
  t.deepEqual(tax.filing, { value: 'twice', chosen: false });
  t.equal(tax.allowance.tenantContracts, M(600));
  t.equal(tax.allowance.pool, M(400));
  t.deepEqual(lines(tax), {
    '10': M(662.5),
    '11': M(400),
    '12': M(33.125),
    '13': M(13.125),
    '14': M(20),
    '15': M(1),
    '16': M(14.125),
    '17': M(0),
    '18': M(14.125),
    '19': M(47.25),
  });
  t.deepEqual(
    (tax.appendix.rows as Any[]).map((r) => r.lease),
    [L.L1, L.L2],
    'only the landlord’s own leases on 01/BK-BĐS'
  );
  const r1 = row(tax, L.L1);
  t.deepEqual(
    [
      r1['04'],
      r1['05'],
      r1['06'],
      r1['09'],
      r1['10'],
      r1['11'],
      r1['12'],
      r1['13'],
    ],
    [
      '1 Đường Mẫu',
      'Phường Mẫu Một',
      'Thành phố Hồ Chí Minh',
      M(480),
      M(309.5),
      M(20),
      M(24),
      M(9.525),
    ]
  );
  const r2 = row(tax, L.L2);
  t.deepEqual(
    [r2['09'], r2['10'], r2['11'], r2['12'], r2['13'], r2.ownerShare],
    [M(182.5), M(90.5), M(0), M(9.125), M(4.6), 50],
    'half of the spread rent'
  );
  t.equal(tax.appendix.totals['18'], lines(tax)['12']);
  t.equal(tax.appendix.totals['19'], lines(tax)['16']);
  t.ok(
    (tax.checks as Any[]).every((c) => c.ok),
    'the appendix ties to the return'
  );
  t.deepEqual(
    (tax.payments as Any[]).map((p) => [p.province, p.ward, p.vat, p.pit]),
    [
      ['Hà Nội', 'Phường Mẫu Hai', M(9.125), M(4.6)],
      ['Thành phố Hồ Chí Minh', 'Phường Mẫu Một', M(24), M(9.525)],
    ],
    'paid where each property is (Decree 68/2026 Art. 8(4)(d))'
  );
  const filed = tax.tenantFiled as Any[];
  t.deepEqual(
    filed.map((f) => [
      f.lease,
      f.yearRent,
      f.allowanceUsed,
      f.tenantVat,
      f.tenantPit,
    ]),
    [[L.L3, M(600), M(600), M(30), M(0)]],
    'listed apart, never taxed twice'
  );
  const keys = (tax.notes as Any[]).map((n) => n.key);
  for (const k of [
    'defaultFiling',
    'defaultAllowance',
    'tenantFiles',
    'deposit',
    'ownerShare',
    'before2026',
    'registerKnown',
  ])
    t.ok(keys.includes(k), `note ${k}`);
  // Product/UX hh5 ask 2 S3-4: the lease as the page names it.
  const before = (tax.notes as Any[]).find((n) => n.key === 'before2026');
  t.ok(
    before.words.en.endsWith(': [01] 1 Đường Mẫu.') &&
      !before.words.en.includes(L.L1),
    'the pre-2026 lease by its appendix number and address, not its record'
  );
  t.ok(
    (tax.notes as Any[]).every((n) => n.words.en && n.words.vi && n.words.pl),
    'notes in en, vi and pl'
  );
  t.end();
});

test('the halves: H1 due 31/07 with the allowance carried, H2 due 31/01', async (t) => {
  const h1 = await co.read('get_landlord_tax', { year: 2026, period: 'H1' });
  t.deepEqual(lines(h1), {
    '10': M(330.5),
    '11': M(330.5),
    '12': M(16.525),
    '13': M(0),
    '14': M(0),
    '15': M(0),
    '16': M(0),
    '17': M(0),
    '18': M(0),
    '19': M(16.525),
  });
  t.equal(h1.due.date, '2026-07-31');
  t.equal(h1.allowance.carriedToNext, M(69.5), 'the closing line');
  // Product/UX hh5 ask 2 S3-3: grouped as the page writes figures.
  const carried = (h1.notes as Any[]).find((n) => n.key === 'carried');
  t.deepEqual(
    ['en', 'vi', 'pl'].map(
      (l) => carried.words[l].match(/\d[\d,.\u00a0]*\d/)[0]
    ),
    ['69,500,000', '69.500.000', '69\u00a0500\u00a0000'],
    'the carried amount grouped in each language'
  );
  const h2 = await co.read('get_landlord_tax', { year: 2026, period: 'H2' });
  t.deepEqual(lines(h2), {
    '10': M(332),
    '11': M(69.5),
    '12': M(16.6),
    '13': M(13.125),
    '14': M(20),
    '15': M(1),
    '16': M(14.125),
    '17': M(0),
    '18': M(14.125),
    '19': M(30.725),
  });
  t.equal(h2.due.date, '2027-01-31');
  t.equal(
    Number(lines(h1)['12']) + Number(lines(h2)['12']),
    33_125_000,
    'the halves add up to the year'
  );
  const year = await co.read('get_landlord_tax');
  t.equal(year.year, 2026, "the company's today's year by default");
  t.end();
});

test("the owner's choices: the approver surface only, audited, the figures follow", async (t) => {
  const agent = await co.refusal('set_landlord_year', { year: 2026 });
  t.equal(agent.code, 'FORBIDDEN');
  t.equal(agent.reason, 'OWNER_ONLY', 'not an agent tool');
  let r = await ownerYear(co.fyo, {
    year: 2026,
    filing: 'twice',
    allowanceMode: 'own',
    allowances: [{ lease: L.L2, amount: M(500) }],
  });
  t.equal(r.status, 400, 'over 1 billion with the contracts: refused');
  t.match(JSON.stringify(r.payload), /ALLOWANCE_OVER_LIMIT/);
  r = await ownerYear(co.fyo, {
    year: 2026,
    filing: 'twice',
    allowances: [{ lease: L.L3, amount: M(1) }],
  });
  t.equal(r.status, 400, "a tenant-filed lease's amount is its contract's");
  r = await ownerYear(co.fyo, {
    year: 2026,
    filing: 'twice',
    allowances: [{ lease: L.L2, amount: M(182.5) }],
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  t.equal(r.payload.landlordYearRequest.changed, true);
  const apa = r.payload.landlordYearRequest.actionId;
  t.ok(apa, 'recorded');
  t.deepEqual(
    [r.payload.changed, r.payload.actionId, r.payload.actionIds],
    [true, apa, [apa]],
    'usu1: the top level says changed and names the action'
  );
  t.equal(r.payload.landlordYearRequest.allowanceMode, 'own');
  t.equal(r.payload.settings.landlordYear.year, 2026);
  const again = await ownerYear(co.fyo, {
    year: 2026,
    filing: 'twice',
    allowances: [{ lease: L.L2, amount: M(182.5) }],
  });
  t.equal(again.payload.landlordYearRequest.changed, false, 'the same: no row');
  t.equal(
    (await co.fyo.db.getAllRaw('LandlordYearSetup', { fields: ['name'] }))
      .length,
    1,
    'one setup row'
  );
  const h1 = await co.read('get_landlord_tax', { year: 2026, period: 'H1' });
  t.equal(lines(h1)['11'], M(308), "the owner's amount first, then by start");
  t.equal(lines(h1)['13'], M(1.125));
  t.equal(h1.allowance.carriedToNext, M(92));
  const year = await co.read('get_landlord_tax', { year: 2026 });
  t.equal(lines(year)['13'], M(13.125), 'the year’s PIT unchanged');
  t.deepEqual(
    [
      row(year, L.L1)['10'],
      row(year, L.L1)['13'],
      row(year, L.L2)['10'],
      row(year, L.L2)['13'],
    ],
    [M(217.5), M(14.125), M(182.5), M(0)],
    'the rows move'
  );
  t.deepEqual(
    (year.payments as Any[]).map((p) => p.pit),
    [M(0), M(14.125)],
    'and where the PIT is paid'
  );
  t.ok((year.notes as Any[]).some((n) => n.key === 'ownAllowance'));
  t.notOk((year.notes as Any[]).some((n) => n.key === 'defaultFiling'));

  // Verdict v1 item 1: an owner's amount above its lease's rent (L2's year
  // is 182.5 m) is not lost: the rest goes by start, the year's PIT stays.
  r = await ownerYear(co.fyo, {
    year: 2026,
    filing: 'twice',
    allowances: [{ lease: L.L2, amount: M(400) }],
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const big = await co.read('get_landlord_tax', { year: 2026 });
  t.equal(lines(big)['11'], M(400), 'the whole pool deducted');
  t.equal(lines(big)['13'], M(13.125), 'the year’s PIT as by the defaults');
  t.deepEqual(
    [row(big, L.L1)['10'], row(big, L.L2)['10']],
    [M(217.5), M(182.5)],
    'L2 its whole rent, L1 the rest'
  );
  const bigH1 = await co.read('get_landlord_tax', { year: 2026, period: 'H1' });
  const bigH2 = await co.read('get_landlord_tax', { year: 2026, period: 'H2' });
  t.equal(
    bigH1.allowance.carriedToNext,
    lines(bigH2)['11'],
    'what H1 carries, H2 deducts'
  );

  r = await ownerYear(co.fyo, { year: 2026, filing: 'once' });
  t.equal(r.status, 200);
  t.equal(
    r.payload.landlordYearRequest.allowanceMode,
    'own',
    'the filing alone: the spread in force stays (verdict v1 S4)'
  );
  const kept = await co.read('get_landlord_tax', { year: 2026 });
  t.notOk(
    (kept.notes as Any[]).some((n) => n.key === 'defaultAllowance'),
    'no "you haven’t chosen" after a save'
  );
  const once = await co.read('get_landlord_tax', { year: 2026, period: 'H1' });
  t.ok(
    (once.notes as Any[]).some((n) => n.key === 'onceAYear'),
    'once a year: a half is said not to be filed'
  );
  // Verdict v1 item 2: once a year, a half is due with the year's return.
  t.equal(once.due.date, '2027-01-31', 'once + H1: due 31/01 next');
  for (const lang of ['en', 'vi', 'pl'])
    t.ok(
      once.due.words[lang].includes('31/01/2027') &&
        !once.due.words[lang].includes('31/07'),
      `${lang}: the words say 31/01/2027`
    );
  t.ok(
    (once.payments as Any[]).every((p) => p.due === '2027-01-31'),
    'and so do the payments'
  );
  t.deepEqual((await co.read('get_landlord_tax', { year: 2026 })).filing, {
    value: 'once',
    chosen: true,
  });
  t.end();
});

test('refusals: a year outside the table, a company that is not a landlord', async (t) => {
  const y = await co.refusal('get_landlord_tax', { year: 2028 }, true);
  t.equal(y.reason, 'YEAR_NOT_IN_TABLE');
  t.ok(y.words?.vi, 'in words');
  const shop = await company('Cửa Hàng Thử', 'household');
  const n = await shop.refusal('get_landlord_tax', { year: 2026 }, true);
  t.equal(n.reason, 'NOT_LANDLORD');
  const r = await view(shop.fyo, {});
  t.notEqual(r.status, 200, 'nor the page');
  t.end();
});

test('under 1 billion: revenue only, no tax, due 31/01', async (t) => {
  const small = await company('Nhà Trọ Nhỏ Thử');
  await parties(small, ['Anh Thuê Thử']);
  await small.write('create_rental_property', {
    name: 'Phòng Thử',
    address: '5 Ngõ Mẫu',
    ward: 'Phường Mẫu Ba',
    province: 'Đà Nẵng',
    propertyType: 'house',
  });
  await small.write('create_lease', {
    property: 'Phòng Thử',
    tenant: 'Anh Thuê Thử',
    tenantKind: 'individual',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    rent: M(30),
    rentEvery: 1,
  });
  const tax = await small.read('get_landlord_tax', { year: 2026 });
  t.equal(tax.box, 'notice');
  t.equal(tax.yearRevenue, M(360));
  t.equal(lines(tax)['10'], M(360), 'the revenue');
  t.equal(lines(tax)['19'], M(0), 'no tax');
  t.equal(tax.due.date, '2027-01-31');
  t.end();
});

test('2027: the same table, worked out on its own year (task vn12)', async (t) => {
  // 100 m a month from 01/07/2026: 600 m in 2026, 1,200 m in 2027.
  // 2027 by hand: VAT 5 % x 1,200 = 60 m; PIT 5 % x (1,200 - 1,000) = 10 m.
  const two = await company('Nhà Hai Năm Thử');
  await parties(two, ['Chị Thuê Thử']);
  await two.write('create_rental_property', {
    name: 'Nhà Thử',
    address: '7 Ngõ Mẫu',
    ward: 'Phường Mẫu Năm',
    province: 'Đà Nẵng',
    propertyType: 'house',
  });
  await two.write('create_lease', {
    property: 'Nhà Thử',
    tenant: 'Chị Thuê Thử',
    tenantKind: 'individual',
    fromDate: '2026-07-01',
    toDate: '2027-12-31',
    rent: M(100),
    rentEvery: 1,
  });
  const y26 = await two.read('get_landlord_tax', { year: 2026 });
  t.deepEqual([y26.box, y26.yearRevenue], ['notice', M(600)], '2026: under');
  const y27 = await two.read('get_landlord_tax', { year: 2027 });
  t.deepEqual(
    [y27.yearRevenue, lines(y27)['12'], lines(y27)['13'], y27.due.date],
    [M(1200), M(60), M(10), '2028-01-31'],
    '2027: over, on its own revenue'
  );
  t.end();
});

test('exactly 1 billion is not over it: revenue only', async (t) => {
  const even = await company('Nhà Một Tỷ Thử');
  await parties(even, ['Công Ty Một Tỷ Thử']);
  await even.write('create_rental_property', {
    name: 'Kho Thử',
    address: '6 Đường Mẫu',
    ward: 'Phường Mẫu Bốn',
    province: 'Cần Thơ',
    propertyType: 'commercial',
  });
  await even.write('create_lease', {
    property: 'Kho Thử',
    tenant: 'Công Ty Một Tỷ Thử',
    tenantKind: 'organization',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    rent: M(250),
    rentEvery: 3,
  });
  const tax = await even.read('get_landlord_tax', { year: 2026 });
  t.equal(tax.yearRevenue, M(1000), 'four quarters of 250 m');
  t.equal(tax.over, false, 'not over 1 billion');
  t.equal(tax.box, 'notice');
  t.equal(lines(tax)['19'], M(0));
  t.end();
});

test('the page reads the register, the year and its halves', async (t) => {
  const r = await view(co.fyo, { year: '2026' });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const v = r.payload.landlord;
  t.equal(v.year, 2026);
  t.equal(v.properties.length, 3);
  t.equal(v.leases.length, 3);
  t.equal(v.figures.year.lines['12'], M(33.125));
  t.equal(v.setup.setup.filing, 'once', "the owner's choices");
  t.equal(v.figures.H1.due.date, '2027-01-31', 'once a year: the year’s day');
  const later = await view(co.fyo, { year: '2028' });
  t.equal(later.status, 200, 'a year outside the table still reads');
  t.equal(later.payload.landlord.figures, null);
  t.equal(later.payload.landlord.refusal.reason, 'YEAR_NOT_IN_TABLE');
  t.end();
});

test('enterprise books are refused in words; the 12-digit tax code is accepted', async (t) => {
  const b = await co.refusal(
    'get_accounting_book',
    {
      book: 'VN-S03a-DNN',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    },
    true
  );
  t.match(b.message, /individual landlord/, 'the landlord’s own words');
  t.match(b.message, /list_leases/);
  const tc = await co.write('update_accounting_settings', {
    taxCode: '012345678901',
  });
  t.ok(JSON.stringify(tc).includes('012345678901'), 'the owner’s 12 digits');
  t.end();
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
  t.end();
});
