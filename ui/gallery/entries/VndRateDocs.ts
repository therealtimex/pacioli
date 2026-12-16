import { h } from 'vue';
import VndRateDocs from '../../src/components/VndRateDocs.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';
import { ADVANCED, LONG, MANY, SALE, BILL } from '../vndRatesSample';
import type { RateDocument } from '../../src/lib/vndRates';

const show = (docs: RateDocument[]) => () =>
  as(SIGNED_IN.vnOwner, () => h(VndRateDocs, { docs, booksCurrency: 'USD' }));

export default defineEntry({
  id: 'vnd-rate-docs',
  title: 'VND rates: the documents of one rate',
  group: 'Statements',
  source: 'VndRateDocs.vue',
  about:
    'On the VND rates page (issue 111), beside each rate: every document with its party and amount, three at first when there are more than four. An invoice paid in part before its date says so: that part should keep its own day’s rate.',
  notApplicable: {
    disabled: 'Links only.',
    loading: 'Shown once the page has read the documents.',
    error: 'A failed read is the page’s.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A sale and a bill of one day',
      render: show([SALE, BILL]),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Seven: three, then all in place',
      render: show(MANY),
    },
    {
      id: 'advance',
      kind: 'other',
      label: 'An invoice with a payment before it',
      render: show([ADVANCED]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on “Show all”',
      focus: '[data-test=rates-docs-all]',
      render: show(MANY),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name',
      render: show([LONG]),
    },
  ],
});
