import { h } from 'vue';
import CustomsImportList from '../../src/components/CustomsImportList.vue';
import type { ImportRow } from '../../src/lib/customsImports';
import { as, SIGNED_IN } from '../as';
import { IMPORT_DONE, IMPORTS } from '../sample/customsImports';
import { defineEntry } from '../types';

const list = (imports: ImportRow[], lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(CustomsImportList, { imports }));

export default defineEntry({
  id: 'customs-import-list',
  title: 'Imports: customs declarations by what they wait for',
  group: 'Statements',
  source: 'CustomsImportList.vue',
  about:
    'Vietnam (issue 403): each customs declaration stands once, under the first thing that needs somebody. What else it waits for is in its row.',
  notApplicable: {
    disabled: 'It only shows and links; nothing on it can be off.',
    loading: 'The page shows its own loading state.',
    error: 'The page shows its own errors.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One in each state',
      render: list(IMPORTS),
    },
    {
      id: 'done',
      kind: 'other',
      label: 'Nothing is open',
      render: list([IMPORT_DONE]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a declaration',
      focus: '[data-test=customs-open]',
      render: list([IMPORT_DONE]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: list(IMPORTS, 'vi'),
    },
  ],
});
