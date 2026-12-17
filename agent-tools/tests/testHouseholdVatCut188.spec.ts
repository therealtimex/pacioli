/**
 * Pacioli (#188, task vn12): a household's VAT with the temporary cut, for
 * the revenue its owner entered as invoiced with it (Decree 174/2025 Art.
 * 1(2)(b); agent-tools/householdVatCut.ts, householdVatCutOwner.ts).
 *
 * Synthetic (shared rule 9). **Hộ Giảm Thuế**: goods (VAT 1 %) and food
 * (3 %), in millions: Q1 300 + 100, Q2 300 + 100, Q3 200 + 100 (the year
 * passes 1 billion on 20/08), Q4 100 + 50.
 *
 * By hand, the full rate: Q3 carries the year, 1 % × 800 + 3 % × 300 = 17;
 * Q4 1 % × 100 + 3 % × 50 = 2.5. The cut is revenue × 20 % of the rate
 * (Form 01: 1 % → 0.8 %, 3 % → 2.4 %): Q1 goods 200 → 0.4, Q2 food 100 →
 * 0.6, Q3 goods 200 → 0.4 and food 50 → 0.3. So Q3 = 17 − 1.7 = 15.3.
 * Everything entered: 17 × 0.8 = 13.6 and 2.5 × 0.8 = 2.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { householdReturn } from 'agent-tools/householdReturns';
import { householdTax, householdTaxCard } from 'agent-tools/householdTax';
import {
  HOUSEHOLD_VAT_CUT_ROW,
  vatCutHistory,
  vatCutKindFor,
  vatCutPeriod,
} from 'agent-tools/householdVatCut';
import { setHouseholdVatCut } from 'agent-tools/householdVatCutOwner';
import { invokeAgentTool } from 'agent-tools/invoke';
import { listApproverActions } from 'agent-tools/selfApproval';
import {
  householdAmountWords,
  HOUSEHOLD_VAT_CUT_REFUSALS,
} from 'regional/vnHouseholdTax';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';

pinClock('2027-01-20T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-household-vat-cut-188-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 2027';

const opened: Fyo[] = [];

async function company(
  name: string,
  from = '2026-01-01',
  to = '2026-12-31',
  file = ':memory:'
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
  await setupInstance(file, options, fyo);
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

const TODAY = '2027-01-20';
/** The owner's save, as the page sends it (`seen`: the row it showed). */
const enter = (
  fyo: Fyo,
  period: string,
  lines: [string, number][],
  seen: string | null = null,
  today = TODAY
) =>
  setHouseholdVatCut(fyo, {
    period,
    seen,
    lines: lines.map(([sectorGroup, m]) => ({ sectorGroup, revenue: M(m) })),
    approverId: 'Chủ Hộ Thử',
    approverKind: 'human',
    reason: 'đã lập hóa đơn có giảm (thử)',
    today,
  });
const quarter = (fyo: Fyo, n: number) =>
  read(fyo, 'get_household_tax', { quarter: `2026-Q${n}` });
const keys = (x: Any) => (x.notes as Any[]).map((n) => n.key);
const words = (x: Any, key: string) =>
  (x.notes as Any[]).find((n) => n.key === key)?.words;
const vats = (x: Any) => (x.groups as Any[]).map((g) => [g.group, g.vat]);

async function household(
  name: string,
  sales: [string, string, number][],
  statuses: [string, string][] = [['revenuePercent', '2026-01-01']]
) {
  const fyo = await company(name);
  await item(fyo, 'Hàng', 'Bán hàng', '5111');
  await item(fyo, 'Ăn', 'Quán ăn', '5111');
  for (const [s, from] of statuses) await status(fyo, s, from);
  await groups(fyo, [
    ['Bán hàng', 'goods'],
    ['Quán ăn', 'production'],
  ]);
  for (const [day, what, m] of sales) await sale(fyo, day, what, m);
  return fyo;
}
const YEAR: [string, string, number][] = [
  ['2026-02-10', 'Hàng', 300],
  ['2026-03-10', 'Ăn', 100],
  ['2026-05-10', 'Hàng', 300],
  ['2026-06-10', 'Ăn', 100],
  ['2026-08-10', 'Hàng', 200],
  ['2026-08-20', 'Ăn', 100],
  ['2026-11-10', 'Hàng', 100],
  ['2026-12-10', 'Ăn', 50],
];

let b: Fyo;

