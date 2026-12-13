import { h } from 'vue';
import HouseholdTaxStatusForm from '../../src/components/HouseholdTaxStatusForm.vue';
import type { HouseholdTaxStatusValue } from '../../src/lib/household';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0031',
};
/** Pick another status, give a reason, then Save. */
const SAVE: (string | [string, string])[] = [
  '[data-test=household-tax-status-choice]:not(:checked)',
  [
    '[data-test=household-tax-status-reason]',
    'The tax office’s letter of 2026-01-05 (sample)',
  ],
  '[data-test=household-tax-status-save]',
];
const form =
  (
    a: Answers,
    o: {
      current?: HouseholdTaxStatusValue | null;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          savedLine((onSaved) =>
            h(HouseholdTaxStatusForm, {
              current: o.current === undefined ? 'revenuePercent' : o.current,
              defaultFrom: '2026-01-01',
              onSaved,
            })
          )
        )
      )
    );
const NOT_HOUSEHOLD = refused(
  422,
  'BUSINESS_RULE_VIOLATION',
  'This company is not a household business on 2026-01-01; the tax status is for a household business only.',
  { reason: 'NOT_HOUSEHOLD', organizationType: 'tt133', asOf: '2026-01-01' }
);

export default defineEntry({
  id: 'household-tax-status-form',
  title: 'Household business: its tax status',
  group: 'Setup',
  source: 'HouseholdTaxStatusForm.vue',
  about:
    'The owner sets a Vietnamese household business’s tax status (Circular 152/2025): not subject, a % of revenue, or on taxable income, from a day, with a reason for the change log. Here the save is answered from sample data; the page reloads its settings after it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A % of revenue, from 1 January',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No status yet',
      render: form({ setApprovalSettings: SAVED }, { current: null }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a status',
      focus: '[data-test=household-tax-status-choice]',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'reason-needed',
      kind: 'other',
      label: 'Another status, no reason: Save asks for one',
      render: form(
        { setApprovalSettings: SAVED },
        {
          act: [
            '[data-test=household-tax-status-choice]:not(:checked)',
            '[data-test=household-tax-status-save]',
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
      label:
        'Refused: not a household business on that day (the server’s reason, in words)',
      render: form({ setApprovalSettings: NOT_HOUSEHOLD }, { act: SAVE }),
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
