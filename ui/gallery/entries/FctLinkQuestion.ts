import { h } from 'vue';
import FctLinkQuestion from '../../src/components/FctLinkQuestion.vue';
import type { FctLinkEntry } from '../../src/lib/fctReturn';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { HARBOR, LINK_ENTRIES, LINKED_ENTRIES } from '../fctReturnSample';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const PAYMENT = { schemaName: 'JournalEntry', name: 'JV-1012' };
const SAVE = '[data-test=fct-link-save]';
/** Choose a payment for one entry: its radio. */
const pick = (entry: string, payment: string) =>
  `[data-test=fct-link-entry-${entry}] input[value="JournalEntry/${payment}"]`;
const saved = (name: string, after: string | null) => ({
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0431',
  fctTaxForPaymentRequest: {
    before: null,
    after: after ? { schemaName: 'JournalEntry', name: after } : null,
    changed: true,
    actionId: 'APA-0431',
    words: after
      ? `Saved: the tax in ${name} is for ${after}.`
      : `Saved: the tax in ${name} is for no payment.`,
  },
});
/** The first entry saves; the second is refused: the owner sees which. */
const SECOND_REFUSED: Answers = {
  setApprovalSettings: (_token, body) =>
    body.fctTaxForPayment?.withholding.name === 'JV-1019'
      ? saved('JV-1019', 'JV-1012')
      : refused(
          422,
          'VALIDATION_ERROR',
          'JV-1020 was cancelled a moment ago: only a posted entry’s tax can be linked. Nothing was saved.',
          { field: 'fctTaxForPayment.withholding' }
        ),
};
const show =
  (
    entries: FctLinkEntry[],
    act: (string | [string, string])[] = [],
    a: Answers = { setApprovalSettings: saved('JV-1019', 'JV-1012') },
    extra: Record<string, unknown> = {},
    lang: 'en' | 'vi' = 'en'
  ) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      answered(a, () =>
        steps(act, () =>
          h(FctLinkQuestion, {
            party: HARBOR,
            payment: PAYMENT,
            entries,
            currency: 'VND',
            ...extra,
          })
        )
      )
    );
const LONG: FctLinkEntry[] = [
  {
    ...LINK_ENTRIES[0],
    withholding: { ...LINK_ENTRIES[0].withholding, name: `JV-${LONG_WORD}` },
    choices: LINK_ENTRIES[0].choices.map((c) => ({
      ...c,
      name: `${c.name}-${LONG_WORD}`,
      paid: '123456789012.00',
    })),
  },
];

export default defineEntry({
  id: 'fct-link-question',
  title: 'Contractor tax return: which payment is this tax for?',
  group: 'Statements',
  source: 'FctLinkQuestion.vue',
  about:
    'On one payment’s contractor tax return, under the “no figures yet” box (issue 109): the owner says which payment each tax entry is for. Only what saving accepts is offered; “Neither” is chosen while nothing is saved. Saving posts nothing and changes no entry. The same form opens in place from Change once a link is saved. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two tax entries, two payments, nothing saved',
      render: show(LINK_ENTRIES),
    },
    {
      id: 'chosen',
      kind: 'other',
      label: 'JV-1019 for this payment, JV-1020 for the other',
      render: show(LINK_ENTRIES, [
        pick('JV-1019', 'JV-1012'),
        pick('JV-1020', 'JV-1017'),
      ]),
    },
    {
      id: 'change',
      kind: 'other',
      label:
        'Change, in place: the saved payment chosen, Neither takes it away',
      render: show(LINKED_ENTRIES, [], undefined, { change: true }),
    },
    {
      id: 'saved-elsewhere',
      kind: 'other',
      label: 'Saved for another payment: the notice, with the way there',
      // As the page reads it after: JV-1019 is on JV-1017 now.
      render: show(
        [
          {
            ...LINK_ENTRIES[0],
            linkedTo: { schemaName: 'JournalEntry', name: 'JV-1017' },
          },
          LINK_ENTRIES[1],
        ],
        [],
        undefined,
        {
          notice: {
            words:
              'Saved: the tax in JV-1019 is for JV-1017. Recorded as APA-0431. This payment still has no figures.',
            to: { schemaName: 'JournalEntry', name: 'JV-1017' },
            period: '2026-08',
          },
        }
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      render: show(LINK_ENTRIES, [], undefined, {}, 'vi'),
    },
    {
      id: 'same',
      kind: 'other',
      label: 'Saved with nothing chosen: nothing changed',
      render: show(LINK_ENTRIES, [SAVE]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the first choice',
      focus: `${pick('JV-1019', 'JV-1012')}`,
      render: show(LINK_ENTRIES),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: show(LINK_ENTRIES, [pick('JV-1019', 'JV-1012'), SAVE], {
        setApprovalSettings: WAITING,
      }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The second entry refused after the first was saved',
      render: show(
        LINK_ENTRIES,
        [pick('JV-1019', 'JV-1012'), pick('JV-1020', 'JV-1017'), SAVE],
        SECOND_REFUSED
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names and a large amount wrap',
      render: show(LONG),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is off: the owner alone sees it, and Cancel is off only while saving (the loading state).',
  },
});
