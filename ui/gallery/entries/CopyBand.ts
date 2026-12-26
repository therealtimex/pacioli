import { h } from 'vue';
import CopyBand from '../../src/components/CopyBand.vue';
import type { CompanyCopyView } from '../../src/lib/companyCopy';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 376: the band of a copy, over every page. */
const COPY: CompanyCopyView = {
  id: '7bd2',
  name: 'Test copy',
  documents: 'read',
};
const band =
  (companyCopy: CompanyCopyView, who: Partial<typeof SIGNED_IN.owner> = {}) =>
  () =>
    as({ ...SIGNED_IN.owner, ...who, companyCopy }, () => h(CopyBand));

export default defineEntry({
  id: 'copy-band',
  title: 'The band of a copy',
  group: 'Setup',
  source: 'CopyBand.vue',
  about:
    'Over every page of a company file that is a copy (issue 376), sign-in and Companies too: which copy it is, that it isn’t the books, and what can be done in it. A file that doesn’t fit its place says first that the owner has to decide, with the way to Settings for the owner. The books have no band.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Read only',
      render: band(COPY),
    },
    {
      id: 'try',
      kind: 'other',
      label: 'Documents can be tried',
      alone: true,
      render: band({ ...COPY, documents: 'try' }),
    },
    {
      id: 'decide',
      kind: 'other',
      label: 'A copy where the books were: the owner decides',
      alone: true,
      render: band({ ...COPY, undecided: 'copyInBooksPlace' }),
    },
    {
      id: 'decide-unmarked',
      kind: 'other',
      label: 'An unmarked file where a copy was, for a cashier',
      alone: true,
      render: band(
        {
          id: null,
          name: null,
          documents: 'read',
          undecided: 'booksInCopyPlace',
          before: { id: '7bd2', name: 'Test copy' },
        },
        { role: 'cashier', owner: false, credential: null }
      ),
    },
    {
      id: 'unsure',
      kind: 'other',
      label: 'Pacioli can’t tell',
      alone: true,
      render: band({
        id: null,
        name: null,
        documents: 'read',
        undecided: 'placeUnreadable',
      }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The way to Settings, focused',
      alone: true,
      focus: '[data-test=copy-band-decide]',
      render: band({ ...COPY, undecided: 'copyInBooksPlace' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A name as long as it can be, in Polish',
      alone: true,
      render: band(
        {
          ...COPY,
          name: 'KopiaKsiągDoPróbnegoZamknięciaRokuObrotowego2026ZWariantemB1',
        },
        { lang: 'pl' }
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: band({ ...COPY, documents: 'try' }, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled: 'It is to read; its one link goes to Settings.',
    loading: 'It shows once the company is known.',
    error: 'When it can’t be read, what was shown stays.',
  },
});
