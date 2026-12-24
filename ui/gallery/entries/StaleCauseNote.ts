import { h } from 'vue';
import type { VNodeChild } from 'vue';
import StaleCauseNote from '../../src/components/StaleCauseNote.vue';
import type { StaleCause } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { defineEntry } from '../types';

type Props = InstanceType<typeof StaleCauseNote>['$props'];
const ITEMS: { schemaName: string; name: string; cause: StaleCause }[] = [
  {
    schemaName: 'PurchaseInvoice',
    name: 'PINV-1004',
    cause: 'ASKED_BEFORE_NUMBERS',
  },
  { schemaName: 'JournalEntry', name: 'JV-1002', cause: 'ACCOUNT_RATE_MOVED' },
];
/** The Vietnamese sample company's approval, as its owner sees it. */
const vn = (p: Props, lang?: 'vi') => (): VNodeChild =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(StaleCauseNote, p));

export default defineEntry({
  id: 'stale-cause-note',
  title: 'Approvals: why a request no longer covers its document',
  group: 'Document',
  source: 'StaleCauseNote.vue',
  about:
    'Why a request no longer covers a document that nobody edited, where the server can prove it: Pacioli was updated since the request, or the exchange rate of an account moved. For one document on its approval, for several on their batch, with what happens next. Nothing shows when somebody edited the document: the page then lists the changes.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Asked for before an update',
      render: vn({ cause: 'ASKED_BEFORE_NUMBERS' }),
    },
    {
      id: 'numbers',
      kind: 'other',
      label: 'Before an update, or the number came later',
      render: vn({ cause: 'NUMBERS_NOT_COVERED' }),
    },
    {
      id: 'rate',
      kind: 'other',
      label: 'The account’s rate moved',
      render: vn({ cause: 'ACCOUNT_RATE_MOVED' }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: two of its documents',
      render: vn({ items: ITEMS }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A batch with 25 of them: 20 are named',
      render: vn({
        items: Array.from({ length: 25 }, (_, i) => ({
          ...ITEMS[1],
          name: `JV-${1001 + i}`,
        })),
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: a batch',
      alone: true,
      render: vn({ items: ITEMS }, 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Words only: the page has the buttons.',
    disabled: 'Words only.',
    loading: 'Shown with the approval or batch, never on its own.',
    error: 'It is itself the notice; the page shows its own errors.',
  },
});
