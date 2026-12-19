import { h } from 'vue';
import CovenantsGroup from '../../src/components/CovenantsGroup.vue';
import type { CovenantSet } from '../../src/lib/covenants';
import { as, SIGNED_IN } from '../as';
import { BANK_D, COVENANT_CHART, LENDER_E } from '../sample/covenants';
import { answered, views } from '../sampleApi';
import { defineEntry } from '../types';

/** Issue 241: Settings' Lenders group: a row per lender, then one to add. */
const CHART = views({
  accounts: {
    chart: { count: COVENANT_CHART.length, accounts: COVENANT_CHART },
  },
});
const group =
  (sets: CovenantSet[], owner = true) =>
  () =>
    as(SIGNED_IN.owner, () =>
      answered({ view: CHART }, () =>
        h(CovenantsGroup, {
          sets,
          owner,
          reload: () => Promise.resolve(true),
        })
      )
    );

export default defineEntry({
  id: 'covenants-group',
  title: 'Settings: Lenders',
  group: 'Setup',
  source: 'CovenantsGroup.vue',
  about:
    'Settings’ Lenders group (issue 241): a row per lender’s saved covenants, then a row that adds a lender (the owner only). Anyone else reads the saved rows; with none saved, they see no group.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two lenders and Add',
      render: group([BANK_D, LENDER_E]),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'None saved: only Add',
      render: group([]),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'Not the owner: the rows, no Add',
      render: group([BANK_D], false),
    },
  ],
  notApplicable: {
    focus: 'The group holds rows; each row’s own entry shows its focus.',
    loading: 'The page reads the settings before the group shows.',
    error: 'The page says why the settings couldn’t be read.',
    long: 'Each row’s entry shows Polish.',
    disabled: 'Only the owner gets Change and Add (the reader state).',
  },
});
