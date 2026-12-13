import { h } from 'vue';
import MicroTaxGroupForm from '../../src/components/MicroTaxGroupForm.vue';
import type { MicroTaxGroupOption } from '../../src/lib/api';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** The four groups, as the settings view gives them (Circular 58/2026). */
const GROUPS: MicroTaxGroupOption[] = (
  [
    [
      'revenuePercent',
      'revenuePercent',
      'VAT and CIT as a % of revenue',
      'Thuế GTGT và TNDN theo tỷ lệ % trên doanh thu',
    ],
    [
      'revenuePercent',
      'taxableIncome',
      'VAT as a % of revenue, CIT on taxable income',
      'Thuế GTGT theo tỷ lệ % trên doanh thu, TNDN trên thu nhập tính thuế',
    ],
    [
      'deduction',
      'revenuePercent',
      'VAT by deduction, CIT as a % of revenue',
      'Thuế GTGT theo phương pháp khấu trừ, TNDN theo tỷ lệ % trên doanh thu',
    ],
    [
      'deduction',
      'taxableIncome',
      'VAT by deduction, CIT on taxable income',
      'Thuế GTGT theo phương pháp khấu trừ, TNDN trên thu nhập tính thuế',
    ],
  ] as const
).map(([vat, cit, en, vi], i) => ({
  group: i + 1,
  vat,
  cit,
  article: `Thông tư 58/2026 Điều ${5 + i}`,
  books: [],
  words: { en, vi, pl: en },
}));
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0052',
};
const SAVE: (string | [string, string])[] = [
  '[data-test=micro-tax-group-choice]:not(:checked)',
  [
    '[data-test=micro-tax-group-reason]',
    'Revenue passed the threshold in 2026 (sample)',
  ],
  '[data-test=micro-tax-group-save]',
];
const form =
  (
    a: Answers,
    o: {
      current?: number | null;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          savedLine((onSaved) =>
            h(MicroTaxGroupForm, {
              groups: GROUPS,
              current: o.current === undefined ? 1 : o.current,
              defaultFrom: '2026-01-01',
              onSaved,
            })
          )
        )
      )
    );

export default defineEntry({
  id: 'micro-tax-group-form',
  title: 'Micro-enterprise: its tax group',
  group: 'Setup',
  source: 'MicroTaxGroupForm.vue',
  about:
    'The owner picks a Vietnamese micro-enterprise’s tax group (how VAT and CIT are worked out), from a day, with a reason for the change log. A day the group can’t apply from is refused on the From field, in words. Here the save is answered from sample data; the page reloads its settings after it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Group 1, from 1 January',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No group yet',
      render: form({ setApprovalSettings: SAVED }, { current: null }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a group',
      focus: '[data-test=micro-tax-group-choice]',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'reason-needed',
      kind: 'other',
      label: 'Another group, no reason: Save asks for one',
      render: form(
        { setApprovalSettings: SAVED },
        {
          act: [
            '[data-test=micro-tax-group-choice]:not(:checked)',
            '[data-test=micro-tax-group-save]',
          ],
        }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved',
      render: form({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: before the books start (on the From field, in words)',
      render: form(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'The group can’t apply before the books start.',
            {
              field: 'microTaxGroup.effectiveFrom',
              effectiveFrom: '2026-01-01',
              reason: 'BEFORE_BOOKS_START',
              earliestFrom: '2026-03-01',
            }
          ),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: form({ setApprovalSettings: SAVED }, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled: 'Only the owner sees this form; nothing in it is turned off.',
  },
});
