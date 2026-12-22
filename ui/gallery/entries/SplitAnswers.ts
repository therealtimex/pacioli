import { h } from 'vue';
import SplitAnswers from '../../src/components/SplitAnswers.vue';
import type { SplitAnswerView } from '../../src/lib/splitQuestions';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { SAMPLE_NAMES } from '../sample/settings';
import { ANSWERS, SAVED } from '../sample/splitQuestions';
import { defineEntry } from '../types';

const OPEN = '[data-test=split-answers] summary';
const TAKE: (string | [string, string])[] = [
  OPEN,
  '[data-test=split-take-back]',
  ['#split-back-0-reason', 'Nhập nhầm (sample)'],
  '[data-test=split-back-0-save]',
];
const CLOSED =
  '2026’s distribution is already posted (JV-0040), so the year’s own answers can’t change. The entry stays as it is. If an answer was wrong, ask your accountant what to do, above all if members were already paid.';

const view =
  (
    a: Answers = {},
    o: {
      answers?: SplitAnswerView[];
      interest?: { amount: string } | null;
      owner?: boolean;
      closed?: string;
      act?: (string | [string, string])[];
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, companyName: SAMPLE_NAMES['vn-coop'] }, () =>
      answered(a, () =>
        steps(o.act ?? [OPEN], () =>
          h(SplitAnswers, {
            answers: o.answers ?? ANSWERS,
            interest: o.interest ?? null,
            fiscalYear: '2026',
            currency: 'VND',
            owner: o.owner ?? true,
            closed: o.closed ?? '',
          })
        )
      )
    );

export default defineEntry({
  id: 'split-answers',
  title: 'A cooperative’s year: what the owner has answered',
  group: 'Document',
  source: 'SplitAnswers.vue',
  about:
    'Issue 265: the owner’s answers about a cooperative’s year, each with who, when and why, and the way back. Once the year’s distribution is posted, its own answers can’t change. The question about interest holds nothing up, so it is asked here. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Five answers, opened',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'interest',
      kind: 'other',
      label: 'Interest nobody has placed yet',
      render: view(
        { setApprovalSettings: SAVED },
        { answers: [], interest: { amount: '5000000.00' }, act: [] }
      ),
    },
    {
      id: 'taking',
      kind: 'other',
      label: 'Taking one back',
      render: view({ setApprovalSettings: SAVED }, { act: TAKE.slice(0, 2) }),
    },
    {
      id: 'closed',
      kind: 'other',
      label: 'The distribution is posted: the year’s own answers stay',
      render: view({ setApprovalSettings: SAVED }, { closed: CLOSED }),
    },
    {
      id: 'refused',
      kind: 'error',
      label: 'Refused',
      render: view(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'This answer was already taken back. Nothing was saved.',
            { reason: 'SAMPLE' }
          ),
        },
        { act: TAKE }
      ),
    },
    {
      id: 'saving',
      kind: 'loading',
      label: 'Taking back',
      render: view({ setApprovalSettings: WAITING }, { act: TAKE }),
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
      label: 'Keyboard focus on Take back',
      focus: '[data-test=split-take-back]',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long reason',
      render: view(
        { setApprovalSettings: SAVED },
        { answers: [{ ...ANSWERS[0], reason: `Theo kế toán ${LONG_WORD}` }] }
      ),
    },
  ],
  notApplicable: {
    disabled: 'Its buttons aren’t switched off; one that saves shows it.',
  },
});
