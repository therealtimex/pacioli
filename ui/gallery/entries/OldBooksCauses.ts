import { h } from 'vue';
import OldBooksCauses from '../../src/components/OldBooksCauses.vue';
import { as, SIGNED_IN } from '../as';
import { OLD_BOOKS_CAUSES } from '../sample/oldBooks';
import type { OldBooksCauses as Causes } from '../../src/lib/oldBooks';
import { defineEntry } from '../types';

const causes = OLD_BOOKS_CAUSES.causes!;
const list = (of: Causes, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    h(OldBooksCauses, { causes: of, file: OLD_BOOKS_CAUSES.journalFile!.name })
  );

export default defineEntry({
  id: 'old-books-causes',
  title: 'Trial balance: entries that differ from the old journal',
  group: 'Statements',
  source: 'OldBooksCauses.vue',
  about:
    'In a comparison of a period with old books (issue 309), when its old journal was given too: each entry that differs, with what each of the two books has, and by account what these entries don’t explain. It doesn’t say which book is right.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A draft, another account, only in Pacioli, and a rest',
      render: list(causes),
    },
    {
      id: 'long-pl',
      kind: 'long',
      label: 'In Polish',
      alone: true,
      render: list(causes, 'pl'),
    },
    {
      id: 'nothing',
      kind: 'other',
      label: 'Every voucher is the same in both, and nothing is left',
      render: list({
        ...causes,
        found: [],
        accounts: [],
        ofOtherDays: 0,
        sameFigures: 0,
        unreadableRows: [],
        skippedNumbers: null,
      }),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes the focus.',
    disabled: 'Read-only figures.',
    loading: 'The section around it loads the comparison.',
    error: 'The section around it shows why it can’t be read.',
  },
});
