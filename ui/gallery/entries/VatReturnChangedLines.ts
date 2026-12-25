import { h } from 'vue';
import VatReturnChangedLines from '../../src/components/VatReturnChangedLines.vue';
import type { VatReturnChanges } from '../../src/lib/vatReturn';
import { defineEntry } from '../types';
import {
  VAT_RETURN_CHANGED,
  VAT_RETURN_CONTRACTORS_LATE,
  VAT_RETURN_TOO_LITTLE,
} from '../sample/vatReturn';

const table = (lines: VatReturnChanges['lines'], before?: string) =>
  h(VatReturnChangedLines, { lines, currency: 'VND', before });

export default defineEntry({
  id: 'vat-return-changed-lines',
  title: 'Lines of a VAT return, before and now',
  group: 'Statements',
  source: 'VatReturnChangedLines.vue',
  about:
    'The lines that differ, in the two notices above Vietnam’s VAT return (issues 289, 291 and 298). Up to nine are all shown; of more, the key ones first, with a button for the rest.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nine lines, all shown',
      render: () => table(VAT_RETURN_TOO_LITTLE.changes!.lines),
    },
    {
      id: 'day',
      kind: 'other',
      label: 'Before is a day',
      render: () =>
        table(
          VAT_RETURN_CONTRACTORS_LATE.contractorChanges!.lines,
          '2026-11-20'
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'More than nine: the key ones first',
      render: () => table(VAT_RETURN_CHANGED.changes!.lines),
    },
  ],
  notApplicable: {
    focus: 'Its button is the base Button, shown there.',
    disabled: 'Nothing in it can be off.',
    loading: 'It comes with the return, never on its own.',
    error: 'It comes with the return, never on its own.',
  },
});
