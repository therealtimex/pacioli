import { computed, defineComponent, h, ref } from 'vue';
import CartTable from '../../../src/components/till/CartTable.vue';
import { cartIssues } from '../../../src/lib/till';
import type { CartLine } from '../../../src/lib/till';
import { ITEMS, line, VN_ITEMS } from '../../sample/till';
import { defineEntry } from '../../types';

/** The cart with its lines kept here, as the page keeps them. */
const cart = (
  lines: CartLine[],
  o: { currency?: string; editable?: boolean } = {}
) =>
  h(
    defineComponent({
      setup() {
        const own = ref(lines.map((l) => ({ ...l })));
        const issues = computed(() =>
          cartIssues(own.value, o.currency ?? 'USD')
        );
        return () =>
          h(CartTable, {
            cart: own.value,
            issues: issues.value,
            currency: o.currency ?? 'USD',
            canChangeRate: Boolean(o.editable),
            canEditDiscount: Boolean(o.editable),
            onRemove: (i: number) => own.value.splice(i, 1),
          });
      },
    })
  );
const TWO = [line(ITEMS[0]), line(ITEMS[1], '2')];

export default defineEntry({
  id: 'till-cart-table',
  title: 'The cart',
  group: 'Till',
  source: 'till/CartTable.vue',
  about:
    'The sale’s lines at the till (issue 77): the quantity is typed here, and the rate and a discount where the till allows them; × takes a line out. A quantity that can’t be sold says why under its item.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two items',
      render: () => cart(TWO),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing in it yet',
      render: () => cart([]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a quantity',
      focus: '[data-test=till-qty]',
      render: () => cart(TWO),
    },
    {
      id: 'editable',
      kind: 'other',
      label: 'A till that lets rates and discounts be typed',
      render: () => cart(TWO, { editable: true }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'More than is in stock',
      render: () => cart([line(ITEMS[3], '9')]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, in VND, with a discount',
      render: () =>
        cart([line(VN_ITEMS[0], '12', '7.5')], {
          currency: 'VND',
          editable: true,
        }),
    },
  ],
  notApplicable: {
    disabled: 'The lines stay open to changes until the sale is sent.',
    loading: 'The lines are the page’s own; only their total is asked for.',
  },
});
