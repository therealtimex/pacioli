/**
 * Pacioli (#112 part 1, task 112): Vietnamese household businesses (hộ kinh
 * doanh) under Circular 152/2025:
 *
 * - the organization type `household`, set up on TT133's chart underneath;
 * - the revenue book S1a-HKD (one line per day of till takings, one per
 *   other document) and S2a-HKD's revenue part (by business line, with no
 *   tax amounts: Decree 68/2026 is not read);
 * - the book's total = the till's posted sales (from the documents) + the
 *   other revenue = the ledger's 511;
 * - the 1-billion threshold (Decree 141/2026), dated: under it, crossing
 *   it mid-year (the café of #112, re-done with 1 billion), over it all year.
 *
 * Synthetic companies, all names and figures made up (shared rule 9):
 * - **Café Thử** (crossing): one till session on the 15th of each month of
 *   2026, two sales each, 60 million of coffee ("Đồ uống") and 40 million
 *   of cake ("Bánh ngọt"), all in cash, banked at the close: 100 million a
 *   month, 1.2 billion for the year. 700 million at 31 July (under), 800
 *   at 31 August (near: 80 %), 1.0 billion at 31 October (not over: the
 *   rule is "over 1 billion"), over on 15 November.
 * - **Tiệm Thử** (under): three till sessions of 100 million (Jan–Mar), an
 *   invoice of 50 million outside the till (a service, "Dịch vụ"), and a
 *   journal entry crediting 5113 with 20 million: 370 million.
 * - **Quán Thử** (over all year): 1.5 billion of revenue in 2025 (a
 *   journal entry), and one till session of 100 million in January 2026.
 */
import { companyToday } from 'models/companyTimeZone';
import test from 'tape';
import type { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import {
  draftTillClosingEntry,
  openTillSession,
  recordClosingCount,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ORGANIZATION_TYPES, typeOfChart } from 'models/organizationType';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { handleApprovalsRequest } from '../approverHttp';
import { postUiBatch } from '../approverPost';
import { decideBatch, requestTillSessionBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-household-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
/** Millions of đồng as the tools give money: an exact decimal string. */
const M = (n: number) => `${n * 1_000_000}.00`;
const day = (d: string) => new Date(`${d}T00:00:00`);
const CUSTOMER = 'Khách Lẻ Thử';

let seq = 0;
const opened: Fyo[] = [];

interface Co {
  fyo: Fyo;
  code: (c: string) => Promise<string>;
  read: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  refusal: (tool: string, input: Record<string, unknown>) => Promise<string>;
}

async function company(
  name: string,
  organizationType: string | undefined = 'household'
): Promise<Co> {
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
      ...(organizationType ? { organizationType } : {}),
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
      idempotencyKey: `hh-${tool}-${++seq}`,
      agentId: 'household-agent',
      reason: 'household test',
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
  return { fyo, code, read, write, refusal };
}

/** Items with a business line, the walk-in customer. */
async function masters(co: Co) {
  const { fyo } = co;
  const goods = await co.code('5111');
  const services = await co.code('5113');
  for (const [item, rate, line, account] of [
    ['Cà Phê Thử', 30000, 'Đồ uống', goods],
    ['Bánh Ngọt Thử', 40000, 'Bánh ngọt', goods],
    ['Giao Hàng Thử', 50000, 'Dịch vụ', services],
  ] as const)
    await fyo.doc
      .getNewDoc('Item', {
        name: item,
        rate: fyo.pesa(rate),
        for: 'Sales',
        itemType: account === services ? 'Service' : 'Product',
        incomeAccount: account,
        businessLine: line,
      })
      .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await co.code('131'),
    })
    .sync();
}

