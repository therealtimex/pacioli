import { h } from 'vue';
import type { OpenAmountOnList } from '../../../agent-tools/viewTypes';
import OpenAmountsNotice from '../../src/components/OpenAmountsNotice.vue';
import { as, SIGNED_IN } from '../as';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

const invoice = (
  state: OpenAmountOnList['state'],
  i: number
): OpenAmountOnList => ({
  schemaName: 'SalesInvoice',
  name: `SINV-10${i}`,
  party: 'Sample Customer',
  date: '2025-12-01',
  currency: 'INR',
  state,
  shown: '0.00',
  open: state === 'paidTooMuch' ? '0.00' : '23.33',
  over: state === 'paidTooMuch' ? '17.50' : null,
  owed: null,
  asks: { payment: 'PAY-1003', recorded: '256.64', other: '239.14' },
  settledBy: [],
  waiting: [],
  onAccount: null,
  withoutParty: [],
  toDo: null,
  words: '',
});
const notice = (state: OpenAmountOnList['state'], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    answered(
      {
        openAmounts: () => ({
          invoices: [invoice(state, 1), invoice(state, 2)],
        }),
      },
      () => h(OpenAmountsNotice)
    )
  );

export default defineEntry({
  id: 'open-amounts-notice',
  title: 'Open amounts from Frappe Books that were wrong',
  group: 'Document',
  source: 'OpenAmountsNotice.vue',
  about:
    'On the owner’s Home while an invoice from Frappe Books that showed a wrong amount open isn’t answered yet (issue 416), with the way to the page. It reads the list by itself: with none, and where the read fails, it shows nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'It isn’t certain how much was paid',
      render: () => notice('paidTooMuch'),
    },
    {
      id: 'putRight',
      kind: 'other',
      label: 'Put right when the file was opened',
      render: () => notice('putRight'),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice('paidTooMuch', 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    long: 'One count and one sentence; the page lists the invoices.',
    loading: 'Until the list is there it shows nothing: the page doesn’t wait.',
    error: 'Where the read fails it shows nothing.',
  },
});
