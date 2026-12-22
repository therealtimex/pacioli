import { h } from 'vue';
import SplitQuestions from '../../src/components/SplitQuestions.vue';
import type {
  SplitAnswerView,
  SplitQuestionsView,
} from '../../src/lib/splitQuestions';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { SAMPLE_NAMES } from '../sample/settings';
import {
  NEXT_YEAR,
  QUESTIONS,
  SAVED,
  statement,
} from '../sample/splitQuestions';
import { defineEntry } from '../types';

const only = (
  ...open: SplitQuestionsView['open']
): Partial<SplitQuestionsView> => ({ open });
const SAVE = '[data-test=split-tax-save]';
const TAX: [string, string][] = [
  ['#split-tax-members', '4000000'],
  ['#split-tax-others', '12000000'],
  ['#split-tax-fund', '0'],
  ['#split-tax-reason', 'Theo ý kiến kế toán (sample)'],
];

const view =
  (
    a: Answers = {},
    o: {
      questions?: Partial<SplitQuestionsView>;
      answers?: SplitAnswerView[];
      owner?: boolean;
      act?: (string | [string, string])[];
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, companyName: SAMPLE_NAMES['vn-coop'] }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(SplitQuestions, {
            questions: { ...QUESTIONS, ...o.questions },
            answers: o.answers ?? [],
            fiscalYear: '2026',
            currency: 'VND',
            owner: o.owner ?? true,
          })
        )
      )
    );

export default defineEntry({
  id: 'split-questions',
  title: 'A cooperative’s year: what its split still waits for',
  group: 'Document',
  source: 'SplitQuestions.vue',
  about:
    'Issue 265: a cooperative’s income is split by what each amount was for. Until every amount has a side, this takes the place of the figures: the open questions with their amounts, one open at a time, each recorded by itself. Nothing is chosen for the owner. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Four questions, the written agreements open',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'agreement',
      kind: 'other',
      label: 'A written agreement, and a member with nothing in writing',
      render: view(
        { setApprovalSettings: SAVED },
        {
          act: [
            ['#split-agreed-0', 'written'],
            ['#split-agreed-1', 'none'],
          ],
        }
      ),
    },
    {
      id: 'next-year',
      kind: 'other',
      label: 'Shipped in December, invoiced in January: asked about 2027',
      render: view(
        { setApprovalSettings: SAVED },
        {
          questions: {
            ...only('agreements'),
            agreements: [QUESTIONS.agreements[1], NEXT_YEAR],
          },
          act: [
            '[data-test=split-agreement]:last-child summary',
            ['#split-agreed-1', 'none'],
          ],
        }
      ),
    },
    {
      id: 'management',
      kind: 'other',
      label: 'Management costs, with the parts worked out',
      render: view(
        { setApprovalSettings: SAVED },
        {
          questions: only('management', 'tax'),
          act: [
            ['#split-basis-a', '100000000'],
            ['#split-basis-b', '250000000'],
          ],
        }
      ),
    },
    {
      id: 'tax',
      kind: 'error',
      label: 'Income tax whose parts don’t add up',
      render: view(
        { setApprovalSettings: SAVED },
        {
          questions: only('tax'),
          act: [['#split-tax-members', '4000000'], SAVE],
        }
      ),
    },
    {
      id: 'moved',
      kind: 'other',
      label: 'The books moved: the earlier answer, to look at again',
      render: view(
        { setApprovalSettings: SAVED },
        {
          questions: {
            ...only('tax'),
            tax: { amount: '17000000.00', moved: true },
          },
          answers: [
            statement(
              'tax',
              { members: '4000000', others: '12000000', fund: '0' },
              true
            ),
          ],
        }
      ),
    },
    {
      id: 'not-separable',
      kind: 'other',
      label: 'The year can’t be separated: what that changes',
      render: view(
        { setApprovalSettings: SAVED },
        {
          questions: only('management', 'tax'),
          act: ['[data-test=split-not-separable]'],
        }
      ),
    },
    {
      id: 'refused',
      kind: 'error',
      label: 'Refused: the year’s distribution is posted already',
      render: view(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            '2026’s distribution is already posted (JV-0040). Nothing was saved.',
            {
              reason: 'DISTRIBUTION_POSTED',
              fiscalYear: '2026',
              entry: 'JV-0040',
            }
          ),
        },
        { questions: only('tax'), act: [...TAX, SAVE] }
      ),
    },
    {
      id: 'saving',
      kind: 'loading',
      label: 'Recording',
      render: view(
        { setApprovalSettings: WAITING },
        { questions: only('tax'), act: [...TAX, SAVE] }
      ),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'For someone who only reads',
      render: view({}, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on a question',
      focus: '#split-lines-toggle',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long member’s name',
      render: view(
        { setApprovalSettings: SAVED },
        {
          questions: {
            ...only('agreements'),
            agreements: [
              {
                ...QUESTIONS.agreements[0],
                party: `${QUESTIONS.agreements[0].party} ${LONG_WORD}`,
              },
            ],
          },
        }
      ),
    },
  ],
  notApplicable: {
    disabled: 'Its buttons aren’t switched off; one that saves shows it.',
  },
});
