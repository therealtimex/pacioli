import { h } from 'vue';
import PasskeySteps from '../../src/components/PasskeySteps.vue';
import type { PasskeyStep } from '../../src/lib/device';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const C = { ceremony: 'sample' };
const CODE: PasskeyStep = {
  ...C,
  next: 'type',
  code: 'K7QX-2MRD-9TFA-HB4W-6ZEC-V3NP',
};
/** No gallery browser makes a passkey: these are only drawn. */
const NONE = {} as never;
const at =
  (
    first: PasskeyStep | Error,
    answers: Answers = {},
    presses: (string | [string, string])[] = [],
    lang?: 'vi'
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang, device: true }, () =>
      answered(answers, () =>
        steps(presses, () =>
          h(PasskeySteps, {
            title: 'Add the first passkey',
            begin: () =>
              first instanceof Error
                ? Promise.reject(first)
                : Promise.resolve(first),
          })
        )
      )
    );

export default defineEntry({
  id: 'passkey-steps',
  title: 'Approvals: add a passkey, step by step',
  group: 'Document',
  source: 'PasskeySteps.vue',
  about:
    'What a person does on their own device to add a passkey, make a new recovery code or revoke a passkey. The server says which step is next. Each signature has its own button, because a browser asks the device only after a press.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The recovery code, shown once and typed back',
      render: at(CODE),
    },
    {
      id: 'create',
      kind: 'other',
      label: 'The device makes the passkey',
      render: at({ ...C, next: 'create', options: NONE }),
    },
    {
      id: 'sign',
      kind: 'other',
      label: 'The device signs',
      render: at({ ...C, next: 'sign', options: NONE }),
    },
    {
      id: 'wait',
      kind: 'other',
      label: 'The owner lets it in: the number that both devices show',
      render: at({ ...C, next: 'wait', check: '048213' }),
    },
    {
      id: 'wrong-code',
      kind: 'error',
      label: 'The code was typed wrong: the same step again',
      render: at(
        CODE,
        {
          passkeyStep: refused(400, 'VALIDATION_ERROR', 'not a code', {
            reason: 'NOT_A_CODE',
          }),
        },
        [['[data-test=passkey-typed]', 'K7QX'], '[data-test=passkey-next]']
      ),
    },
    {
      id: 'not-started',
      kind: 'error',
      label: 'It couldn’t start',
      render: at(
        refused(409, 'CONFLICT', 'passkeys exist', {
          reason: 'PASSKEYS_EXIST',
        })
      ),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: at(CODE, {}, [], 'vi'),
    },
  ],
  notApplicable: {
    focus:
      'The step’s heading takes the focus as it comes; its field is an Input, shown there.',
    disabled: 'A step that can’t be taken isn’t shown.',
    loading: 'The device’s own window is over it while it waits.',
  },
});
