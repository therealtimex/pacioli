import { h } from 'vue';
import FctReturnForm from '../../src/components/FctReturnForm.vue';
import type { FctReturn } from '../../src/lib/fctReturn';
import { LONG_WORD } from '../demo';
import {
  BUSY,
  harbor,
  MONTH,
  MOVED_IN,
  ONE,
  GOODS_APART,
} from '../fctReturnSample';
import { defineEntry } from '../types';

const show = (ret: FctReturn) => () =>
  // Landscape paper is wider than a phone: it scrolls in a frame of its own.
  h(
    'div',
    {
      class: 'overflow-x-auto',
      role: 'region',
      tabindex: 0,
      'aria-label': 'The printed form (sample)',
    },
    [h(FctReturnForm, { ret, companyName: 'Sample VN (sample)' })]
  );

export default defineEntry({
  id: 'fct-return-form',
  title: 'Contractor tax return 01/NTNN, on paper',
  group: 'Statements',
  source: 'FctReturnForm.vue',
  about:
    'What the contractor tax return prints (issue 109): Part I’s own table, columns (1) to (14), landscape, with the preview sentence and whatever makes the total less than whole. Paper colours in every theme.',
  states: [
    {
      id: 'moved-in',
      kind: 'other',
      label:
        'September with an October tax entry linked: the note under the form',
      render: show(MOVED_IN),
    },
    {
      id: 'default',
      kind: 'default',
      label: 'One contractor',
      render: show(MONTH),
    },
    {
      id: 'busy',
      kind: 'other',
      label: 'Two contractors, one left out and one that differs',
      render: show(BUSY),
    },
    {
      id: 'one-payment',
      kind: 'other',
      label: 'One payment',
      render: show(ONE),
    },
    {
      id: 'goods',
      kind: 'other',
      label: 'Goods and services priced separately: a row each',
      render: show(GOODS_APART),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: show({
        ...MONTH,
        contractors: [{ ...harbor, party: `${LONG_WORD} (sample)` }],
      }),
    },
  ],
  notApplicable: {
    focus: 'Paper: nothing takes focus.',
    disabled: 'Paper: nothing to press.',
    loading: 'It prints once the figures are there.',
    error: 'It prints once the figures are there.',
  },
});
