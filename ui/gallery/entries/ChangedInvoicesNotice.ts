import { h } from 'vue';
import type { ChangedInvoicesView } from '../../../agent-tools/viewTypes';
import ChangedInvoicesNotice from '../../src/components/ChangedInvoicesNotice.vue';
import { as, SIGNED_IN } from '../as';
import { answered, views } from '../sampleApi';
import { defineEntry } from '../types';

const notice = (count: number, lang: 'en' | 'vi' = 'en') => {
  const changedInvoices: ChangedInvoicesView = {
    count,
    canPutBack: count,
    invoices: [],
  };
  return as({ ...SIGNED_IN.vnOwner, lang }, () =>
    answered({ view: views({ 'changed-invoices': { changedInvoices } }) }, () =>
      h(ChangedInvoicesNotice)
    )
  );
};

export default defineEntry({
  id: 'changed-invoices-notice',
  title: 'Invoices with changed lines',
  group: 'Document',
  source: 'ChangedInvoicesNotice.vue',
  about:
    'On Home and Month end while a posted invoice has lines that an earlier version of Pacioli changed (issue 384), with the way to the page where the owner puts them back. It reads the count by itself: with none, and where the read fails, it shows nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Some invoices have changed lines',
      render: () => notice(12),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice(12, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    long: 'One count and one sentence; the page lists the invoices.',
    loading:
      'Until the count is there it shows nothing: the page doesn’t wait.',
    error: 'Where the read fails it shows nothing.',
  },
});
