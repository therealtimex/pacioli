import { h } from 'vue';
import VatFiledForm from '../../src/components/VatFiledForm.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import { as, SIGNED_IN, steps } from '../as';
import {
  FILED,
  FILED_BEFORE_MISSING,
  FILED_FOR,
  FILED_HIGHER,
  FILED_NONE,
  FILED_ONLY_43,
  FILED_WRONG,
} from '../sample/vatFiled';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0009',
};
const SAVE = ['[data-test=vat-filed-save]'];
const form =
  (
    page: VatFiledPage,
    mode: 'first' | 'further' | 'corrected',
    o: { act?: (string | [string, string])[]; lang?: 'vi'; api?: Answers } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.api ?? { setApprovalSettings: SAVED }, () =>
        steps(o.act ?? [], () => h(VatFiledForm, { page, mode }))
      )
    );

export default defineEntry({
  id: 'vat-filed-form',
  title: 'VAT return: the figures as they were filed',
  group: 'Statements',
  source: 'VatFiledForm.vue',
  about:
    'Vietnam (issue 403): the owner types the day and the figures of the filed return. Only the lines that this return needs are asked for. What Pacioli shows stands beside, and the difference in words before the one button that saves.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing typed',
      render: form(FILED_NONE, 'first'),
    },
    {
      id: 'difference',
      kind: 'other',
      label: 'With a difference: a typing mistake is corrected',
      render: form(FILED_WRONG, 'corrected'),
    },
    {
      id: 'more-lines',
      kind: 'other',
      label: 'A refund, a project, and VAT that Pacioli named for [38]',
      render: form(FILED_BEFORE_MISSING, 'first', {
        act: [
          '[data-test=vat-filed-has-refund]',
          '[data-test=vat-filed-has-project]',
        ],
      }),
    },
    {
      id: 'higher',
      kind: 'other',
      label: '[38] corrected: higher than what Pacioli named',
      render: form(FILED_HIGHER, 'corrected'),
    },
    {
      id: 'exact',
      kind: 'other',
      label: '[38] is exactly what Pacioli named: what it counts for',
      render: form(FILED_FOR, 'first', {
        act: [['#vat-filed-2026-08-38', '12.000.000']],
      }),
    },
    {
      id: 'what-for',
      kind: 'other',
      label: 'Another [38]: the owner says what it was for',
      render: form(FILED_FOR, 'first', {
        act: [
          ['#vat-filed-2026-08-38', '9.000.000'],
          '[data-of="PurchaseInvoice/PINV-1001"] input',
        ],
      }),
    },
    {
      id: 'only-43',
      kind: 'other',
      label: 'Before July 2026: only what was carried forward',
      render: form(FILED_ONLY_43, 'first'),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Saved too early: what is missing',
      render: form(FILED_NONE, 'first', { act: SAVE }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a figure',
      focus: '[data-test=vat-filed-figure]',
      render: form(FILED_NONE, 'first'),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'While it is saving, the button waits',
      render: form(FILED, 'corrected', {
        act: SAVE,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form(FILED, 'corrected', {
        act: SAVE,
        api: { setApprovalSettings: WAITING },
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(FILED, 'corrected', {
        act: SAVE,
        api: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, with every line and message',
      alone: true,
      render: form(FILED_BEFORE_MISSING, 'first', {
        lang: 'vi',
        act: [
          '[data-test=vat-filed-has-refund]',
          '[data-test=vat-filed-has-project]',
          ...SAVE,
        ],
      }),
    },
  ],
});
