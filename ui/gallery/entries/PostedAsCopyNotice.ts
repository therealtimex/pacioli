import { h } from 'vue';
import PostedAsCopyNotice from '../../src/components/PostedAsCopyNotice.vue';
import type { CompanyFileView } from '../../src/lib/companyCopy';
import { as, SIGNED_IN } from '../as';
import { answered } from '../sampleApi';
import { defineEntry } from '../types';

const VIEW: CompanyFileView = {
  companyCopy: null,
  mark: null,
  passkeys: false,
  booksNeedNewKeys: false,
  wasCopy: {
    until: '2026-12-24T08:05:00.000Z',
    count: 12,
    documents: [],
    onHome: true,
  },
  leaves: null,
};
const notice = (lang?: 'vi') =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    answered({ companyFile: VIEW }, () => h(PostedAsCopyNotice))
  );

export default defineEntry({
  id: 'posted-as-copy-notice',
  title: 'What was posted while the books were a copy',
  group: 'Setup',
  source: 'PostedAsCopyNotice.vue',
  about:
    'On the owner’s Home for 30 days after a copy with postings was made the books (issue 376), with the way to Settings, where the documents are listed for good. It reads by itself: where nothing was posted, and where the read fails, it shows nothing.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Documents were posted or cancelled in the copy',
      render: () => notice(),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice('vi'),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    long: 'One count and two sentences; Settings lists the documents.',
    loading:
      'Until the answer is there it shows nothing: the page doesn’t wait.',
    error: 'Where the read fails it shows nothing.',
  },
});
