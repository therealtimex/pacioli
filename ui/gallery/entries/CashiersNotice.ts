import { h } from 'vue';
import CashiersNotice from '../../src/components/CashiersNotice.vue';
import type { Cashier } from '../../src/lib/cashiers';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const cashier = (
  n: number,
  fullName: string,
  makeNew: Cashier['makeNew'] = 'none'
): Cashier => ({
  id: `CSH-0000000${n}`,
  fullName,
  madeAt: '2026-11-02T03:00:00.000Z',
  madeBy: 'Sample Owner',
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
  makeNew,
});
const TWO = [cashier(1, 'Sample Ann'), cashier(2, 'Sample Bo')];

/** Issue 398: cashiers to make a new sign-in in time, on Home. */
const home = (cashiers: Cashier[], lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(CashiersNotice, { cashiers, oldUntil: '2027-01-15', home: true })
  );

export default defineEntry({
  id: 'cashiers-notice',
  title: 'Cashiers who need a new sign-in',
  group: 'Setup',
  source: 'CashiersNotice.vue',
  about:
    'For the owner only (issue 398): cashiers whose till sign-in the owner’s key hasn’t signed, what to do and until when. Nobody is locked out yet. A sign-in that was changed in the company file is named apart. On Home, under “Needs you”, it has a button to the Cashiers page; at the top of that page it has none, since each row has its own. Nothing shows when every sign-in is signed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On Home, two cashiers',
      render: home(TWO),
    },
    {
      id: 'changed',
      kind: 'other',
      label: 'One was changed in the file',
      render: home([...TWO, cashier(3, 'Sample Cy', 'changed')]),
    },
    {
      id: 'page',
      kind: 'other',
      label: 'On the Cashiers page',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          h(CashiersNotice, { cashiers: TWO, oldUntil: '2027-01-15' })
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name with one unbroken word',
      render: home([cashier(1, LONG_WORD)]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: home(TWO, 'vi'),
    },
    { id: 'pl', kind: 'other', label: 'In Polish', render: home(TWO, 'pl') },
  ],
  notApplicable: {
    focus: 'Its one control is a Button, shown there.',
    disabled: 'Its one control always opens the Cashiers page.',
    loading: 'The page reads the cashiers and gives them to it.',
    error: 'The page says what it couldn’t check.',
  },
});
