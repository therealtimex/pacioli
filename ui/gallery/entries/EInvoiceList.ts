import { h } from 'vue';
import EInvoiceList from '../../src/components/EInvoiceList.vue';
import type { EInvoiceList as List } from '../../src/lib/einvoices';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  EINV_LIST,
  EINV_LIST_ADJUSTING,
  EINV_LIST_EMPTY,
  EINV_REFUSED,
} from '../sample/einvoices';

const list = (l: List, state: string | null = null) =>
  h(EInvoiceList, { list: l, state: state as never });

const LONG: List = {
  ...EINV_LIST,
  total: 412,
  truncated: true,
  invoices: [
    ...(EINV_LIST.invoices ?? []),
    { ...EINV_REFUSED, invoice: LONG_WORD, party: LONG_WORD },
  ],
};

export default defineEntry({
  id: 'einvoice-list',
  title: 'E-invoices list',
  group: 'Sales',
  source: 'EInvoiceList.vue',
  about:
    'Vietnam’s e-invoices (issue 114): the counts by state, each a filter, and one row per invoice with its state in words and, once issued, its series and number. An invoice Pacioli doesn’t issue isn’t listed; one line says where its reason is.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'Every state once: issued, awaiting the code, queued, sending, refused (twice), not known, next in line',
      render: () => list(EINV_LIST),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'A count, focused',
      render: () => list(EINV_LIST),
      focus: '[data-test="einvoice-count"]',
    },
    {
      id: 'filtered',
      kind: 'other',
      label:
        'Filtered on refused: every count stays, so another state is one tap',
      render: () =>
        list(
          {
            ...EINV_LIST,
            invoices: (EINV_LIST.invoices ?? []).filter(
              (r) => r.state === 'refused'
            ),
          },
          'refused'
        ),
    },
    {
      id: 'adjusting',
      kind: 'other',
      label:
        'A credit note’s row: what it adjusts, and what it waits for (ui r146)',
      render: () => list(EINV_LIST_ADJUSTING),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing issued yet',
      render: () => list(EINV_LIST_EMPTY),
    },
    {
      id: 'empty-dates',
      kind: 'other',
      label: 'Nothing for these dates',
      render: () => h(EInvoiceList, { list: EINV_LIST_EMPTY, dated: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken invoice and customer name; cut at 200 of 412',
      render: () => list(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links.',
    loading: 'The page shows its own skeleton until the view answers.',
    error: 'The page says the view’s error above the list.',
  },
});
