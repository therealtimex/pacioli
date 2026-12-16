import { h } from 'vue';
import ScheduleCChoicesCard from '../../src/components/ScheduleCChoicesCard.vue';
import type { ScheduleCHeader } from '../../src/lib/scheduleC';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { SCHEDULE_C_CONSULTANT, SCHEDULE_C_SHOP } from '../sample/scheduleC';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

const NOTHING: ScheduleCHeader = SCHEDULE_C_CONSULTANT.header;
const STATED: ScheduleCHeader = SCHEDULE_C_SHOP.header;
const LONG: ScheduleCHeader = {
  ...STATED,
  lineF: {
    ...STATED.lineF,
    method: 'other',
    other: `hybrid ${LONG_WORD} (sample)`,
  },
};

const ANSWER = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0302',
  scheduleCChoicesRequest: {
    taxYear: '2026',
    changed: true,
    actionId: 'APA-0302',
    words: 'Saved.',
  },
};
/** Change: accrual, and the books' own treatment, then Save. */
const CHANGE: (string | [string, string])[] = [
  '[data-test=sc-hdr-open]',
  '[data-test=sc-hdr-f-accrual]',
  '[data-test=sc-hdr-inv-books]',
  '[data-test=sc-hdr-save]',
];

const card =
  (
    a: Answers,
    o: {
      header?: ScheduleCHeader;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi' | 'pl';
    } = {}
  ) =>
  () =>
    as(
      {
        ...(o.owner === false ? SIGNED_IN.viewer : SIGNED_IN.owner),
        lang: o.lang,
      },
      () =>
        answered(a, () =>
          steps(o.act ?? [], () =>
            h(ScheduleCChoicesCard, {
              year: '2026',
              header: o.header ?? NOTHING,
              owner: o.owner ?? true,
            })
          )
        )
    );

export default defineEntry({
  id: 'schedule-c-choices-card',
  title: 'Schedule C: the header answers (lines F, I and J, and 471(c))',
  group: 'Setup',
  source: 'ScheduleCChoicesCard.vue',
  about:
    'Above the 1099-received form on the Schedule C page: the year’s header answers. Line F (the accounting method), the inventory treatment (section 471(c)) and line J are the owner’s, “Not set” until stated; line I comes from the suppliers marked as needing a 1099. The owner sets or changes them in the card, one radio group each; a named approver or viewer reads them. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing stated: “Not set”, line I with its way out, and Set',
      render: card({ setApprovalSettings: ANSWER }),
    },
    {
      id: 'stated',
      kind: 'other',
      label: 'Stated: each answer in words, carried and saved-on lines, Change',
      render: card({ setApprovalSettings: ANSWER }, { header: STATED }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Change',
      focus: '[data-test=sc-hdr-open]',
      render: card({ setApprovalSettings: ANSWER }, { header: STATED }),
    },
    {
      id: 'change-open',
      kind: 'other',
      label:
        'Change: one option per line, J asked, the checked radio takes focus',
      render: card(
        { setApprovalSettings: ANSWER },
        { header: STATED, act: ['[data-test=sc-hdr-open]'] }
      ),
    },
    {
      id: 'other-needs-words',
      kind: 'other',
      label: 'Other without words: said at the field',
      render: card(
        { setApprovalSettings: ANSWER },
        {
          act: [
            '[data-test=sc-hdr-open]',
            '[data-test=sc-hdr-f-other]',
            '[data-test=sc-hdr-save]',
          ],
        }
      ),
    },
    {
      id: 'saved-notice',
      kind: 'other',
      label: 'Saved: the notice takes focus',
      render: card(
        { setApprovalSettings: ANSWER },
        { header: STATED, act: CHANGE }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: card(
        { setApprovalSettings: WAITING },
        { header: STATED, act: CHANGE }
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: card(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { header: STATED, act: CHANGE }
      ),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A named approver or viewer: the answers, and the owner line',
      render: card(
        { setApprovalSettings: ANSWER },
        { header: STATED, owner: false }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long “Other” method',
      render: card({ setApprovalSettings: ANSWER }, { header: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, nothing stated',
      alone: true,
      render: card({ setApprovalSettings: ANSWER }, { lang: 'vi' }),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, stated',
      alone: true,
      render: card(
        { setApprovalSettings: ANSWER },
        { header: STATED, lang: 'pl' }
      ),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is turned off: a named approver or viewer reads the answers, with “Only the owner states these.” in place of Change (the viewer state).',
  },
});
