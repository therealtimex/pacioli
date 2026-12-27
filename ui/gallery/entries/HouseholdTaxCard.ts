import { h } from 'vue';
import HouseholdTaxCard from '../../src/components/HouseholdTaxCard.vue';
import type { HouseholdTaxStatusValue } from '../../src/lib/household';
import type { HouseholdTaxCard as Card } from '../../src/lib/householdTax';
import { LONG_WORD } from '../demo';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';
import {
  TAX_CARD_10BN,
  TAX_CARD_10BN_AFTER,
  TAX_CARD_AGENTS,
  TAX_CARD_CROSSING,
  TAX_CARD_INCOME,
  TAX_CARD_INCOME_Q4,
  TAX_CARD_INCOME_UNDER,
  TAX_CARD_LEFTOVER,
  TAX_CARD_MUST_SWITCH,
  TAX_CARD_MUST_SWITCH_NO_GROUP,
  TAX_CARD_NO_CUT,
  TAX_CARD_OWN,
  TAX_CARD_2027,
  TAX_CARD_REFUSED,
  TAX_CARD_TAKE_BACK,
  TAX_CARD_REVENUE_CUT,
  TAX_CARD_UNDER,
  TAX_CARD_CUT_RETURNED,
  TAX_CARD_VAT_CUT,
  TAX_CARD_VAT_CUT_DROPPED,
} from '../sample/householdTax';

const card = (
  c: Card,
  more: {
    status?: HouseholdTaxStatusValue | null;
    canEdit?: boolean;
    open?: boolean;
    busy?: boolean;
    saved?: string;
  } = {}
) =>
  h(HouseholdTaxCard, {
    card: c,
    status: more.status === undefined ? c.tax?.status ?? null : more.status,
    canEdit: more.canEdit ?? true,
    open: more.open ?? false,
    busy: more.busy ?? false,
    saved: more.saved ?? '',
  });

/** Long business line names, and one unbroken word. */
const LONG: Card = {
  ...TAX_CARD_CROSSING,
  tax: {
    ...TAX_CARD_CROSSING.tax!,
    unassigned: [
      {
        businessLine: `Sửa chữa xe máy, xe đạp điện và bán phụ tùng ${LONG_WORD}`,
        revenue: '35000000.00',
        revenueYearToDate: '35000000.00',
      },
    ],
  },
  setup: {
    ...TAX_CARD_CROSSING.setup!,
    lines: [
      ...TAX_CARD_CROSSING.setup!.lines.slice(0, 2),
      {
        businessLine: `Sửa chữa xe máy, xe đạp điện và bán phụ tùng ${LONG_WORD}`,
        revenueYearToDate: '35000000.00',
        sectorGroup: null,
      },
    ],
  },
};

