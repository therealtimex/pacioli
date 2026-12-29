import { h } from 'vue';
import VatUnclearNotice from '../../src/components/VatUnclearNotice.vue';
import type { VatReturnIssue } from '../../src/lib/vatReturn';
import { as, SIGNED_IN } from '../as';
import { UNCLEAR } from '../sample/vatUnclear427';
import { defineEntry } from '../types';

const [SALES, WHICH_22] = UNCLEAR.unclear as VatReturnIssue[];
const [BEFORE] = UNCLEAR.wrong as VatReturnIssue[];
const [PAPERS] = UNCLEAR.papers as VatReturnIssue[];
const [LATE] = UNCLEAR.late as VatReturnIssue[];
const view = (issue: VatReturnIssue, several: boolean, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(VatUnclearNotice, { issue, several })
  );

export default defineEntry({
  id: 'vat-unclear-notice',
  title: 'VAT return: what can’t be told of filed returns',
  group: 'Statements',
  source: 'VatUnclearNotice.vue',
  about:
    'Vietnam (issue 427): VAT on accounts below 33311, or a [22], that Pacioli can’t tell of a filed return, month by month, with the way to the question.',
  notApplicable: {
    disabled: 'Nothing in it can be off: only links.',
    loading: 'It comes with the return, never on its own.',
    error: 'It comes with the return, never on its own.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One month: its words in full',
      render: view(WHICH_22, false),
    },
    {
      id: 'several',
      kind: 'other',
      label: 'Several months: the long words folded',
      render: view(SALES, true),
    },
    {
      id: 'before',
      kind: 'other',
      label: 'Before July 2026: no return to open',
      render: view(BEFORE, false),
    },
    {
      id: 'papers',
      kind: 'other',
      label: 'Papers one by one: no amount, some may be cancelled',
      render: view(PAPERS, true),
    },
    {
      id: 'late',
      kind: 'other',
      label: 'Entered late, and the corrected return may lack it (444)',
      render: view(LATE, true),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: '[data-test=vat-unclear-open]',
      render: view(WHICH_22, false),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: view(SALES, true, 'vi'),
    },
  ],
});