test('the periods and how a household files', (t) => {
  t.deepEqual(
    ['2026-Q4', '2026-12', '2026-Q1', '2026-Q5', '2026', '2026-13'].map((k) =>
      vatCutPeriod(k)
    ),
    [
      {
        key: '2026-Q4',
        kind: 'quarter',
        from: '2026-10-01',
        to: '2026-12-31',
        due: '2027-01-31',
      },
      {
        key: '2026-12',
        kind: 'month',
        from: '2026-12-01',
        to: '2026-12-31',
        due: '2027-01-20',
      },
      {
        key: '2026-Q1',
        kind: 'quarter',
        from: '2026-01-01',
        to: '2026-03-31',
        due: '2026-04-30',
      },
      null,
      null,
      null,
    ],
    'the days and the due dates'
  );
  const p = getTestFyo();
  t.deepEqual(
    [50_000_000_000, 50_000_000_001].map((n) => vatCutKindFor(p.pesa(n))),
    ['quarter', 'month'],
    'by month only over 50 billion last year'
  );
  for (const [k, w] of Object.entries(HOUSEHOLD_VAT_CUT_REFUSALS))
    t.ok(w.en && w.vi && w.pl, `${k}: in three languages`);
  t.end();
});

test('nothing entered: every figure at the full rate, with the same words', async (t) => {
  b = await household('Hộ Giảm Thuế (thử)', YEAR);
  const [q3, q4] = [await quarter(b, 3), await quarter(b, 4)];
  t.deepEqual(
    [q3.totals.vat, vats(q3), q4.totals.vat],
    [
      M(17),
      [
        ['goods', M(8)],
        ['production', M(9)],
      ],
      M(2.5),
    ],
    'Q3 17 m, Q4 2.5 m'
  );
  t.deepEqual(
    [
      keys(q3).filter((k: string) => k.startsWith('vatCut')),
      q3.groups[0].vatFull,
    ],
    [['vatCut'], undefined],
    'only the full-rate note'
  );
  t.deepEqual(
    [q3.vatCut.full, q3.vatCut.cut, q3.vatCut.net, q3.vatCut.lines],
    [M(17), M(0), M(17), []],
    'no cut'
  );
  t.equal(
    ((await householdReturn(b, { quarter: '2026-Q3' })) as Any).vatCut,
    null,
    'no Form 01'
  );
  t.equal(
    (await householdTax(b, '2027-01-01', '2027-03-31')).vatCut,
    null,
    '2027: no cut at all'
  );
  t.end();
});

test('the quarter the year passes 1 billion counts the earlier quarters too', async (t) => {
  await enter(b, '2026-Q1', [['goods', 200]]);
  await enter(b, '2026-Q3', [
    ['goods', 200],
    ['production', 50],
  ]);
  let q3 = await quarter(b, 3);
  t.equal(q3.totals.vat, M(15.9), '17 − 0.4 − 0.4 − 0.3');
  t.deepEqual(q3.vatCut.missing, ['2026-Q2'], 'Q2: nothing entered');
  t.ok(/Q2 2026/.test(words(q3, 'vatCutMissing')?.en), 'and said');
  await enter(b, '2026-Q2', [['production', 100]]);
  q3 = await quarter(b, 3);
  t.deepEqual(
    [q3.totals.vat, vats(q3), q3.vatCut.full, q3.vatCut.cut, q3.vatCut.missing],
    [
      M(15.3),
      [
        ['goods', M(7.2)],
        ['production', M(8.1)],
      ],
      M(17),
      M(1.7),
      [],
    ],
    '17 − 1.7 = 15.3'
  );
  t.deepEqual(
    (q3.groups as Any[]).map((g) => [g.vatFull, g.vatCut]),
    [
      [M(8), M(0.8)],
      [M(9), M(0.9)],
    ],
    'each group: the full VAT and what comes off'
  );
  const full = await household('Hộ Không Nhập (thử)', YEAR);
  const same = await quarter(full, 3);
  t.deepEqual(
    [q3.totals.pit, q3.yearToDate, q3.reduction, q3.allowance.used],
    [same.totals.pit, same.yearToDate, same.reduction, same.allowance.used],
    'PIT, the threshold, the year’s revenue and the allowance: unchanged'
  );
  t.notOk(keys(q3).includes('vatCut'), 'no longer said to be at the full rate');
  const w = words(q3, 'vatCutEntered');
  t.ok(
    /17,000,000/.test(w?.en.replace(/\./g, ',')) &&
      /1[.,]700[.,]000/.test(w?.en),
    w?.en
  );
  t.ok(
    /hasn’t checked which sales can have the cut/.test(w?.en),
    'never says a sale is eligible'
  );
  const q4 = await quarter(b, 4);
  t.deepEqual(
    [q4.totals.vat, q4.vatCut.missing],
    [M(2.5), ['2026-Q4']],
    'Q4: its own quarter only'
  );
  for (const n of [1, 2])
    t.equal(
      (await quarter(b, n)).totals.vat,
      M(0),
      `Q${n}: no VAT yet, so nothing comes off`
    );
  t.end();
});

