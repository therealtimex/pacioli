import { computed, defineComponent, h, ref } from 'vue';
import PayFields from '../../../src/components/till/PayFields.vue';
import {
  minus,
  paymentState,
  plus,
  quickCash,
  sign,
} from '../../../src/lib/till';
import type { TillMethod } from '../../../src/lib/till';
import { t } from '../../../src/lib/session';
import { amt } from '../../../src/lib/format';
import { as, SIGNED_IN } from '../../as';
import {
  GRAND_TOTAL,
  METHODS,
  USD_NOTES,
  VND_NOTES,
  VND_TOTAL,
} from '../../sample/till';
import { defineEntry } from '../../types';

/** Still to pay, the change, or why not: the page's words (pages/Till.vue). */
function payWords(
  p: ReturnType<typeof paymentState>,
  currency: string
): string {
  if (p.problem === 'short')
    return t('till.pay.due', { amount: amt(p.due, currency) });
  if (p.problem === 'nonCashOver') return t('till.pay.nonCashOver');
  if (p.problem === 'amount') return t('till.pay.badAmount');
  return t('till.pay.change', { amount: amt(p.change, currency) });
}

/**
 * The fields as the till draws them, with their amounts kept here as the
 * page keeps them (type, a quick amount, "the rest", another method),
 * against the server's total.
 */
/** ui r140: each drawing's fields have ids of their own (idPrefix). */
let drawn = 0;
const fields = (
  start: Record<string, string>,
  o: {
    total?: string;
    currency?: string;
    notes?: string[];
    methods?: TillMethod[];
    sending?: boolean;
    /** The total is stale or being priced: no quick amounts to press. */
    stale?: boolean;
    /** The fields' id prefix (default: one of this drawing's own). */
    idPrefix?: string;
  } = {}
) =>
  h(
    defineComponent({
      setup() {
        const idPrefix = o.idPrefix ?? `gallery-pay-${++drawn}`;
        const total = o.total ?? GRAND_TOTAL;
        const currency = o.currency ?? 'USD';
        const methods = o.methods ?? METHODS;
        const paid = ref<Record<string, string>>({ ...start });
        const opened = ref<string[]>([]);
        const cash = methods.filter((m) => m.type === 'Cash');
        const shown = computed(() =>
          cash.length
            ? methods.filter(
                (m) =>
                  m.type === 'Cash' ||
                  opened.value.includes(m.name) ||
                  (paid.value[m.name] ?? '').trim() !== ''
              )
            : methods
        );
        const list = () =>
          methods.map((m) => ({
            method: m.name,
            amount: paid.value[m.name] ?? '',
          }));
        const pay = computed(() => paymentState(total, list(), methods));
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
              idPrefix,
              methods: shown.value,
              paid: paid.value,
              priced: true,
              quickFor: cash[0]?.name ?? null,
              quick: quickCash(total, o.notes ?? USD_NOTES),
              quickDisabled: Boolean(o.stale),
              others: methods.filter((m) => !shown.value.includes(m)),
              status: payWords(pay.value, currency),
              currency,
              canSell: !pay.value.problem && !o.sending && !o.stale,
              sending: Boolean(o.sending),
              onType: (m: string, v: string) =>
                (paid.value = { ...paid.value, [m]: v }),
              onRest: rest,
              onQuick: (a: string) =>
                cash[0] && (paid.value = { ...paid.value, [cash[0].name]: a }),
              onOther: (m: string) => {
                opened.value = [...opened.value, m];
                rest(m);
              },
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
    'The till’s payment (#73, #97): the cash received first, with quick amounts from the till’s own notes (the exact one first); the other methods one tap away, each opening with the rest; under them what is still due, the change (cash only), or why the amounts can’t be taken; then Sale, Sale and print, and Clear sale. Type and press in them: the line follows.',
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
      label: 'Focus on the cash received (F4 at the till)',
      focus: '#gallery-pay-focus-0',
      render: () => fields({}, { idPrefix: 'gallery-pay-focus' }),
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
      label: 'Card 5.00 opened, the rest in cash',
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
      render: () => fields({ Cash: '20' }, { sending: true }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'While the total is updated: no quick amounts to press',
      render: () => fields({}, { stale: true }),
    },
    {
      id: 'vnd',
      kind: 'other',
      label: 'In VND: 1,285,000 due, 1,500,000 in cash',
      render: () =>
        fields(
          { Cash: '1500000' },
          { total: VND_TOTAL, currency: 'VND', notes: VND_NOTES }
        ),
    },
    {
      id: 'cash-only',
      kind: 'other',
      label: 'A till with cash only: no other methods',
      render: () => fields({}, { methods: METHODS.slice(0, 1) }),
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
});
