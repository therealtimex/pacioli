import { h } from 'vue';
import HouseholdMethodsSheet from '../../src/components/HouseholdMethodsSheet.vue';
import type { HouseholdMethods } from '../../src/lib/householdMethods';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  METHODS_2026,
  METHODS_DECEMBER,
  METHODS_LOSS,
  METHODS_MISSING,
  METHODS_OVER,
  METHODS_SO_FAR,
} from '../sample/householdMethods';

const sheet = (m: HouseholdMethods, isOwner = true) =>
  h(HouseholdMethodsSheet, { m, isOwner });

export default defineEntry({
  id: 'household-methods-sheet',
  title: 'Household income tax by each method',
  group: 'Statements',
  source: 'HouseholdMethodsSheet.vue',
  about:
    'A household’s income tax on revenue and on income, from the same books (issue 112): each column starts with its result, then the steps. Never recommends one: revenue first, no colour, no difference. The income method gives both readings of the 1 billion at the same weight until it is confirmed. A method not open for the year still to choose is said above its figures; a missing figure gives its reason and the way to fix it. One link at the end, for the owner with a choice.',
  notApplicable: {
    focus: 'Two plain links; focus is the shared link’s.',
    disabled: 'Read-only: nothing to turn off.',
    loading: 'The page’s StateBlock shows it.',
    error: 'The page’s StateBlock shows it.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Last year, both readings of the income method, a choice to make',
      render: () => sheet(METHODS_2026),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'No figure by either, with why: no sector group, no costs',
      render: () => sheet(METHODS_MISSING),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long business line with no sector group',
      render: () =>
        sheet({
          ...METHODS_MISSING,
          onRevenue: {
            ...METHODS_MISSING.onRevenue,
            noGroup: ['Bán hàng', `Sửa chữa xe máy ${LONG_WORD}`],
          },
        }),
    },
    {
      id: 'income-only',
      kind: 'other',
      label: 'Over 10 billion: two groups, no reduction, on income only',
      render: () => sheet(METHODS_OVER),
    },
    {
      id: 'one-reading',
      kind: 'other',
      label: 'A loss: one income figure, nothing unconfirmed; 2 years running',
      render: () => sheet(METHODS_LOSS),
    },
    {
      id: 'december',
      kind: 'other',
      label: 'December: what is open for 2027 is on the revenue so far',
      render: () => sheet(METHODS_DECEMBER),
    },
    {
      id: 'so-far',
      kind: 'other',
      label: 'This year, 1 billion or less so far: no income tax either way',
      render: () => sheet(METHODS_SO_FAR),
    },
  ],
});