test('01/CNKD, Form 01 and the book say the same', async (t) => {
  const r = (await householdReturn(b, { quarter: '2026-Q3' })) as Any;
  t.deepEqual(
    [
      r.rows.map((x: Any) => [x.row, x.cells.vat]),
      r.totals.total.vat,
      r.totals.exempted.vat,
      r.totals.due.vat,
    ],
    [
      [
        ['1.1', M(7.2)],
        ['1.4', M(8.1)],
      ],
      M(15.3),
      M(0),
      M(15.3),
    ],
    '[14] after the cut; nothing in [19]'
  );
  t.ok(
    /Pacioli’s reading until an accountant/.test(words(r, 'vatCutColumn')?.en),
    'a reading, said'
  );
  t.deepEqual(
    [
      r.vatCut.rows.map((x: Any) => [
        x.group,
        x.revenue,
        x.percent,
        x.percentAfter,
        x.cut,
      ]),
      r.vatCut.totals,
      r.vatCut.periods,
    ],
    [
      [
        ['goods', M(400), '1', '0.8', M(0.8)],
        ['production', M(150), '3', '2.4', M(0.9)],
      ],
      { revenue: M(550), cut: M(1.7) },
      ['2026-Q1', '2026-Q2', '2026-Q3'],
    ],
    'Form 01: (3) × [(4) − (5)] = (6), the year so far'
  );
  const book = async (fromDate: string, toDate: string) => {
    const x = await read(b, 'get_accounting_book', {
      book: 'VN-S2a-HKD',
      fromDate,
      toDate,
    });
    return (x.sections as Any[]).flatMap((s) => s.rows as Any[]);
  };
  const of = (rows: Any[], kind: string) =>
    rows.filter((x) => x.kind === kind).map((x) => x.cells.amount);
  const s2a = await book('2026-07-01', '2026-09-30');
  t.deepEqual(
    [
      'groupVat',
      'groupVatCutOff',
      'payableVat',
      'payableVatFull',
      'payableVatCutOff',
      'payableVatCut',
      'payableVatCutRest',
    ].map((k) => of(s2a, k).length),
    [2, 2, 1, 1, 1, 0, 0],
    'S2a: the VAT, the full VAT and the cut are rows'
  );
  t.deepEqual(
    ['payableVat', 'payableVatFull', 'payableVatCutOff'].map((k) =>
      Number(String(of(s2a, k)[0]).replace(/,/g, ''))
    ),
    [15_300_000, 17_000_000, 1_700_000],
    'S2a: 17 − 1.7 = 15.3 m'
  );
  // September alone: a quarter's amount can't be split.
  const sept = await householdTax(
    b,
    '2026-09-01',
    '2026-09-30',
    'fromDate',
    TODAY
  );
  t.deepEqual(
    [sept.vatCut?.cut, sept.vatCut?.partDates],
    [M(0), ['2026-Q3']],
    'one month of the quarter: the full rate'
  );
  const aug = await householdTax(
    b,
    '2026-08-01',
    '2026-08-31',
    'fromDate',
    TODAY
  );
  t.deepEqual(
    [
      aug.totals.vat,
      aug.vatCut?.partDates,
      keys(aug).filter((k) => k.startsWith('vatCut')),
    ],
    [M(16), ['2026-Q3'], ['vatCutEntered', 'vatCutPartDates']],
    'August passes 1 billion: Q1 and Q2 come off whole, Q3’s can’t yet'
  );
  t.end();
});

