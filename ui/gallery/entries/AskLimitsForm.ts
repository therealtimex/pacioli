import { h } from 'vue';
import AskLimitsForm from '../../src/components/AskLimitsForm.vue';
import { as, SIGNED_IN, steps } from '../as';
import type { Lang } from '../../src/lib/money';
import { ASKING } from '../sample/asking';
import { defineEntry } from '../types';

type Props = InstanceType<typeof AskLimitsForm>['$props'];
const at =
  (more: Partial<Props> = {}, presses: string[] = [], lang?: Lang) =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      steps(presses, () =>
        h(AskLimitsForm, {
          limits: ASKING.limits,
          timeZone: ASKING.timeZone,
          saving: false,
          ...more,
        })
      )
    );
const limits = {
  ...ASKING.limits,
  daysOff: ['2027-01-01', '2027-02-05', '2027-02-08'],
};

export default defineEntry({
  id: 'ask-limits-form',
  title: 'Asking people: how much and when',
  group: 'Settings',
  source: 'AskLimitsForm.vue',
  about:
    'How many messages a day, on which days and between which hours, and the days off that Pacioli can’t know.',
  states: [
    { id: 'default', kind: 'default', label: 'The first ones', render: at() },
    {
      id: 'days-off',
      kind: 'other',
      label: 'With days off',
      render: at({ limits }),
    },
    {
      id: 'wrong',
      kind: 'error',
      label: 'More to one person than a day in all',
      render: at({ limits: { ...limits, perDay: 1, perPerson: 2 } }, [
        '[data-test=ask-limits-save]',
      ]),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'They are being saved',
      render: at({ saving: true }),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: at({ limits }, [], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its fields are Input, DateField and Button, shown there.',
    disabled: 'While they are saved, Cancel is off: see Loading.',
  },
});
