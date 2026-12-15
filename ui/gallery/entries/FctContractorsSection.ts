import { h } from 'vue';
import FctContractorsSection from '../../src/components/FctContractorsSection.vue';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { FCT_MARKED, FCT_OTHER, fctVat } from '../sample/fctChoices';
import { defineEntry } from '../types';

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0008',
  fctChoicesRequest: {
    year: '2026',
    changed: true,
    actionId: 'APA-0008',
    words: 'Saved.',
  },
};
/** Turn it on, tick the other supplier, save. */
const SAVE = [
  '[data-test=fct-contractors-on]',
  '[data-test=fct-contractors-other] input',
  '[data-test=fct-contractors-save]',
];
const section =
  (
    a: Answers,
    o: {
      list?: string[] | null;
      who?: keyof typeof SIGNED_IN;
      act?: string[];
      lang?: 'vi';
      many?: boolean;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN[o.who ?? 'vnOwner'], lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(FctContractorsSection, {
            ret: fctVat(o.list === undefined ? null : o.list, o.many),
            year: '2026',
            owner: (o.who ?? 'vnOwner') === 'vnOwner',
            reload: () => Promise.resolve(),
          })
        )
      )
    );

export default defineEntry({
  id: 'fct-contractors-section',
  title: 'VAT return: foreign contractors',
  group: 'Statements',
  source: 'FctContractorsSection.vue',
  about:
    'Vietnam (issue 128): the owner turns foreign contractor VAT in [23]/[24] on or off and ticks other suppliers with VAT withheld; the marked contractors are always in while on. One line once settled; open while something needs the owner. Saved for the year and later years. Here the save is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing saved yet: open',
      render: section({ setApprovalSettings: SAVED }),
    },
    {
      id: 'settled',
      kind: 'other',
      label: 'Settled: one line',
      render: section(
        { setApprovalSettings: SAVED },
        { list: [FCT_MARKED, FCT_OTHER] }
      ),
    },
    {
      id: 'off',
      kind: 'other',
      label: 'Saved off: one line',
      render: section({ setApprovalSettings: SAVED }, { list: [] }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the on/off',
      focus: '[data-test=fct-contractors-on]',
      render: section({ setApprovalSettings: SAVED }),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A named approver: read only',
      render: section({ setApprovalSettings: SAVED }, { who: 'namedApprover' }),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: the status',
      render: section({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused at a supplier (the server’s words)',
      render: section(
        {
          setApprovalSettings: refused(
            404,
            'NOT_FOUND',
            `No party named ${FCT_OTHER}. Nothing was saved.`,
            { field: 'fctChoices.fctContractors[1]' }
          ),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: section({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: section(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese, long names',
      alone: true,
      render: section(
        { setApprovalSettings: SAVED },
        { lang: 'vi', many: true }
      ),
    },
  ],
});
