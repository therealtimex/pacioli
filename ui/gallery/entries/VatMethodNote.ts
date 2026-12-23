import { h } from 'vue';
import VatMethodNote from '../../src/components/VatMethodNote.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const show = (about: 'vat' | 'cit', lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(VatMethodNote, { about }));

export default defineEntry({
  id: 'vat-method-note',
  title: 'The VAT method isn’t saved',
  group: 'Statements',
  source: 'VatMethodNote.vue',
  about:
    'Issue 287: one quiet line on the VAT return, the list of VAT invoices and the income tax pages of a Vietnamese company, until its owner saves the VAT method. No figure changes by it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On the VAT return and the VAT invoices',
      render: show('vat'),
    },
    {
      id: 'cit',
      kind: 'other',
      label: 'On the income tax pages',
      render: show('cit'),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'On the income tax pages, Vietnamese',
      render: show('cit', 'vi'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'On the income tax pages, Polish',
      render: show('cit', 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its one control is a link, drawn as every link.',
    disabled: 'A note: nothing to switch off.',
    loading: 'It comes with the page’s figures.',
    error: 'The page says what went wrong.',
  },
});
