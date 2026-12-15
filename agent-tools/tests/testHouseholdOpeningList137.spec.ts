/**
 * Pacioli (#137, task hh4): 01/BK-HTK, a household's opening list of stock,
 * machinery and equipment, a preview from the books (get_household_opening_list).
 *
 * Synthetic companies, all names and figures made up (shared rule 9):
 * - **Hộ Thử 137** (books from 2025; PIT on taxable income from 2026-01-01):
 *   - rice "Gạo Thử" (unit Unit): 10 in at 100,000 to Stores on 01/03/2025,
 *     5 in at 120,000 to "Kho Hai Thử" on 01/06/2025, 3 out of Stores on
 *     01/09/2025 (FIFO 300,000): on 31/12/2025, 12 worth 1,300,000;
 *   - water "Nước Thử": 20 in at 10,000 on 01/10/2025: 200,000;
 *   - 4 more rice in on 01/02/2026 at 110,000 (not on the 2025 list);
 *   - "Máy Thử A": cost 120,000,000, in service 15/01/2025, 60 months, its
 *     2025 depreciation posted; "Máy Thử B": bought 20/12/2025 for
 *     30,000,000, in service 05/01/2026 (not in service on the day);
 *     "Máy Thử C": cost 12,000,000, in service 01/02/2025, disposed
 *     30/11/2025.
 * - **Hộ Chuyển Sau**: books from 2026, revenue % from 01/01/2026, PIT on
 *   taxable income from 01/01/2027 (a later switch): its list is at
 *   31/12/2026.
 * - **Công Ty Không Phải Hộ**: a TT133 company, refused.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { laterIncomeSwitch } from '../householdOpeningList';

const APPROVER_TOKEN = 'test-approver-token-household-opening-137-0123456';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const opened: Fyo[] = [];
let seq = 0;

async function company(
  name: string,
  year: number,
  organizationType = 'household'
): Promise<Fyo> {
  const fyo = getTestFyo();
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: name,
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: `${year}-01-01`,
      fiscalYearEnd: `${year}-12-31`,
      chartOfAccounts: VN_CHART,
      organizationType,
    },
    fyo
  );
  return fyo;
}

async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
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

/** A posted journal entry; lines are [code, + debit / − credit, in đồng]. */
async function journal(
  fyo: Fyo,
  date: string,
  remark: string,
  lines: [string, number][]
): Promise<string> {
  const accounts = [];
  for (const [code, v] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v : 0),
      credit: fyo.pesa(v < 0 ? -v : 0),
    });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    userRemark: remark,
    accounts,
  });
  await je.sync();
  await je.submit();
  return je.name!;
}

async function stockIn(
  fyo: Fyo,
  item: string,
  location: string,
  date: string,
  quantity: number,
  rate: number
) {
  const d = fyo.doc.getNewDoc(ModelNameEnum.StockMovement, {
    movementType: 'MaterialReceipt',
    date: new Date(`${date}T10:00:00`),
  });
  await d.append('items', { item, toLocation: location, quantity, rate });
  await d.sync();
  await d.submit();
}

async function stockOut(
  fyo: Fyo,
  item: string,
  location: string,
  date: string,
  quantity: number
) {
  const d = fyo.doc.getNewDoc(ModelNameEnum.StockMovement, {
    movementType: 'MaterialIssue',
    date: new Date(`${date}T10:00:00`),
  });
  await d.append('items', {
    item,
    fromLocation: location,
    quantity,
    rate: 0,
  });
  await d.sync();
  await d.submit();
}

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `hh4-${tool}-${++seq}`,
    agentId: 'household-agent',
    reason: 'opening list test',
    ...input,
  });
