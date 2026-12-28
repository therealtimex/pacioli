import { h } from 'vue';
import VatNumbersCompare from '../../src/components/VatNumbersCompare.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const shown = (now: boolean, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(VatNumbersCompare, { now }));

export default defineEntry({
  id: 'vat-numbers-compare',
  title: 'VAT accounts got their numbers: compare what was filed',
  group: 'Statements',
  source: 'VatNumbersCompare.vue',
  about:
    'Vietnam (issue 419): once the accounts for VAT have their numbers, Pacioli has figures for months that are filed already. It says what to compare and what a difference means: before the yes, and on the page afterwards.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Before the yes',
      render: shown(false),
    },
    {
      id: 'now',
      kind: 'other',
      label: 'Once they have their numbers',
      render: shown(true),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on what opens the rest',
      focus: 'summary',
      render: shown(false),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: shown(true, 'vi'),
    },
  ],
  notApplicable: {
    disabled: 'It only opens and closes; it can always.',
    loading: 'It asks for nothing, so it is there at once.',
    error: 'It asks for nothing and saves nothing.',
    long: 'Its words are always the same, and hold no name or amount.',
  },
});
