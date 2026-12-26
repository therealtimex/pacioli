import { h } from 'vue';
import HouseholdReturnsCard from '../../src/components/HouseholdReturnsCard.vue';
import type {
  CnkdReturn,
  HouseholdIncomeSettlement,
  HouseholdReturnsCard as Card,
} from '../../src/lib/householdReturns';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';
import {
  RETURNS_AFTER_TABLE,
  RETURNS_BANK,
  RETURNS_BANK_VIEWER,
  RETURNS_BEFORE,
  RETURNS_CROSSING,
  RETURNS_INCOME_Q3,
  RETURNS_NEXT,
  RETURNS_NO_QTT,
  RETURNS_QTT,
  RETURNS_QTT_CASH,
  RETURNS_QTT_LOSS,
  RETURNS_REFUND,
  RETURNS_UNDER,
  RETURNS_UNDER_QUARTER,
} from '../sample/householdReturns';
import { LEFTOVER_YEAR } from '../sample/householdTax';
import {
  QTT_EXEMPT,
  QTT_SMALL_20,
  QTT_SMALL_BLOCK,
  REFUND_SMALL_BOTH,
  REFUND_SMALL_PIT,
} from '../sample/householdReturnsVn8';

const card = (c: Card, more: { canEdit?: boolean; busy?: boolean } = {}) =>
  h(HouseholdReturnsCard, {
    card: c,
    canEdit: more.canEdit ?? true,
    busy: more.busy ?? false,
  });

const crossing = RETURNS_CROSSING.opened as CnkdReturn;
/** Issue 388: the year's notice splits the revenue wrongly. */
const under = RETURNS_UNDER.opened!;
const UNDER_LEFTOVER: Card = {
  ...RETURNS_UNDER,
  opened: { ...under, notes: [LEFTOVER_YEAR, ...under.notes] },
};

/** The figures don't tie to the books (a state to design in, S3-6). */
const NO_TIE: Card = {
  ...RETURNS_CROSSING,
  opened: {
    ...crossing,
    checks: [
      {
        id: 'revenue',
        ties: false,
        differences: ['rows 1205000000.00 ≠ revenue 1210000000.00'],
        items: [{ shown: '1205000000.00', worked: '1210000000.00' }],
      },
    ],
  },
};

/** issue 136: PIT on revenue with Decree 398/2026's 30 % block. */
const REVENUE_CUT: Card = {
  ...RETURNS_NEXT,
  opened: {
    ...(RETURNS_NEXT.opened as CnkdReturn),
    reduction: {
      percent: '30',
      applies: true,
      amount: '150000.00',
      net: '350000.00',
      payBack: null,
      lostOn: null,
      basis: 'Resolution 43/2026/QH16 Art. 1(1); Decree 398/2026/NĐ-CP Art. 2',
    },
  },
};

const qtt = RETURNS_QTT.settlement as HouseholdIncomeSettlement;
/** issue 136: the settlement with a figure that doesn't tie (S3: attention). */
const QTT_NO_TIE: Card = {
  ...RETURNS_QTT,
  settlement: {
    ...qtt,
    checks: (qtt.checks ?? []).map((c) =>
      c.id === 'line4'
        ? {
            ...c,
            ties: false,
            differences: ['[13] 258000000.00, S2c-HKD line 4 257500000.00'],
            items: [{ shown: '258000000.00', worked: '257500000.00' }],
          }
        : c
    ),
  },
};
/** issue 136: overpaid after the 30 % ([15] more than [13] less 30 %). */
const QTT_OVERPAID: Card = {
  ...RETURNS_QTT,
  settlement: {
    ...qtt,
    reduction: {
      ...qtt.reduction!,
      amount: '3000000.00',
      net: '7000000.00',
      stillDue: '0.00',
      overpaid: '1200000.00',
    },
    lines: (qtt.lines ?? []).map((l) =>
      l.code === '13'
        ? { ...l, amount: '10000000.00' }
        : l.code === '15'
        ? { ...l, amount: '8200000.00' }
        : l.code === '17' || l.code === '19'
        ? { ...l, amount: '1800000.00' }
        : l
    ),
    notes: qtt.notes.map((n) =>
      n.key === 'afterReduction'
        ? {
            key: 'overAfterReduction',
            words: {
              en: 'After Decree 398/2026’s 30% off [13], the year is overpaid by 1.200.000.',
              vi: 'Sau khi giảm 30% số thuế [13] theo Nghị định 398/2026, số thuế của năm nộp thừa 1.200.000.',
              pl: 'Po obniżce [13] o 30% wg dekretu 398/2026 rok jest nadpłacony o 1.200.000.',
            },
          }
        : n
    ),
  },
};

