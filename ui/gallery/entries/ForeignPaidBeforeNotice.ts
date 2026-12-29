import { h } from 'vue';
import ForeignPaidBeforeNotice from '../../src/components/ForeignPaidBeforeNotice.vue';
import type { ForeignPaidBefore } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import {
  ONLY_A_ROUNDING,
  PAYS_TOO_MUCH,
  RATES_WITH_OLD_PAYMENTS,
} from '../sample/foreignPaidBefore';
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
    'Frappe Books recorded a payment on an invoice in another currency without the amount in that currency (issue 432). An entry may pay more than is owed, or leave a rounding; year-end rates have the invoice for the first time, or leave it out. Above the decision on an approval or a batch, and on the draft’s own page. It never refuses.',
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
      label: 'Year-end rates: five invoices for the first time, one left out',
      render: show(RATES_WITH_OLD_PAYMENTS),
    },
    {
      id: 'rounding',
      kind: 'other',
      label: 'A last payment that leaves only a rounding',
      render: show(ONLY_A_ROUNDING),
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
      render: show(RATES_WITH_OLD_PAYMENTS, 'vi'),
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
      render: show(RATES_WITH_OLD_PAYMENTS, 'pl'),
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
