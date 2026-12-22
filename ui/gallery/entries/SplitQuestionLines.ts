import { h } from 'vue';
import SplitQuestionLines from '../../src/components/SplitQuestionLines.vue';
import type { SplitQuestionLineView } from '../../src/lib/splitQuestions';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { SAMPLE_NAMES } from '../sample/settings';
import { line, LINES, QUESTIONS, SAVED } from '../sample/splitQuestions';
import { defineEntry } from '../types';

const SAVE = '[data-test=split-lines-save]';
const FILL: (string | [string, string])[] = [
  ['#split-line-0-side', 'others'],
  ['#split-lines-reason', 'Theo ý kiến kế toán (sample)'],
  SAVE,
];

const view =
  (
    a: Answers = {},
    o: {
      lines?: SplitQuestionLineView[];
      owner?: boolean;
      act?: (string | [string, string])[];
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, companyName: SAMPLE_NAMES['vn-coop'] }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(SplitQuestionLines, {
            questions: { ...QUESTIONS, lines: o.lines ?? LINES },
            answers: [],
            fiscalYear: '2026',
            currency: 'VND',
            owner: o.owner ?? true,
          })
        )
      )
    );

export default defineEntry({
  id: 'split-question-lines',
  title: 'A cooperative’s year: what these amounts were for',
  group: 'Document',
  source: 'SplitQuestionLines.vue',
  about:
    'Issue 265: the amounts of a cooperative’s year that need a side, by account. Each offers only the purposes the server takes for it, and none is chosen. Income from a member’s journal entry also asks for the member. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two costs on one account, and an entry’s income',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'named',
      kind: 'other',
      label: 'Income from a member: who is named',
      render: view(
        { setApprovalSettings: SAVED },
        {
          act: [
            ['#split-line-2-side', 'member-services'],
            ['#split-line-2-as', 'household'],
          ],
        }
      ),
    },
    {
      id: 'missing',
      kind: 'error',
      label: 'Recorded without an answer',
      render: view({ setApprovalSettings: SAVED }, { act: [SAVE] }),
    },
    {
      id: 'share',
      kind: 'other',
      label: 'Sharing an account as management costs are',
      render: view(
        { setApprovalSettings: SAVED },
        { act: ['[data-test=split-share]'] }
      ),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'More than 20 amounts: each account folded',
      render: view(
        { setApprovalSettings: SAVED },
        {
          lines: Array.from({ length: 24 }, (_, i) =>
            line({
              document: `PINV-${1100 + i}`,
              lines: [`many-${i}`],
              account: i % 2 ? '632 - Giá vốn hàng bán' : '635 - Chi phí khác',
            })
          ),
        }
      ),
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
            'PINV-1012 was cancelled. Nothing was saved.',
            { reason: 'SAMPLE' }
          ),
        },
        { act: FILL }
      ),
    },
    {
      id: 'saving',
      kind: 'loading',
      label: 'Recording',
      render: view({ setApprovalSettings: WAITING }, { act: FILL }),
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
      label: 'Keyboard focus on a line’s purpose',
      focus: '#split-line-0-side',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long account and supplier',
      render: view(
        { setApprovalSettings: SAVED },
        {
          lines: [
            line({
              account: `632 - ${LONG_WORD}`,
              party: `Nhà cung cấp ${LONG_WORD}`,
            }),
          ],
        }
      ),
    },
  ],
  notApplicable: {
    disabled: 'Its buttons aren’t switched off; one that saves shows it.',
  },
});
