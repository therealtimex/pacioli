import { h } from 'vue';
import CitFirstYearsNotice from '../../src/components/CitFirstYearsNotice.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const notice = (lang: 'en' | 'vi' | 'pl' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(CitFirstYearsNotice, { year: 2026, registeredFrom: 2023 })
  );

export default defineEntry({
  id: 'cit-first-years-notice',
  title: 'Income tax: a company in its first three years',
  group: 'Statements',
  source: 'CitFirstYearsNotice.vue',
  about:
    'On Vietnam’s corporate income tax return, and on the tax by quarter when there is tax: asks whether the company was first registered in the last three years, as it can then be exempt. It only asks, and the tax is shown as if it were due. Display only.',
  notApplicable: {
    focus: 'Words only: nothing to focus.',
    disabled: 'Words only: nothing to press.',
    loading: 'It comes with the return, which has its own loading state.',
    error: 'It comes with the return, which has its own error state.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The question',
      render: () => notice(),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: () => notice('vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: () => notice('pl'),
    },
  ],
});
