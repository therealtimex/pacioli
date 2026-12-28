import { h } from 'vue';
import type { OpenAmountsInDoubt } from '../../../agent-tools/viewTypes';
import OpenAmountsInDoubtNotice from '../../src/components/OpenAmountsInDoubtNotice.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const doubt = (count: number): OpenAmountsInDoubt => ({
  invoices: Array.from({ length: count }, (_, i) => ({
    schemaName: 'SalesInvoice',
    name: `SINV-${1001 + i}`,
    party: `Sample Customer ${i + 1}`,
    state: 'paidTooLittle',
    words: '',
  })),
  note: '',
});
const notice = (count: number, list = false, lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(OpenAmountsInDoubtNotice, { doubt: doubt(count), list })
  );

export default defineEntry({
  id: 'open-amounts-in-doubt-notice',
  title: 'Payments to compare first',
  group: 'Document',
  source: 'OpenAmountsInDoubtNotice.vue',
  about:
    'Beside the open amount of an invoice, above a party’s statement and above the overdue list, while it isn’t certain how much money moved, as Frappe Books proposed a wrong amount (issue 416). Everybody who sees the balance sees it; only the owner has the way to the page that settles it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One invoice',
      render: () => notice(1),
    },
    {
      id: 'list',
      kind: 'long',
      label: 'Several, above a list of balances',
      render: () => notice(6, true),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice(1, false, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    loading: 'It comes with the balance, which has its own loading state.',
    error: 'Where the amount can’t be read there is nothing to compare.',
  },
});