test('what a save refuses, with nothing changed', async (t) => {
  const before = (await vatCutHistory(b, 2026)).length;
  const no = async (p: Promise<unknown>, reason: string, re?: RegExp) => {
    try {
      await p;
      t.fail(`${reason}: not refused`);
    } catch (e) {
      const x = e as Any;
      t.equal(x.details?.reason, reason, `${reason}: ${String(x.message)}`);
      if (re) t.ok(re.test(x.message), `${reason}: the words`);
    }
  };
  await no(
    enter(b, '2026-Q4', [['goods', 101]]),
    'VAT_CUT_OVER_REVENUE',
    /101[.,]000[.,]000.*100[.,]000[.,]000.*998,000/
  );
  await no(enter(b, '2026-Q4', [['services', 1]]), 'VAT_CUT_NO_REVENUE');
  await no(
    enter(b, '2027-Q1', [['goods', 1]]),
    'VAT_CUT_ENDED',
    /31\/12\/2026/
  );
  await no(
    enter(b, '2026-Q4', [['goods', 1]], null, '2026-09-30'),
    'VAT_CUT_NOT_STARTED'
  );
  await no(enter(b, '2026-12', [['goods', 1]]), 'VAT_CUT_FILES_QUARTERLY');
  await no(enter(b, '2026-Q4', [['agents', 1]]), 'VAT_CUT_GROUP');
  await no(
    enter(b, '2026-Q4', [
      ['goods', 1],
      ['goods', 2],
    ]),
    'VAT_CUT_GROUP_TWICE'
  );
  await no(enter(b, 'Q4', []), 'VAT_CUT_NOT_A_PERIOD');
  t.equal((await vatCutHistory(b, 2026)).length, before, 'no row added');
  t.ok(
    /not an agent tool/.test(
      await invokeAgentTool(b, 'set_household_vat_cut', {}).then(
        () => '',
        (e: Any) => String(e.message)
      )
    ),
    'agents can’t enter it'
  );
  t.end();
});

test('a save names what the page showed; taken back, the full rate again', async (t) => {
  const first = await enter(b, '2026-Q4', [['goods', 60]]);
  t.ok(first.changed && first.actionId, 'recorded');
  t.equal((await quarter(b, 4)).totals.vat, M(2.38), '2.5 − 60 × 0.2 %');
  const row = (await vatCutHistory(b, 2026)).pop()!;
  const late = await enter(b, '2026-Q4', [['goods', 100]]).then(
    () => null,
    (e: Any) => e
  );
  t.deepEqual(
    [late?.code, late?.details.reason, late?.details.entered.name],
    ['CONFLICT', 'VAT_CUT_ENTERED_MEANWHILE', row.name],
    'another page’s amount: refused, and shown'
  );
  t.ok(/60[.,]000[.,]000/.test(late?.message), late?.message);
  t.deepEqual(
    await enter(b, '2026-Q4', [['goods', 60]]),
    { period: '2026-Q4', changed: false, actionId: null },
    'the same again: nothing recorded'
  );
  await enter(
    b,
    '2026-Q4',
    [
      ['goods', 100],
      ['production', 50],
    ],
    row.name
  );
  t.equal((await quarter(b, 4)).totals.vat, M(2), 'all of it: 2.5 × 0.8');
  const now = (await vatCutHistory(b, 2026)).pop()!;
  await enter(b, '2026-Q4', [], now.name);
  const q4 = await quarter(b, 4);
  t.deepEqual(
    [q4.totals.vat, keys(q4).includes('vatCut')],
    [M(2.5), true],
    'taken back: the full rate and its words'
  );
  t.equal(
    (await vatCutHistory(b, 2026)).filter((r) => r.period === '2026-Q4').length,
    3,
    'three rows, none overwritten'
  );
  const acts = (await listApproverActions(b, 50)).filter(
    (a: Any) => a.action === 'set_household_vat_cut'
  );
  t.equal(acts.length, 6, 'one approver action each');
  t.end();
});

test('the settings call and the page’s card', async (t) => {
  const card = (await householdTaxCard(b, TODAY, '2026-Q4')) as Any;
  const p = card.vatCut.periods[0];
  t.deepEqual(
    [
      card.vatCut.kind,
      p.key,
      p.late,
      p.enteredBy,
      p.groups.map((g: Any) => [
        g.group,
        g.vatPercent,
        g.vatPercentAfter,
        g.revenue,
        g.entered,
      ]),
    ],
    [
      'quarter',
      '2026-Q4',
      false,
      null,
      [
        ['goods', '1', '0.8', M(100), null],
        ['production', '3', '2.4', M(50), null],
      ],
    ],
    'the quarter, each group with revenue'
  );
  const out = await approve(b, {
    householdVatCut: {
      period: '2026-Q4',
      seen: p.seen,
      lines: [{ sectorGroup: 'goods', revenue: '100000000' }],
    },
  });
  t.deepEqual(
    [
      out.payload.householdVatCutRequest.changed,
      out.payload.householdVatCutRequest.period,
    ],
    [true, '2026-Q4'],
    'POST settings householdVatCut'
  );
  const q3 = ((await householdTaxCard(b, TODAY, '2026-Q3')) as Any).vatCut
    .periods[2];
  t.deepEqual(
    [q3.late, q3.enteredBy, q3.groups[0].entered],
    [true, 'Chủ Hộ Thử', M(200)],
    'Q3 was due on 31/10: late, and still open in 2027'
  );
  t.ok(
    (
      await enter(
        b,
        '2026-Q3',
        [
          ['goods', 150],
          ['production', 50],
        ],
        q3.seen
      )
    ).changed,
    'changed in 2027'
  );
  t.equal((await quarter(b, 3)).totals.vat, M(15.4), 'for an adjusted return');
  const running = (await householdTaxCard(b, '2026-12-01', '2026-Q4')) as Any;
  t.deepEqual(
    running.vatCut.periods[0].groups.map((g: Any) => [g.group, g.revenue]),
    [['goods', M(100)]],
    'a quarter in progress: the revenue so far'
  );
  t.equal(running.tax.totals.vat, M(0.8), 'and its VAT so far, after the cut');
  t.equal(
    ((await householdTaxCard(b, '2027-02-01', '2027-Q1')) as Any).vatCut,
    null,
    '2027: nothing to enter'
  );
  t.end();
});

