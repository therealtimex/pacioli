/**
 * Pacioli (#136, task hh4): a Vietnamese household business paying PIT on
 * taxable income (the income method), a preview: the provisional PIT per
 * quarter, Decree 398/2026's 30 %, S2c-HKD's line 4, the yearly settlement
 * 02/CNKD-TNCN-QTT, and the status rules of Decree 68/2026 Art. 4(5)(d).
 *
 * Synthetic companies, all names and figures made up (shared rule 9):
 * - **Hộ Thu Nhập 136**, PIT on taxable income from 01/01/2026. Goods
 *   ("Bán hàng", 1 % / 0.5 %) 600 m on 10/02, 500 m on 10/05 (1.1 bn: over
 *   on 10/05, Q2) and 1,500 m on 10/11; repairs ("Sửa chữa", services, 5 %
 *   / 2 %) 400 m on 10/08. The year: 3.0 bn. Costs by S2c-HKD's kinds:
 *   goods used 900 m (a, 632 against 156), wages 200 m (b, 334), deprecia-
 *   tion 50 m (c, 214), power 100 m (d, 112), interest 20 m (đ, 635), a
 *   fine 10 m (e, 811): 1,280 m.
 * - **Hộ Lớn 136**, income method: goods 6,000 m in Q1, 3,000 m in Q2,
 *   2,000 m in Q3 (11 bn: over 10 bn on 10/08), 1,000 m in Q4.
 * - **Hộ Đổi 136**, fiscal years from 2025: 2025 revenue 3.5 bn; PIT on
 *   revenue from 2025, so 2026 must switch (the refusals and the lock).
 * - **Hộ Lỗ 136**: PIT on revenue from 01/01/2026, the income method from
 *   01/07/2026 (a mixed year): repairs 1,200 m in Q1, costs 1,300 m, and
 *   rice in stock (10 in at 20,000, 4 out).
 *
 * Worked by hand (the lead's L-1, L-2, L-5; Pacioli's reading, VN-Q2):
 * - Hộ Thu Nhập, provisional PIT (each group's rate on revenue, no
 *   allowance, from the quarter the year passes 1 bn, cumulative): Q1 0;
 *   Q2 0.5 % × 1,100 m = 5.5 m (from 1 January); Q3 2 % × 400 m = 8 m;
 *   Q4 0.5 % × 1,500 m = 7.5 m; the year 21 m. 30 % off each: 1.65 m,
 *   2.4 m, 2.25 m (6.3 m); after it 14.7 m = [15].
 * - Its settlement: [09] 3,000 m, [10] 1,280 m, [11] 1,720 m, [12] 15 %
 *   (3.0 bn is not above 3 bn), [13] 258 m, [17] 258 − 14.7 = 243.3 m,
 *   [18] 0, [19] 243.3 m, [20] 0. Decree 398 on [13]: 77.4 m; still due
 *   after it 243.3 − 77.4 = 165.9 m (= 70 % × (258 − 21)). S2c-HKD's line
 *   4 for the year: 1,720 m × 15 % = 258 m, its 30 % row 77.4 m.
 * - Hộ Lớn: provisional 30 m, 15 m, 10 m, 5 m. 30 % off: Q1 9 m, Q2 4.5
 *   m; Q3 passes 10 bn: none, and the 13.5 m taken is paid back (form 03):
 *   the reduction −13.5 m, PIT after it 10 + 13.5 = 23.5 m; Q4 none, said
 *   without the pay-back.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { Money } from 'pesa';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { invokeAgentTool } from 'agent-tools/invoke';
import { incomePit, pitReduction } from 'agent-tools/householdIncomePit';
import { householdOpeningList } from 'agent-tools/householdOpeningList';
import {
  householdIncomeSettlement,
  overpaidOffset,
  settleLines,
} from 'agent-tools/householdIncomeTax';
import { HOUSEHOLD_GAZETTE } from 'regional/vnHousehold';
import {
  householdReturn,
  householdReturnsCalendar,
  householdReturnsCard,
} from 'agent-tools/householdReturns';
import { householdTax } from 'agent-tools/householdTax';
import { householdIncomeBand } from 'regional/vnHouseholdTax';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

// A spec written around 2026 (its returns and settlement read "today").
pinClock('2026-12-14T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-household-income-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 136';
const TODAY = '2026-12-14';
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
const codes = (s: Any, list: string[]) =>
  list.map((c) => line(s, c)?.amount ?? line(s, c)?.percent);

/* ------------------------------------------------------------------ */
/* Pure parts                                                          */
/* ------------------------------------------------------------------ */

test('the bands: 15 % to 3 bn, 17 % above to 50 bn, 20 % above (Law 109/2025 Art. 7(2))', (t) => {
  t.deepEqual(
    [0, 3_000_000_000, 3_000_000_001, 50_000_000_000, 50_000_000_001].map(
      (r) => householdIncomeBand(r).percent
    ),
    ['15', '15', '17', '17', '20'],
    'the edges belong to the lower band'
  );
  t.end();
});

