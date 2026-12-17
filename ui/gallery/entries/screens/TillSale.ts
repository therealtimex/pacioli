import { h } from 'vue';
import TillSale from '../../screens/TillSale.vue';
import { SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import { VN_COMPANY } from '../../sample/company';
import {
  ITEMS,
  line,
  METHODS,
  USD_NOTES,
  VN_ITEMS,
  VND_NOTES,
} from '../../sample/till';
import { inShell } from '../../screenShell';
import { defineEntry } from '../../types';

type Props = Partial<InstanceType<typeof TillSale>['$props']>;

/** The Screen in the real shell, on /till, signed in as the cashier. */
const screen = (o: Props = {}, who: SampleSession = SIGNED_IN.cashier) =>
  inShell({ who, route: '/till' }, () =>
    h(TillSale, {
      items: ITEMS,
      currency: 'USD',
      methods: METHODS,
      notes: USD_NOTES,
      tax: 8,
      ...o,
    })
  );
const CART = [line(ITEMS[0]), line(ITEMS[1])];

export default defineEntry({
  id: 'screen-till-sale',
  title: 'The till: a sale',
  group: 'Screens',
  source: 'screens/TillSale.vue',
  about:
    'One sale at the till (issue 77) from the real parts: find an item (type "latte"), the cart, the total, the payment and the finished sale; on a phone the total and Sale stay at the bottom. It works on sample items, with one tax, and saves nothing; the real till’s totals are the server’s. Left out: opening and closing the drawer, returns, and the list of sales. The F keys, printing, Close the till and Till sessions do nothing here.',
  states: [
    {
      id: 'paying',
      kind: 'default',
      label: 'Two items, 20.00 in cash: the change',
      render: () => screen({ cart: CART, paid: { Cash: '20' } }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'An empty cart',
      render: () => screen(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Finding an item: "latte" finds two',
      focus: '#till-scan',
      render: () => screen({ cart: CART.slice(0, 1), typed: 'latte' }),
    },
    {
      id: 'sold',
      kind: 'other',
      label: 'The sale finished, with its receipt',
      render: () => screen({ cart: CART, paid: { Cash: '20' }, state: 'sold' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'More than is in stock: no total until it’s fixed',
      render: () => screen({ cart: [line(ITEMS[3], '9'), line(ITEMS[1])] }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'While the total is updated',
      render: () => screen({ cart: CART, state: 'updating' }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While the sale is sent',
      render: () =>
        screen({ cart: CART, paid: { Cash: '20' }, state: 'sending' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, long names, rates and discounts typed (VND)',
      render: () =>
        screen(
          {
            items: VN_ITEMS,
            currency: 'VND',
            notes: VND_NOTES,
            tax: 10,
            cart: [line(VN_ITEMS[0], '2', '5'), line(VN_ITEMS[1], '3')],
            paid: { Cash: '3000000' },
            canChangeRate: true,
            canEditDiscount: true,
          },
          { ...SIGNED_IN.cashier, lang: 'vi', companyView: VN_COMPANY }
        ),
    },
  ],
});
