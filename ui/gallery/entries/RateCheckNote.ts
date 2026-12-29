import { h } from 'vue';
import type { RateCheckView } from '../../../agent-tools/viewTypes';
import RateCheckNote from '../../src/components/RateCheckNote.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import {
  atOne,
  booksAtOne,
  far,
  near,
  noRate,
  notApproved,
} from '../rateCheck';
import { defineEntry } from '../types';

/** Issue 378: a document's rate beside the books'. */
const shown =
  (rates: RateCheckView[], lang?: 'vi' | 'pl', currency = 'VND') =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(RateCheckNote, { rates, currency })
    );

export default defineEntry({
  id: 'rate-check-note',
  title: 'Approvals: the exchange rate beside the books’',
  group: 'Document',
  source: 'RateCheckNote.vue',
  about:
    'The rate of a document in another currency on its approval and in a batch (issue 378), beside the books’ rate and the document that one comes from. More than 5 percent apart, a notice says whether the amount is lower or higher at this rate, and what to check it against. Nothing shows for a document in the company’s own currency, or once it posted.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Far below the books’ rate',
      render: shown([far('below')]),
    },
    {
      id: 'above',
      kind: 'other',
      label: 'Far above it',
      render: shown([far('above')]),
    },
    {
      id: 'near',
      kind: 'other',
      label: 'Within 5 percent: no notice',
      render: shown([near()]),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'The first document in that currency',
      render: shown([noRate()]),
    },
    {
      id: 'not-approved',
      kind: 'other',
      label: 'No person approved a rate, only a Delegate',
      render: shown([notApproved()]),
    },
    {
      id: 'one',
      kind: 'other',
      label: 'A rate of 1 between two currencies',
      render: shown([atOne()]),
    },
    {
      id: 'one-again',
      kind: 'other',
      label: 'A rate of 1, and the books have 1 too',
      render: shown([atOne(true)]),
    },
    {
      id: 'books-one',
      kind: 'other',
      label: 'A right rate, and the books have 1',
      render: shown([booksAtOne()]),
    },
    {
      id: 'one-vi',
      kind: 'other',
      label: 'A rate of 1, in Vietnamese',
      render: shown([atOne(true)], 'vi'),
    },
    {
      id: 'one-pl',
      kind: 'other',
      label: 'A rate of 1, in Polish',
      render: shown([atOne(true)], 'pl'),
    },
    {
      id: 'books-one-vi',
      kind: 'other',
      label: 'The books have 1, in Vietnamese',
      render: shown([booksAtOne()], 'vi'),
    },
    {
      id: 'books-one-pl',
      kind: 'other',
      label: 'The books have 1, in Polish',
      render: shown([booksAtOne()], 'pl'),
    },
    {
      id: 'two',
      kind: 'other',
      label: 'An entry in two currencies',
      render: shown([far('below'), { ...noRate(), currency: 'JPY' }]),
    },
    {
      id: 'unavailable',
      kind: 'other',
      label: 'It couldn’t be compared',
      render: () =>
        as(SIGNED_IN.vnOwner, () =>
          h(RateCheckNote, { rates: [], unavailable: true, currency: 'VND' })
        ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A document’s name in one unbroken word',
      render: shown([
        far('below', {
          schemaName: 'SalesInvoice',
          name: LONG_WORD,
          date: '2026-07-01',
        }),
      ]),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: shown([far('below'), notApproved(), noRate()], 'vi'),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish',
      render: shown([far('above'), notApproved(), noRate()], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Only a plain link.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
