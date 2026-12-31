import { h, reactive } from 'vue';
import VatFiledFor from '../../src/components/VatFiledFor.vue';
import type { VatFiledPage } from '../../src/lib/vatFiled';
import { emptyFor } from '../../src/lib/vatFiledFor';
import { as, SIGNED_IN, steps } from '../as';
import { FILED_FOR, FILED_FOR_ENTRY, FILED_FOR_MANY } from '../sample/vatFiled';
import { defineEntry } from '../types';

const AN_PHAT = '[data-of="PurchaseInvoice/PINV-1001"] input';
const BINH_MINH = '[data-of="PurchaseInvoice/PINV-1002"] input';
const SECOND =
  '[data-of="PurchaseInvoice/PINV-1002"] [data-test=vat-filed-for-amount]';
const view = (
  o: {
    page?: VatFiledPage;
    act?: (string | [string, string])[];
    lang?: 'vi';
    tried?: boolean;
  } = {}
) => {
  const state = reactive(emptyFor());
  return () =>
    as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      steps(o.act ?? [], () =>
        h(VatFiledFor, {
          id: 'sample-for',
          line: '38',
          target: 9000000n,
          items: (o.page ?? FILED_FOR).now!.canBe!,
          state,
          tried: !!o.tried,
        })
      )
    );
};

export default defineEntry({
  id: 'vat-filed-for',
  title: 'VAT return: say what [37] or [38] was for',
  group: 'Statements',
  source: 'VatFiledFor.vue',
  about:
    'Vietnam (issue 403): the owner ticks the documents that a filed [37] or [38] was for, or says that they don’t know. Nothing is ticked for them. An amount is filled in only for what they tick.',
  notApplicable: {
    disabled: 'Only the owner gets the list; a reader sees what was said.',
    loading: 'It reads and sends nothing; the form around it does.',
  },
  states: [
    { id: 'default', kind: 'default', label: 'Nothing ticked', render: view() },
    {
      id: 'part',
      kind: 'other',
      label: 'One in full, a part of another, and something left',
      render: view({ act: [AN_PHAT, BINH_MINH, [SECOND, '2.000.000']] }),
    },
    {
      id: 'else',
      kind: 'other',
      label: 'With something that isn’t in Pacioli',
      render: view({
        act: [
          AN_PHAT,
          BINH_MINH,
          [SECOND, '2.000.000'],
          '[data-of=else] input',
        ],
      }),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'The owner doesn’t know',
      render: view({ act: ['[data-test=vat-filed-for-unknown]'] }),
    },
    {
      id: 'net',
      kind: 'other',
      label: 'A sale taken off, as it was filed net',
      render: view({ act: ['[data-test=vat-filed-for-off]'] }),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'Fifteen documents: the first five',
      render: view({ page: FILED_FOR_MANY }),
    },
    {
      id: 'all',
      kind: 'other',
      label: 'All fifteen, with a field to look for one',
      render: view({
        page: FILED_FOR_MANY,
        act: ['[data-test=vat-filed-for-all]'],
      }),
    },
    {
      id: 'entry',
      kind: 'other',
      label: 'A journal entry: no amount is shown or filled in',
      render: view({
        page: FILED_FOR_ENTRY,
        act: ['[data-of="rate/JournalEntry/JV-1001"] input'],
      }),
    },
    {
      id: 'too-much',
      kind: 'error',
      label: 'More than the bill has',
      render: view({ tried: true, act: [BINH_MINH, [SECOND, '9.000.000']] }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a document',
      focus: '[data-test=vat-filed-for-tick]',
      render: view(),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, nothing chosen',
      alone: true,
      render: view({ lang: 'vi', tried: true }),
    },
  ],
});
