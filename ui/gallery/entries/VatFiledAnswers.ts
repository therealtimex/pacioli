import { h } from 'vue';
import VatFiledAnswers from '../../src/components/VatFiledAnswers.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import { as, SIGNED_IN, steps } from '../as';
import { FILED_SAID, FILED_UNSAID } from '../sample/vatFiled';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0011',
};
const OPEN = ['[data-test=vat-filed-answer-open]'];
const FILLED: (string | [string, string])[] = [
  ...OPEN,
  '[data-of="PurchaseInvoice/PINV-1001"] input',
  '[data-of="PurchaseInvoice/PINV-1002"] input',
];
const SAVE = [...FILLED, '[data-test=vat-filed-answer-save]'];
const view =
  (
    page: VatFiledPage,
    o: {
      act?: (string | [string, string])[];
      lang?: 'vi';
      api?: Answers;
      owner?: boolean;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () =>
          h(VatFiledAnswers, { page, owner: o.owner ?? true })
        )
      )
    );

export default defineEntry({
  id: 'vat-filed-answers',
  title: 'VAT return: what a filed [37] or [38] was for, said later',
  group: 'Statements',
  source: 'VatFiledAnswers.vue',
  about:
    'Vietnam (issue 403): under a recorded return, what its [37] and [38] were for, or that nobody has said it yet. The figures stay as they were filed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing said yet',
      render: view(FILED_UNSAID),
    },
    {
      id: 'form',
      kind: 'other',
      label: 'The owner opens the list',
      render: view(FILED_UNSAID, { act: OPEN }),
    },
    {
      id: 'filled',
      kind: 'other',
      label: 'Filled in',
      render: view(FILED_UNSAID, { act: FILLED }),
    },
    { id: 'said', kind: 'other', label: 'Said', render: view(FILED_SAID) },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved too early',
      render: view(FILED_UNSAID, {
        act: [...OPEN, '[data-test=vat-filed-answer-save]'],
      }),
    },
    {
      id: 'reader',
      kind: 'disabled',
      label: 'Somebody who can’t record: no button',
      render: view(FILED_SAID, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus',
      focus: '[data-test=vat-filed-for-tick]',
      render: view(FILED_UNSAID, { act: OPEN }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: view(FILED_UNSAID, {
        act: SAVE,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: view(FILED_UNSAID, {
        act: SAVE,
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: view(FILED_UNSAID, {
        lang: 'vi',
        act: [...OPEN, '[data-test=vat-filed-answer-save]'],
      }),
    },
  ],
});