const refusal = async (
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown>
) => {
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

const setStatus = (fyo: Fyo, status: string, effectiveFrom: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        householdTaxStatus: { status, effectiveFrom },
        approverId: 'Chủ Hộ Thử',
        approverKind: 'human',
        reason: `status ${status} from ${effectiveFrom}`,
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

async function asset(
  fyo: Fyo,
  code: string,
  name: string,
  inServiceDate: string,
  cost: number,
  usefulLifeMonths: number
) {
  await write(fyo, 'create_fixed_asset', {
    code,
    name,
    inServiceDate,
    cost: String(cost),
    usefulLifeMonths,
    assetAccount: '2111',
    accumulatedDepreciationAccount: '2141',
    depreciationExpenseAccount: '6422',
  });
  // The register keys an asset by its code.
  return code;
}

async function submitDraft(fyo: Fyo, out: Any) {
  const name =
    typeof out.journalEntry === 'string'
      ? out.journalEntry
      : out.journalEntry?.name ?? out.name;
  const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
  await doc.submit();
  return name as string;
}

const rows = (list: Any, key: 'stock' | 'equipment') =>
  (list.sections as Any[]).find((s) => s.key === key).rows as Any[];
const noteKeys = (list: Any) => (list.notes as Any[]).map((n) => n.key);
const counts = async (fyo: Fyo) =>
  Promise.all(
    [
      ModelNameEnum.AccountingLedgerEntry,
      ModelNameEnum.StockLedgerEntry,
      ModelNameEnum.JournalEntry,
      'HouseholdTaxStatus',
    ].map((s) => fyo.db.count(s))
  );

/* ------------------------------------------------------------------ */

let H: Fyo;
let A = '';
let B = '';
let C = '';

test('setup: Hộ Thử 137, stock in two stores and three assets in 2025', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  H = await company('Hộ Thử 137', 2025);
  await H.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await H.doc.getNewDoc(ModelNameEnum.Location, { name: 'Kho Hai Thử' }).sync();
  for (const name of ['Gạo Thử', 'Nước Thử'])
    await H.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: 1000,
        trackItem: true,
        unit: 'Unit',
        incomeAccount: await leaf(H, '5111'),
        expenseAccount: await leaf(H, '632'),
      })
      .sync();
  await stockIn(H, 'Gạo Thử', 'Stores', '2025-03-01', 10, 100000);
  await stockIn(H, 'Gạo Thử', 'Kho Hai Thử', '2025-06-01', 5, 120000);
  await stockOut(H, 'Gạo Thử', 'Stores', '2025-09-01', 3);
  await stockIn(H, 'Nước Thử', 'Stores', '2025-10-01', 20, 10000);
  await stockIn(H, 'Gạo Thử', 'Stores', '2026-02-01', 4, 110000);

  await journal(H, '2025-01-15', 'Mua máy A (thử)', [
    ['2111', 120_000_000],
    ['1121', -120_000_000],
  ]);
  await journal(H, '2025-02-01', 'Mua máy C (thử)', [
    ['2111', 12_000_000],
    ['1121', -12_000_000],
  ]);
  await journal(H, '2025-12-20', 'Mua máy B (thử)', [
    ['2111', 30_000_000],
    ['1121', -30_000_000],
  ]);
  A = await asset(H, 'TS-A', 'Máy Thử A', '2025-01-15', 120_000_000, 60);
  C = await asset(H, 'TS-C', 'Máy Thử C', '2025-02-01', 12_000_000, 12);
  B = await asset(H, 'TS-B', 'Máy Thử B', '2026-01-05', 30_000_000, 36);
  // C's depreciation to October, then its disposal on 30/11 (which takes
  // November's), then A's year (no draft for C pending).
  await submitDraft(
    H,
    await write(H, 'create_draft_depreciation', { month: '2025-10' })
  );
  await submitDraft(
    H,
    await write(H, 'create_draft_asset_disposal', {
      asset: C,
      date: '2025-11-30',
      gainAccount: '711',
      lossAccount: '811',
    })
  );
  await submitDraft(
    H,
    await write(H, 'create_draft_depreciation', { month: '2025-12' })
  );
  const reg = await read(H, 'get_fixed_asset_register', { asOf: '2025-12-31' });
  t.ok(reg, 'the register reads');
  const s = await setStatus(H, 'taxableIncome', '2026-01-01');
  t.equal(s.status, 200, 'PIT on taxable income from 01/01/2026');
  t.end();
});