/** No Bank-type account in the chart. */
const NO_BANK: Card = {
  ...RETURNS_BANK,
  bank: { ...RETURNS_BANK.bank, rows: [], toNotify: 0, complete: true },
  calendar: {
    ...RETURNS_BANK.calendar!,
    entries: RETURNS_BANK.calendar!.entries.map((e) =>
      e.form === '01/BK-STK' ? { ...e, accounts: 0, missing: 0 } : e
    ),
  },
};

/** Long holder and bank names, and one unbroken word. */
const LONG: Card = {
  ...RETURNS_BANK,
  bank: {
    ...RETURNS_BANK.bank,
    rows: RETURNS_BANK.bank.rows.map((r) =>
      r.details
        ? {
            ...r,
            details: {
              ...r.details,
              holder: `Hộ kinh doanh Thử Nghiệm Mẫu Số Một và các thành viên ${LONG_WORD}`,
              institution:
                'Ngân hàng Thương mại Cổ phần Mẫu Thử Việt Nam, Chi nhánh Thành phố Hồ Chí Minh',
            },
          }
        : r
    ),
  },
};

/** No years in the table yet (a day before 2026). */
const REFUSED: Card = {
  ...RETURNS_NEXT,
  year: 2025,
  calendar: null,
  openedKey: null,
  opened: null,
  refused: {
    reason: 'YEAR_NOT_IN_TABLE',
    year: 2025,
    words: {
      en: '2025 isn’t in Pacioli’s household tax table, which covers 2026, 2027 only. No return is worked out.',
      vi: 'Năm 2025 không có trong bảng thuế hộ kinh doanh của Pacioli (chỉ có năm 2026, 2027). Chưa tính tờ khai.',
      pl: 'Roku 2025 nie ma w tabeli Pacioli dla gospodarstw (tylko 2026, 2027). Nie policzono deklaracji.',
    },
  },
};

