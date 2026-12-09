import { h } from 'vue';
import CashierMark from '../../../src/components/till/CashierMark.vue';
import { as, SIGNED_IN } from '../../as';
import { CASHIER } from '../../sample/till';
import { defineEntry } from '../../types';

export default defineEntry({
  id: 'till-cashier-mark',
  title: 'Cashier’s own sign-in',
  group: 'Till',
  source: 'till/CashierMark.vue',
  about:
    'For the owner, beside a cashier’s name: the session was run on that cashier’s own sign-in (#65), not on the owner’s.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Beside the cashier’s name',
      render: () =>
        as(SIGNED_IN.owner, () =>
          h('span', null, [CASHIER, h(CashierMark, { login: 'sample-login' })])
        ),
    },
  ],
  notApplicable: {
    focus: 'a mark is read, not focused',
    disabled: 'a mark is read, not used',
    loading: 'shown with its row',
    error: 'no error of its own',
    long: 'one short word; the name beside it wraps',
  },
});