test('the books change after: back to the full rate, with how much and why', async (t) => {
  const f = await household('Hộ Trả Hàng (thử)', [
    ['2026-02-10', 'Hàng', 900],
    ['2026-08-10', 'Hàng', 300],
    ['2026-11-10', 'Hàng', 100],
  ]);
  await enter(f, '2026-Q3', [['goods', 300]]);
  await enter(f, '2026-Q4', [['goods', 100]]);
  t.deepEqual(
    [(await quarter(f, 3)).totals.vat, (await quarter(f, 4)).totals.vat],
    [M(11.4), M(0.8)],
    '12 − 0.6; 1 − 0.2'
  );
  await sale(f, '2026-12-05', 'Hàng', -40);
  const q4 = await quarter(f, 4);
  t.deepEqual(
    [
      q4.totals.vat,
      q4.vatCut.lines,
      q4.vatCut.dropped.map((l: Any) => [
        l.period,
        l.group,
        l.entered,
        l.revenue,
        l.cut,
      ]),
    ],
    [M(0.6), [], [['2026-Q4', 'goods', M(100), M(60), M(0.2)]]],
    '60 m left: 1 % of it, the cut no longer counts'
  );
  const w = words(q4, 'vatCutDropped')?.en;
  t.ok(
    /is 200[.,]000 higher/.test(w) &&
      /Q4 2026/.test(w) &&
      /60[.,]000[.,]000/.test(w),
    w
  );
  t.ok(
    keys(await householdReturn(f, { quarter: '2026-Q4' })).includes(
      'vatCutDropped'
    ),
    'on the return too'
  );
  t.equal((await quarter(f, 3)).totals.vat, M(11.4), 'Q3 is untouched');
  t.end();
});

test('an earlier quarter changes after it was counted in the crossing quarter: that notice names it', async (t) => {
  const f = await household('Hộ Sửa Quý Một (thử)', [
    ['2026-02-10', 'Hàng', 900],
    ['2026-08-10', 'Hàng', 300],
  ]);
  await enter(f, '2026-Q1', [['goods', 900]]);
  t.equal((await quarter(f, 3)).totals.vat, M(10.2), '12 − 1.8');
  await sale(f, '2026-03-05', 'Hàng', -100);
  const q3 = await quarter(f, 3);
  t.deepEqual(
    [
      q3.totals.vat,
      q3.vatCut.dropped.map((l: Any) => [
        l.period,
        l.entered,
        l.revenue,
        l.cut,
      ]),
    ],
    [M(11), [['2026-Q1', M(900), M(800), M(1.8)]]],
    'still over 1 billion: 1 % of 1,100 m, nothing off'
  );
  const r = (await householdReturn(f, { quarter: '2026-Q3' })) as Any;
  for (const [where, x] of [
    ['the tax card', q3],
    ['01/CNKD', r],
  ] as const) {
    const w = words(x, 'vatCutDropped')?.en;
    t.ok(
      /is 1[.,]800[.,]000 higher/.test(w) && /Q1 2026/.test(w),
      `${where}: ${String(w)}`
    );
  }
  t.equal(r.totals.due.vat, M(11), 'and the return’s figure is the full one');
  await enter(f, '2026-Q3', [['goods', 300]]);
  t.deepEqual(
    await bookVat(f, '2026-07-01', '2026-09-30'),
    [10_400_000, 11_000_000, 600_000, 1],
    'S2a: Q3’s 0.6 off, and a row says the rest is at the full rate'
  );
  t.end();
});

