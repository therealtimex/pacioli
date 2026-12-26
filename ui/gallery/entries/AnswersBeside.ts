import { h } from 'vue';
import type { AnswersBeside as Beside } from '../../../agent-tools/viewTypes';
import AnswersBeside from '../../src/components/AnswersBeside.vue';
import { as, SIGNED_IN } from '../as';
import { BESIDE } from '../sample/asking';
import { defineEntry } from '../types';

const at =
  (beside: Beside, more: { documents?: number; decided?: boolean } = {}) =>
  () =>
    as(SIGNED_IN.owner, () => h(AnswersBeside, { beside, ...more }));
const [document] = BESIDE.documents;
const LONG = 'A person of a customer with a very long name (sample)';

export default defineEntry({
  id: 'answers-beside',
  title: 'Asking people: answers beside an approval',
  group: 'Document',
  source: 'AnswersBeside.vue',
  about:
    'What people answered about a document that is to be approved (issue 310). Every answer stands open, since the decision says that the page showed it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'An answer, one only the owner reads, one still open',
      render: at(BESIDE),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'Beside a batch',
      render: at(
        {
          ...BESIDE,
          documents: [
            document,
            { ...document, name: 'PINV-1002', answers: [], unmatched: [] },
          ],
        },
        { documents: 12 }
      ),
    },
    {
      id: 'other-address',
      kind: 'other',
      label: 'Matched by the owner, from another address',
      render: at({
        ...BESIDE,
        documents: [
          {
            ...document,
            answers: [{ ...document.answers[0], fromOther: true }],
          },
        ],
      }),
    },
    {
      id: 'decided',
      kind: 'other',
      label: 'After it was posted, about a cancelled one, changed in the file',
      render: at(
        {
          ...BESIDE,
          documents: [
            {
              ...document,
              ...{ open: [], unmatched: [] },
              answers: [
                {
                  ...document.answers[0],
                  ...{ careful: false, afterPosting: true, changedOn: null },
                  changedInFile: true,
                  about: {
                    schemaName: 'PurchaseInvoice',
                    name: 'PINV-0999',
                    cancelledOn: '2026-12-13',
                  },
                },
              ],
            },
          ],
        },
        { decided: true }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name and a long answer',
      render: at({
        ...BESIDE,
        documents: [
          {
            ...document,
            answers: [
              {
                ...document.answers[0],
                person: LONG,
                text: `${document.answers[0].text ?? ''} `.repeat(12),
              },
            ],
          },
        ],
      }),
    },
  ],
  notApplicable: {
    focus: 'A file is opened by a Button, shown there.',
    disabled: 'Nothing in it is ever disabled.',
    loading: 'It comes with the approval: see the whole page.',
    error: 'The page says it, above: see the whole page.',
  },
});
