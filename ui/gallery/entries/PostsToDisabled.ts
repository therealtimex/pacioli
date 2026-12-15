import { h } from 'vue';
import type { VNodeChild } from 'vue';
import PostsToDisabled from '../../src/components/PostsToDisabled.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const BANK = '1121 · Bank account (sample)';
const ONE = [{ schemaName: 'Payment', name: 'PAY-1412', accounts: [BANK] }];
const TWO = [
  ...ONE,
  {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1201',
    accounts: ['156 · Goods for sale', '1331 · Input VAT'],
  },
];
type Props = InstanceType<typeof PostsToDisabled>['$props'];
/** The Vietnamese sample company's approval, as its owner sees it. */
const vn = (p: Props, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(PostsToDisabled, p));

export default defineEntry({
  id: 'posts-to-disabled',
  title: 'Approvals: posts to a disabled account',
  group: 'Document',
  source: 'PostsToDisabled.vue',
  about:
    'Before Post: the documents that post to an account disabled since the approval, each with its accounts, and what to do, as one reason in the page’s stop (ApprovalStop, which gives the box and the tone). Post stays where it is: enabling the account lets it post under the same approval. Nothing shows for a lapsed request or one that can’t post.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Approved, one payment: enable the account, then post',
      render: vn({
        record: { status: 'approved', effectiveStatus: 'approved' },
        items: ONE,
      }),
    },
    {
      id: 'pending',
      kind: 'other',
      label: 'Still waiting: said before the decision',
      render: vn({
        record: { status: 'pending', effectiveStatus: 'pending' },
        items: ONE,
      }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two documents, three accounts',
      render: vn({
        record: { status: 'approved', effectiveStatus: 'partly-posted' },
        items: TWO,
        batch: true,
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long account name with one unbroken word',
      render: vn({
        record: { status: 'approved', effectiveStatus: 'approved' },
        items: [
          {
            schemaName: 'JournalEntry',
            name: 'JV-0412',
            accounts: [`3388 · ${LONG_WORD}`, BANK],
          },
        ],
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: a batch',
      alone: true,
      render: vn(
        {
          record: { status: 'approved', effectiveStatus: 'approved' },
          items: TWO,
          batch: true,
        },
        'vi'
      ),
    },
  ],
  notApplicable: {
    focus: 'Words only: Post is the page’s.',
    disabled: 'Words only: Post is the page’s.',
    loading: 'Shown with the approval, never on its own.',
    error: 'It is itself the warning; the page shows its own errors.',
  },
});