export default defineEntry({
  id: 'household-tax-card',
  title: 'Household tax card',
  group: 'Statements',
  source: 'HouseholdTaxCard.vue',
  about:
    'A household business’s VAT and PIT for one quarter, a preview (issue 134): its own quarter select, a summary line, what has no sector group, the groups’ figures (cards at 390), the notes and the reading; the owner’s sector groups and allowance form behind one button.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'The crossing quarter: VAT covers the year so far; a line with no group (owner)',
      render: () => card(TAX_CARD_CROSSING),
    },
    {
      id: 'focus',
      kind: 'focus',
      label:
        'The owner’s form open: focus on the first line with no group; Pacioli’s spread',
      render: () => card(TAX_CARD_CROSSING, { open: true }),
      focus: '#household-tax-group-2',
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Another quarter being read: the card stays, figures dimmed',
      render: () => card(TAX_CARD_CROSSING, { busy: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A 2028 quarter: the rate table covers 2026 and 2027',
      render: () => card(TAX_CARD_REFUSED, { status: 'revenuePercent' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long business line name with an unbroken word',
      render: () => card(LONG),
    },
    {
      id: 'take-back',
      kind: 'other',
      label:
        'Issue 189: the method for 2027 is unsure, and a change made for it can be taken back (the owner)',
      render: () => card(TAX_CARD_TAKE_BACK),
    },
    {
      id: 'take-back-viewer',
      kind: 'other',
      label: 'The same for a viewer, without the link to Settings',
      render: () => card(TAX_CARD_TAKE_BACK, { canEdit: false }),
    },
    {
      id: 'quarter-2027',
      kind: 'other',
      label: 'Q1 2027, under 1 billion so far, with last year over it',
      render: () => card(TAX_CARD_2027),
    },
    {
      id: 'under',
      kind: 'other',
      label: 'Under 1 billion: nothing to pay yet, no attention notice',
      render: () => card(TAX_CARD_UNDER),
    },
    {
      id: 'own',
      kind: 'other',
      label:
        'A quarter in progress, the owner’s own amounts; saved line by the button',
      render: () =>
        card(TAX_CARD_OWN, {
          saved: 'Sector groups saved and recorded in the actions log.',
        }),
    },
    {
      id: 'own-form',
      kind: 'other',
      label:
        'The form with my own amounts; revenue with no business line read-only',
      render: () => card(TAX_CARD_OWN, { open: true }),
    },
    {
      id: 'income',
      kind: 'other',
      label:
        'PIT on taxable income, the crossing quarter: the provisional PIT from 1 January, 30% off in two rows (issue 136)',
      render: () => card(TAX_CARD_INCOME),
    },
    {
      id: 'income-under',
      kind: 'other',
      label:
        'PIT on taxable income, the year at 1 billion or less: 0 and its note, no reduction rows',
      render: () => card(TAX_CARD_INCOME_UNDER),
    },
    {
      id: 'income-q4',
      kind: 'other',
      label: 'PIT on taxable income, a later quarter: the quarter’s own span',
      render: () => card(TAX_CARD_INCOME_Q4),
    },
    {
      id: 'income-10bn',
      kind: 'other',
      label:
        'The quarter the year passed 10 billion: the 30% paid back (form 03), attention',
      render: () => card(TAX_CARD_10BN),
    },
    {
      id: 'income-10bn-after',
      kind: 'other',
      label: 'The quarter after: no reduction rows, one plain note',
      render: () => card(TAX_CARD_10BN_AFTER),
    },
    {
      id: 'income-no-cut',
      kind: 'other',
      label: 'A year outside 2026–2027: no Decree 398 reduction',
      render: () => card(TAX_CARD_NO_CUT),
    },
    {
      id: 'revenue-cut',
      kind: 'other',
      label: 'PIT on revenue with Decree 398’s two rows',
      render: () => card(TAX_CARD_REVENUE_CUT),
    },
    {
      id: 'vat-cut',
      kind: 'other',
      label:
        'Issue 188: revenue entered as invoiced with the VAT cut: the full VAT, the cut, what is left',
      render: () => card(TAX_CARD_VAT_CUT),
    },
    {
      id: 'vat-cut-returned',
      kind: 'other',
      label:
        'Issue 188: goods sold with the VAT cut came back in 2027: what stays in the VAT',
      render: () => card(TAX_CARD_CUT_RETURNED),
    },
    {
      id: 'vat-cut-dropped',
      kind: 'other',
      label:
        'Issue 188: the books hold less than was entered: the full rate again, with how much and why',
      render: () => card(TAX_CARD_VAT_CUT_DROPPED),
    },
    {
      id: 'leftover',
      kind: 'other',
      label:
        'Issue 388: sales from Frappe Books whose shares of the lines of business are wrong',
      render: () => card(TAX_CARD_LEFTOVER),
    },
    {
      id: 'leftover-vi',
      kind: 'other',
      label: 'Issue 388, in Vietnamese',
      render: () =>
        as({ ...SIGNED_IN.vnOwner, lang: 'vi' }, () => card(TAX_CARD_LEFTOVER)),
    },
    {
      id: 'must-switch',
      kind: 'other',
      label:
        'Last year over 3 billion, still PIT on revenue: must switch (owner, the Settings link)',
      render: () => card(TAX_CARD_MUST_SWITCH),
    },
    {
      id: 'must-switch-no-group',
      kind: 'other',
      label: 'Must switch, above the no-group attention',
      render: () => card(TAX_CARD_MUST_SWITCH_NO_GROUP),
    },
    {
      id: 'must-switch-viewer',
      kind: 'other',
      label: 'Must switch for a viewer: the fact only',
      render: () => card(TAX_CARD_MUST_SWITCH, { canEdit: false }),
    },
    {
      id: 'agents',
      kind: 'other',
      label:
        'An agent: VAT not confirmed, over 3 billion, revenue with no business line',
      render: () => card(TAX_CARD_AGENTS),
    },
    {
      id: 'nothing-yet',
      kind: 'other',
      label:
        'Status set, no group chosen yet: nothing worked out, the notice first',
      render: () =>
        card({
          ...TAX_CARD_CROSSING,
          tax: {
            ...TAX_CARD_CROSSING.tax!,
            groups: [],
            unassigned: [
              {
                businessLine: 'Bán tạp hóa',
                revenue: '450000000.00',
                revenueYearToDate: '900000000.00',
              },
              {
                businessLine: 'Quán ăn',
                revenue: '200000000.00',
                revenueYearToDate: '400000000.00',
              },
            ],
            totals: { vat: '0.00', pit: '0.00', complete: false },
            allowance: { ...TAX_CARD_CROSSING.tax!.allowance, used: [] },
          },
          setup: {
            ...TAX_CARD_CROSSING.setup!,
            lines: TAX_CARD_CROSSING.setup!.lines.map((l) => ({
              ...l,
              sectorGroup: null,
            })),
          },
        }),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A named approver or a viewer: the facts, no button',
      render: () => card(TAX_CARD_CROSSING, { canEdit: false }),
    },
    {
      id: 'no-status',
      kind: 'other',
      label: 'No tax status yet: one line',
      render: () => card(TAX_CARD_CROSSING, { status: null }),
    },
    {
      id: 'not-subject',
      kind: 'other',
      label: 'Not subject to VAT or PIT: one line',
      render: () =>
        card(
          { ...TAX_CARD_UNDER, tax: { ...TAX_CARD_UNDER.tax!, notes: [] } },
          { status: 'notSubject' }
        ),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is disabled: a sign-in that may not set the groups gets no button (the viewer state).',
  },
});
