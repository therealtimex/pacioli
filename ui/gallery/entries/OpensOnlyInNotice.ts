import { h } from 'vue';
import OpensOnlyInNotice from '../../src/components/OpensOnlyInNotice.vue';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

const show = (lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(OpensOnlyInNotice, { opensOnlyIn: { needs: '0.4.79' } })
  );

export default defineEntry({
  id: 'opens-only-in-notice',
  title: 'A document that an older Pacioli can’t read',
  group: 'Document',
  source: 'OpensOnlyInNotice.vue',
  about:
    'Once this bill, debit note or goods return is posted, an older Pacioli doesn’t open the company file any more (issue 379). A plain fact above the decision on an approval or a batch, and on the draft’s own page.',
  states: [
    { id: 'default', kind: 'default', label: 'Before the yes', render: show() },
    {
      id: 'vietnamese',
      kind: 'long',
      label: 'In Vietnamese',
      render: show('vi'),
    },
    { id: 'polish', kind: 'long', label: 'In Polish', render: show('pl') },
  ],
  notApplicable: {
    focus: 'Nothing in it takes the focus.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
