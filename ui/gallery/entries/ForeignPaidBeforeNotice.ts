import { h } from 'vue';
import ForeignPaidBeforeNotice from '../../src/components/ForeignPaidBeforeNotice.vue';
import type { ForeignPaidBefore } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LEFT_OUT_OF_RATES, PAYS_TOO_MUCH } from '../sample/foreignPaidBefore';
import { LEFT_OUT_AT_ONE } from '../sample/ratesOfOne';
import { defineEntry } from '../types';

const show = (foreignPaidBefore: ForeignPaidBefore, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(ForeignPaidBeforeNotice, { entries: [{ foreignPaidBefore }] })
  );

export default defineEntry({
  id: 'foreign-paid-before-notice',
  title: 'A foreign invoice that was paid in part in Frappe Books',
  group: 'Document',
  source: 'ForeignPaidBeforeNotice.vue',
  about:
    'Frappe Books recorded a payment on an invoice in another currency without the amount in that currency (issue 432). An entry may pay more than is owed, or year-end rates leave the invoice out. Above the decision on an approval or a batch, and on the draft’s own page. It never refuses.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A payment above about what is left',
      render: show(PAYS_TOO_MUCH),
    },
    {
      id: 'rates',
      kind: 'long',
      label: 'Year-end rates that leave three invoices out',
      render: show(LEFT_OUT_OF_RATES),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'The payment in Vietnamese',
      render: show(PAYS_TOO_MUCH, 'vi'),
    },
    {
      id: 'vi-rates',
      kind: 'long',
      label: 'The rates in Vietnamese',
      render: show(LEFT_OUT_OF_RATES, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'The payment in Polish',
      render: show(PAYS_TOO_MUCH, 'pl'),
    },
    {
      id: 'pl-rates',
      kind: 'long',
      label: 'The rates in Polish',
      render: show(LEFT_OUT_OF_RATES, 'pl'),
    },
    {
      id: 'at-one',
      kind: 'long',
      label: 'Bills at a rate of 1, one with rates booked before',
      render: show(LEFT_OUT_AT_ONE),
    },
    {
      id: 'at-one-vi',
      kind: 'long',
      label: 'The rate of 1 in Vietnamese',
      render: show(LEFT_OUT_AT_ONE, 'vi'),
    },
    {
      id: 'at-one-pl',
      kind: 'long',
      label: 'The rate of 1 in Polish',
      render: show(LEFT_OUT_AT_ONE, 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
