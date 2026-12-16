import { h } from 'vue';
import FctContractorsSection from '../../src/components/FctContractorsSection.vue';
import VatReturnSheet from '../../src/components/VatReturnSheet.vue';
import type { VatReturn } from '../../src/lib/vatReturn';
import type { VatFctPart } from '../../src/lib/fctChoices';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { FCT_MARKED, FCT_OTHER, fctVat } from '../sample/fctChoices';
import { VAT_RETURN_USD_FCT } from '../sample/vatReturn';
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
/** The candidates without the marked contractor, when asked. */
const unmarked = <R extends VatFctPart>(r: R, yes: boolean): R =>
  yes
    ? {
        ...r,
        fctCandidates: (r.fctCandidates ?? []).filter((c) => !c.marked),
      }
    : r;
const section =
  (
    a: Answers,
    o: {
      list?: string[] | null;
      who?: keyof typeof SIGNED_IN;
      act?: string[];
      lang?: 'vi';
      many?: boolean;
      /** Task w1215b: nobody marked (only the other supplier). */
      noneMarked?: boolean;
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN[o.who ?? 'vnOwner'], lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(FctContractorsSection, {
            ret: unmarked(
              fctVat(o.list === undefined ? null : o.list, o.many),
              !!o.noneMarked
            ),
            year: '2026',
            period: '2026-08',
            owner: (o.who ?? 'vnOwner') === 'vnOwner',
            reload: () => Promise.resolve(),
          })
        )
      )
    );

/** On the page: the section above the form, nothing saved (USD books). */
const WITH_FORM: VatReturn = {
  ...VAT_RETURN_USD_FCT,
  ...fctVat(null),
  notFilled: [
    {
      ids: ['23', '24'],
      why: 'Foreign contractor VAT is not included: no foreign contractors are chosen.',
    },
    ...VAT_RETURN_USD_FCT.notFilled,
  ],
  ledger: {
    ...VAT_RETURN_USD_FCT.ledger,
    ties: false,
    differences: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-FCT-SAMPLE-W',
        outputVat: '50.00',
        inputVat: '0.00',
        payableParties: [FCT_OTHER],
      },
    ],
  },
};
const withForm = () =>
  as(SIGNED_IN.vnOwner, () =>
    answered({ setApprovalSettings: SAVED }, () =>
      h('div', { class: 'space-y-6' }, [
        h(FctContractorsSection, {
          ret: WITH_FORM,
          year: '2026',
          period: '2026-08',
          owner: true,
          reload: () => Promise.resolve(),
        }),
        h(VatReturnSheet, { ret: WITH_FORM }),
      ])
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
      id: 'with-form',
      kind: 'other',
      label: 'Above the form: the tie’s row and the note point here',
      alone: true,
      render: withForm,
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
      id: 'nothing-to-include',
      kind: 'other',
      label: 'Ticked on with nobody to include: nothing saved, and why',
      render: section(
        { setApprovalSettings: SAVED },
        {
          noneMarked: true,
          act: [
            '[data-test=fct-contractors-on]',
            '[data-test=fct-contractors-save]',
          ],
        }
      ),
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