test('#137: the 2025 list: stock by item, assets in service at their remaining value', async (t) => {
  const before = await counts(H);
  const list = await read(H, 'get_household_opening_list', {});
  t.deepEqual(
    [list.form, list.asOf, list.preview, list.posted, list.filed],
    ['01/BK-HTK', '2025-12-31', true, false, false],
    "the form's day by default; a preview, nothing posted or filed"
  );
  t.deepEqual(
    rows(list, 'stock').map((r) => [r.no, r.item, r.unit, r.quantity, r.value]),
    [
      [1, 'Gạo Thử', 'Unit', '12', '1300000.00'],
      [2, 'Nước Thử', 'Unit', '20', '200000.00'],
    ],
    "section I: rice's two stores summed (7 × 100,000 + 5 × 120,000), water; 2026's receipt left out"
  );
  const stock = (list.sections as Any[]).find((x) => x.key === 'stock');
  t.deepEqual(
    [stock.totals.quantity, stock.totals.value],
    [
      { code: '[08]', value: '32' },
      { code: '[09]', value: '1500000.00' },
    ],
    'totals [08]/[09]'
  );
  t.deepEqual(
    [/stock ledger/.test(stock.note?.en ?? ''), stock.ledgerOnly],
    [true, null],
    'task hh6: the stock-ledger note; items listed, so no amount line'
  );
  const eq = rows(list, 'equipment');
  t.deepEqual(
    eq.map((r) => [r.no, r.name, r.quantity, r.cost]),
    [[1, 'Máy Thử A', '1', '120000000.00']],
    'section II: A only (B not in service on the day, C disposed)'
  );
  // Vietnam's first month counts days in use: 15–31 January is 17/31.
  // 2,000,000 × (11 + 17/31) = 23,096,774.19 → 23,096,774.
  t.deepEqual(
    [eq[0].accumulated, eq[0].value],
    ['23096774.00', '96903226.00'],
    'A: cost less the 2025 depreciation (VN-Q11, the remaining value)'
  );
  t.deepEqual(
    list.notInService.map((x: Any) => [x.name, x.inServiceDate]),
    [['Máy Thử B', '2026-01-05']],
    'B named as left out'
  );
  t.deepEqual(
    [list.total.quantity, list.total.value],
    [
      { code: '[12]', value: '33' },
      { code: '[13]', value: '98403226.00' },
    ],
    'grand total [12]/[13]'
  );
  t.deepEqual(
    (list.checks as Any[]).map((c) => [c.id, c.ties]),
    [
      ['stock-equals-ledger', true],
      ['register-equals-ledger', true],
    ],
    'both tie to the ledger'
  );
  t.deepEqual(
    [list.applies.required, list.applies.status, list.applies.statusOn],
    [true, 'taxableIncome', '2026-01-01'],
    'required: PIT on taxable income from the day after'
  );
  t.deepEqual(
    noteKeys(list),
    ['taxCodeMissing', 'assetValue', 'quantityCount', 'notCovered', 'due'],
    'notes: no tax code yet, the asset reading, the count, what is left out, the due date'
  );
  t.ok(
    /30\/04\/2026/.test(list.notes.find((n: Any) => n.key === 'due').words.vi),
    'due with the first-quarter 2026 return'
  );
  t.deepEqual(
    [list.header.taxpayer, list.header.taxCode],
    [
      { code: '[01]', value: 'Hộ Thử 137' },
      { code: '[02]', value: null },
    ],
    'header [01]/[02]'
  );
  t.ok(
    /31\/12\/2025/.test(list.reading.vi) && list.sources.kind === 'primary',
    'the reading names the day; sources primary (task hh6: the signed texts)'
  );
  t.deepEqual(await counts(H), before, 'nothing written');
  t.end();
});

test('#137: a named day, a tax code, and a stock tie that fails', async (t) => {
  await H.singles.AccountingSettings!.setAndSync('taxId', '9999999137');
  const feb = await read(H, 'get_household_opening_list', {
    asOf: '2026-02-15',
  });
  t.deepEqual(
    [
      feb.asOf,
      rows(feb, 'stock')[0].quantity,
      rows(feb, 'stock')[0].value,
      feb.header.taxCode.value,
    ],
    ['2026-02-15', '16', '1740000.00', '9999999137'],
    "a named day takes 2026's receipt (4 × 110,000); the tax code read"
  );
  t.deepEqual(
    rows(feb, 'equipment').map((r) => r.name),
    ['Máy Thử A', 'Máy Thử B'],
    'B is in service by then'
  );
  t.ok(
    noteKeys(feb).includes('askedDay') &&
      !noteKeys(feb).includes('laterDue') &&
      !noteKeys(feb).includes('due') &&
      !noteKeys(feb).includes('dueIfNeeded') &&
      !noteKeys(feb).includes('taxCodeMissing'),
    'verdict v1 S2-1: a named day that is no switch says the asked day and no due date at all'
  );
  // Rice bought by a journal entry alone isn't in the stock ledger.
  const byHand = await journal(H, '2025-12-31', 'Hàng mua ghi tay (thử)', [
    ['1561', 50_000],
    ['1121', -50_000],
  ]);
  const off = await read(H, 'get_household_opening_list', {});
  const tie = (off.checks as Any[]).find((c) => c.id === 'stock-equals-ledger');
  t.deepEqual(
    [tie.ties, tie.list, tie.ledger],
    [false, '1500000.00', '1550000.00'],
    'the stock accounts hold 50,000 the list lacks: the check says so'
  );
  // Cancelled again, so the books are sound for the next tests.
  await (await H.doc.getDoc(ModelNameEnum.JournalEntry, byHand)).cancel();
  t.equal(
    (await read(H, 'get_household_opening_list', {})).checks[0].ties,
    true,
    'cancelled: it ties again'
  );
  t.end();
});