/** S2a over these days: to pay, the full VAT, the cut, rows on the rest. */
async function bookVat(x: Fyo, fromDate: string, toDate: string) {
  const out = await read(x, 'get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate,
    toDate,
  });
  const rows = (out.sections as Any[]).flatMap((s) => s.rows as Any[]);
  const amount = (kind: string) =>
    Number(
      String(rows.find((r) => r.kind === kind)?.cells.amount ?? 'NaN').replace(
        /,/g,
        ''
      )
    );
  return [
    ...['payableVat', 'payableVatFull', 'payableVatCutOff'].map(amount),
    rows.filter((r) => r.kind === 'payableVatCutRest').length,
  ];
}

test('verifier v9 S2: the tax status changes inside a quarter: the book can’t take that quarter’s cut off, and a row says so', async (t) => {
  const f = await household(
    'Hộ Đổi Diện Giữa Quý (thử)',
    [
      ['2026-02-10', 'Hàng', 450],
      ['2026-05-10', 'Hàng', 450],
      ['2026-08-20', 'Hàng', 190],
    ],
    [
      ['notSubject', '2026-01-01'],
      ['revenuePercent', '2026-08-15'],
    ]
  );
  for (const [p, m] of [
    ['2026-Q1', 450],
    ['2026-Q2', 450],
    ['2026-Q3', 190],
  ] as const)
    await enter(f, p, [['goods', m]]);
  t.equal((await quarter(f, 3)).totals.vat, M(8.72), '10.9 − 2.18: the card');
  t.deepEqual(
    await bookVat(f, '2026-08-15', '2026-09-30'),
    [9_100_000, 10_900_000, 1_800_000, 1],
    'S2a from 15/08: Q3’s 0.38 not taken off, said in a row'
  );
  t.deepEqual(
    await bookVat(f, '2026-07-01', '2026-09-30'),
    [8_720_000, 10_900_000, 2_180_000, 0],
    'the whole quarter: all of it off, no such row'
  );
  t.end();
});

test('verifier v9 S3: a running quarter: a sale dated later doesn’t count yet', async (t) => {
  const f = await household('Hộ Bán Ngày Sau (thử)', [
    ['2026-02-10', 'Hàng', 1200],
    ['2026-11-10', 'Hàng', 100],
    ['2026-12-10', 'Hàng', 100],
  ]);
  const no = await enter(
    f,
    '2026-Q4',
    [['goods', 150]],
    null,
    '2026-11-20'
  ).then(
    () => null,
    (e: Any) => e
  );
  t.deepEqual(
    [no?.details.reason, no?.details.revenue],
    ['VAT_CUT_OVER_REVENUE', M(100)],
    'on 20/11 the books hold 100 m, not 200'
  );
  await enter(f, '2026-Q4', [['goods', 150]], null, '2026-12-20');
  t.equal((await quarter(f, 4)).totals.vat, M(1.7), 'on 20/12: 2 − 0.3');
  t.end();
});

test('a running quarter as of an earlier day: not taken off there, and said; its return takes it off', async (t) => {
  const f = await household('Hộ Xem Ngày Trước (thử)', [
    ['2026-02-10', 'Hàng', 1200],
    ['2026-11-10', 'Hàng', 100],
  ]);
  const now = '2026-12-20';
  await enter(f, '2026-Q4', [['goods', 100]], null, now);
  const before = await householdTax(
    f,
    '2026-10-01',
    '2026-12-10',
    'fromDate',
    now
  );
  t.deepEqual(
    [before.totals.vat, before.vatCut?.cut, before.vatCut?.partDates],
    [M(1), M(0), ['2026-Q4']],
    'to 10/12: the full rate'
  );
  t.ok(
    /Q4 2026 isn’t taken off here/.test(words(before, 'vatCutPartDates')?.en),
    words(before, 'vatCutPartDates')?.en
  );
  const r = (await householdReturn(f, { quarter: '2026-Q4' }, now)) as Any;
  t.deepEqual(
    [r.totals.due.vat, keys(r).includes('vatCutPartDates')],
    [M(0.8), false],
    '01/CNKD for the quarter: 1 − 0.2'
  );
  t.end();
});