/** Posts drafts through an agent batch, approved by a Human. */
async function post(co: Co, docs: { schemaName: string; name: string }[]) {
  const req = await co.write('request_batch_approval', { documents: docs });
  await decideBatch(
    co.fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'chu-ho',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await co.write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

/**
 * One till day: a session opened empty, the sales paid in cash, counted in
 * 500,000 notes, the cash banked at the close, requested, approved by a
 * Human and posted.
 */
async function tillDay(
  co: Co,
  date: string,
  sales: [item: string, quantity: number, rate: number][]
) {
  const { fyo } = co;
  const cash = await co.code('1111');
  const bank = await co.code('1121');
  const opened = await openTillSession(fyo, {
    cashier: 'Chủ Hộ',
    openingCount: [],
    at: new Date(`${date}T01:00:00Z`),
  });
  const session = opened.session;
  let total = 0;
  for (const [item, quantity, rate] of sales) {
    const inv = fyo.doc.getNewDoc('SalesInvoice', {
      party: CUSTOMER,
      date: day(date),
      tillSession: session,
      isPOS: true,
    });
    await inv.append('items', { item, quantity, rate: fyo.pesa(rate) });
    await inv.sync();
    const amount = quantity * rate;
    total += amount;
    const pay = fyo.doc.getNewDoc('Payment', {
      party: CUSTOMER,
      date: day(date),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account: inv.account as string,
      paymentAccount: cash,
      amount: fyo.pesa(amount),
      tillSession: session,
    });
    await pay.append('for', {
      referenceType: 'SalesInvoice',
      referenceName: inv.name,
      amount: fyo.pesa(amount),
    });
    await pay.sync();
  }
  await recordClosingCount(fyo, {
    session,
    closingCount: [{ denomination: 500000, count: total / 500000 }],
    by: 'Chủ Hộ',
    at: new Date(`${date}T10:00:00Z`),
  });
  await draftTillClosingEntry(fyo, {
    session,
    cashOut: { account: bank, amount: total },
    by: 'Chủ Hộ',
  });
  const out = await requestTillSessionBatch(fyo, {
    session,
    draftedBy: 'Chủ Hộ',
    key: `hh-till-${++seq}`,
  });
  await decideBatch(
    fyo,
    out.batch!.id,
    {
      decision: 'approve',
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'counted',
    },
    APPROVER_TOKEN
  );
  const posted = await postUiBatch(fyo, out.batch!.id, 'Chủ Hộ');
  if (!posted.result.complete)
    throw new Error(`till ${session}: ${JSON.stringify(posted.result)}`);
  return session;
}

async function je(
  co: Co,
  date: string,
  lines: [code: string, millions: number][]
) {
  const draft = await co.write('create_draft_journal_entry', {
    date,
    userRemark: `synthetic ${date}`,
    lines: await Promise.all(
      lines.map(async ([c, v]) => ({
        account: await co.code(c),
        ...(v > 0 ? { debit: M(v) } : { credit: M(-v) }),
      }))
    ),
  });
  await post(co, [{ schemaName: 'JournalEntry', name: draft.name }]);
}

/** A café day: 60 million of coffee, 40 million of cake. */
const CAFE_DAY: [string, number, number][] = [
  ['Cà Phê Thử', 2000, 30000],
  ['Bánh Ngọt Thử', 1000, 40000],
];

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

/* ------------------------------------------------------------------ */

let cafe: Co;
let tiem: Co;
let quan: Co;

test('setup: the household type is set up on the TT133 chart, hidden underneath', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  cafe = await company('Café Thử');
  const ctx = await cafe.read('get_company_context', {});
  t.equal(ctx.organizationType, 'household', 'stored as household');
  t.ok(
    await getAccountByCode(cafe.fyo, '5111'),
    "TT133's chart is underneath (5111 exists)"
  );
  const offered = (await settings(cafe.fyo, undefined)).payload.settings
    .organizationTypes as Any[];
  t.deepEqual(
    offered
      .filter((x) => x.value === 'household')
      .map((x) => [x.available, x.hiddenChart]),
    [[true, true]],
    'offered as available, with its chart hidden'
  );
  // core-dev reading v1 S3-1: household shares tt133's chart, so the
  // chart reads as tt133 whatever the list's order.
  t.equal(
    ORGANIZATION_TYPES.find((x) => x.value === 'household')?.sharesChart,
    true,
    'household shares the TT133 chart (sharesChart)'
  );
  t.equal(
    typeOfChart('vn', VN_CHART),
    'tt133',
    'a TT133 chart with no stored type reads as tt133'
  );
  await masters(cafe);
  const item = await cafe.fyo.doc.getDoc('Item', 'Cà Phê Thử');
  t.equal(item.businessLine, 'Đồ uống', 'an item keeps its business line');
});

test('the café: a till session on the 15th of every month of 2026', async (t) => {
  for (let m = 1; m <= 12; m++)
    await tillDay(cafe, `2026-${String(m).padStart(2, '0')}-15`, CAFE_DAY);
  const tb = await cafe.read('get_trial_balance', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const r511 = (tb.accounts as Any[]).filter((a) =>
    String(a.accountNumber ?? a.account).startsWith('511')
  );
  t.ok(r511.length > 0, 'revenue on 511');
});

test('threshold, crossing mid-year: under, near at 80 %, not over at exactly 1 billion, crossed on 15 November', async (t) => {
  const at = (asOf: string) => cafe.read('get_household_threshold', { asOf });
  const jul = await at('2026-07-31');
  t.deepEqual(
    [jul.year, jul.revenueToDate, jul.threshold.amount, jul.status],
    [2026, M(700), M(1000), 'under'],
    '31 July: 700 million, under 1 billion'
  );
  t.ok(
    /Decree 141\/2026/.test(jul.threshold.basis),
    `the threshold cites Decree 141: ${jul.threshold.basis}`
  );
  t.deepEqual(
    (jul.table as Any[]).map((r) => [r.amount, r.from, r.inForce]),
    [
      [M(500), '2026-01-01', false],
      [M(1000), '2026-01-01', true],
    ],
    'the dated table: 500 million (Decree 68 as issued, replaced) and 1 billion (Decree 141), both from 1 Jan 2026'
  );
  const aug = await at('2026-08-31');
  t.deepEqual(
    [aug.revenueToDate, aug.status, aug.nearAt],
    [M(800), 'near', M(800)],
    '31 August: 800 million, near (80 % of the threshold or more)'
  );
  t.ok(/80 ?%/.test(aug.rule.en), `the rule is said: ${aug.rule.en}`);
  const oct = await at('2026-10-31');
  t.deepEqual(
    [oct.revenueToDate, oct.status, oct.crossedOn],
    [M(1000), 'near', null],
    '31 October: exactly 1 billion is not over it'
  );
  const nov = await at('2026-11-30');
  t.deepEqual(
    [nov.revenueToDate, nov.status, nov.crossedOn, nov.duty.applies],
    [M(1100), 'crossed', '2026-11-15', true],
    '30 November: over since 15 November; the e-invoice duty applies'
  );
  t.ok(
    /30 ngày/.test(nov.duty.words.vi) && /30 days/.test(nov.duty.words.en),
    `the duty in words (register within 30 days): ${nov.duty.words.en}`
  );
  t.ok(
    /cash register/.test(nov.duty.words.en),
    'coded e-invoices, or from a connected cash register'
  );
  // #140 (task hh6): crossed on 15 November, in Q4: register by 30/01/2027.
  t.deepEqual(
    [
      nov.duty.registration?.period.key,
      nov.duty.registration?.period.to,
      nov.duty.registration?.by,
    ],
    ['2026-Q4', '2026-12-31', '2027-01-30'],
    'crossed in Q4 2026: register for e-invoices by 30/01/2027'
  );
  t.ok(
    /30\/01\/2027/.test(nov.duty.registration.words.en) &&
      /quý IV\/2026/.test(nov.duty.registration.words.vi) &&
      /IV kwartał 2026/.test(nov.duty.registration.words.pl),
    `the registration line, filled: ${nov.duty.registration.words.en}`
  );
  t.ok(
    /254\/2026/.test(nov.duty.otherTriggers?.en ?? ''),
    "from 1 July: Decree 254's other triggers, in words"
  );
  const dec = await at('2026-12-31');
  t.deepEqual(
    [dec.revenueToDate, dec.status],
    [M(1200), 'crossed'],
    'the year: 1.2 billion'
  );
  t.equal(jul.duty.applies, false, 'no duty while under');
  t.equal(jul.duty.registration, null, 'no registration date while under');
  t.equal(oct.duty.registration, null, 'none at exactly 1 billion (near)');
  t.ok(
    jul.duty.otherTriggers,
    "Decree 254's other triggers show whatever the revenue, from 1 July"
  );
});

test('S1a-HKD for Q4: one line per day of till takings, the total = the ledger and the till', async (t) => {
  const b = await cafe.read('get_accounting_book', {
    book: 'VN-S1a-HKD',
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    b.columns.map((c: Any) => [c.key, c.code]),
    [
      ['postingDate', 'A'],
      ['description', 'B'],
      ['amount', '1'],
    ],
    'its columns: A Ngày tháng, B Diễn giải, 1 Số tiền'
  );
  t.equal(b.book.status, 'preview', 'a preview');
  t.ok(
    /Q-112-3/.test(b.book.statusNote),
    'the statusNote says Q-112-3 is open'
  );
  const rows = b.sections.flatMap((s: Any) => s.rows);
  t.deepEqual(
    rows.map((r: Any) => [r.kind, r.cells.postingDate, r.cells.amount]),
    [
      ['entry', '2026-10-15', M(100)],
      ['entry', '2026-11-15', M(100)],
      ['entry', '2026-12-15', M(100)],
      ['total', '', M(300)],
    ],
    'three days, two sales each, one line a day; Tổng cộng 300 million'
  );
  t.deepEqual(
    b.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['revenue-equals-ledger', true],
      ['revenue-equals-till-plus-other', true],
    ],
    'both checks tie'
  );
});

test('S2a-HKD for Q4 with no sector group chosen: by business line, no tax amounts (#134: the words say why)', async (t) => {
  const b = await cafe.read('get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    b.columns.map((c: Any) => [c.key, c.code]),
    [
      ['voucherNo', 'A'],
      ['voucherDate', 'B'],
      ['description', 'C'],
      ['amount', '1'],
    ],
    'its columns: A Số hiệu, B Ngày tháng, C Diễn giải, 1 Số tiền'
  );
  const groups = (b.sections as Any[]).filter((s) => s.key !== 'payable');
  t.deepEqual(
    groups.map((s) => [
      s.heading,
      s.rows.find((r: Any) => r.kind === 'groupTotal').cells.amount,
    ]),
    [
      ['1. Ngành nghề: Bánh ngọt', M(120)],
      ['2. Ngành nghề: Đồ uống', M(180)],
    ],
    'Bánh ngọt 3 × 40 million, Đồ uống 3 × 60 million'
  );
  const taxCells = (b.sections as Any[])
    .flatMap((s) => s.rows)
    .filter((r: Any) =>
      ['groupVat', 'groupPit', 'payableVat', 'payablePit'].includes(r.kind)
    )
    .map((r: Any) => r.cells.amount);
  t.equal(taxCells.length, 6, 'two tax rows per group, two payable rows');
  t.equal(
    (b.sections as Any[]).find((s) => s.key === 'payable').credit,
    'Chưa chọn nhóm ngành nghề',
    'the payable section says no sector group is chosen, not "0.00" (verifier v1 S3-1; #134)'
  );
  t.ok(
    taxCells.every((v: string) => v === 'Chưa chọn nhóm ngành nghề'),
    `no tax amount, the words instead: ${taxCells[0]}`
  );
  t.ok(
    /sector group/i.test(b.book.statusNote) &&
      /preview/i.test(b.book.statusNote),
    'the statusNote says the groups are sector groups, and the tax a preview (#134)'
  );
});

test('under the threshold, with other revenue: the book = till + invoice + journal entry', async (t) => {
  tiem = await company('Tiệm Thử');
  await masters(tiem);
  for (const d of ['2026-01-15', '2026-02-15', '2026-03-15'])
    await tillDay(tiem, d, CAFE_DAY);
  const inv = await tiem.write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-03-20',
    items: [
      { item: 'Giao Hàng Thử', quantity: 1000, rate: '50000', tax: null },
    ],
  });
  await post(tiem, [{ schemaName: 'SalesInvoice', name: inv.name }]);
  await je(tiem, '2026-03-25', [
    ['1111', 20],
    ['5113', -20],
  ]);
  const th = await tiem.read('get_household_threshold', { asOf: '2026-03-31' });
  t.deepEqual(
    [th.revenueToDate, th.status, th.duty.applies],
    [M(370), 'under', false],
    '370 million: under'
  );
  const b = await tiem.read('get_accounting_book', {
    book: 'VN-S1a-HKD',
    fromDate: '2026-01-01',
    toDate: '2026-03-31',
  });
  const rows = b.sections.flatMap((s: Any) => s.rows);
  t.deepEqual(
    rows.map((r: Any) => [r.kind, r.cells.postingDate, r.cells.amount]),
    [
      ['entry', '2026-01-15', M(100)],
      ['entry', '2026-02-15', M(100)],
      ['entry', '2026-03-15', M(100)],
      ['entry', '2026-03-20', M(50)],
      ['entry', '2026-03-25', M(20)],
      ['total', '', M(370)],
    ],
    'till days, the invoice and the journal entry, each a line'
  );
  const tie = b.checks.find(
    (c: Any) => c.id === 'revenue-equals-till-plus-other'
  );
  t.ok(tie.ties, `till 300 + other 70 = 370: ${tie.differences.join('; ')}`);
  t.deepEqual(
    b.tie,
    { till: M(300), other: M(70), total: M(370) },
    'the tie in figures'
  );
  const s2a = await tiem.read('get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2026-01-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    (s2a.sections as Any[])
      .filter((s) => s.key !== 'payable')
      .map((s) => s.heading),
    [
      '1. Ngành nghề: Bánh ngọt',
      '2. Ngành nghề: Dịch vụ',
      '3. Ngành nghề: Đồ uống',
      '4. Ngành nghề: (chưa phân ngành nghề)',
    ],
    'the journal entry has no item: no business line'
  );
});

