import { h } from 'vue';
import ApprovalAddressForm from '../../src/components/ApprovalAddressForm.vue';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { passkeysView } from '../sample/passkeys';
import { defineEntry } from '../types';

const { address } = passkeysView();
const NONE = {
  ...{ origin: null, rpId: null, certificate: null },
  ...{ oldCertificate: null, changedAt: null },
};
const at =
  (
    given: typeof address,
    presses: (string | [string, string])[] = [],
    answers: Answers = {}
  ) =>
  () =>
    as(SIGNED_IN.owner, () =>
      answered(answers, () =>
        steps(presses, () =>
          h(ApprovalAddressForm, {
            address: given,
            registered: given.origin !== null,
          })
        )
      )
    );
const NAME: [string, string] = [
  '[data-test=approval-origin]',
  'new.example.test',
];
const FILLED = [
  NAME,
  ['[data-test=approval-address-reason]', 'A new server'] as [string, string],
];
const SAVE = '[data-test=approval-address-save]';

export default defineEntry({
  id: 'approval-address-form',
  title: 'Approvals: where people approve',
  group: 'Document',
  source: 'ApprovalAddressForm.vue',
  about:
    'The address of the approval pages and the fingerprint of the web server’s certificate. Once there are passkeys, a change waits for the owner’s.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Not set yet',
      render: at(NONE as typeof address),
    },
    {
      id: 'old-certificate',
      kind: 'other',
      label: 'The certificate from before still works',
      render: at({ ...address, oldCertificate: 'CD' }),
    },
    {
      id: 'new-address',
      kind: 'other',
      label: 'A new address: every passkey has to be added again',
      render: at(address, [NAME]),
    },
    {
      id: 'reason-needed',
      kind: 'error',
      label: 'No reason given',
      render: at(address, [NAME, SAVE]),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'It is being saved',
      render: at(address, [...FILLED, SAVE], { setApprovalSettings: WAITING }),
    },
    {
      id: 'waits',
      kind: 'other',
      label: 'It waits for the owner’s passkey',
      render: at(address, [...FILLED, SAVE], {
        setApprovalSettings: refused(202, 'WAITS_FOR_PASSKEY', 'waits', {
          change: 'CHG-000012',
          confirmOn: 'approve.example.test',
        }),
      }),
    },
  ],
  notApplicable: {
    focus: 'Its fields are Inputs, shown there.',
    disabled: 'Every field can always be changed.',
    long: 'A fingerprint always has 95 characters: see the certificate from before.',
  },
});
