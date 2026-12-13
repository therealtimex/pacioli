import { h } from 'vue';
import { LONG_WORD } from '../demo';
import type { VNodeChild } from 'vue';
import ImportSourceNote from '../../src/components/ImportSourceNote.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const note = (source: unknown, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(ImportSourceNote, { source }));
const FULL = {
  mapping: 'Sổ phụ ngân hàng (sample)',
  number: 'FT26345',
  importedAt: '2026-12-11T09:05:00.000Z',
};

export default defineEntry({
  id: 'import-source-note',
  title: 'Document: where an import came from',
  group: 'Document',
  source: 'ImportSourceNote.vue',
  about:
    'Where a CSV import made the document from: its mapping, the source’s own number and when, so the approver can check the draft against the file. Read from the import record, never signed: outside the content, muted, with a dashed edge, and it says it isn’t part of what you approve.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Mapping, source number and date',
      render: note(FULL),
    },
    {
      id: 'no-mapping',
      kind: 'other',
      label: 'From a CSV file, mapping unknown, no number',
      render: note({ importedAt: FULL.importedAt }),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long mapping name, and one word longer than the line: it breaks inside the word',
      render: note({
        ...FULL,
        mapping: `Sổ-phụ-Vietcombank-tài-khoản-thanh-toán-VND-chi-nhánh-Thủ-Đức-(sample)-${LONG_WORD}`,
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: note(FULL, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Words only: nothing to act on.',
    disabled: 'Words only: nothing to act on.',
    loading: 'Shown with its document, never on its own.',
    error: 'Nothing is shown without an import record.',
  },
});
