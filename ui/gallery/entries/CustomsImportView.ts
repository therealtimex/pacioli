import { h } from 'vue';
import CustomsImportView from '../../src/components/CustomsImportView.vue';
import type { ImportRow } from '../../src/lib/customsImports';
import { as, SIGNED_IN } from '../as';
import {
  IMPORT_ASKS,
  IMPORT_CANCELLED,
  IMPORT_DONE,
  IMPORT_LEFT,
  IMPORT_PART,
  IMPORT_REVIEW,
} from '../sample/customsImports';
import { defineEntry } from '../types';

const one = (importRow: ImportRow, lang?: 'vi') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(CustomsImportView, { importRow }));

export default defineEntry({
  id: 'customs-import-view',
  title: 'Imports: one customs declaration',
  group: 'Statements',
  source: 'CustomsImportView.vue',
  about:
    'Vietnam (issue 403): where an import stands, step by step, with the one that needs the owner; its goods, its entry, and each payment slip with the VAT return that has it.',
  notApplicable: {
    disabled: 'It only shows and links; nothing on it can be off.',
    loading: 'The page shows its own loading state.',
    error: 'The page shows its own errors.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Paid, and on a return',
      render: one(IMPORT_DONE),
    },
    {
      id: 'review',
      kind: 'other',
      label: 'Waits for approval',
      render: one(IMPORT_REVIEW),
    },
    {
      id: 'part',
      kind: 'other',
      label: 'Partly paid',
      render: one(IMPORT_PART),
    },
    {
      id: 'asks',
      kind: 'other',
      label: 'The filed return doesn’t tell',
      render: one(IMPORT_ASKS),
    },
    {
      id: 'left',
      kind: 'other',
      label: 'Left out of a filed return, and without its entry',
      render: one(IMPORT_LEFT),
    },
    {
      id: 'cancelled',
      kind: 'other',
      label: 'Cancelled',
      render: one(IMPORT_CANCELLED),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the one next step',
      focus: '[data-test=customs-open-request]',
      render: one(IMPORT_REVIEW),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      render: one(IMPORT_PART, 'vi'),
    },
  ],
});