test('over it all year: last year over 1 billion', async (t) => {
  quan = await company('Quán Thử');
  await masters(quan);
  await je(quan, '2025-12-31', [
    ['1111', 1500],
    ['5111', -1500],
  ]);
  await tillDay(quan, '2026-01-15', CAFE_DAY);
  const th = await quan.read('get_household_threshold', { asOf: '2026-01-31' });
  t.deepEqual(
    [th.revenueToDate, th.priorYear.revenue, th.status, th.duty.applies],
    [M(100), M(1500), 'overAllYear', true],
    '2025 at 1.5 billion: the duty applies from 1 January'
  );
  // #140 (task hh6): no registration date (over from 1 January), and
  // before 1 July 2026 no Decree 254 words.
  t.deepEqual(
    [th.duty.registration, th.duty.otherTriggers],
    [null, null],
    'over all year: no registration date; January: Decree 254 not yet in force'
  );
});

// task 112 v2 (verifier v1 S2): a close through 911 (TT133, the chart
// underneath) is not revenue going down. The threshold and both books
// leave closing entries out, as the P&L does, and so does the book's tie.
test('a close through 911 mid-year: the threshold, S1a-HKD and S2a-HKD stay as before', async (t) => {
  const dong = await company('Quán Đóng Sổ Thử');
  await masters(dong);
  for (let m = 1; m <= 11; m++)
    await tillDay(dong, `2026-${String(m).padStart(2, '0')}-15`, CAFE_DAY);
  // Dr 5111 / Cr 911: the first half's revenue closed on 30 June.
  await je(dong, '2026-06-30', [
    ['5111', 600],
    ['911', -600],
  ]);
  const sep = await dong.read('get_household_threshold', {
    asOf: '2026-09-30',
  });
  t.deepEqual(
    [sep.revenueToDate, sep.status],
    [M(900), 'near'],
    '30 September: 900 million, near (the close is not revenue)'
  );
  const nov = await dong.read('get_household_threshold', {
    asOf: '2026-11-30',
  });
  t.deepEqual(
    [nov.revenueToDate, nov.status, nov.crossedOn, nov.duty.applies],
    [M(1100), 'crossed', '2026-11-15', true],
    '30 November: crossed on 15 November, the duty applies'
  );
  const range = { fromDate: '2026-01-01', toDate: '2026-11-30' };
  const s1a = await dong.read('get_accounting_book', {
    book: 'VN-S1a-HKD',
    ...range,
  });
  const s1aRows = (s1a.sections as Any[]).flatMap((s) => s.rows);
  t.deepEqual(
    [
      s1aRows.filter((r: Any) => r.kind === 'entry').length,
      s1aRows.find((r: Any) => r.kind === 'total').cells.amount,
    ],
    [11, M(1100)],
    'S1a-HKD: the 11 till days, no close line, 1.1 billion'
  );
  t.deepEqual(
    s1a.checks.map((c: Any) => [c.id, c.ties]),
    [
      ['revenue-equals-ledger', true],
      ['revenue-equals-till-plus-other', true],
    ],
    "S1a-HKD: both checks tie (the ledger's revenue without the close)"
  );
  const s2a = await dong.read('get_accounting_book', {
    book: 'VN-S2a-HKD',
    ...range,
  });
  t.deepEqual(
    (s2a.sections as Any[])
      .filter((s) => s.key !== 'payable')
      .map((s) => [
        s.heading,
        s.rows.find((r: Any) => r.kind === 'groupTotal').cells.amount,
      ]),
    [
      ['1. Ngành nghề: Bánh ngọt', M(440)],
      ['2. Ngành nghề: Đồ uống', M(660)],
    ],
    'S2a-HKD: two business lines, no "(chưa phân ngành nghề)" group for the close'
  );
  t.ok(
    s2a.checks.every((c: Any) => c.ties),
    'S2a-HKD: both checks tie'
  );
});

