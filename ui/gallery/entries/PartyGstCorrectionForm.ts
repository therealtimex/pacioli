import { h } from 'vue';
import PartyGstCorrectionForm from '../../src/components/PartyGstCorrectionForm.vue';
import type { PartyGstCorrectionView } from '../../src/lib/partyGstCorrection';
import { gstKept } from '../../src/lib/partyGstCorrection';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';
import { SG_COMPANY } from '../sample/invoiceNowConfirm';
import {
  PG_LONG,
  PG_MANY,
  PG_MOVED,
  PG_NONE,
  PG_QUIET,
  pgAnswer,
  pgSaved,
} from '../sample/partyGstCorrection';

type Step = string | [string, string];
const OWNER = { ...SIGNED_IN.owner, companyView: SG_COMPANY };
const REASON: Step = [
  '[data-test=pgc-reason]',
  'The customer’s GST registration certificate shows M2-1234568-L (sample)',
];
const CORRECT: Step[] = [
  '[data-test=pgc-choice-correct]',
  ['[data-test=pgc-number]', 'm2-1234568-l'],
];
const REMOVE: Step = '[data-test=pgc-choice-remove]';
const CONFIRM: Step = '[data-test=pgc-confirm]';

/**
 * A state whose read changes once Confirm is pressed: `before` until then,
 * `after` from then on. Made afresh for each draw of the state, so two
 * draws never share a press (as the confirm page's entry does).
 */
const flow =
  (
    before: PartyGstCorrectionView,
    after: PartyGstCorrectionView,
    save: unknown
  ): (() => Answers) =>
  () => {
    let pressed = false;
    return {
      view: () => pgAnswer(pressed ? after : before) as never,
      setApprovalSettings: () => {
        pressed = true;
        return save as never;
      },
    };
  };

const page =
  (
    a: Answers | (() => Answers),
    o: { act?: Step[]; lang?: 'vi' | 'pl' } = {}
  ) =>
  () => {
    gstKept.clear();
    const answers = typeof a === 'function' ? a() : a;
    return as({ ...OWNER, lang: o.lang }, () =>
      answered(answers, () =>
        steps(o.act ?? [], () =>
          h(PartyGstCorrectionForm, { party: 'Marina Bay Provisions (sample)' })
        )
      )
    );
  };
const read = (v: PartyGstCorrectionView) => ({ view: pgAnswer(v) as never });
const KEPT = PG_MANY.issuedWithNumber.map((d) => d.name);

export default defineEntry({
  id: 'party-gst-correction',
  title: 'Correct a customer’s GST registration number (Singapore)',
  group: 'Statements',
  source: 'PartyGstCorrectionForm.vue',
  about:
    'Issue 120, task gn1: the owner corrects, or removes, a customer’s wrong GST registration number after invoices were posted (the agent can’t). Opened from the agent’s refused change. The number on record, the choice, what this does (following the choice; the F5’s flag only for Remove), a reason, the line above Confirm. Posted sales keep the number they were issued with: ten newest, then Show all. The owner’s only. Here the reads and the save are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A customer with 12 sales issued with the number, nothing chosen yet',
      render: page(read(PG_MANY)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The first choice, focused',
      render: page(read(PG_MANY)),
      focus: '#pgc-choice-correct',
    },
    {
      id: 'correct',
      kind: 'other',
      label:
        'Correct chosen, a number and a reason typed: what this does, the kept sales, the line above Confirm',
      render: page(read(PG_MANY), { act: [...CORRECT, REASON] }),
    },
    {
      id: 'correct-all',
      kind: 'other',
      label: 'Correct chosen, Show all 12',
      render: page(read(PG_MANY), {
        act: [...CORRECT, '[data-test=pgc-show-all]'],
      }),
    },
    {
      id: 'remove',
      kind: 'other',
      label: 'Remove chosen: the F5’s flag as an attention, a reason',
      render: page(read(PG_MANY), { act: [REMOVE, REASON] }),
    },
    {
      id: 'quiet',
      kind: 'other',
      label:
        'Correct chosen for a customer with nothing posted under the number: zero counts left out',
      render: page(read(PG_QUIET), { act: [...CORRECT] }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Confirm with nothing chosen: each error at its field',
      render: page(read(PG_MANY), { act: [CONFIRM] }),
    },
    {
      id: 'same',
      kind: 'other',
      label: 'The same number again, refused by the server: at the number',
      render: page(
        flow(
          PG_MANY,
          PG_MANY,
          refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'to: M2-1234567-K is already the number on record.',
            { field: 'to', reason: 'PARTY_GST_NUMBER_SAME' }
          )
        ),
        {
          act: [
            '[data-test=pgc-choice-correct]',
            ['[data-test=pgc-number]', 'm2-1234567-k'],
            REASON,
            CONFIRM,
          ],
        }
      ),
    },
    {
      id: 'moved',
      kind: 'other',
      label:
        'The number changed meanwhile: read again, said at the number, everything typed kept',
      render: page(
        flow(
          PG_MANY,
          PG_MOVED,
          refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'from: the number on record is now M2-7654321-A.',
            { field: 'from', reason: 'PARTY_GST_NUMBER_MOVED' }
          )
        ),
        { act: [...CORRECT, REASON, CONFIRM] }
      ),
    },
    {
      id: 'done',
      kind: 'other',
      label: 'Corrected: the number now, the 12 kept, the next step, Back',
      render: page(
        flow(PG_MANY, PG_MOVED, pgSaved('M2-1234567-K', 'M2-1234568-L', KEPT)),
        { act: [...CORRECT, REASON, CONFIRM] }
      ),
    },
    {
      id: 'done-remove',
      kind: 'other',
      label: 'Removed: no number now, the 12 kept, the next step',
      render: page(
        flow(PG_MANY, PG_NONE, pgSaved('M2-1234567-K', null, KEPT)),
        { act: [REMOVE, REASON, CONFIRM] }
      ),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No number on record: nothing to correct',
      render: page(read(PG_NONE)),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'Over 200 kept, a long party name: the newest 200 after Show all, the rest said',
      render: page(read(PG_LONG), {
        act: [...CORRECT, '[data-test=pgc-show-all]'],
      }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Reading the customer',
      render: page({ view: WAITING }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, Remove chosen',
      render: page(read(PG_MANY), { act: [REMOVE, REASON], lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, Correct chosen',
      render: page(read(PG_MANY), { act: [...CORRECT, REASON], lang: 'pl' }),
    },
    {
      id: 'pl-done',
      kind: 'other',
      label: 'In Polish, corrected',
      render: page(
        flow(PG_MANY, PG_MOVED, pgSaved('M2-1234567-K', 'M2-1234568-L', KEPT)),
        { act: [...CORRECT, REASON, CONFIRM], lang: 'pl' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Only the owner opens this page; nothing on it is turned off (Confirm says what is missing at each field).',
  },
});
