import { h } from 'vue';
import NotesChanged from '../../src/components/NotesChanged.vue';
import type { NotesChanged as Changed } from '../../src/lib/notesShown';
import { t } from '../../src/lib/session';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const box = (o: Partial<Changed>) =>
  h(NotesChanged, {
    changed: {
      how: 'stopped',
      came: [],
      gone: [],
      documents: [],
      inside: false,
      ...o,
    },
  });

export default defineEntry({
  id: 'notes-changed',
  title: 'The notes have changed since they were read',
  group: 'Document',
  source: 'NotesChanged.vue',
  about:
    'Beside the decision (task small75): an approval was stopped, or the page read itself again, because Pacioli’s notes aren’t those that were read; which are new or gone, and in a batch of which documents. It takes the focus only when an approval was stopped.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Approve was stopped: a new note',
      render: () => box({ came: [t('maybeTwice.title')] }),
    },
    {
      id: 'seen',
      kind: 'other',
      label: 'The page read itself again: one new, one gone',
      render: () =>
        box({
          how: 'seen',
          came: [t('maybeTwice.title')],
          gone: [t('billedTwice.title')],
        }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: inside a note, twelve documents',
      render: () =>
        box({
          inside: true,
          documents: Array.from({ length: 12 }, (_, i) => `SINV-10${i + 10}`),
        }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The page couldn’t be read again',
      render: () => box({ how: 'notRead' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long word (wraps at 390)',
      render: () => box({ came: [LONG_WORD], documents: [LONG_WORD] }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing in it to press.',
    loading: 'Shown once the page has been read again.',
    focus: 'The box takes the focus itself; nothing inside it does.',
  },
});