test('Product/UX 188a S2-1: not subject to VAT until 1 July, over 1 billion in August: the earlier quarters are entered from Q3', async (t) => {
  const f = await household('Hộ Mới Chịu Thuế (thử)', YEAR, [
    ['notSubject', '2026-01-01'],
    ['revenuePercent', '2026-07-01'],
  ]);
  const entry = async (q: string, today = TODAY) =>
    ((await householdTaxCard(f, today, q)) as Any).vatCut;
  const q3 = await entry('2026-Q3');
  t.deepEqual(
    q3.periods.map((p: Any) => [
      p.key,
      p.due,
      p.returnWords.en,
      p.late,
      p.beforeVat,
      p.groups.map((g: Any) => g.revenue),
    ]),
    [
      ['2026-Q1', '2026-10-31', 'Q3 2026', true, true, [M(300), M(100)]],
      ['2026-Q2', '2026-10-31', 'Q3 2026', true, true, [M(300), M(100)]],
      ['2026-Q3', '2026-10-31', 'Q3 2026', true, false, [M(200), M(100)]],
    ],
    'every quarter this VAT covers; Q3’s return carries them, so its due date'
  );
  t.deepEqual(
    (await entry('2026-Q3', '2026-10-20')).periods.map((p: Any) => p.late),
    [false, false, false],
    'before 31/10 none is late, Q1 neither'
  );
  t.deepEqual(
    (await entry('2026-Q4')).periods.map((p: Any) => p.key),
    ['2026-Q4'],
    'Q4: its own only'
  );
  t.equal((await quarter(f, 3)).totals.vat, M(17), 'before: the full rate');
  const no = await enter(f, '2026-Q1', [['goods', 301]]).then(
    () => null,
    (e: Any) => e
  );
  t.equal(no?.details.reason, 'VAT_CUT_OVER_REVENUE', 'still refused over it');
  await enter(f, '2026-Q1', [['goods', 200]]);
  t.equal((await quarter(f, 3)).totals.vat, M(16.6), '17 − 200 × 0.2 %');
  const under = await household('Hộ Chưa Tới Một Tỷ (thử)', [
    ['2026-02-10', 'Hàng', 300],
  ]);
  t.deepEqual(
    (
      (await householdTaxCard(under, TODAY, '2026-Q1')) as Any
    ).vatCut.periods.map((p: Any) => [p.key, p.late]),
    [['2026-Q1', false]],
    'under 1 billion: no return has VAT, so nothing is late'
  );
  t.end();
});

test('Product/UX 188a S3-4: amounts in the words as each language writes them, vi as before', async (t) => {
  t.deepEqual(
    ['1234567.00', '-200000', '999', '0'].map((v) => householdAmountWords(v)),
    [
      { en: '1,234,567', vi: '1.234.567', pl: '1\u00a0234\u00a0567' },
      { en: '−200,000', vi: '−200.000', pl: '−200\u00a0000' },
      { en: '999', vi: '999', pl: '999' },
      { en: '0', vi: '0', pl: '0' },
    ],
    'the shared helper'
  );
  const q3 = words(await quarter(b, 3), 'vatCutEntered');
  t.ok(
    /17,000,000 at the full rate, less 1,600,000/.test(q3.en) &&
      /17\.000\.000 theo tỷ lệ đầy đủ, trừ 1\.600\.000/.test(q3.vi) &&
      /17\u00a0000\u00a0000/.test(q3.pl),
    q3.en
  );
  const left = words(
    await householdReturn(b, { quarter: '2026-Q3' }),
    'allowanceLeft'
  );
  t.equal(
    left.vi,
    'Bạn còn được tiếp tục trừ 0 đồng vào doanh thu tính thuế TNCN của kỳ tiếp theo.',
    'an older note: its vi words unchanged'
  );
  for (const [l, re] of [
    ['en', /\d\.\d{3}/],
    ['pl', /\d[.,]\d{3}/],
  ] as const)
    for (const n of [
      ...(await quarter(b, 3)).notes,
      ...((await householdReturn(b, { quarter: '2026-Q3' })) as Any).notes,
    ])
      t.notOk(re.test(n.words[l]), `${l}, ${n.key as string}`);
  t.end();
});

test('under 1 billion again: what comes back is the VAT after the cut', async (t) => {
  const u = await household('Hộ Xuống Dưới (thử)', [
    ['2026-02-10', 'Hàng', 1100],
    ['2026-05-10', 'Hàng', 50],
  ]);
  await enter(u, '2026-Q1', [['goods', 1000]]);
  t.equal((await quarter(u, 1)).totals.vat, M(9), '11 − 2');
  await sale(u, '2026-06-10', 'Hàng', -250);
  const q2 = await quarter(u, 2);
  t.deepEqual(
    [q2.totals.vat, q2.vatCut.full, q2.vatCut.cut],
    [M(-9), M(-11), M(-2)],
    '9 comes back, not 11'
  );
  t.deepEqual(
    keys(q2).filter((k: string) => k.startsWith('vatCut')),
    ['vatCutEnteredBack'],
    'and it says so'
  );
  const year = (await householdReturn(u, { year: 2026 })) as Any;
  t.equal(year.givenBack.vat, M(9), 'the year’s notice: the same 9');
  t.ok(
    /after the temporary cut the owner entered/.test(
      words(year, 'givenBack')?.en
    ),
    'with the cut in words'
  );
  t.equal(
    ((await householdReturn(u, { quarter: '2026-Q2' })) as Any).vatCut,
    null,
    'no Form 01 where it only comes back'
  );
  t.end();
});

