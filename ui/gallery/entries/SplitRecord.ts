import { h } from 'vue';
import SplitRecord from '../../src/components/SplitRecord.vue';
import { t } from '../../src/lib/session';
import type { SplitWrite } from '../../src/lib/splitQuestions';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { SAMPLE_NAMES } from '../sample/settings';
import { SAVED } from '../sample/splitQuestions';
import { defineEntry } from '../types';

const WRITE: SplitWrite = {
  cooperativeYear: { fiscalYear: '2026', kind: 'fund-interest', answer: 'no' },
};
const SAVE = '[data-test=split-sample-save]';
const FILL: (string | [string, string])[] = [
  ['#split-sample-reason', 'Theo ý kiến kế toán (sample)'],
  SAVE,
];

const view =
  (
    a: Answers = {},
    o: {
      label?: string;
      cancel?: boolean;
      act?: (string | [string, string])[];
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, companyName: SAMPLE_NAMES['vn-coop'] }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(SplitRecord, {
            id: 'split-sample',
            write: () => WRITE,
            label: o.label,
            cancel: o.cancel,
          })
        )
      )
    );

export default defineEntry({
  id: 'split-record',
  title: 'A cooperative’s year: recording an answer',
  group: 'Document',
  source: 'SplitRecord.vue',
  about:
    'Issue 265: the foot of each question about a cooperative’s year: a reason, then Record, sent as the signed-in owner. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A reason, then Record',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'cancel',
      kind: 'other',
      label: 'With a way out',
      render: view({ setApprovalSettings: SAVED }, { cancel: true }),
    },
    {
      id: 'missing',
      kind: 'error',
      label: 'Recorded without a reason',
      render: view({ setApprovalSettings: SAVED }, { act: [SAVE] }),
    },
    {
      id: 'refused',
      kind: 'error',
      label: 'Refused, in the server’s English',
      render: view(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'This can’t be recorded now. Nothing was saved.',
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
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the reason',
      focus: '#split-sample-reason',
      render: view({ setApprovalSettings: SAVED }),
    },
    {
      id: 'long',
      kind: 'long',
      // The label is one of the page's own words, never a company's data.
      label: 'The longest button there is',
      render: () =>
        view(
          { setApprovalSettings: SAVED },
          { label: t('dist.q.lines.record', { count: 1234 }), cancel: true }
        )(),
    },
  ],
  notApplicable: {
    disabled: 'Its button isn’t switched off; it shows that it is saving.',
  },
});
