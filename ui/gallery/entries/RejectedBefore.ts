import { h } from 'vue';
import RejectedBefore from '../../src/components/RejectedBefore.vue';
import type { RejectedBeforeView } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const row = (n: number, more = {}): RejectedBeforeView['last'][number] => ({
  id: `APR-100${n}`,
  at: `2026-12-${10 + n}T03:20:00.000Z`,
  by: 'Demo Approver',
  byKind: 'human',
  reason: 'The customer has to agree first.',
  asked: 'Entered twice, the second one has to go.',
  ...more,
});
const shown = (
  rejected: Partial<RejectedBeforeView>,
  lang: 'en' | 'vi' | 'pl' = 'en',
  draft = false
) => {
  const last = rejected.last ?? [row(2), row(1)];
  return as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(RejectedBefore, {
      draft,
      rejected: { count: last.length, askAgainFrom: null, last, ...rejected },
    })
  );
};

const asked = 'The March delivery, as ordered.';
/** Issue 383: the date and a line put right, unknown, and nothing changed. */
const drafts = [
  row(3, {
    reason: 'Wrong date, and the price is last year’s.',
    asked,
    changed: {
      date: { was: '2026-12-01', now: '2026-12-10' },
      items: {
        was: [line('90000')],
        now: [line('95000')],
      },
      posting: {
        was: [posts('131', '900000', '0'), posts('511', '0', '900000')],
        now: [posts('131', '950000', '0'), posts('511', '0', '950000')],
      },
    },
  }),
  row(2, { id: 'APB-1002', batch: true, asked, changed: {} }),
  row(1, { asked, changed: null }),
];
/** Another document, like this one, was rejected. */
const again = [row(4, { asked, changed: {}, as: 'SINV-0990' })];
function line(rate: string) {
  return {
    item: 'Demo Beans',
    account: '511',
    quantity: '10',
    rate,
    tax: 'VAT-8',
  };
}
function posts(account: string, debit: string, credit: string) {
  return { account, party: null, debit, credit };
}

export default defineEntry({
  id: 'rejected-before',
  title: 'A cancellation or document that was rejected before',
  group: 'Document',
  source: 'RejectedBefore.vue',
  about:
    'On a cancel asked for again after it was rejected (issue 328): every earlier rejection, newest first, with who, when and why, and what the agent had written then. Above the decision a notice says it in a sentence and jumps here. The person can still approve. Issue 383: the same for a document, with what of it changed since each rejection.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Rejected twice',
      render: () => shown({}),
    },
    {
      id: 'delegate',
      kind: 'other',
      label: 'By a Delegate, and one without a name or date',
      render: () =>
        shown({
          last: [
            row(2, { by: 'pacioli-lead', byKind: 'delegate' }),
            row(1, { by: null, byKind: null, at: null }),
          ],
        }),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Seven rejections: the newest five, and how many are older',
      render: () =>
        shown({ count: 7, last: [7, 6, 5, 4, 3].map((n) => row(n)) }),
    },
    {
      id: 'wait',
      kind: 'other',
      label: 'A rejected request: from when the agent may ask again',
      render: () => shown({ askAgainFrom: '2099-01-02T03:04:00.000Z' }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => shown({}, 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: () => shown({}, 'pl'),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'A document: corrected, as it was, and not known',
      render: () => shown({ last: drafts }, 'en', true),
    },
    {
      id: 'again',
      kind: 'other',
      label: 'A document like a rejected one',
      render: () => shown({ last: again }, 'en', true),
    },
    {
      id: 'again-vi',
      kind: 'other',
      label: 'The same, in Vietnamese',
      render: () => shown({ last: again }, 'vi', true),
    },
    {
      id: 'again-pl',
      kind: 'other',
      label: 'The same, in Polish',
      render: () => shown({ last: again }, 'pl', true),
    },
    {
      id: 'draft-vi',
      kind: 'other',
      label: 'A document, in Vietnamese',
      render: () => shown({ last: drafts }, 'vi', true),
    },
    {
      id: 'draft-pl',
      kind: 'other',
      label: 'A document, in Polish',
      render: () => shown({ last: drafts }, 'pl', true),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long word (wraps at 390)',
      render: () =>
        shown({ last: [row(1, { reason: LONG_WORD, asked: LONG_WORD })] }),
    },
  ],
  notApplicable: {
    focus: 'Its links take focus as every link does.',
    disabled: 'Nothing here can be switched off.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
