import { h } from 'vue';
import Payee1099Form from '../../src/components/Payee1099Form.vue';
import type { PayeeNow } from '../../src/lib/form1099';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

// Synthetic suppliers (sample data, shared rule 9).
const PAYEE: PayeeNow = {
  party: 'Oak Ridge Contracting LLC (sample)',
  is1099Payee: true,
  form: 'NEC',
  box: '1a',
  tinLast4: '6789',
};
const UNMARKED: PayeeNow = {
  party: 'Cleaner Co (sample)',
  is1099Payee: false,
  form: null,
  box: null,
  tinLast4: null,
};
const TYPED: PayeeNow = { ...UNMARKED, party: '' };
const LONG: PayeeNow = {
  ...PAYEE,
  party: `Counsel ${LONG_WORD} and Partners (sample)`,
};

const ANSWER = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0410',
  payee1099Request: {
    party: UNMARKED.party,
    changed: true,
    actionId: 'APA-0410',
    after: {
      is1099Payee: true,
      form1099: 'MISC',
      box1099: '10',
      tinLast4: null,
    },
  },
};
const PARTIES = {
  settings: { requireSecondApprover: false },
  parties: {
    names: ['Cleaner Co (sample)', 'Coastal Legal (sample)'],
    truncated: false,
  },
};
/** MISC box 10, then Save. */
const SAVE: (string | [string, string])[] = [
  '[data-test=p1099-form-MISC]',
  '[data-test=p1099-box-10]',
  '[data-test=p1099-save]',
];

const form =
  (
    a: Answers,
    o: {
      now?: PayeeNow;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered({ partyNames: PARTIES, ...a }, () =>
        steps(o.act ?? [], () =>
          h(Payee1099Form, {
            now: o.now ?? UNMARKED,
            idBase: 'gallery-p1099',
            names: ['Cleaner Co (sample)'],
          })
        )
      )
    );

export default defineEntry({
  id: 'payee-1099-form',
  title: 'Forms 1099: the owner marks a supplier',
  group: 'Setup',
  source: 'Payee1099Form.vue',
  about:
    'On the Forms 1099 page, under the payee’s row (Change), beside a supplier paid but not marked (Mark), or after the lists (“Mark a supplier”, the name typed with suggestions). Needs a 1099, the form, the form’s box with the IRS’s words, and the TIN: masked (Show lifts the dots while it’s on), never read back beyond its last four, cleared on Save, Cancel and Esc. With No, the form, box and TIN hide (they’re kept). The owner’s only. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'Mark a supplier paid but not marked: Yes, NEC box 1a, no TIN on file',
      render: form({ setApprovalSettings: ANSWER }),
    },
    {
      id: 'change',
      kind: 'other',
      label:
        'Change a payee: its form and box, the TIN on file as its last four',
      render: form({ setApprovalSettings: ANSWER }, { now: PAYEE }),
    },
    {
      id: 'typed',
      kind: 'other',
      label: '“Mark a supplier”: the name typed, with suggestions',
      render: form({ setApprovalSettings: ANSWER }, { now: TYPED }),
    },
    {
      id: 'no',
      kind: 'other',
      label: 'No: form, box and TIN hidden (kept)',
      render: form(
        { setApprovalSettings: ANSWER },
        { now: PAYEE, act: ['[data-test=p1099-needs-no]'] }
      ),
    },
    {
      id: 'disabled',
      kind: 'disabled',
      label: 'A new TIN typed: “Remove the TIN on file” is off',
      render: form(
        { setApprovalSettings: ANSWER },
        { now: PAYEE, act: [['[data-test=p1099-tin]', '912345678']] }
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the TIN field',
      focus: '[data-test=p1099-tin]',
      render: form({ setApprovalSettings: ANSWER }, { now: PAYEE }),
    },
    {
      id: 'tin-shown',
      kind: 'other',
      label: 'Show: the typed TIN reads as digits until Hide, Save or Cancel',
      render: form(
        { setApprovalSettings: ANSWER },
        {
          now: PAYEE,
          act: [
            ['[data-test=p1099-tin]', '912345678'],
            '[data-test=p1099-tin-show]',
          ],
        }
      ),
    },
    {
      id: 'tin-refused',
      kind: 'other',
      label: 'A TIN that isn’t 9 digits: said at the field',
      render: form(
        { setApprovalSettings: ANSWER },
        { act: [['[data-test=p1099-tin]', '12345'], '[data-test=p1099-save]'] }
      ),
    },
    {
      id: 'not-supplier',
      kind: 'other',
      label: 'The server refuses: not a supplier',
      render: form(
        {
          setApprovalSettings: refused(
            400,
            'VALIDATION_ERROR',
            'is1099Payee: a 1099 payee is a supplier (role Supplier or Both)',
            { field: 'is1099Payee' }
          ),
        },
        { act: SAVE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: SAVE }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long supplier name',
      render: form({ setApprovalSettings: ANSWER }, { now: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, a payee',
      alone: true,
      render: form({ setApprovalSettings: ANSWER }, { now: PAYEE, lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, mark a supplier',
      alone: true,
      render: form({ setApprovalSettings: ANSWER }, { lang: 'pl' }),
    },
  ],
});
