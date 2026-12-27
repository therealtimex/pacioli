import { h } from 'vue';
import type { ListedImports } from '../../../agent-tools/viewTypes';
import VatListImports from '../../src/components/VatListImports.vue';
import { as, SIGNED_IN } from '../as';
import { LISTED_IMPORTS, ONLY_ON_BILLS } from '../sample/vatListImports';
import { defineEntry } from '../types';

const of = (imports: ListedImports, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(VatListImports, { imports }));

export default defineEntry({
  id: 'vat-list-imports',
  title: 'VAT invoice lists: imports with customs papers',
  group: 'Statements',
  source: 'VatListImports.vue',
  about:
    'Issue 403 (Vietnam): under the purchase list, the imports by the slip that paid their VAT, and the sums as the VAT return has them. The same goods on a supplier’s bill are taken off, so nothing counts twice.',
  notApplicable: {
    disabled: 'It only shows and links.',
    loading: 'The page shows its own loading state.',
    error: 'The page shows its own errors.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One with its slip, one without VAT at import',
      render: of(LISTED_IMPORTS),
    },
    {
      id: 'bills',
      kind: 'other',
      label: 'Only the bill is in this list; the slip is on another return',
      render: of(ONLY_ON_BILLS),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a declaration',
      focus: 'a',
      render: of(LISTED_IMPORTS),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: of(LISTED_IMPORTS, 'vi'),
    },
  ],
});
