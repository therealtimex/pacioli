import { defineComponent, h, ref } from 'vue';
import CoopMemberForm from '../../src/components/CoopMemberForm.vue';
import type { CooperativeSettings } from '../../src/lib/api';
import type { MemberAction } from '../../src/lib/cooperative';
import { as, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { COOP } from '../sample/cooperative';
import { SAMPLE_NAMES } from '../sample/settings';
import { defineEntry } from '../types';

type Register = CooperativeSettings['members'];
const AN = 'Nguyễn Văn An';
const BINH = 'Trần Thị Bình';
const NEW = 'Phạm Thị Dung';
const LONG_PARTY = `Hộ kinh doanh ${LONG_WORD}`;

/** The register with a member whose name is one long word. */
const LONG: Register = {
  ...COOP.members,
  members: [
    { ...COOP.members.members[0], party: LONG_PARTY },
    COOP.members.members[1],
  ],
};

const PARTIES = {
  settings: { requireSecondApprover: false },
  parties: { names: [AN, BINH, NEW], truncated: false },
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0171',
  cooperativeMemberRequest: {
    changed: true,
    actionId: 'APA-0171',
    words: '',
    party: NEW,
  },
};
const REASON: [string, string] = [
  '#coop-member-reason',
  'Biên bản kết nạp ngày 2026-12-10 (sample)',
];
const ADMIT: (string | [string, string])[] = [
  ['#coop-member-party', NEW],
  REASON,
  '[data-test=coop-member-save]',
];

/**
 * The form, and what it said when done (the register shows it as its
 * notice): the gallery shows those words under it, as a status line.
 */
const Done = defineComponent({
  props: {
    register: { type: Object as () => Register, required: true },
    action: { type: String as () => MemberAction, required: true },
    party: { type: String, default: undefined },
  },
  setup(p) {
    const said = ref('');
    return () =>
      h('div', { class: 'space-y-2' }, [
        said.value
          ? null
          : h(CoopMemberForm, {
              register: p.register,
              action: p.action,
              party: p.party,
              onDone: (w: string) => (said.value = w),
            }),
        said.value
          ? h(
              'p',
              { class: 'text-sm', role: 'status', 'data-test': 'gallery-done' },
              said.value
            )
          : null,
      ]);
  },
});

const form =
  (
    a: Answers,
    o: {
      action?: MemberAction;
      party?: string;
      register?: Register;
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
            h(Done, {
              register: o.register ?? COOP.members,
              action: o.action ?? 'admit',
              party: o.party,
            })
          )
        )
    );

export default defineEntry({
  id: 'coop-member-form',
  title: 'Cooperative: one change to the members',
  group: 'Setup',
  source: 'CoopMemberForm.vue',
  about:
    'One change to a Vietnamese cooperative’s members register, the owner’s: admit a member (above the register’s table), change a member’s kind or record their leaving (right under their row or card). Focus goes to the first field on opening; the reason is asked for; a name that isn’t a party yet is said at Member with the way out, and the server’s other refusals in the page’s language. Done, the register says what changed (here, the line under the form). Here the names and saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Admit a member: the name takes focus',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'change',
      kind: 'other',
      label: 'Change a member’s kind: the kind takes focus',
      render: form(
        { setApprovalSettings: SAVED },
        { action: 'change', party: AN }
      ),
    },
    {
      id: 'leave',
      kind: 'other',
      label: 'Record a member’s leaving: the day takes focus',
      render: form(
        { setApprovalSettings: SAVED },
        { action: 'leave', party: BINH }
      ),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the member’s name',
      focus: '#coop-member-party',
      render: form({ setApprovalSettings: SAVED }),
    },
    {
      id: 'missing',
      kind: 'other',
      label: 'Save with no name: said at Member, which takes focus',
      render: form(
        { setApprovalSettings: SAVED },
        { act: ['[data-test=coop-member-save]'] }
      ),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'A name, no reason: the reason is asked for',
      render: form(
        { setApprovalSettings: SAVED },
        {
          act: [['#coop-member-party', NEW], '[data-test=coop-member-save]'],
        }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Admitted: what changed, and its record',
      render: form({ setApprovalSettings: SAVED }, { act: ADMIT }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Saving',
      render: form({ setApprovalSettings: WAITING }, { act: ADMIT }),
    },
    {
      id: 'not-party',
      kind: 'other',
      label: 'A name that isn’t a party yet: said at Member, with the way out',
      render: form(
        {
          setApprovalSettings: refused(
            404,
            'NOT_FOUND',
            'No party named that.',
            {
              field: 'cooperativeMember.party',
            }
          ),
        },
        { act: ADMIT }
      ),
    },
    {
      id: 'already',
      kind: 'other',
      label: 'Refused by the server: already a member (in the page’s language)',
      render: form(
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
        { act: ADMIT }
      ),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The server couldn’t be reached',
      render: form(
        { setApprovalSettings: refused(0, 'NETWORK', 'offline') },
        { act: ADMIT }
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Changing the kind of a member named with one long word',
      render: form(
        { setApprovalSettings: SAVED },
        { action: 'change', party: LONG_PARTY, register: LONG }
      ),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese',
      alone: true,
      render: form({ setApprovalSettings: SAVED }, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is turned off: while it saves, Save is busy (the saving state).',
  },
});
