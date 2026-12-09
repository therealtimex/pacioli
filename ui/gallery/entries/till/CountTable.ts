import { defineComponent, h, ref } from 'vue';
import CountTable from '../../../src/components/till/CountTable.vue';
import { USD_NOTES, VND_NOTES } from '../../sample/till';
import { defineEntry } from '../../types';

/** The count, kept here as the page keeps it: type in it. */
const count = (
  idPrefix: string,
  start: Record<string, string>,
  o: { currency?: string; notes?: string[]; disabled?: boolean } = {}
) =>
  h(
    defineComponent({
      setup() {
        const v = ref<Record<string, string>>({ ...start });
        return () =>
          h('div', { style: 'max-width: 28rem' }, [
            h(CountTable, {
              denominations: o.notes ?? USD_NOTES,
              currency: o.currency ?? 'USD',
              modelValue: v.value,
              idPrefix,
              disabled: o.disabled,
              'onUpdate:modelValue': (x: Record<string, string>) =>
                (v.value = x),
            }),
          ]);
      },
    })
  );

const CLOSING = { '100': '2', '20': '2', '10': '1', '1': '4', '0.25': '1' };

export default defineEntry({
  id: 'till-count-table',
  title: 'Count by note or by total',
  group: 'Till',
  source: 'till/CountTable.vue',
  about:
    'Counting the drawer at opening and at closing: note by note (#73), a count per note, each line’s value and the total, with Enter moving to the next note; or by total (#97), one amount, for a till that doesn’t count its notes. A till with no notes set counts by total only.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A closing count: 254.25',
      render: () => count('g-ct-1', CLOSING),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'Nothing counted yet',
      render: () => count('g-ct-2', {}),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the first note',
      focus: '#g-ct-3-0',
      render: () => count('g-ct-3', {}),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Not a whole number',
      render: () => count('g-ct-4', { ...CLOSING, '20': '2.5' }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While the close is sent',
      render: () => count('g-ct-5', CLOSING, { disabled: true }),
    },
    {
      id: 'vnd-large',
      kind: 'long',
      label: 'In VND, large notes and long numbers (see 390)',
      render: () =>
        count(
          'g-ct-6',
          {
            '500000': '48',
            '200000': '125',
            '100000': '230',
            '50000': '97',
            '20000': '310',
            '10000': '1204',
          },
          { currency: 'VND', notes: VND_NOTES }
        ),
    },
    {
      id: 'by-total',
      kind: 'other',
      label: 'Counted by total: 254.25',
      render: () => count('g-ct-7', { by: 'total', total: '254.25' }),
    },
    {
      id: 'by-total-error',
      kind: 'other',
      label: 'By total, more decimals than the currency has',
      render: () => count('g-ct-8', { by: 'total', total: '254.255' }),
    },
    {
      id: 'no-notes',
      kind: 'other',
      label: 'A till with no notes set (VND): by total only',
      render: () =>
        count('g-ct-9', { total: '12500000' }, { currency: 'VND', notes: [] }),
    },
  ],
  notApplicable: {
    loading: 'drawn with the till, which loads first',
  },
});
