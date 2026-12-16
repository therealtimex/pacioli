import { h, reactive } from 'vue';
import VndRatesRecorded from '../../src/components/VndRatesRecorded.vue';
import { newEdit, recordedGroups } from '../../src/lib/vndRates';
import type { RecordedRate } from '../../src/lib/vndRates';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';
import { ADVANCED, LONG, MANY, recorded } from '../vndRatesSample';

const ROWS = [
  ...MANY.map((d) => recorded(d, '25380')),
  recorded(ADVANCED, '25432.5'),
];
const SAVED: Answers = {
  setApprovalSettings: {
    settings: { requireSecondApprover: false },
    changed: true,
    actionId: 'APA-0412',
    vndRatesRequest: {
      recorded: 7,
      replaced: 7,
      changed: true,
      actionId: 'APA-0412',
    },
  },
};
const CHANGE = '[data-test=rates-change]';
const SAVE = '[data-test=rates-change-save]';
const rate = (v: string): [string, string] => ['[data-test=rates-new-rate]', v];

const show =
  (
    o: {
      rows?: RecordedRate[];
      answers?: Answers;
      act?: (string | [string, string])[];
      owner?: boolean;
      lang?: 'vi';
    } = {}
  ) =>
  () => {
    const edit = reactive(newEdit());
    return as({ ...SIGNED_IN.vnOwner, lang: o.lang }, () =>
      answered(o.answers ?? SAVED, () =>
        steps(o.act ?? [], () =>
          h(VndRatesRecorded, {
            groups: recordedGroups(o.rows ?? ROWS),
            booksCurrency: 'USD',
            owner: o.owner ?? true,
            edit,
          })
        )
      )
    );
  };

export default defineEntry({
  id: 'vnd-rates-recorded',
  title: 'VND rates: the ones recorded',
  group: 'Statements',
  source: 'VndRatesRecorded.vue',
  about:
    'The Recorded tab of the VND rates page (issue 111): one row per day, currency, rate and source, with its documents. The owner’s Change says how many documents it changes; the earlier rate stays in each document’s history. Here the saves are answered from sample data.',
  notApplicable: {
    disabled: 'The other rows’ Change is off only while one is open.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two days',
      render: show(),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Change: how many documents, the rate and its source',
      render: show({ act: [CHANGE] }),
    },
    {
      id: 'far',
      kind: 'other',
      label: 'Far from the recorded rate: asked to confirm',
      render: show({ act: [CHANGE, rate('21,000')] }),
    },
    {
      id: 'reader',
      kind: 'other',
      label: 'A named approver: nothing to change',
      render: show({ owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: CHANGE,
      render: show(),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: show({
        answers: { setApprovalSettings: WAITING },
        act: [CHANGE, rate('25,400'), SAVE],
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: show({
        answers: { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        act: [CHANGE, rate('25,400'), SAVE],
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name',
      render: show({ rows: [recorded(LONG, '25380')] }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, changing a rate',
      render: show({ lang: 'vi', act: [CHANGE] }),
    },
  ],
});
