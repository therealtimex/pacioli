import { h } from 'vue';
import CoopMembersRegister from '../../src/components/CoopMembersRegister.vue';
import type { CooperativeSettings, CoopMemberKind } from '../../src/lib/api';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { COOP, EMPTY } from '../sample/cooperative';
import { SAMPLE_NAMES } from '../sample/settings';
import { defineEntry } from '../types';

type Register = CooperativeSettings['members'];
const NEW = 'Phạm Thị Dung';

/**
 * A larger cooperative: 24 members (the name filter shows from 21), each
 * with 2,000,000 of capital, and 14 changes (the latest 12, then "Show
 * all"). Names made up.
 */
const MANY: Register = (() => {
  const name = (i: number) =>
    `Thành viên ${String(i).padStart(2, '0')} (sample)`;
  const members = Array.from({ length: 24 }, (_, k) => ({
    party: name(k + 1),
    kind: (k % 4 === 3 ? 'associate-capital' : 'official') as CoopMemberKind,
    kindLabel:
      k % 4 === 3 ? 'Associate member with capital' : 'Official member',
    since: `2026-${String((k % 12) + 1).padStart(2, '0')}-01`,
    holdsCapital: true,
    capitalNote: null,
    words: '',
    capital: '2000000.00',
    capitalPercent: '4.17%',
  }));
  return {
    members,
    left: [],
    capitalContributed: '48000000.00',
    changes: members.slice(0, 14).map((m, k) => ({
      change: `AA-${String(100 - k).padStart(4, '0')}`,
      party: m.party,
      kind: m.kind,
      effectiveFrom: m.since,
      decidedBy: 'Chủ nhiệm HTX Mẫu',
      withdrawable: true,
    })),
  };
})();
/**
 * A member with a long name (made up). G3 S10e finding: a name with one
 * unbroken word (LONG_WORD) makes the register's table scroll sideways in
 * an unnamed, unfocusable box at 1024 with the sidebar; raised, not fixed
 * here, so this name wraps between its words.
 */
const LONG: Register = {
  ...COOP.members,
  members: [
    {
      ...COOP.members.members[0],
      party:
        'Hộ kinh doanh Nguyễn Văn An và các thành viên trong hộ gia đình, thôn Phú An (sample)',
    },
    COOP.members.members[1],
  ],
};

const PARTIES = {
  settings: { requireSecondApprover: false },
  parties: {
    names: [...COOP.members.members.map((m) => m.party), NEW],
    truncated: false,
  },
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0181',
  cooperativeMemberRequest: {
    changed: true,
    actionId: 'APA-0181',
    words: '',
    party: NEW,
  },
};
const WITHDRAWN = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0182',
  withdrawCooperativeMemberRequest: {
    changed: true,
    actionId: 'APA-0182',
    words: '',
    party: 'Lê Văn Cường',
  },
};
const ADMIT = '#coop-members-admit';
/** Admit a new member: the name, a reason, Save. */
const ADD: (string | [string, string])[] = [
  ADMIT,
  ['#coop-member-party', NEW],
  ['#coop-member-reason', 'Biên bản kết nạp ngày 2026-12-10 (sample)'],
  '[data-test=coop-member-save]',
];

const register =
  (
    a: Answers,
    o: {
      now?: Register;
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
        answered({ partyNames: PARTIES, ...a }, () =>
          steps(o.act ?? [], () =>
            h(CoopMembersRegister, {
              register: o.now ?? COOP.members,
              asOf: COOP.asOf,
              currency: 'VND',
              membersCapitalAccount: COOP.accounts.membersCapital,
              owner: o.owner ?? true,
            })
          )
        )
    );

export default defineEntry({
  id: 'coop-members-register',
  title: 'Cooperative: the members register',
  group: 'Setup',
  source: 'CoopMembersRegister.vue',
  about:
    'A Vietnamese cooperative’s members register, on its own page: the members on the day, each with kind, since when, capital held and share of all capital contributed, with capital contributed in the table’s foot; a name filter from 21 members on; the members who left; the changes, latest first (the latest 12, then “Show all”), each member’s latest withdrawable. The owner admits a member above the table, or changes a member’s kind or records their leaving right under their row or card, one at a time. A table from 640 px, labelled cards below. Here the names and saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two members, one who left, three changes',
      render: register({ setApprovalSettings: SAVED }),
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'No member recorded yet',
      render: register({ setApprovalSettings: SAVED }, { now: EMPTY.members }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Anyone but the owner: the register, no buttons',
      render: register({ setApprovalSettings: SAVED }, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Admit a member',
      focus: ADMIT,
      render: register({ setApprovalSettings: SAVED }),
    },
    {
      id: 'admit',
      kind: 'other',
      label: 'Admit a member: the form above the table',
      render: register({ setApprovalSettings: SAVED }, { act: [ADMIT] }),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Change a member’s kind: the form right under their row',
      render: register(
        { setApprovalSettings: SAVED },
        { act: ['#coop-member-change-0'] }
      ),
    },
    {
      id: 'leave',
      kind: 'other',
      label: 'Record a member’s leaving: the form right under their row',
      render: register(
        { setApprovalSettings: SAVED },
        { act: ['#coop-member-leave-1'] }
      ),
    },
    {
      id: 'added',
      kind: 'other',
      label: 'Admitted: the register says what changed, and takes focus',
      render: register({ setApprovalSettings: SAVED }, { act: ADD }),
    },
    {
      id: 'many',
      kind: 'other',
      label: '24 members: the name filter, and the latest 12 changes',
      render: register({ setApprovalSettings: SAVED }, { now: MANY }),
    },
    {
      id: 'no-match',
      kind: 'other',
      label: 'The filter finds no one: it says so',
      render: register(
        { setApprovalSettings: SAVED },
        { now: MANY, act: [['[data-test=coop-members-filter]', 'Hoàng']] }
      ),
    },
    {
      id: 'withdraw',
      kind: 'other',
      label: 'Withdraw a member’s latest change: its reason',
      render: register(
        { setApprovalSettings: WITHDRAWN },
        { act: ['[data-test=coop-members-withdraw]'] }
      ),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Admitting: Save is busy',
      render: register({ setApprovalSettings: WAITING }, { act: ADD }),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused by the server: already a member (in the page’s language)',
      render: register(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'Already a member.',
            {
              reason: 'MEMBER_ALREADY',
              party: NEW,
              memberKind: 'official',
              since: '2026-01-01',
            }
          ),
        },
        { act: ADD }
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: register(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: ADD }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A member with a long name that wraps between its words',
      render: register({ setApprovalSettings: SAVED }, { now: LONG }),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: register({ setApprovalSettings: SAVED }, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is turned off: anyone but the owner gets no buttons (the read state).',
  },
});