test('refusals: a year the table lacks; a company that is not a household', async (t) => {
  t.ok(
    /2025/.test(
      await cafe.refusal('get_household_threshold', { asOf: '2025-06-30' })
    ),
    'before 2026: refused'
  );
  t.ok(
    /2028/.test(
      await cafe.refusal('get_household_threshold', { asOf: '2028-01-31' })
    ),
    'after the table is checked: refused'
  );
  const sme = await company('Công ty Thử', 'tt133');
  t.ok(
    /household/.test(
      await sme.refusal('get_household_threshold', { asOf: '2026-03-31' })
    ),
    'a TT133 company: not a household'
  );
});

test('the tax status: dated, the owner sets it, audited, a change mid-year from its date', async (t) => {
  const set = (status: string, effectiveFrom: string, reason = 'chủ hộ chọn') =>
    settings(cafe.fyo, {
      householdTaxStatus: { status, effectiveFrom },
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason,
    });
  const a = await set('notSubject', '2026-01-01');
  t.equal(a.status, 200, 'set: not subject from 1 January');
  const b = await set('revenuePercent', '2026-11-15', 'qua 1 tỷ');
  t.equal(b.status, 200, 'changed mid-year: % of revenue from 15 November');
  const got = await cafe.read('get_household_tax_status', {
    asOf: '2026-11-14',
  });
  t.equal(got.status, 'notSubject', 'on 14 November: not subject');
  const later = await cafe.read('get_household_tax_status', {
    asOf: '2026-11-15',
  });
  t.equal(later.status, 'revenuePercent', 'from 15 November: % of revenue');
  t.deepEqual(
    (later.history as Any[]).map((h) => [h.status, h.effectiveFrom]),
    [
      ['notSubject', '2026-01-01'],
      ['revenuePercent', '2026-11-15'],
    ],
    'both rows kept'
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
      { getFyo: () => cafe.fyo }
    )) as Any
  ).payload.actions as Any[];
  t.equal(
    acts.filter((x) => x.action === 'set_household_tax_status').length,
    2,
    'each change is an approver action on record'
  );
  const bad = await set('lumpSum', '2026-12-01');
  t.equal(
    bad.status,
    400,
    `an unknown status is refused (${bad.payload.error})`
  );
  const sme = await company('Công ty Thử 2', 'tt133');
  const refused = await settings(sme.fyo, {
    householdTaxStatus: { status: 'notSubject', effectiveFrom: '2026-01-01' },
    approverId: 'x',
    approverKind: 'human',
    reason: 'x',
  });
  t.ok(
    refused.status >= 400 && /household/.test(refused.payload.error),
    `a company that is not a household: refused (${refused.payload.error})`
  );
  // core r101 (core-dev's 112 reading S4-2, now 116-1's dated type is in):
  // the status needs a household on its own day, as MicroTaxGroup does.
  const became = await settings(sme.fyo, {
    organizationType: 'household',
    approverId: 'x',
    approverKind: 'human',
    reason: 'chuyển sang hộ kinh doanh',
  });
  t.equal(became.status, 200, 'a TT133 company becomes a household today');
  const today = await companyToday(sme.fyo);
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const dayBefore = yesterday.toISOString().slice(0, 10);
  const early = await settings(sme.fyo, {
    householdTaxStatus: { status: 'notSubject', effectiveFrom: dayBefore },
    approverId: 'x',
    approverKind: 'human',
    reason: 'x',
  });
  t.ok(
    early.status >= 400 &&
      early.payload.details?.reason === 'NOT_HOUSEHOLD' &&
      early.payload.error.includes(dayBefore),
    `dated the day before it became one: refused, naming the day (${early.payload.error})`
  );
  const fromToday = await settings(sme.fyo, {
    householdTaxStatus: { status: 'notSubject', effectiveFrom: today },
    approverId: 'x',
    approverKind: 'human',
    reason: 'x',
  });
  t.equal(fromToday.status, 200, 'from the day it became one: set');
  t.ok(
    /agent/i.test(
      await cafe.refusal('set_household_tax_status', {
        status: 'notSubject',
        effectiveFrom: '2026-01-01',
      })
    ),
    'no agent tool sets it'
  );
});

