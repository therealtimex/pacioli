import { defineComponent, h, ref } from 'vue';
import ScanField from '../../../src/components/till/ScanField.vue';
import type { TillItem } from '../../../src/lib/till';
import { ITEMS, VN_ITEMS } from '../../sample/till';
import { defineEntry } from '../../types';

/** Each drawing's ids are its own (idPrefix). */
let drawn = 0;
const field = (
  o: {
    typed?: string;
    results?: TillItem[];
    note?: string;
    currency?: string;
    disabled?: boolean;
    idPrefix?: string;
  } = {}
) =>
  h(
    defineComponent({
      setup() {
        const idPrefix = o.idPrefix ?? `gallery-scan-${++drawn}`;
        const typed = ref(o.typed ?? '');
        const results = o.results ?? [];
        return () =>
          // Room for the items found, which are drawn over what's below.
          h(
            'div',
            { style: `min-height: ${results.length ? 14 : 5}rem` },
            h(ScanField, {
              idPrefix,
              modelValue: typed.value,
              results,
              active: results.length ? 0 : -1,
              note: o.note ?? '',
              currency: o.currency ?? 'USD',
              disabled: Boolean(o.disabled),
              'onUpdate:modelValue': (v: string) => (typed.value = v),
            })
          );
      },
    })
  );

export default defineEntry({
  id: 'till-scan-field',
  title: 'Scan or find an item',
  group: 'Till',
  source: 'till/ScanField.vue',
  about:
    'The till’s scan field (issue 77): a scanner types a code and Enter; words search, and the arrows and Enter, or a tap, choose an item. What was added, or not found, is said under it. See it work in the Screen "The till: a sale".',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Ready to scan',
      render: () => field(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus, with two items found',
      focus: '#gallery-scan-focus-scan',
      render: () =>
        field({
          typed: 'latte',
          results: ITEMS.slice(1, 3),
          idPrefix: 'gallery-scan-focus',
        }),
    },
    {
      id: 'added',
      kind: 'other',
      label: 'An item added',
      render: () => field({ note: 'Added: Oat milk latte (sample)' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Nothing found',
      render: () => field({ note: 'No item has the code or name “4006381”.' }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While a sale is sent',
      render: () => field({ disabled: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name, in VND',
      render: () => field({ typed: 'cà', results: VN_ITEMS, currency: 'VND' }),
    },
  ],
  notApplicable: {
    loading: 'The search is quick; the items found appear under the field.',
  },
});
