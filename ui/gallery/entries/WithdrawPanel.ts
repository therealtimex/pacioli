import { defineComponent, h, ref } from 'vue';
import type {
  WithdrawnView,
  WithdrawOfferView as Offer,
  WithdrawStateView,
} from '../../../agent-tools/viewTypes';
import WithdrawPanel from '../../src/components/WithdrawPanel.vue';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { VN_PARTIES } from '../sample/company';
import { defineEntry } from '../types';

const pay = (
  name: string,
  amount: string,
  to: string | null,
  currency = 'VND'
) => ({
  ...{ schemaName: 'Payment', name, state: 'open' as const },
  pays: { to, amounts: [{ amount, currency }], from: ['1121 Bank'] },
});
const ONE: Offer = {
  ...{ scope: 'own', approvedBy: 'Lan', passkey: false, together: false },
  documents: [pay('PAY-1412', '90000000', VN_PARTIES.supplier)],
};
const SALE: Offer = {
  ...ONE,
  scope: 'owner',
  documents: [{ schemaName: 'SalesInvoice', name: 'SINV-1088', state: 'open' }],
};
const BATCH: Offer = {
  ...ONE,
  documents: [
    { schemaName: 'Payment', name: 'PAY-1409', state: 'done' },
    pay('PAY-1410', '12500000', VN_PARTIES.supplier),
    pay('PAY-1411', '4800000', VN_PARTIES.customer),
    { schemaName: 'PurchaseInvoice', name: 'PINV-1088', state: 'open' },
  ],
};
type State = WithdrawStateView['state'];
/** How each stands when it is read again; without an open one, no offer. */
type After = {
  withdrawn?: WithdrawnView[];
  states: State[];
  isOver?: boolean;
};
/** As the page has it: what is read again can say that it has posted. */
const Panel = defineComponent({
  props: { offer: { type: Object, required: true }, after: Object },
  setup(props) {
    const first = props.offer as Offer;
    const after = props.after as After | undefined;
    const isRead = ref(false);
    const now = () =>
      first.documents.map((d, i) => ({
        ...d,
        state: (isRead.value && after?.states[i]) || d.state,
      }));
    return () =>
      h(WithdrawPanel, {
        ...{ id: 'APR-1068', action: 'submit' },
        offer:
          isRead.value && after?.isOver
            ? undefined
            : { ...first, documents: now() },
        withdrawn: isRead.value ? after?.withdrawn : undefined,
        states: now().map(({ schemaName, name, state }) => ({
          ...{ schemaName, name, state },
        })),
        reread: () => {
          isRead.value = !!after;
          return Promise.resolve();
        },
      });
  },
});
const OPEN = '[data-test=withdraw-open]';
const panel =
  (
    offer: Offer,
    selectors: Parameters<typeof steps>[0] = [],
    answers: Answers = {},
    after?: After
  ) =>
  () =>
    as(SIGNED_IN.vnOwner, () =>
      answered(answers, () =>
        steps(selectors, () => h(Panel, { offer, after }))
      )
    );
const SEND: Parameters<typeof steps>[0] = [
  OPEN,
  ['#withdraw-reason', 'Wrong customer'],
  '[name=withdraw-then][value=wait]',
  '[data-test=withdraw-send]',
];
const TWO: Offer = {
  ...SALE,
  documents: ['JV-1031', 'JV-1032'].map((name) => ({
    ...{ schemaName: 'JournalEntry', name, state: 'open' as const },
  })),
};
const answer = (m: string) => `[data-money=${m}]`;
const BUSY = refused(409, 'CONFLICT', 'The company file is busy.', {
  reason: 'file_busy',
});

