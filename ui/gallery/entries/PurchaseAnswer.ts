import { h, provide } from 'vue';
import PurchaseAnswer from '../../src/components/PurchaseAnswer.vue';
import { ANSWER_PURCHASE, undatedOf } from '../../src/lib/purchaseAnswers';
import type { DueBill } from '../../src/lib/purchaseAnswers';
import type { NotByBankRow } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { ASK_DUE, ASK_PAID } from '../sample/notByBank';
import { defineEntry } from '../types';

const Form = {
  props: ['row', 'about', 'bills'],
  setup(p: {
    row: NotByBankRow;
    about: 'payment' | 'dueDate';
    bills: DueBill[];
  }) {
    provide(ANSWER_PURCHASE, () =>
      Promise.resolve('The gallery has no server (sample).')
    );
    return () => h(PurchaseAnswer, p);
  },
};
const show =
  (
    row: NotByBankRow,
    about: 'payment' | 'dueDate',
    lang?: 'vi' | 'pl',
    others: NotByBankRow[] = []
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(Form, { row, about, bills: undatedOf(others, row) })
    );
const OTHERS = [1, 2, 3].map((n) => ({
  ...ASK_DUE,
  bill: `PINV-107${n}`,
  day: `2026-09-0${n + 2}`,
  total: String(5500000 * n),
}));

export default defineEntry({
  id: 'purchase-answer',
  title: 'Answer about a purchase bill',
  group: 'Document',
  source: 'PurchaseAnswer.vue',
  about:
    'In Vietnam, under a bill of “Purchases not paid by bank” (issue 293): the owner or a named approver says how it was paid, when its account doesn’t tell, or when it was due by contract. For a set-off, a third party or an employee it first says what the law wants. Several bills of a supplier take one rule, each shown with its date and amount. It changes no figure.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'How it was paid',
      render: show(ASK_PAID, 'payment'),
    },
    {
      id: 'due',
      kind: 'other',
      label: 'When it was due',
      render: show(ASK_DUE, 'dueDate', undefined, OTHERS),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show(ASK_PAID, 'payment', 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show(ASK_DUE, 'dueDate', 'pl', OTHERS),
    },
  ],
  notApplicable: {
    focus: 'Its fields and buttons have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'Only its Save button waits, as every Button does.',
    error: 'Said after Save, by its fields or above its buttons.',
  },
});
