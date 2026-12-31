import { h } from 'vue';
import FuelVatRow from '../../src/components/FuelVatRow.vue';
import type { VatCutSettings } from '../../src/lib/api';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 462: made-up goods with no VAT declared. */
type Value = NonNullable<VatCutSettings['notDeclared']>;
const SOON: Value = {
  through: '2026-12-31',
  basis: '19/2026/QH16, 43/2026/NQ-CP',
  ended: false,
  onRevenue: false,
  vatUnknown: null,
  lowerRate: false,
  items: [{ name: 'Xăng A95' }, { name: 'Dầu diesel' }],
  itemGroups: [{ name: 'Xăng dầu' }],
  recurring: [{ name: 'Xăng hằng tháng' }],
  orders: [{ name: 'SO-1011' }],
  quotes: [],
  drafts: [],
};
const ENDED: Value = {
  ...SOON,
  ended: true,
  drafts: [{ name: 'SINV-1043' }],
};
const LONG: Value = {
  ...ENDED,
  items: Array.from({ length: 24 }, (_x, i) => ({
    name: `Dầu nhờn động cơ mẫu, can 18 lít, số ${i + 1}`,
  })),
};
const row = (value: Value) => () =>
  as(SIGNED_IN.vnOwner, () => h(FuelVatRow, { value }));

export default defineEntry({
  id: 'fuel-vat-row',
  title: 'Settings: which goods are fuel',
  group: 'Setup',
  source: 'FuelVatRow.vue',
  about:
    'Settings’ Tax group, Vietnam (issue 462): no VAT is declared on fuel up to 31/12/2026, and Pacioli can’t tell which goods are fuel. The row names what has no VAT declared and says what to tell the agent; it changes nothing. Shown only while there is something to ask about.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Before the day it ends',
      render: row(SOON),
    },
    {
      id: 'ended',
      kind: 'other',
      label: 'After it, with a draft dated since',
      render: row(ENDED),
    },
    {
      id: 'revenue',
      kind: 'other',
      label: 'VAT as a share of the revenue: none on sales',
      render: row({ ...SOON, onRevenue: true }),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'Nobody has said how the company pays VAT',
      render: row({ ...SOON, vatUnknown: 'vatMethod' }),
    },
    {
      id: 'lower-rate',
      kind: 'other',
      label: 'The owner recorded an extension of the 8% rate',
      render: row({ ...SOON, lowerRate: true }),
    },
    { id: 'long', kind: 'long', label: '24 items', render: row(LONG) },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Show all, focused',
      render: row(LONG),
      focus: '[data-test=fuel-vat-toggle-items]',
    },
  ],
  notApplicable: {
    disabled: 'Its one button is never off.',
    loading: 'Settings loads it.',
    error: 'Settings says so.',
  },
});
