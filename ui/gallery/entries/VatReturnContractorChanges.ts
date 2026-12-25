import { h } from 'vue';
import VatReturnContractorChanges from '../../src/components/VatReturnContractorChanges.vue';
import type { VatReturnContractorChanges as Changes } from '../../src/lib/vatReturn';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { VAT_RETURN_CONTRACTORS_LATE } from '../sample/vatReturn';

const block = (over: Partial<Changes> = {}) =>
  h(VatReturnContractorChanges, {
    changes: { ...VAT_RETURN_CONTRACTORS_LATE.contractorChanges!, ...over },
    currency: 'VND',
  });

export default defineEntry({
  id: 'vat-return-contractor-changes',
  title: 'Foreign contractors changed after a VAT return was due',
  group: 'Statements',
  source: 'VatReturnContractorChanges.vue',
  about:
    'Above Vietnam’s VAT return, only when its foreign contractors or their terms changed after its filing deadline and a line differs (issue 298): who, each line with that day’s contractors and with today’s, and what to do. Not printed or exported.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Added, taken off and on other terms',
      render: () => block(),
    },
    {
      id: 'one',
      kind: 'other',
      label: 'Only taken off',
      render: () => block({ added: [], otherTerms: [] }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name (wraps at 390)',
      render: () => block({ added: [LONG_WORD] }),
    },
  ],
  notApplicable: {
    focus: 'Its button is a base component, shown there.',
    disabled: 'Nothing in it can be off.',
    loading: 'It comes with the return, never on its own.',
    error: 'It comes with the return, never on its own.',
  },
});