test('#137: a later switch lists at the day before it; not required before', async (t) => {
  const L = await company('Hộ Chuyển Sau', 2026);
  await setStatus(L, 'revenuePercent', '2026-01-01');
  const early = await read(L, 'get_household_opening_list', {});
  t.deepEqual(
    [
      early.asOf,
      early.applies.required,
      noteKeys(early).includes('notRequired'),
    ],
    ['2025-12-31', false, true],
    'no switch yet: the form day, not required, said'
  );
  t.ok(
    /từ ngày 01\/01\/2025 đến ngày 31\/12\/2025 dưới 03 tỷ/.test(
      early.notes.find((n: Any) => n.key === 'notRequired').words.vi
    ),
    'verdict v1 S2-2: notRequired names the span the revenue test reads'
  );
  t.deepEqual(
    [noteKeys(early).includes('dueIfNeeded'), noteKeys(early).includes('due')],
    [true, false],
    'verdict v1 S3: not required, so the due date is said as "if you need the form"'
  );
  const s = await setStatus(L, 'taxableIncome', '2027-01-01');
  t.equal(s.status, 200, 'PIT on taxable income from 2027');
  t.equal(await laterIncomeSwitch(L), '2027-01-01', 'the later switch');
  const later = await read(L, 'get_household_opening_list', {});
  t.deepEqual(
    [later.asOf, later.switchedOn, later.applies.required],
    ['2026-12-31', '2027-01-01', true],
    'the list is at 31/12/2026, required'
  );
  t.ok(
    noteKeys(later).includes('laterSwitch') &&
      noteKeys(later).includes('laterDue') &&
      !noteKeys(later).includes('due'),
    "the switch and Pacioli's due reading said"
  );
  t.ok(
    /từ ngày 01\/01\/2027 và gửi kèm tờ khai đầu tiên sau ngày đó/.test(
      later.notes.find((n: Any) => n.key === 'laterDue').words.vi
    ),
    'laterDue names the switch day'
  );
  t.equal(
    await laterIncomeSwitch(H),
    null,
    'a switch on 01/01/2026 is the form day'
  );
  t.end();
});

test('#137: required at 3 billion of the year’s revenue, not below; a status set again keeps the run’s start', async (t) => {
  const R = await company('Hộ Doanh Thu Thử', 2025);
  await setStatus(R, 'revenuePercent', '2026-01-01');
  await journal(R, '2025-06-30', 'Doanh thu 2025 (thử)', [
    ['131', 3_000_000_000],
    ['5111', -3_000_000_000],
  ]);
  const at = await read(R, 'get_household_opening_list', {});
  t.deepEqual(
    [at.applies.required, at.applies.status, at.applies.yearRevenue],
    [true, 'revenuePercent', '3000000000.00'],
    'exactly 3 billion in 2025: required ("từ 3 tỷ đồng trở lên")'
  );
  await journal(R, '2025-12-30', 'Giảm doanh thu (thử)', [
    ['5111', 1],
    ['131', -1],
  ]);
  const under = await read(R, 'get_household_opening_list', {});
  t.deepEqual(
    [under.applies.required, noteKeys(under).includes('notRequired')],
    [false, true],
    'one đồng under: not required'
  );
  // The later switch's company: taxable income set again mid-run.
  const L = opened[1];
  await setStatus(L, 'taxableIncome', '2027-06-01');
  t.equal(
    await laterIncomeSwitch(L),
    '2027-01-01',
    'the same status set again later does not move the start'
  );
  // Back to the revenue method once the 2-year lock is over (2029), then
  // the income method again.
  await setStatus(L, 'revenuePercent', '2029-01-01');
  await setStatus(L, 'taxableIncome', '2030-01-01');
  t.equal(
    await laterIncomeSwitch(L),
    '2030-01-01',
    'a new run after a revenue-method year: the latest start'
  );
  t.end();
});

test('#137: refusals', async (t) => {
  const firm = await company('Công Ty Không Phải Hộ', 2026, 'tt133');
  t.ok(
    /NOT_HOUSEHOLD/.test(await refusal(firm, 'get_household_opening_list', {})),
    'a company that is not a household'
  );
  t.ok(
    /VALIDATION_ERROR/.test(
      await refusal(H, 'get_household_opening_list', { asOf: '2025-02-30' })
    ),
    'not a date'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
