import { h } from 'vue';
import SgIdentifiersCard from '../../src/components/SgIdentifiersCard.vue';
import type { SgIdentifiers } from '../../src/lib/sgIdentifiers';
import { as, SIGNED_IN, steps } from '../as';
import type { SampleSession } from '../as';
import { COMPANY } from '../sample/company';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** A Singapore company (made up), its owner signed in. */
const SG_OWNER: SampleSession = {
  ...SIGNED_IN.owner,
  companyId: 'sample-sg',
  companyView: {
    ...COMPANY,
    companyName: 'Kallang Lane Trading Pte. Ltd. (sample)',
    country: 'Singapore',
    currency: 'SGD',
    timeZone: 'Asia/Singapore',
  },
};

/** As the settings view gives them (sample numbers, made up). */
const SET: SgIdentifiers = {
  uen: '201888888A',
  gstRegistrationNumber: 'M21234567K',
  warnings: [],
};
const NONE: SgIdentifiers = {
  uen: null,
  gstRegistrationNumber: null,
  warnings: [],
};
/** A UEN stored as typed, which the core warns about (never refuses). */
const ODD: SgIdentifiers = {
  uen: '1234',
  gstRegistrationNumber: 'M21234567K',
  warnings: [
    {
      field: 'uen',
      code: 'SG_UEN_SHAPE',
      text: 'A UEN has 9 or 10 characters.',
    },
  ],
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0120',
  sgIdentifiersRequest: {
    ...SET,
    changed: true,
    actionId: 'APA-0120',
    words: 'The UEN and GST registration number are recorded.',
  },
};
const REASON: [string, string] = [
  '[data-test=sg-ids-reason]',
  'From the ACRA business profile of 2026-12-01 (sample)',
];
const SAVE: (string | [string, string])[] = [REASON, '[data-test=sg-ids-save]'];

const card =
  (
    a: Answers,
    o: {
      now?: SgIdentifiers;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SG_OWNER, lang: o.lang }, () =>
      answered(a, () =>
        steps(o.act ?? [], () =>
          h(SgIdentifiersCard, {
            settings: o.now ?? SET,
            owner: o.owner ?? true,
          })
        )
      )
    );

export default defineEntry({
  id: 'sg-identifiers-card',
  title: 'Singapore: UEN and GST registration number',
  group: 'Setup',
  source: 'SgIdentifiersCard.vue',
  about:
    'A Singapore company’s UEN and GST registration number, in Settings. The owner changes them with a reason; anyone else reads them. The core stores them uppercased (a GST number without its dashes) and warns, never refuses, when one doesn’t look right: the warning sits at its field. An empty field clears the number. Here the save is answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Both numbers recorded',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'unset',
      kind: 'other',
      label: 'Not set yet',
      render: card({ setApprovalSettings: SAVED }, { now: NONE }),
    },
    {
      id: 'warning',
      kind: 'other',
      label: 'A stored UEN that doesn’t look right: warned at its field',
      render: card({ setApprovalSettings: SAVED }, { now: ODD }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Anyone but the owner: the numbers, read only',
      render: card({ setApprovalSettings: SAVED }, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the UEN',
      focus: '[data-test=sg-ids-uen]',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Save with no reason: the reason is asked for',
      render: card(
        { setApprovalSettings: SAVED },
        { act: ['[data-test=sg-ids-save]'] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved, with its record',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: the server’s words',
      render: card(
        {
          setApprovalSettings: refused(
            403,
            'FORBIDDEN',
            'Only the owner can change the company’s identifiers.'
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
      label: 'In Polish, the warning at its field',
      alone: true,
      render: card({ setApprovalSettings: SAVED }, { now: ODD, lang: 'pl' }),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner gets the form; anyone else reads the numbers (the read state). Nothing in it is turned off.',
  },
});