test('incomePit: none at 1 bn or less or on a loss; the whole income above it, no allowance', async (t) => {
  const fyo = getTestFyo();
  const P = (n: number) => fyo.pesa(n);
  const at = (income: number, revenue: number) => {
    const x = incomePit(P(income), P(revenue), 0);
    return [x.percent, x.pit.float, x.under, x.loss];
  };
  t.deepEqual(
    at(200_000_000, 1_000_000_000),
    ['15', 0, true, false],
    '1 bn: none'
  );
  t.deepEqual(
    at(200_000_000, 1_500_000_000),
    ['15', 30_000_000, false, false],
    'L-1’s example: (1.5 − 1.3) bn × 15 % = 30 m, no allowance'
  );
  t.deepEqual(at(-5, 2_000_000_000), ['15', 0, false, true], 'a loss: none');
  t.deepEqual(
    at(1_000_000_000, 4_000_000_000),
    ['17', 170_000_000, false, false],
    'above 3 bn: 17 % on the whole income'
  );
  t.end();
});

test('pitReduction: 30 % to 10 bn, none above, none outside 2026–2027 (Decree 398/2026)', async (t) => {
  const fyo = getTestFyo();
  const P = (n: number) => fyo.pesa(n);
  const at = (rev: number, year: number) => {
    const x = pitReduction(P(1_000_000), P(rev), year, 0);
    return x && [x.applies, x.amount.float, x.net.float];
  };
  t.deepEqual(
    at(10_000_000_000, 2026),
    [true, 300_000, 700_000],
    '10 bn: 30 % off'
  );
  t.deepEqual(at(10_000_000_001, 2027), [false, 0, 1_000_000], 'above: none');
  t.deepEqual([at(5, 2025), at(5, 2028)], [null, null], 'other years: none');
  t.end();
});

test('settleLines: [17]–[20] by the form; [18] at 50,000 or less', async (t) => {
  const fyo = getTestFyo();
  const P = (n: number) => fyo.pesa(n);
  const z = P(0);
  const at = (l15: number) => {
    const x = settleLines(P(1_000_000), z, P(l15), z, 50_000);
    return [x.l17, x.l18, x.l19, x.l20].map((m: Money) => m.float);
  };
  t.deepEqual(at(950_000), [50_000, 50_000, 0, 0], '[17] 50,000: exempt');
  t.deepEqual(at(949_999), [50_001, 0, 50_001, 0], '50,001: to pay');
  t.deepEqual(at(1_100_000), [0, 0, 0, 100_000], 'paid more: [20] overpaid');
  t.end();
});