export default defineEntry({
  id: 'household-returns-card',
  title: 'Household returns card',
  group: 'Statements',
  source: 'HouseholdReturnsCard.vue',
  about:
    'A household business’s returns for the year, a preview (issue 135): the list with due dates (the next one marked), one return opened in its form’s boxes (01/CNKD or 01/TKN-CNKD), and the 01/BK-STK bank list.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'The crossing quarter opened: from 1 January; agents, leasing and a line with no group (owner)',
      render: () => card(RETURNS_CROSSING),
    },
    {
      id: 'years',
      kind: 'other',
      label: 'From February: two years have returns, so the year can be chosen',
      render: () =>
        card({
          ...RETURNS_CROSSING,
          years: [
            { year: 2026, key: '2026-Q4' },
            { year: 2027, key: '2027-Q1' },
          ],
        }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'After choosing a return: focus on its heading',
      render: () => card(RETURNS_NEXT),
      focus: '[data-test="household-returns-opened-heading"]',
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Another return being read: the list stays, the opened part dims',
      render: () => card(RETURNS_CROSSING, { busy: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A day before the table’s years: one line, no list',
      render: () => card(REFUSED),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'The bank list with long names and an unbroken word',
      render: () => card(LONG),
    },
    {
      id: 'next',
      kind: 'other',
      label: 'The next one due opened: Q4, its own quarter',
      render: () => card(RETURNS_NEXT),
    },
    {
      id: 'before',
      kind: 'other',
      label: 'A quarter before the crossing: no return of its own',
      render: () => card(RETURNS_BEFORE),
    },
    {
      id: 'under',
      kind: 'other',
      label:
        'At 1 billion or less: the yearly notice, revenue only, agents on [10]',
      render: () => card(RETURNS_UNDER),
    },
    {
      id: 'under-leftover',
      kind: 'other',
      label: 'Issue 388: the yearly notice, with sales whose split is wrong',
      render: () => card(UNDER_LEFTOVER),
    },
    {
      id: 'under-leftover-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => card(UNDER_LEFTOVER)),
    },
    {
      id: 'under-quarter',
      kind: 'other',
      label: 'At 1 billion or less, a quarter asked: none, the notice instead',
      render: () => card(RETURNS_UNDER_QUARTER),
    },
    {
      id: 'refund',
      kind: 'other',
      label:
        'Back at or under 1 billion at year end: the notice names the 01/CNKD that gave it back',
      render: () => card(RETURNS_REFUND),
    },
    {
      id: 'bank',
      kind: 'other',
      label: '01/BK-STK opened, the owner: whole numbers, who entered them',
      render: () => card(RETURNS_BANK),
    },
    {
      id: 'bank-viewer',
      kind: 'other',
      label: '01/BK-STK, a named approver or a viewer: the last four only',
      render: () => card(RETURNS_BANK_VIEWER, { canEdit: false }),
    },
    {
      id: 'no-bank',
      kind: 'other',
      label: 'No Bank account in the chart: one line, no table',
      render: () => card(NO_BANK),
    },
    {
      id: 'no-tie',
      kind: 'other',
      label:
        'The figures don’t tie to the books: the attention, figures still shown',
      render: () => card(NO_TIE),
    },
    {
      id: 'income',
      kind: 'other',
      label:
        'PIT on taxable income, 01/CNKD: [15]–[17] the provisional PIT, the 30% block (issue 136)',
      render: () => card(RETURNS_INCOME_Q3),
    },
    {
      id: 'revenue-cut',
      kind: 'other',
      label: 'PIT on revenue, 01/CNKD with Decree 398’s 30% block',
      render: () => card(REVENUE_CUT),
    },
    {
      id: 'no-settlement',
      kind: 'other',
      label: 'PIT on revenue all year: no 02/CNKD-TNCN-QTT row',
      render: () => card(RETURNS_NO_QTT),
    },
    {
      id: 'settlement',
      kind: 'other',
      label:
        '02/CNKD-TNCN-QTT opened: Section A, [21]–[24], the 30% block; B and “not worked out” collapsed',
      render: () => card(RETURNS_QTT),
    },
    {
      id: 'settlement-loss',
      kind: 'other',
      label:
        'The settlement, a mixed year with a loss: [11] negative, the note under [13], [20] overpaid',
      render: () => card(RETURNS_QTT_LOSS),
    },
    {
      id: 'settlement-overpaid',
      kind: 'other',
      label: 'The settlement, paid more than due after the 30%',
      render: () => card(QTT_OVERPAID),
    },
    {
      id: 'settlement-exempt',
      kind: 'other',
      label:
        'task vn8: [18] exempt (40,000), its Decree 252 basis linked under it',
      render: () => card(QTT_EXEMPT),
    },
    {
      id: 'settlement-small-20',
      kind: 'other',
      label: 'task vn8: [20] overpaid 35,000: offset, not refunded, under [20]',
      render: () => card(QTT_SMALL_20),
    },
    {
      id: 'settlement-small-block',
      kind: 'other',
      label:
        'task vn8: overpaid 30,000 after the 30%, [20] 0: offset, in the block',
      render: () => card(QTT_SMALL_BLOCK),
    },
    {
      id: 'refund-small-pit',
      kind: 'other',
      label:
        'task vn8: given back VAT 10.04 m, PIT 20,000: the PIT offset (each tax on its own)',
      render: () => card(REFUND_SMALL_PIT),
    },
    {
      id: 'refund-small-both',
      kind: 'other',
      label: 'task vn8: given back VAT 40,000, PIT 20,000: both offset',
      render: () => card(REFUND_SMALL_BOTH),
    },
    {
      id: 'settlement-no-tie',
      kind: 'other',
      label: 'The settlement with a figure that doesn’t tie: the attention',
      render: () => card(QTT_NO_TIE),
    },
    {
      id: 'settlement-cash',
      kind: 'other',
      label: 'issue 293: big purchases paid in cash, above the form',
      render: () => card(RETURNS_QTT_CASH),
    },
    {
      id: 'settlement-viewer',
      kind: 'other',
      label: 'The settlement for a named approver or a viewer',
      render: () => card(RETURNS_QTT, { canEdit: false }),
    },
    {
      id: 'after-table',
      kind: 'other',
      label: 'February 2028: 2027 stays, the table covers 2026 and 2027',
      render: () => card(RETURNS_AFTER_TABLE),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A named approver or a viewer: the facts, no links',
      render: () => card(RETURNS_CROSSING, { canEdit: false }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is disabled: a sign-in that may not fix something gets the fact without the link (the viewer state).',
  },
});
