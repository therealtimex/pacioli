import { h } from 'vue';
import CompanyFileKeys from '../../src/components/CompanyFileKeys.vue';
import { t } from '../../src/lib/session';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

/** Issue 376: both new keys of this company file, shown once. */
const keys = {
  approverToken: 'sample-owner-key-0002',
  agentToken: 'sample-agent-key-0002',
};
const shown =
  (title: 'copy.keys.title' | 'copy.keys.books', lang?: 'vi' | 'pl') => () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h(CompanyFileKeys, { keys, title: t(title) })
    );

export default defineEntry({
  id: 'company-file-keys',
  title: 'This company file: its new keys',
  group: 'Setup',
  source: 'CompanyFileKeys.vue',
  about:
    'The owner’s key and the agent key that were just made for this company file (issue 376), in Settings, “This company file”: for a copy in which documents are to be tried, and for the books where a copy knew the old ones. In the page’s memory only, until the owner says that both are saved.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A copy’s own keys',
      render: shown('copy.keys.title'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Copy, focused',
      focus: '[data-test=company-file-copy-approverToken]',
      render: shown('copy.keys.title'),
    },
    {
      id: 'books',
      kind: 'other',
      label: 'The books’ new keys',
      render: shown('copy.keys.books'),
    },
    {
      id: 'polish',
      kind: 'long',
      label: 'In Polish',
      render: shown('copy.keys.books', 'pl'),
    },
  ],
  notApplicable: {
    disabled: 'Both keys can always be copied and put away.',
    loading: 'It shows once both keys are made.',
    error: 'The dialog that makes the keys says what went wrong.',
  },
});
