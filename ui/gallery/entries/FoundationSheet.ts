import { h } from 'vue';
import FoundationSheet from '../../src/components/FoundationSheet.vue';
import type { GrantsView } from '../../src/lib/foundation';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  FOUNDATION_CANT_YET,
  FOUNDATION_DISTRIBUTION,
  FOUNDATION_GRANT_DETAIL,
  FOUNDATION_GRANTS,
  FOUNDATION_VALUES,
} from '../sample/foundation';

type Props = InstanceType<typeof FoundationSheet>['$props'];
const sheet = (extra: Partial<Props> = {}) =>
  h(FoundationSheet, {
    distribution: FOUNDATION_DISTRIBUTION,
    values: FOUNDATION_VALUES,
    grants: FOUNDATION_GRANTS,
    owner: true,
    me: 'Owner (synthetic)',
    ...extra,
  });

const NONE: GrantsView = {
  totals: {
    counted: 0,
    awaiting: 0,
    approved: '0.00',
    paid: '0.00',
    reduced: '0.00',
    left: '0.00',
    waiting: '0.00',
  },
  grants: [],
};
const LONG: GrantsView = {
  ...FOUNDATION_GRANTS,
  grants: [
    {
      ...FOUNDATION_GRANTS.grants[0],
      grantee: `${LONG_WORD} (synthetic)`,
      purpose: LONG_WORD,
      amount: '987654321098765.00',
    },
  ],
};

export default defineEntry({
  id: 'foundation-sheet',
  title: 'Foundation page',
  group: 'Statements',
  source: 'FoundationSheet.vue',
  about:
    'A US private foundation’s year (issue 105, 105-7): the minimum distribution with its warnings, the month-end investment values with “Record values” or “Change values”, and the grants with each one’s history. The preparer’s figures card and the values form go in its slots (the page’s).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The owner: worked out, due and expiring warnings, a history open',
      render: () =>
        sheet({
          open: ['GR-0001'],
          details: { 'GR-0001': FOUNDATION_GRANT_DETAIL },
        }),
    },
    {
      id: 'cant-yet',
      kind: 'other',
      label: 'Not worked out yet: a month, last year’s figure and line 1c',
      render: () => sheet({ distribution: FOUNDATION_CANT_YET }),
    },
    {
      id: 'viewer',
      kind: 'other',
      label:
        'A viewer: the rejected commitment says only that it isn’t counted',
      render: () => sheet({ owner: false, viewer: true }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No grants yet',
      render: () => sheet({ grants: NONE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The distribution refused (the page’s words above the card)',
      render: () =>
        sheet({
          distribution: null,
          distributionError: 'No fiscal year of this company begins in 2024.',
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken grantee and purpose, a large amount',
      render: () => sheet({ grants: LONG }),
    },
  ],
  notApplicable: {
    focus:
      'Its buttons take the theme’s focus ring; nothing is focused on its own.',
    disabled: 'Nothing is disabled: a button shows only when it can act.',
    loading:
      'Shown once the page has read the views; the page shows the skeleton.',
  },
});