test('a household filing by month enters months; the other kind is not counted twice', async (t) => {
  const m = await household('Hộ Khai Tháng (thử)', [
    ['2026-01-10', 'Hàng', 1200],
    ['2026-02-10', 'Hàng', 100],
  ]);
  await enter(m, '2026-Q1', [['goods', 1300]]);
  t.equal((await quarter(m, 1)).totals.vat, M(10.4), 'by quarter: 13 × 0.8');
  await sale(m, '2025-12-10', 'Hàng', 51_000);
  const q1 = await quarter(m, 1);
  t.deepEqual(
    [q1.totals.vat, q1.vatCut.kind, q1.vatCut.otherKind, q1.vatCut.missing],
    [M(13), 'month', ['2026-Q1'], ['2026-01', '2026-02']],
    'last year over 50 billion: the quarter’s amount is named, not counted'
  );
  t.ok(/now files by month/.test(words(q1, 'vatCutOtherKind')?.en), 'and why');
  const old = (await vatCutHistory(m, 2026))[0].name;
  const no = await enter(m, '2026-Q1', [['goods', 1]], old).then(
    () => null,
    (e: Any) => e
  );
  t.equal(
    no?.details.reason,
    'VAT_CUT_FILES_MONTHLY',
    'a quarter can’t be entered now'
  );
  await enter(m, '2026-02', [['goods', 100]]);
  t.equal(
    (await quarter(m, 1)).totals.vat,
    M(12.8),
    'February’s 0.2 comes off once'
  );
  const feb = (await householdReturn(m, { month: '2026-02' })) as Any;
  t.equal(feb.totals.due.vat, M(0.8), 'on February’s own return');
  const card = (await householdTaxCard(m, TODAY, '2026-Q1')) as Any;
  t.deepEqual(
    [
      card.vatCut.periods.map((p: Any) => [p.key, p.groups.length]),
      card.vatCut.otherKind.map((x: Any) => x.period),
    ],
    [
      [
        ['2026-01', 1],
        ['2026-02', 1],
        ['2026-03', 0],
      ],
      ['2026-Q1'],
    ],
    'the card: the quarter’s months'
  );
  t.ok(
    (await enter(m, '2026-Q1', [], old)).changed,
    'the old amount can still be taken back'
  );
  t.end();
});

test('a book from before the tables opens with them empty and every figure the same', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-vn12-'));
  const file = path.join(dir, 'before-188.db');
  const made = await company('Hộ Sổ Cũ (thử)', undefined, undefined, file);
  await item(made, 'Hàng', 'Bán hàng', '5111');
  await status(made, 'revenuePercent', '2026-01-01');
  await groups(made, [['Bán hàng', 'goods']]);
  await sale(made, '2026-08-10', 'Hàng', 1200);
  const figures = async (x: Fyo) => [
    await householdTax(x, '2026-07-01', '2026-09-30', 'quarter', TODAY),
    await householdReturn(x, { quarter: '2026-Q3' }, TODAY),
  ];
  const before = JSON.stringify(await figures(made));
  opened.splice(opened.indexOf(made), 1);
  await made.close();
  const raw = new Database(file);
  raw.exec('drop table HouseholdVatCutLine; drop table HouseholdVatCut;');
  raw.close();
  const again = await openCompanyFyo(file);
  try {
    t.deepEqual(
      [
        await again.db.count(HOUSEHOLD_VAT_CUT_ROW),
        await again.db.count('HouseholdVatCutLine'),
      ],
      [0, 0],
      'both tables made, empty'
    );
    t.equal(
      JSON.stringify(await figures(again)),
      before,
      'every figure and word the same'
    );
    t.equal(
      (await enterGoods(again)).changed,
      true,
      'and an amount can be entered'
    );
  } finally {
    await again.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});
const enterGoods = (x: Fyo) => enter(x, '2026-Q3', [['goods', 1200]]);

test('close', async (t) => {
  for (const x of opened) await x.close();
  t.end();
});