test('vn8 overpaidOffset: 50,000 offset, 50,001 not; the 30 % block decides when it shows one (L-2)', (t) => {
  const fyo = getTestFyo();
  const P = (n: number) => fyo.pesa(n);
  /** `left` [13]−[14]−[15]−[16]; `cut` the 30 % (amount, applies). */
  const at = (left: number, cut: number | null, applies = true) => {
    const x = overpaidOffset(
      P(left),
      cut === null ? null : { applies, amount: P(cut) },
      50_000
    );
    return x && [x.amount.float, x.on];
  };
  t.deepEqual(at(-50_000, null), [50_000, '20'], '[20] 50,000: offset');
  t.equal(at(-50_001, null), null, '[20] 50,001: refunded');
  t.equal(at(0, null), null, 'nothing overpaid');
  t.equal(at(30_000, null), null, 'still due: nothing overpaid');
  t.deepEqual(
    at(200_000, 250_000),
    [50_000, 'reduction'],
    '[20] 0, overpaid 50,000 after the 30 %: offset, in the block'
  );
  t.equal(at(200_000, 250_001), null, '50,001 after the 30 %: refunded');
  t.equal(
    at(-20_000, 30_001),
    null,
    '[20] 20,000 but 50,001 after the 30 %: the year’s figure is refunded'
  );
  t.deepEqual(
    at(-10_000, 30_000),
    [40_000, 'reduction'],
    'both overpaid: the block’s figure'
  );
  t.equal(
    at(100_000, 60_000),
    null,
    'the block shows still due: nothing overpaid'
  );
  t.deepEqual(
    at(-30_000, 0, false),
    [30_000, '20'],
    'over 10 bn, no 30 %: [20] decides'
  );
  t.deepEqual(
    at(-35_000, 0),
    [35_000, '20'],
    'a 30 % of 0 (no block): [20] decides'
  );
  t.deepEqual(
    at(-35_000, 20_000, false),
    [35_000, '20'],
    'a cut that doesn’t apply shows no block'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Hộ Thu Nhập 136                                                     */
/* ------------------------------------------------------------------ */

let H: Fyo;

test('setup: Hộ Thu Nhập 136, PIT on taxable income from 2026', async (t) => {
  H = await company('Hộ Thu Nhập 136');
  t.equal((await status(H, 'taxableIncome', '2026-01-01')).status, 200);
  await item(H, 'Hàng Thử 136', 'Bán hàng', '5111');
  await item(H, 'Sửa Thử 136', 'Sửa chữa', '5113');
  t.equal(
    (
      await groups(H, [
        ['Bán hàng', 'goods'],
        ['Sửa chữa', 'services'],
      ])
    ).status,
    200,
    'groups'
  );
  await sale(H, '2026-02-10', 'Hàng Thử 136', 600);
  await sale(H, '2026-05-10', 'Hàng Thử 136', 500);
  await sale(H, '2026-08-10', 'Sửa Thử 136', 400);
  await sale(H, '2026-11-10', 'Hàng Thử 136', 1500);
  await journal(H, '2026-01-05', 'Góp vốn', [
    ['1121', 3000],
    ['4111', -3000],
  ]);
  await journal(H, '2026-01-06', 'Mua hàng', [
    ['1561', 1000],
    ['1121', -1000],
  ]);
  await journal(H, '2026-03-15', 'Giá vốn', [
    ['632', 900],
    ['1561', -900],
  ]);
  await journal(H, '2026-06-30', 'Lương', [
    ['6421', 200],
    ['334', -200],
  ]);
  await journal(H, '2026-09-30', 'Khấu hao', [
    ['6422', 50],
    ['2141', -50],
  ]);
  await journal(H, '2026-04-10', 'Tiền điện', [
    ['6422', 100],
    ['1121', -100],
  ]);
  await journal(H, '2026-07-10', 'Lãi vay', [
    ['635', 20],
    ['1121', -20],
  ]);
  await journal(H, '2026-08-01', 'Tiền phạt', [
    ['811', 10],
    ['1111', -10],
  ]);
  t.end();
});

test('the provisional PIT per quarter: rates on revenue, no allowance, from the crossing (L-2)', async (t) => {
  const q = (n: number) =>
    read(H, 'get_household_tax', { quarter: `2026-Q${n}` });
  const rows = [];
  for (const n of [1, 2, 3, 4]) {
    const x = await q(n);
    rows.push([
      x.pitMethod,
      x.totals.pit,
      x.reduction.amount,
      x.reduction.net,
      x.pitSpan.from,
    ]);
  }
  t.deepEqual(
    rows,
    [
      ['taxableIncome', M(0), M(0), M(0), '2026-01-01'],
      ['taxableIncome', M(5.5), M(1.65), M(3.85), '2026-01-01'],
      ['taxableIncome', M(8), M(2.4), M(5.6), '2026-07-01'],
      ['taxableIncome', M(7.5), M(2.25), M(5.25), '2026-10-01'],
    ],
    'Q1 under; Q2 carries the year from 1 January (S2-1); 30 % off each'
  );
  const q1 = await q(1);
  t.deepEqual(
    keys(q1).filter((k: string) =>
      [
        'under',
        'underOnIncome',
        'provisionalOnIncome',
        'reduction398',
      ].includes(k)
    ),
    ['under', 'underOnIncome'],
    'Q1: under 1 bn, said for the income method; no reduction note at 0'
  );
  const q2 = await q(2);
  t.deepEqual(
    keys(q2).filter((k: string) =>
      ['provisionalOnIncome', 'reduction398', 'pitOnIncome'].includes(k)
    ),
    ['provisionalOnIncome', 'reduction398'],
    'Q2: the provisional and the 30 % are said'
  );
  t.ok(
    /quý 2\/2026/.test(
      (q2.notes as Any[]).find((n) => n.key === 'provisionalOnIncome').words.vi
    ) &&
      /31\/03\/2027/.test(
        (q2.notes as Any[]).find((n) => n.key === 'provisionalOnIncome').words
          .en
      ),
    'the provisional note names the quarter and the settlement’s day'
  );
  t.deepEqual(
    [q2.groups[0].group, q2.groups[0].pit, q2.groups[0].allowanceUsed],
    ['goods', M(5.5), M(1000)],
    'the goods row carries 0.5 % × 1.1 bn (the allowance is the VAT’s threshold only)'
  );
  t.equal(
    q2.incomeReading.en.includes('VN-Q2'),
    true,
    'the reading is labelled'
  );
  t.end();
});

test('01/CNKD under the income method: [15] = [11], [16] 0, [17] the provisional; the 30 % under the totals', async (t) => {
  const q2 = await householdReturn(H, { quarter: '2026-Q2' }, TODAY);
  const row = (q2 as Any).rows[0];
  t.deepEqual(
    [
      row.row,
      row.cells.revenue,
      row.cells.taxableRevenue,
      row.cells.deducted,
      row.cells.pit,
    ],
    ['1.1', M(1100), M(1100), M(0), M(5.5)],
    'Q2 (from 1 January)'
  );
  t.deepEqual(
    [
      (q2 as Any).totals.due.pit,
      (q2 as Any).reduction.amount,
      (q2 as Any).reduction.net,
    ],
    [M(5.5), M(1.65), M(3.85)],
    'the totals and the reduction block'
  );
  t.ok(
    ((q2 as Any).checks as Any[]).every((c) => c.ties),
    'the checks tie ([17] = [15] × the rate)'
  );
  t.deepEqual(
    keys(q2).filter((k: string) =>
      ['pitOnIncome', 'provisionalOnIncome', 'reduction398'].includes(k)
    ),
    ['provisionalOnIncome', 'reduction398'],
    'its notes: the provisional and the 30 %'
  );
  t.notOk(
    /398/.test(
      ((q2 as Any).notes as Any[]).find((n) => n.key === 'notCovered').words.en
    ),
    'Decree 398 is no longer in “not worked out”'
  );
  t.end();
});

test('S2c-HKD line 4: (3) × 15 %, its 30 % on a row under it', async (t) => {
  const b = await read(H, 'get_accounting_book', {
    book: 'VN-S2c-HKD',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const at = (key: string) =>
    (b.sections as Any[])
      .find((s) => s.key === key)
      ?.rows.map((r: Any) => [r.kind, r.cells.amount]);
  t.deepEqual(
    [at('difference'), at('tax'), at('taxReduction')],
    [
      [['groupTotal', M(1720)]],
      [['payablePit', M(258)]],
      [['pitReduction', M(77.4)]],
    ],
    '1,720 m × 15 % = 258 m; 30 % = 77.4 m'
  );
  t.ok(
    /not yet checked by an accountant \(VN-Q2\)/.test(b.book.statusNote),
    'the note says it is Pacioli’s reading'
  );
  t.end();
});

test('02/CNKD-TNCN-QTT: Section A by the form; [15] the provisional after 30 %; Decree 398 on [13]', async (t) => {
  const s = await householdIncomeSettlement(H, 2026, '2027-02-15');
  t.deepEqual(
    [s.form, s.due.date, s.period.inProgress],
    ['02/CNKD-TNCN-QTT', '2027-03-31', false],
    'the form, due 31/03/2027'
  );
  t.deepEqual(
    codes(s, [
      '09',
      '09a',
      '09b',
      '10',
      '10a',
      '10b',
      '10c',
      '10d',
      '10đ',
      '10e',
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '18',
      '19',
      '20',
    ]),
    [
      M(3000),
      M(3000),
      M(0),
      M(1280),
      M(900),
      M(200),
      M(50),
      M(100),
      M(20),
      M(10),
      M(1720),
      '15',
      M(258),
      M(0),
      M(14.7),
      M(0),
      M(243.3),
      M(0),
      M(243.3),
      M(0),
    ],
    'worked by hand'
  );
  t.deepEqual(
    [
      (s as Any).reduction.amount,
      (s as Any).reduction.stillDue,
      (s as Any).reduction.overpaid,
      (s as Any).provisionalBeforeReduction,
    ],
    [M(77.4), M(165.9), M(0), M(21)],
    '30 % of [13]; still due after it = 70 % × (258 − 21)'
  );
  t.deepEqual(
    ((s as Any).checks as Any[]).map((c) => [c.id, c.ties]),
    [
      ['book:revenue-equals-ledger', true],
      ['book:costs-equal-ledger', true],
      ['revenue', true],
      ['line4', true],
      ['stockFlow', true],
      ['openingList', true],
    ],
    'ties: S2c-HKD, the year’s revenue, line 4, Section B, 01/BK-HTK'
  );
  t.deepEqual(
    keys(s).filter((k: string) =>
      [
        'band',
        'provisionalWorkedOut',
        'reduction398',
        'afterReduction',
        'refundOwner',
        'settlementDue',
        'mixedYear',
      ].includes(k)
    ),
    [
      'band',
      'provisionalWorkedOut',
      'reduction398',
      'afterReduction',
      'refundOwner',
      'settlementDue',
    ],
    'its notes; not a mixed year'
  );
  t.deepEqual(
    [
      (s as Any).exempt.upTo,
      (s as Any).exempt.basis,
      (s as Any).exempt.url,
      (s as Any).exempt.words.vi,
      (s as Any).offset,
    ],
    [
      '50000.00',
      'Decree 252/2026/NĐ-CP Art. 32(2)(b)',
      HOUSEHOLD_GAZETTE.nd252,
      'Số thuế phải nộp từ 50.000 đồng trở xuống được miễn: Nghị định 252/2026/NĐ-CP Điều 32 khoản 2 điểm b.',
      null,
    ],
    'vn8: [18]’s exemption with its basis; nothing overpaid, no offset'
  );
  const l18 = ((s as Any).lines as Any[]).find((l) => l.code === '18');
  t.deepEqual(
    [
      l18.basis.en,
      l18.url,
      ((s as Any).lines as Any[]).filter((l) => l.url).length,
    ],
    ['Decree 252/2026/NĐ-CP Art. 32(2)(b)', HOUSEHOLD_GAZETTE.nd252, 1],
    'on [18] only'
  );
  t.ok(
    /165\.900\.000/.test(
      ((s as Any).notes as Any[]).find((n) => n.key === 'afterReduction').words
        .vi
    ),
    'what is still due, in words'
  );
  t.end();
});

test('the year’s list and the card: 02/CNKD-TNCN-QTT, due 31/03, opened on its own', async (t) => {
  const cal = await householdReturnsCalendar(H, 2026, TODAY);
  const qtt = cal.entries.find((e) => e.form === '02/CNKD-TNCN-QTT');
  t.deepEqual(
    [qtt?.key, qtt?.due, qtt?.dueBasis],
    ['2026-qtt', '2027-03-31', 'Decree 68/2026 Art. 8(3)(c)'],
    'in the list'
  );
  const card = await householdReturnsCard(H, TODAY, '2026-qtt', true);
  t.deepEqual(
    [card.openedKey, card.opened, card.settlement?.form],
    ['2026-qtt', null, '02/CNKD-TNCN-QTT'],
    'opened from the card'
  );
  t.equal(
    card.settlement?.period.inProgress,
    true,
    'in December the year is still running'
  );
  const feb = await householdReturnsCard(H, '2027-02-15', undefined, true);
  t.equal(feb.openedKey, '2026-qtt', 'in February 2027 it is the next due');
  t.end();
});

test('the tool, and the years refused', async (t) => {
  const s = await read(H, 'get_household_income_settlement', { year: 2026 });
  t.equal(s.form, '02/CNKD-TNCN-QTT', 'the tool gives it');
  t.deepEqual(
    [
      await refusal(householdIncomeSettlement(H, 2025, TODAY)),
      await refusal(householdIncomeSettlement(H, 2028, '2028-02-15')),
    ],
    [
      'VALIDATION_ERROR/YEAR_NOT_IN_TABLE',
      'VALIDATION_ERROR/YEAR_NOT_IN_TABLE',
    ],
    '2025 and 2028 are not in the table'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Hộ Lớn 136: the 10 bn test                                          */
/* ------------------------------------------------------------------ */

test('Decree 398’s 10 bn: the crossing quarter pays the reductions back once (S2-2)', async (t) => {
  const L = await company('Hộ Lớn 136');
  t.equal((await status(L, 'taxableIncome', '2026-01-01')).status, 200);
  await item(L, 'Hàng Lớn 136', 'Bán buôn', '5111');
  t.equal((await groups(L, [['Bán buôn', 'goods']])).status, 200);
  await sale(L, '2026-02-10', 'Hàng Lớn 136', 6000);
  await sale(L, '2026-05-10', 'Hàng Lớn 136', 3000);
  await sale(L, '2026-08-10', 'Hàng Lớn 136', 2000);
  await sale(L, '2026-11-10', 'Hàng Lớn 136', 1000);
  const rows = [];
  for (const n of [1, 2, 3, 4]) {
    const x = await householdTax(
      L,
      ...(
        {
          1: ['2026-01-01', '2026-03-31'],
          2: ['2026-04-01', '2026-06-30'],
          3: ['2026-07-01', '2026-09-30'],
          4: ['2026-10-01', '2026-12-31'],
        } as Record<number, [string, string]>
      )[n]
    );
    rows.push([
      x.totals.pit,
      x.reduction!.amount,
      x.reduction!.net,
      x.reduction!.payBack,
      x.reduction!.applies,
      x.reduction!.lostOn,
      keys(x).filter((k: string) =>
        ['reduction398', 'reductionLost', 'reductionNone10bn'].includes(k)
      ),
    ]);
  }
  t.deepEqual(
    rows,
    [
      [M(30), M(9), M(21), null, true, null, ['reduction398']],
      [M(15), M(4.5), M(10.5), null, true, null, ['reduction398']],
      [
        M(10),
        M(-13.5),
        M(23.5),
        M(13.5),
        false,
        '2026-08-10',
        ['reductionLost'],
      ],
      [M(5), M(0), M(5), null, false, '2026-08-10', ['reductionNone10bn']],
    ],
    'Q3 pays back 13.5 m on form 03; Q4 says none, without the pay-back'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Hộ Về Dưới 136: back under 1 billion                                */
/* ------------------------------------------------------------------ */

test('back under 1 bn: the provisional PIT given back from 1 January, net of the 30 % taken', async (t) => {
  // Goods 1,100 m on 10/05 (over in Q2: 0.5 % × 1.1 bn = 5.5 m, 30 % off
  // 1.65 m); a 200 m return of revenue on 01/08 takes the year to 900 m:
  // Q3 gives back 5.5 m and the 1.65 m off it (−3.85 m), from 1 January.
  const V = await company('Hộ Về Dưới 136');
  t.equal((await status(V, 'taxableIncome', '2026-01-01')).status, 200);
  await item(V, 'Hàng Về 136', 'Bán hàng', '5111');
  t.equal((await groups(V, [['Bán hàng', 'goods']])).status, 200);
  await sale(V, '2026-05-10', 'Hàng Về 136', 1100);
  await journal(V, '2026-08-01', 'Giảm doanh thu', [
    ['5111', 200],
    ['131', -200],
  ]);
  const q3 = await householdTax(V, '2026-07-01', '2026-09-30');
  t.deepEqual(
    [
      q3.flags.backUnder,
      q3.totals.pit,
      q3.reduction?.amount,
      q3.reduction?.net,
      q3.pitSpan,
    ],
    [
      true,
      M(-5.5),
      M(-1.65),
      M(-3.85),
      { from: '2026-01-01', to: '2026-09-30' },
    ],
    'Q3: −5.5 m, the 1.65 m off it given back too, from 1 January'
  );
  const r = (await householdReturn(V, { quarter: '2026-Q3' }, TODAY)) as Any;
  t.deepEqual(
    [r.form, r.totals.due.pit, r.reduction?.amount, r.reduction?.net],
    ['01/CNKD', M(-5.5), M(-1.65), M(-3.85)],
    '01/CNKD gives it back the same way'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Hộ Đổi 136: the status rules                                        */
/* ------------------------------------------------------------------ */

test('the status rules: over 3 bn ends PIT on revenue; the income method stays 2 years (Art. 4(5)(d))', async (t) => {
  const D = await company('Hộ Đổi 136', '2025-01-01', '2025-12-31');
  t.equal(
    (await status(D, 'revenuePercent', '2025-01-01')).status,
    200,
    'PIT on revenue from 2025'
  );
  await journal(D, '2025-06-01', 'Doanh thu 2025', [
    ['1111', 3500],
    ['5111', -3500],
  ]);
  const card = await householdTax(D, '2026-01-01', '2026-03-31');
  t.deepEqual(
    [
      card.flags.mustSwitch,
      card.flags.overLimit,
      card.mustSwitch?.year,
      keys(card).includes('mustSwitch'),
      /Settings/.test(card.mustSwitch?.words.en ?? ''),
      /Settings/.test(card.mustSwitch?.factWords.en ?? ''),
    ],
    [true, false, 2025, true, true, false],
    'mustSwitch: said, with the way out for the owner only'
  );
  const ended = await status(D, 'revenuePercent', '2026-01-01');
  t.deepEqual(
    [ended.status >= 400, ended.payload.details?.reason],
    [true, 'REVENUE_METHOD_ENDED'],
    `PIT on revenue from 2026 refused (${ended.payload.error})`
  );
  t.ok(
    /3\.500\.000\.000/.test(ended.payload.details?.words?.vi ?? '') &&
      /Art\. 4\(5\)\(d\)/.test(ended.payload.error),
    'it names the year’s revenue and the article'
  );
  t.equal(
    (await status(D, 'taxableIncome', '2026-01-01')).status,
    200,
    'the income method from 2026'
  );
  const locked = await status(D, 'revenuePercent', '2027-12-31');
  t.deepEqual(
    [
      locked.payload.details?.reason,
      locked.payload.details?.freeFrom,
      /2028/.test(locked.payload.details?.words?.vi ?? ''),
    ],
    ['INCOME_METHOD_LOCKED', '2028-01-01', true],
    `the last day of the second year: refused (${locked.payload.error})`
  );
  const back = await status(D, 'revenuePercent', '2026-03-01');
  t.equal(
    back.payload.details?.reason,
    'INCOME_METHOD_LOCKED',
    'a row back inside the lock: refused'
  );
  t.equal(
    (await status(D, 'revenuePercent', '2028-01-01')).status,
    200,
    'from 1 January of the third year: allowed'
  );
  t.equal(
    (await status(D, 'notSubject', '2026-06-01')).status,
    200,
    'not subject inside the lock: allowed (L-3 locks leaving for PIT on revenue only)'
  );
  t.end();
});

test('the status rules at exactly 3 bn: PIT on revenue may go on (over 3 bn ends it, not 3 bn)', async (t) => {
  const D = await company('Hộ Ba Tỷ 136', '2025-01-01', '2025-12-31');
  t.equal((await status(D, 'revenuePercent', '2025-01-01')).status, 200);
  await journal(D, '2025-06-01', 'Doanh thu 2025', [
    ['1111', 3000],
    ['5111', -3000],
  ]);
  const card = await householdTax(D, '2026-01-01', '2026-03-31');
  t.deepEqual(
    [card.flags.mustSwitch, card.mustSwitch],
    [false, null],
    '3 bn: no mustSwitch'
  );
  t.equal(
    (await status(D, 'revenuePercent', '2026-01-01')).status,
    200,
    '3 bn: PIT on revenue from 2026 allowed'
  );
  t.end();
});

test('the lock holds through "not subject" (verifier v3 S3-1)', async (t) => {
  // 2025 on revenue at 2 bn (no "must switch"); the income method from
  // 2026; "not subject" from 01/06 is allowed (L-3), but PIT on revenue
  // after it is still inside the method's two years.
  const N = await company('Hộ Nghỉ 136', '2025-01-01', '2025-12-31');
  t.equal((await status(N, 'revenuePercent', '2025-01-01')).status, 200);
  await journal(N, '2025-06-01', 'Doanh thu 2025', [
    ['1111', 2000],
    ['5111', -2000],
  ]);
  t.equal((await status(N, 'taxableIncome', '2026-01-01')).status, 200);
  t.equal((await status(N, 'notSubject', '2026-06-01')).status, 200);
  const hop = await status(N, 'revenuePercent', '2026-07-01');
  t.deepEqual(
    [hop.payload.details?.reason, hop.payload.details?.freeFrom],
    ['INCOME_METHOD_LOCKED', '2028-01-01'],
    'not subject, then PIT on revenue: still locked'
  );
  t.equal(
    (await status(N, 'revenuePercent', '2028-01-01')).status,
    200,
    'free from the third year'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Hộ Lỗ 136: a mixed year with a loss, stock in Section B             */
/* ------------------------------------------------------------------ */

test('vn8: overpaid 24,500 on a loss: offset, not refunded; [21]–[24] not offered', async (t) => {
  const X = await company('Hộ Lỗ Nhỏ 136');
  t.equal((await status(X, 'revenuePercent', '2026-01-01')).status, 200);
  await item(X, 'Sửa Lỗ Nhỏ 136', 'Sửa chữa', '5113');
  t.equal((await groups(X, [['Sửa chữa', 'services']])).status, 200);
  await sale(X, '2026-02-10', 'Sửa Lỗ Nhỏ 136', 1001.75);
  await journal(X, '2026-03-10', 'Thuê ngoài', [
    ['6422', 1100],
    ['331', -1100],
  ]);
  t.equal((await status(X, 'taxableIncome', '2026-07-01')).status, 200);
  const s = (await householdIncomeSettlement(X, 2026, TODAY)) as Any;
  t.deepEqual(
    codes(s, ['13', '15', '17', '18', '20']),
    [M(0), '24500.00', M(0), M(0), '24500.00'],
    'a loss: [13] 0; [15] Q1’s 2 % × 1.75 m less 30 % = 24,500, all overpaid'
  );
  t.deepEqual(
    [s.offset?.amount, s.offset?.on, s.offset?.basis, s.offset?.url],
    [
      '24500.00',
      '20',
      'Decree 252/2026/NĐ-CP Art. 29(4)(b)',
      HOUSEHOLD_GAZETTE.nd252,
    ],
    '50,000 or less: offset, on [20]'
  );
  const w = (s.notes as Any[]).find((n) => n.key === 'smallOverpaid')?.words;
  t.deepEqual(
    [
      keys(s).includes('refundOwner'),
      !!w &&
        w.vi.includes('24.500 đồng') &&
        w.vi.includes('Nghị định 252/2026/NĐ-CP Điều 29 khoản 4 điểm b') &&
        w.en.includes('[21]–[24]'),
    ],
    [false, true],
    'said with the amount and the article, in place of “[21]–[24] are yours”'
  );
  t.ok(
    s.offset.template.en.includes('overpaid by {amount} đồng') &&
      s.offset.template.vi.includes('Điều 29 khoản 4 điểm b') &&
      !s.offset.template.pl.includes('{basis}'),
    'Product/UX ask 2 S3-1: the template leaves {amount} to the page'
  );
  t.end();
});

test('a mixed year with a loss: [11] negative, [13] 0, [20] overpaid; Section B; not an income year', async (t) => {
  const X = await company('Hộ Lỗ 136');
  t.equal((await status(X, 'revenuePercent', '2026-01-01')).status, 200);
  await item(X, 'Sửa Lỗ 136', 'Sửa chữa', '5113');
  t.equal((await groups(X, [['Sửa chữa', 'services']])).status, 200);
  await sale(X, '2026-02-10', 'Sửa Lỗ 136', 1200);
  await journal(X, '2026-03-10', 'Thuê ngoài', [
    ['6422', 1300],
    ['331', -1300],
  ]);
  const none = await householdIncomeSettlement(X, 2026, TODAY);
  t.deepEqual(
    [none.form, keys(none)],
    [null, ['notIncomeYear']],
    'PIT on revenue on 31/12: no settlement'
  );
  t.notOk(
    (await householdReturnsCalendar(X, 2026, TODAY)).entries.some(
      (e) => e.form === '02/CNKD-TNCN-QTT'
    ),
    'and none in the list'
  );
  t.equal((await status(X, 'taxableIncome', '2026-07-01')).status, 200);
  await X.singles.AccountingSettings!.setAndSync('enableInventory', true);
  await X.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Gạo Lỗ 136',
      rate: X.pesa(20000),
      trackItem: true,
      unit: 'Unit',
      incomeAccount: await leaf(X, '5111'),
      expenseAccount: await leaf(X, '632'),
    })
    .sync();
  for (const [type, date, quantity, rate] of [
    ['MaterialReceipt', '2026-08-01', 10, 20000],
    ['MaterialIssue', '2026-08-15', 4, 0],
  ] as const) {
    const d = X.doc.getNewDoc(ModelNameEnum.StockMovement, {
      movementType: type,
      date: new Date(`${date}T10:00:00`),
    });
    await d.append(
      'items',
      type === 'MaterialIssue'
        ? {
            item: 'Gạo Lỗ 136',
            fromLocation: 'Stores',
            quantity,
            rate,
            account: await leaf(X, '632'),
          }
        : { item: 'Gạo Lỗ 136', toLocation: 'Stores', quantity, rate }
    );
    await d.sync();
    await d.submit();
  }
  const s = await householdIncomeSettlement(X, 2026, '2027-01-10');
  t.deepEqual(
    codes(s, ['09', '10', '11', '13', '15', '17', '20']),
    [M(1200), M(1300.08), M(-100.08), M(0), M(2.8), M(0), M(2.8)],
    'a loss: [13] 0; [15] Q1’s PIT on revenue (2 % × 200 m less 30 %) is overpaid'
  );
  t.deepEqual(
    keys(s).filter((k: string) =>
      ['mixedYear', 'loss', 'overAfterReduction', 'reduction398'].includes(k)
    ),
    ['mixedYear', 'loss'],
    'the mixed year and the loss are said; no 30 % on a 0'
  );
  t.deepEqual(
    [(s as Any).offset, keys(s).includes('refundOwner')],
    [null, true],
    'vn8: 2.8 m overpaid is over 50,000: refunded or offset as the owner chooses'
  );
  t.deepEqual(
    (s as Any).sectionB.rows.map((r: Any) => [
      r.item,
      r.opening,
      r.in,
      r.out,
      r.closing,
    ]),
    [['Gạo Lỗ 136', '0.00', '200000.00', '80000.00', '120000.00']],
    'Section B: the rice over the year'
  );
  t.deepEqual(
    [
      /stock ledger/.test((s as Any).sectionB.note?.en ?? ''),
      (s as Any).sectionB.ledgerOnly,
    ],
    [true, null],
    'task hh6: the stock-ledger note, always; items listed: nothing more'
  );
  t.ok(
    ((s as Any).checks as Any[]).every((c) => c.ties),
    'every check ties'
  );
  t.end();
});

test('task hh6 item 6 (hh4 follow-up 7): stock kept by journal entries only', async (t) => {
  const J = await company('Hộ Sổ Tay 136');
  t.equal((await status(J, 'taxableIncome', '2026-01-01')).status, 200);
  await item(J, 'Bán Sổ Tay 136', 'Bán hàng', '5111');
  t.equal((await groups(J, [['Bán hàng', 'goods']])).status, 200);
  await sale(J, '2026-02-10', 'Bán Sổ Tay 136', 500);
  const bare = (await householdIncomeSettlement(J, 2026, '2027-01-10')) as Any;
  t.deepEqual(
    [bare.sectionB.rows.length, bare.sectionB.ledgerOnly],
    [0, null],
    'no item and nothing on the stock accounts: no amount line'
  );
  // Goods bought by a journal entry straight to 1561: no item, no ledger.
  await journal(J, '2026-03-01', 'Hàng mua ghi tay (thử)', [
    ['1561', 80],
    ['1111', -80],
  ]);
  const s = (await householdIncomeSettlement(J, 2026, '2027-01-10')) as Any;
  t.deepEqual(
    [
      s.sectionB.rows.length,
      s.sectionB.ledgerOnly?.asOf,
      s.sectionB.ledgerOnly?.stockAccounts,
    ],
    [0, '2026-12-31', M(80)],
    'Section B: no item, but the stock accounts hold 80 m on 31/12'
  );
  t.deepEqual(
    [s.sectionB.ledgerOnly?.words.vi, s.sectionB.ledgerOnly?.words.en],
    [
      'Sổ kho không có mặt hàng nào, nhưng các tài khoản hàng tồn kho có số dư 80.000.000 đồng ngày 31/12/2026: hàng ghi bằng bút toán không được liệt kê.',
      'No items in the stock ledger, but the stock accounts hold 80,000,000 đồng on 31/12/2026: goods kept by journal entries aren’t listed.',
    ],
    'said in words, the amount grouped the language’s way'
  );
  t.ok(
    /1561/.test(s.sectionB.note?.vi ?? '') &&
      /S2c-HKD/.test(s.sectionB.note?.en ?? ''),
    'the note names 1561 and S2c-HKD'
  );
  const list = (await householdOpeningList(J, '2026-06-30')) as Any;
  const stock = (list.sections as Any[]).find((x) => x.key === 'stock');
  t.deepEqual(
    [
      stock.rows.length,
      stock.ledgerOnly?.stockAccounts,
      /30\/06\/2026/.test(stock.ledgerOnly?.words.vi ?? ''),
      /stock ledger/.test(stock.note?.en ?? ''),
    ],
    [0, M(80), true, true],
    '01/BK-HTK section I: the same note, and what the stock accounts hold'
  );
  t.equal(
    (list.sections as Any[]).find((x) => x.key === 'equipment').note,
    undefined,
    'not on the equipment section'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
