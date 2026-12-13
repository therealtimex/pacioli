import { h } from 'vue';
import AssociationCard from '../../src/components/AssociationCard.vue';
import type { AssociationSettings } from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const SET: AssociationSettings = {
  associationKind: 'condominium',
  associationKindLabel: 'Condominium association',
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0044',
};
const SAVE: (string | [string, string])[] = [
  ['[data-test=association-kind]', 'residential'],
  ['[data-test=association-reason]', 'The board’s vote of 2026-11-30 (sample)'],
  '[data-test=association-save]',
];
const card =
  (
    a: Answers,
    o: {
      now?: AssociationSettings;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(AssociationCard, { association: o.now ?? SET })
        )
      )
    );

export default defineEntry({
  id: 'association-card',
  title: 'Association: its kind',
  group: 'Setup',
  source: 'AssociationCard.vue',
  about:
    'The owner says what kind of association keeps these books (a condominium or a residential association); the units’ tick then reads accordingly. A change of kind says what the tick will mean, and needs a reason for the change log. Here the save is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A condominium association',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'unset',
      kind: 'other',
      label: 'No kind yet',
      render: card(
        { setApprovalSettings: SAVED },
        { now: { associationKind: null, associationKindLabel: null } }
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the kind',
      focus: '[data-test=association-kind]',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Another kind: what the tick will mean, and a reason',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [['[data-test=association-kind]', 'residential']] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'refused-not-association',
      kind: 'other',
      label:
        'Refused: this company isn’t an association (in words, not the server’s code)',
      render: card(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            "The kind of association is for a homeowners' or condo association's books; this company isn't one (Settings, Type of organization).",
            { reason: 'NOT_AN_ASSOCIATION', field: 'associationKind' }
          ),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: a viewer key (the server’s words)',
      render: card(
        {
          setApprovalSettings: refused(
            403,
            'FORBIDDEN',
            'Only the owner can change the association’s kind.'
          ),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: card({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: card(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: card({ setApprovalSettings: SAVED }, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled: 'Only the owner sees this card; nothing in it is turned off.',
  },
});
