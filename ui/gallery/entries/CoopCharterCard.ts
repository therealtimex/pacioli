import { h } from 'vue';
import CoopCharterCard from '../../src/components/CoopCharterCard.vue';
import type { CooperativeSettings } from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { COOP, EMPTY, RULES } from '../sample/cooperative';
import { SAMPLE_NAMES } from '../sample/settings';
import { defineEntry } from '../types';

/** A fund whose name is one long word. */
const LONG: CooperativeSettings = {
  ...COOP,
  charter: {
    ...COOP.charter,
    inForce: {
      ...RULES,
      funds: [{ ...RULES.funds[0], name: `Quỹ ${LONG_WORD}` }, RULES.funds[1]],
    },
  },
};

const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0161',
  cooperativeCharterRequest: {
    changed: true,
    actionId: 'APA-0161',
    words: '',
    date: '2026-12-12',
  },
};
const WITHDRAWN = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0162',
  withdrawCooperativeCharterRequest: {
    changed: true,
    actionId: 'APA-0162',
    words: '',
  },
};
const OPEN = '#coop-charter-open';
const REASON: [string, string] = [
  '#coop-charter-reason',
  'Nghị quyết Đại hội thành viên ngày 2026-12-10 (sample)',
];
const SAVE: (string | [string, string])[] = [
  OPEN,
  REASON,
  '[data-test=coop-charter-save]',
];
/** The share paid out by use lowered to 40%: under the Law's floor. */
const LOW: (string | [string, string])[] = [
  OPEN,
  ['#coop-charter-use-share', '40'],
  REASON,
  '[data-test=coop-charter-save]',
];

const card =
  (
    a: Answers,
    o: {
      now?: CooperativeSettings;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi';
    } = {}
  ) =>
  () =>
    as(
      {
        ...SIGNED_IN.vnOwner,
        companyName: SAMPLE_NAMES['vn-coop'],
        lang: o.lang,
      },
      () =>
        answered(a, () =>
          steps(o.act ?? [], () =>
            h(CoopCharterCard, {
              cooperative: o.now ?? COOP,
              owner: o.owner ?? true,
            })
          )
        )
    );

export default defineEntry({
  id: 'coop-charter-card',
  title: 'Cooperative: the charter’s rules',
  group: 'Setup',
  source: 'CoopCharterCard.vue',
  about:
    'A Vietnamese cooperative’s card in Settings: a link to the members (count and capital contributed); the rules in force today (kind, funds, the share paid out by use, how income from others is paid out, how use is measured, the lowest share of business with members) and who decided them; the changes, latest first, the latest of which can be withdrawn. The owner records the whole set of rules from a day, prefilled from the rules in force, with a reason; the server judges the Law’s floors and its refusals are said in the page’s language. Here the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'Rules in force with two funds; two changes, the latest withdrawable',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No rules or members recorded yet',
      render: card({ setApprovalSettings: SAVED }, { now: EMPTY }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Anyone but the owner: the rules, no forms',
      render: card({ setApprovalSettings: SAVED }, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Record the rules',
      focus: OPEN,
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Record the rules: the form, prefilled from the rules in force',
      render: card({ setApprovalSettings: SAVED }, { act: [OPEN] }),
    },
    {
      id: 'add-fund',
      kind: 'other',
      label: 'A fund added: its name takes focus',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [OPEN, '#coop-charter-add-fund'] }
      ),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Save with no reason: the reason is asked for',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [OPEN, '[data-test=coop-charter-save]'] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Recorded: the line says so and takes focus',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: card({ setApprovalSettings: WAITING }, { act: SAVE }),
    },
    {
      id: 'refused',
      kind: 'other',
      label:
        'Refused by the server: the share paid out by use is under the Law’s floor (in the page’s words)',
      render: card(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'The share paid out by use is below the floor.',
            {
              reason: 'CHARTER_USE_SHARE_LOW',
              floor: 5100,
              percent: 4000,
            }
          ),
        },
        { act: LOW }
      ),
    },
    {
      id: 'withdraw',
      kind: 'other',
      label: 'Withdraw the latest change: its reason',
      render: card(
        { setApprovalSettings: WITHDRAWN },
        { act: ['[data-test=coop-charter-withdraw]'] }
      ),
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
      label: 'A fund named with one long word',
      render: card({ setApprovalSettings: SAVED }, { now: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: card({ setApprovalSettings: SAVED }, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing in the card is turned off: anyone but the owner gets no forms (the read state).',
  },
});
