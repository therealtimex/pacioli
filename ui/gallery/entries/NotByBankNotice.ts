import { h } from 'vue';
import NotByBankNotice from '../../src/components/NotByBankNotice.vue';
import type { NotByBank } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import {
  ANSWERED,
  CASH_YEAR,
  CASH_YEAR_BEFORE,
  CONTRACTOR_NOW,
  IN_TIME,
  NOT_BY_BANK,
  NOT_BY_BANK_MANY,
  NOT_IN_DONG,
} from '../sample/notByBank';
import { defineEntry } from '../types';

const show =
  (
    views: NotByBank[],
    of: 'vat' | 'cost' = 'vat',
    lang?: 'vi' | 'pl',
    opened = false
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(NotByBankNotice, { views, of, opened })
    );
const YEARS = [CASH_YEAR, CASH_YEAR_BEFORE];

export default defineEntry({
  id: 'not-by-bank-notice',
  title: 'Purchases not paid by bank',
  group: 'Document',
  source: 'NotByBankNotice.vue',
  about:
    'In Vietnam: purchases of 5 million đồng or more that weren’t paid by bank may not be deductible (issue 293). Above 01/GTGT with their VAT, folded to its sums until “Show bills”, and under 03/TNDN with their cost. It changes no figure; what the books can’t tell stands apart and is never added up. The first five of each group, then the rest.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On the VAT return',
      render: show([NOT_BY_BANK]),
    },
    {
      id: 'in-time',
      kind: 'other',
      label: 'Still in time to pay by bank',
      render: show([IN_TIME], 'vat', undefined, true),
    },
    {
      id: 'answered',
      kind: 'other',
      label: 'Some bills go by an answer',
      render: show([ANSWERED], 'vat', undefined, true),
    },
    {
      id: 'contractor-now',
      kind: 'other',
      label: 'The supplier is a foreign contractor now (issue 298)',
      render: show([CONTRACTOR_NOW], 'vat', undefined, true),
    },
    {
      id: 'cost',
      kind: 'other',
      label: 'On the income tax return',
      render: show(YEARS, 'cost'),
    },
    {
      id: 'many',
      kind: 'long',
      label: 'Many bills',
      render: show([NOT_BY_BANK_MANY], 'vat', undefined, true),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show([NOT_BY_BANK], 'vat', 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show(YEARS, 'cost', 'pl'),
    },
    {
      id: 'unread',
      kind: 'other',
      label: 'Books not in đồng',
      render: show([NOT_IN_DONG]),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