export default defineEntry({
  id: 'withdraw-panel',
  title: 'Approvals: withdraw one',
  group: 'Document',
  source: 'WithdrawPanel.vue',
  about:
    'Until it has posted, the person who approved it can withdraw their approval, and the owner can stop anybody’s. For a payment the question about its money comes first, with no answer chosen beforehand, and what follows from it is said at once. Here nothing is stored.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One button, beside the decision',
      render: panel(ONE),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the button',
      render: panel(ONE),
      focus: OPEN,
    },
    {
      id: 'payment',
      kind: 'other',
      label: 'A payment: its money first',
      render: panel(ONE, [OPEN]),
    },
    {
      id: 'sent',
      kind: 'other',
      label: 'Its money was sent: it can’t be withdrawn',
      render: panel(ONE, [OPEN, answer('sent')]),
    },
    {
      id: 'sent-as-much',
      kind: 'other',
      label: 'Its money was sent, but the books may have it already',
      render: panel(
        {
          ...ONE,
          documents: [
            {
              ...ONE.documents[0],
              asMuch: [
                { schemaName: 'Payment', name: 'PAY-1409', date: '2026-06-04' },
              ],
            },
          ],
        },
        [OPEN, answer('sent')]
      ),
    },
    {
      id: 'sent-other',
      kind: 'other',
      label: 'Another amount was sent: it has to change',
      render: panel(ONE, [OPEN, answer('sentOther')]),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'Not known whether it was sent',
      render: panel(ONE, [OPEN, answer('unknown')]),
    },
    {
      id: 'account',
      kind: 'other',
      label: 'From an account in dollars, with no payee',
      render: panel(
        {
          ...ONE,
          documents: [
            {
              ...pay('JV-1031', '1000', null, 'USD'),
              schemaName: 'JournalEntry',
            },
          ],
        },
        [OPEN]
      ),
    },
    {
      id: 'opens-from',
      kind: 'other',
      label: 'The company’s first: which version its file then needs',
      render: panel({ ...ONE, opensFrom: '0.4.100' }, [
        OPEN,
        answer('notSent'),
      ]),
    },
    {
      id: 'owner',
      kind: 'other',
      label: 'The owner stops somebody else’s',
      render: panel(SALE, [OPEN]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A batch: what posted, and what would be stopped',
      render: panel(BATCH, [OPEN]),
    },
    {
      id: 'whole',
      kind: 'other',
      label: 'A batch that posts whole',
      render: panel(
        { ...BATCH, together: true, documents: BATCH.documents.slice(1) },
        [OPEN]
      ),
    },
    {
      id: 'race',
      kind: 'other',
      label: 'It posted first',
      render: panel(
        SALE,
        SEND,
        { withdraw: BUSY },
        { states: ['done'], isOver: true }
      ),
    },
    {
      id: 'half',
      kind: 'other',
      label: 'One posted first, of those that post together',
      render: panel(
        { ...TWO, together: true },
        SEND,
        { withdraw: BUSY },
        { states: ['done', 'open'], isOver: true }
      ),
    },
    {
      id: 'discarded',
      kind: 'other',
      label: 'The draft was discarded first',
      render: panel(
        SALE,
        SEND,
        { withdraw: BUSY },
        { states: ['gone'], isOver: true }
      ),
    },
    {
      id: 'over',
      kind: 'other',
      label: 'It doesn’t count any more, and never posted',
      render: panel(
        SALE,
        SEND,
        { withdraw: BUSY },
        { states: ['open'], isOver: true }
      ),
    },
    {
      id: 'partly',
      kind: 'other',
      label: 'Another person withdrew one of them first',
      render: panel(
        TWO,
        SEND,
        { withdraw: BUSY },
        { states: ['withdrawn', 'open'] }
      ),
    },
    {
      id: 'not-kept',
      kind: 'other',
      label: 'Withdrawn on another screen, with another answer on its money',
      render: panel(
        ONE,
        [
          OPEN,
          answer('unknown'),
          ['#withdraw-reason', 'The bank says otherwise'],
          '[name=withdraw-then][value=wait]',
          '[data-test=withdraw-send]',
        ],
        { withdraw: BUSY },
        {
          ...{ states: ['withdrawn'], isOver: true },
          withdrawn: [
            {
              ...{
                number: 'APR-1',
                by: 'An',
                at: null,
                reason: 'Entered twice',
              },
              ...{ scope: 'owner', newRequest: null, mayDecide: null },
              documents: ONE.documents.map(({ schemaName, name }) => ({
                ...{ schemaName, name, money: 'notSent', then: 'wait' },
              })),
            },
          ],
        }
      ),
    },
    {
      id: 'passkey',
      kind: 'other',
      label: 'Approved with a passkey, read at the computer',
      render: panel({ ...SALE, passkey: true }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Being sent',
      render: panel(SALE, SEND, { withdraw: WAITING }),
    },
    {
      id: 'failed',
      kind: 'other',
      label: 'It didn’t work: the approval still counts',
      render: panel(SALE, SEND, { withdraw: BUSY }),
    },
    {
      id: 'no-choice',
      kind: 'error',
      label: 'Not chosen what happens to the draft',
      render: panel(SALE, [
        OPEN,
        ['#withdraw-reason', 'Wrong customer'],
        '[data-test=withdraw-send]',
      ]),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'No reason given',
      render: panel(SALE, [OPEN, '[data-test=withdraw-send]']),
    },
  ],
  notApplicable: {
    disabled: 'Who can’t withdraw it isn’t offered it.',
  },
});