test("the owner's page in one read: threshold, tax status, money in and out, the status's book", async (t) => {
  const view = (fyo: Fyo, query: Record<string, string>) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'household',
        params: {},
        query,
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const q4 = await view(cafe.fyo, { from: '2026-10-01', to: '2026-12-31' });
  t.equal(q4.status, 200, 'served');
  const h = q4.payload.household;
  t.deepEqual(
    [h.threshold.status, h.threshold.revenueToDate, h.taxStatus.status],
    ['crossed', M(1200), 'revenuePercent'],
    'as at 31 December: crossed, 1.2 billion; % of revenue since 15 November'
  );
  t.deepEqual(
    [h.cash.in, h.cash.out],
    [M(300), '0.00'],
    'money in: three days of till cash (300 million); banking it is neither in nor out'
  );
  // task 112 v2 (Product/UX S2-1): the book of the status in force at the
  // period's end, and the change inside the period said.
  t.deepEqual(
    [h.bookFor.status, h.bookFor.book, h.book.book.id, h.bookFor.changes],
    [
      'revenuePercent',
      'VN-S2a-HKD',
      'VN-S2a-HKD',
      [{ status: 'revenuePercent', effectiveFrom: '2026-11-15' }],
    ],
    'Q4, % of revenue from 15 November: S2a-HKD, with the change said'
  );
  t.equal(
    h.book.totals.credit,
    M(300),
    "S2a-HKD's total for the quarter (three till days)"
  );
  const q3 = (await view(cafe.fyo, { from: '2026-07-01', to: '2026-09-30' }))
    .payload.household;
  t.deepEqual(
    [q3.bookFor.status, q3.bookFor.book, q3.book.book.id, q3.bookFor.changes],
    ['notSubject', 'VN-S1a-HKD', 'VN-S1a-HKD', []],
    'Q3, not subject: S1a-HKD, no change in the period'
  );
  t.equal(
    q3.book.sections[0].rows.at(-1).cells.amount,
    M(300),
    "S1a-HKD's total for Q3"
  );
  const unset = (await view(tiem.fyo, { from: '2026-01-01', to: '2026-12-31' }))
    .payload.household;
  t.deepEqual(
    [unset.bookFor.status, unset.bookFor.book, unset.book.book.id],
    [null, null, 'VN-S1a-HKD'],
    "no status yet: no book is presented as the household's (bookFor.book null), the revenue lines are S1a's read"
  );
  const income = await settings(quan.fyo, {
    householdTaxStatus: {
      status: 'taxableIncome',
      effectiveFrom: '2026-01-01',
    },
    approverId: 'Chủ Hộ',
    approverKind: 'human',
    reason: 'thu nhập tính thuế',
  });
  t.equal(income.status, 200, 'another household: taxable income');
  const inc = (await view(quan.fyo, { from: '2026-01-01', to: '2026-12-31' }))
    .payload.household;
  t.deepEqual(
    [inc.bookFor.status, inc.bookFor.book],
    ['taxableIncome', 'VN-S2b-HKD'],
    'taxable income: S2b-HKD, the first of its books (core2 r131; null before, when S2b–S2e were not built)'
  );
  // Product/UX v1 S2-1: the Accounting books page (/books, task 108b)
  // offers a household its own books, S2a-HKD included.
  const list = await handleViewRequest(
    {
      method: 'GET',
      route: 'accounting-books',
      params: {},
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => cafe.fyo }
  );
  t.deepEqual(
    (list.payload as Any).accountingBooks.books
      .filter((b: Any) => /HKD/.test(b.id))
      .map((b: Any) => [b.id, b.applies]),
    [
      ['VN-S1a-HKD', true],
      ['VN-S2a-HKD', true],
      // core2 r131: Art. 6's and Art. 7's.
      ['VN-S2b-HKD', true],
      ['VN-S2c-HKD', true],
      ['VN-S2d-HKD', true],
      ['VN-S2e-HKD', true],
      ['VN-S3a-HKD', true],
    ],
    'the books list (/books) offers a household its HKD books'
  );
  const old = await view(cafe.fyo, { from: '2025-01-01', to: '2025-12-31' });
  t.deepEqual(
    [
      old.status,
      old.payload.household.threshold,
      /2025/.test(old.payload.household.thresholdRefusal),
    ],
    [200, null, true],
    'a year the threshold table lacks: said, not refused'
  );
  const sme = await company('Công ty Thử 3', 'tt133');
  const no = await view(sme.fyo, { from: '2026-01-01', to: '2026-03-31' });
  t.ok(
    no.status >= 400 && /household/.test(no.payload.error),
    `not a household: refused (${no.status})`
  );
});

test('cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  for (const fyo of opened) await fyo.close();
  t.end();
});
