import { defineComponent, h, ref } from 'vue';
import PayFields from '../../../src/components/till/PayFields.vue';
import { minus, paymentState, plus, sign } from '../../../src/lib/till';
import type { TillMethod } from '../../../src/lib/till';
import { as, SIGNED_IN } from '../../as';
import { GRAND_TOTAL, METHODS, VND_TOTAL } from '../../sample/till';
import { defineEntry } from '../../types';

/**
 * The fields as the till draws them, with their amounts kept here as the
 * page keeps them (type, press "the rest"), against the server's total.
 */
const fields = (
  start: Record<string, string>,
  o: {
    total?: string;
    currency?: string;
    methods?: TillMethod[];
    disabled?: boolean;
  } = {}
) =>
  h(
    defineComponent({
      setup() {
        const total = o.total ?? GRAND_TOTAL;
        const methods = o.methods ?? METHODS;
        const paid = ref<Record<string, string>>({ ...start });
        const list = () =>
          methods.map((m) => ({
            method: m.name,
            amount: paid.value[m.name] ?? '',
          }));
        const rest = (method: string) => {
          const others = list()
            .filter((p) => p.method !== method)
            .reduce((a, p) => plus(a, p.amount.trim() || '0'), '0');
          const left = minus(total, others);
          paid.value = { ...paid.value, [method]: sign(left) > 0 ? left : '' };
        };
        return () =>
          h('div', { class: 'space-y-2', style: 'max-width: 28rem' }, [
            h(PayFields, {
              methods,
              paid: paid.value,
              pay: paymentState(total, list(), methods),
              currency: o.currency ?? 'USD',
              disabled: Boolean(o.disabled),
              'onUpdate:paid': (v: Record<string, string>) => (paid.value = v),
              onRest: rest,
            }),
          ]);
      },
    })
  );

export default defineEntry({
  id: 'till-pay-fields',
  title: 'Payment and change',
  group: 'Till',
  source: 'till/PayFields.vue',
  about:
    'The till’s tenders as master has them (#73): one amount per method, cash first, each with “the rest”; under them what is still due, the change (cash only), or why the amounts can’t be taken. Type in them: the line follows.',
  states: [
    {
      id: 'short',
      kind: 'default',
      label: 'Priced at 15.66, nothing paid yet: still due',
      render: () => fields({}),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Cash (F4 at the till)',
      focus: '#till-pay-0',
      render: () => fields({}),
    },
    {
      id: 'change',
      kind: 'other',
      label: '20.00 in cash: the change',
      render: () => fields({ Cash: '20' }),
    },
    {
      id: 'split',
      kind: 'other',
      label: 'Card 5.00, the rest in cash',
      render: () => fields({ Card: '5.00', Cash: '10.66' }),
    },
    {
      id: 'card-over',
      kind: 'other',
      label: 'Card over the total: a card can’t give change',
      render: () => fields({ Card: '20' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Not an amount',
      render: () => fields({ Cash: 'abc' }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While the sale is sent',
      render: () => fields({ Cash: '20' }, { disabled: true }),
    },
    {
      id: 'vnd',
      kind: 'other',
      label: 'In VND: 1,285,000 due, 1,500,000 in cash',
      render: () =>
        fields({ Cash: '1500000' }, { total: VND_TOTAL, currency: 'VND' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Polish, with change',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.cashier, lang: 'pl' }, () => fields({ Cash: '20' })),
    },
  ],
  notApplicable: {
    loading:
      'shown once the cart is priced; before, the till shows its Price button',
  },
});
