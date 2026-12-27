import { h } from 'vue';
import type { VNodeChild } from 'vue';
import ApprovalStop from '../../src/components/ApprovalStop.vue';
import LapsedNote from '../../src/components/LapsedNote.vue';
import PostsToDisabled from '../../src/components/PostsToDisabled.vue';
import { t } from '../../src/lib/session';
import type { StopReason } from '../../src/lib/approvalStop';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { LAPSE, LAPSE_REVOKED, REFUSALS } from '../sample/approvals';
import { defineEntry } from '../types';

const BANK = '1121 · Bank account (sample)';
const DISABLED = [
  { schemaName: 'Payment', name: 'PAY-1412', accounts: [BANK] },
];
const PENDING = { status: 'pending', effectiveStatus: 'pending' };

/**
 * Each reason as the page fills it: the same words its own box had (the
 * pages' tests pin them against the keys; here, sample values).
 */
function reason(
  id: StopReason,
  batch: boolean,
  account = BANK,
  session?: string
): VNodeChild {
  switch (id) {
    case 'integrity':
      return h('p', { 'data-test': 'integrity-bad' }, [
        h(
          'strong',
          batch
            ? t('batch.integrityBad', {
                problem: 'PAY-1412’s content does not hash to its contentHash',
              })
            : t('single.integrityBad')
        ),
      ]);
    case 'unbalancedDocs':
      return h('div', { 'data-test': 'unbalanced-docs' }, [
        h(
          'p',
          { class: 'font-semibold' },
          t('batch.unbalancedDocs', { count: 1 })
        ),
        h('ul', { class: 'list-disc pl-5' }, [
          h(
            'li',
            `JV-0412: ${t('doc.unbalanced', {
              debit: '12,000,000',
              credit: '11,000,000',
            })}`
          ),
        ]),
      ]);
    case 'lapsed':
      // A till session's batch: its approver's sign-in isn't signed.
      if (session)
        return h(LapsedNote, {
          lapsed: {
            ...LAPSE_REVOKED,
            code: 'APPROVER_SIGN_IN_UNVERIFIED',
            discarded: { schemaName: 'SalesInvoice', name: 'SINV-1005' },
          },
          again: 'till',
          tillSession: session,
          batch,
        });
      return h(LapsedNote, { lapsed: LAPSE, refusals: REFUSALS, batch });
    case 'changed':
      return h('div', { 'data-test': 'not-current' }, [
        h('p', { class: 'font-semibold' }, t('batch.notCurrent', { count: 1 })),
      ]);
    case 'postsToDisabled':
      return h(PostsToDisabled, {
        record: PENDING,
        items: [{ ...DISABLED[0], accounts: [account] }],
        batch,
      });
    default:
      return null;
  }
}

const stop =
  (
    reasons: StopReason[],
    o: {
      batch?: boolean;
      lang?: 'vi';
      account?: string;
      session?: string;
    } = {}
  ) =>
  (): VNodeChild =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      h(
        ApprovalStop,
        { reasons, batch: o.batch },
        {
          reason: ({ id }: { id: StopReason }) =>
            reason(id, Boolean(o.batch), o.account, o.session),
        }
      )
    );

export default defineEntry({
  id: 'approval-stop',
  title: 'Approvals: why it can’t go ahead (the stop)',
  group: 'Document',
  source: 'ApprovalStop.vue',
  about:
    'An approval’s or a batch’s page has one stop, directly under its header: every reason the request can’t go ahead, most serious first (the record changed outside Pacioli, the totals, a document that doesn’t balance, lapsed, replaced, the VAT template’s side, changed since the request, a close or distribution out of date, goods no longer there to post, a disabled account, then any other reason Approve isn’t offered). One reason is shown on its own; two or more under “This request can’t go ahead, for these reasons:”. Each reason keeps its own words. Approve is offered or withheld as before; the server decides.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One reason: a disabled account, shown on its own',
      render: stop(['postsToDisabled']),
    },
    {
      id: 'several',
      kind: 'other',
      label:
        'A batch with four reasons, most serious first: integrity, a document that doesn’t balance, changed, a disabled account',
      render: stop(
        ['integrity', 'unbalancedDocs', 'changed', 'postsToDisabled'],
        {
          batch: true,
        }
      ),
    },
    {
      id: 'single',
      kind: 'other',
      label: 'One approval: the record changed outside Pacioli, and lapsed',
      render: stop(['integrity', 'lapsed']),
    },
    {
      id: 'till',
      kind: 'other',
      label: 'A till session’s batch: its approver’s sign-in isn’t signed',
      render: stop(['lapsed'], { batch: true, session: 'TILL-0003' }),
    },
    {
      id: 'till-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      alone: true,
      render: stop(['lapsed'], {
        batch: true,
        session: 'TILL-0003',
        lang: 'vi',
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'An account name with one unbroken word, among two reasons',
      render: stop(['changed', 'postsToDisabled'], {
        batch: true,
        account: `3388 · ${LONG_WORD}`,
      }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese: the batch with four reasons',
      alone: true,
      render: stop(
        ['integrity', 'unbalancedDocs', 'changed', 'postsToDisabled'],
        {
          batch: true,
          lang: 'vi',
        }
      ),
    },
  ],
  notApplicable: {
    focus: 'Words and links only: the decision is the page’s.',
    disabled: 'Words only: Approve and Reject are the page’s.',
    loading: 'Shown with the approval, never on its own.',
    error: 'It is itself the stop; the page shows its own errors.',
  },
});
