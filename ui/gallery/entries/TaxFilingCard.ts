import { h } from 'vue';
import TaxFilingCard from '../../src/components/TaxFilingCard.vue';
import type { TaxFiling } from '../../src/lib/taxFiling';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const NONE: TaxFiling = {
  choice: 'vatFrequency',
  stretches: [],
  savedOn: null,
  actionId: null,
  fyEndMonth: null,
  today: '2027-01-12',
};
const CHANGED: TaxFiling = {
  ...NONE,
  stretches: [
    { from: '2026-07', months: 3 },
    { from: '2027-01', months: 1 },
  ],
  savedOn: '2026-12-20',
  actionId: 'APA-0235',
};
const LATER: TaxFiling = {
  ...NONE,
  stretches: [
    { from: '2026-07', months: 3 },
    { from: '2027-04', months: 1 },
  ],
};
const GST: TaxFiling = {
  ...NONE,
  choice: 'gstPeriod',
  fyEndMonth: 3,
  stretches: [{ from: '2026-04', months: 6 }],
};
const OPEN = '[data-test=tax-filing-change]';
const SAVE = '[data-test=tax-filing-save]';
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0235',
  taxFilingFrequencyRequest: {
    changed: true,
    actionId: 'APA-0235',
    words: 'Saved.',
  },
};
const show =
  (
    value: TaxFiling,
    act: (string | [string, string])[] = [],
    a: Answers = { setApprovalSettings: SAVED },
    owner = true
  ) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      answered(a, () => steps(act, () => h(TaxFilingCard, { value, owner })))
    );

export default defineEntry({
  id: 'tax-filing-card',
  title: 'VAT return / GST F5: how often the tax is filed',
  group: 'Statements',
  source: 'TaxFilingCard.vue',
  about:
    'Under the VAT return (Vietnam) and the GST F5 return (Singapore), issue 235 round 4: how often the company files, each change with the month it starts, the one in force now marked. The owner changes it; the tax calendar dates VAT and GST from it, never a figure. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Not saved',
      render: show(NONE),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'Quarterly, then monthly: the one in force now',
      render: show(CHANGED),
    },
    {
      id: 'later',
      kind: 'other',
      label: 'A change saved ahead: starts later',
      render: show(LATER),
    },
    {
      id: 'gst',
      kind: 'other',
      label: 'Singapore: six-month periods',
      render: show(GST),
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'A named approver reads it',
      render: show(CHANGED, [], {}, false),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The owner’s form: both lines',
      render: show(CHANGED, [OPEN]),
    },
    {
      id: 'form-refused',
      kind: 'other',
      label: 'Saved with nothing chosen',
      render: show(NONE, [OPEN, SAVE]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: OPEN,
      render: show(NONE),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: show(CHANGED, [OPEN, SAVE], { setApprovalSettings: WAITING }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: show(CHANGED, [OPEN, SAVE], {
        setApprovalSettings: refused(0, 'NETWORK', 'offline'),
      }),
    },
  ],
  notApplicable: {
    disabled: 'Cancel is off only while saving (the loading state).',
    long: 'Chosen from lists only: nothing typed.',
  },
});
