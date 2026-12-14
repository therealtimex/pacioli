import { h } from 'vue';
import PartnersCard from '../../src/components/PartnersCard.vue';
import type { PartnersSettings } from '../../src/lib/api';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** A real partner's name can be this long (made up). */
const LONG_NAME =
  'Harper Family Revocable Living Trust, Quinn and Avery Harper, trustees (sample)';

const A = 'Quinn Harper (sample)';
const B = 'Jordan Blake (sample)';
const C = 'Cedar Row Holdings LLC (sample)';
const LEFT = 'Taylor Brooks (sample)';
const NOTES = {
  accounts:
    'Each partner has a Partners’ Capital account; their share of the profit posts there at year end.',
  guaranteedPayments:
    'Guaranteed payments are expenses of the partnership, recorded as they are paid.',
  split:
    'A year whose shares change is split by the method recorded for it, else by an interim closing.',
};
/** As the settings view gives them on 2026-12-12 (names made up). */
const partners = (first = A): PartnersSettings => ({
  asOf: '2026-12-12',
  partners: [
    {
      party: first,
      partnerType: 'general',
      profitPercent: '50%',
      lossPercent: '50%',
      since: '2026-01-01',
    },
    {
      party: B,
      partnerType: 'limited',
      profitPercent: '30%',
      lossPercent: '20%',
      since: '2026-07-01',
    },
    {
      party: C,
      partnerType: 'llc-member',
      profitPercent: '20%',
      lossPercent: '30%',
      since: '2026-01-01',
    },
  ],
  left: [{ party: LEFT, lastDay: '2026-06-30' }],
  changes: [
    {
      change: 'APA-0012',
      effectiveFrom: '2026-07-01',
      words: `From 2026-07-01: ${first} 50%, ${B} 30% (20% of losses), ${C} 20% (30% of losses); ${LEFT} left on 2026-06-30.`,
      withdrawable: true,
    },
    {
      change: 'APA-0010',
      effectiveFrom: '2026-01-01',
      words: `From 2026-01-01: ${first} 50%, ${LEFT} 30%, ${C} 20%.`,
      withdrawable: false,
    },
  ],
  allocation: [
    {
      taxYear: '2026',
      method: 'proration',
      recorded: true,
      selectedOn: '2026-07-01',
      why: 'The partners agreed to split 2026 by days (sample).',
      recordedBy: 'Sam Rivera (sample owner)',
      actionId: 'APA-0013',
      words: '2026 is split by days (proration).',
    },
  ],
  notes: NOTES,
});
const EMPTY: PartnersSettings = {
  asOf: '2026-12-12',
  partners: [],
  left: [],
  changes: [],
  allocation: [],
  notes: NOTES,
};
const PARTIES = {
  settings: { requireSecondApprover: false },
  parties: { names: [A, B, C], truncated: false },
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0014',
  partnerSharesRequest: {
    date: '2026-12-12',
    changed: true,
    actionId: 'APA-0014',
    left: [],
  },
};
const OPEN = '[data-test=partners-open-record]';
/** Quinn 45%, Jordan 35%: still 100% with Cedar Row's 20%. */
const EDIT: [string, string][] = [
  ['#partners-profit-0', '45'],
  ['#partners-profit-1', '35'],
];
const REASON: [string, string] = [
  '#partners-reason',
  'The amended partnership agreement of 2026-12-01 (sample)',
];
const SAVE: (string | [string, string])[] = [
  OPEN,
  ...EDIT,
  REASON,
  '[data-test=partners-record-save]',
];

const card =
  (
    a: Answers,
    o: {
      now?: PartnersSettings;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi';
      /** task set5: the register (its page, h2) or the split (Settings, h4). */
      part?: 'register' | 'alloc';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered({ partyNames: PARTIES, ...a }, () =>
        steps(o.act ?? [], () =>
          savedLine((onSaved) =>
            h(PartnersCard, {
              part: o.part ?? 'register',
              level: (o.part ?? 'register') === 'register' ? 2 : 4,
              partners: o.now ?? partners(),
              owner: o.owner ?? true,
              onSaved,
            })
          )
        )
      )
    );

export default defineEntry({
  id: 'partners-card',
  title: 'Partnership: the partners and their shares',
  group: 'Setup',
  source: 'PartnersCard.vue',
  about:
    'A partnership’s card in two parts (task set5). The register, on the Partners page under Lists (its headings h2): the partners today (type, share of profit and of losses, since when) and who left; the changes in force, latest first, in the server’s words, the latest of which can be withdrawn. How Form 1065 splits a year whose shares change, in its Settings row (h4). The owner records one change: every partner from a day, the shares adding up to 100%, checked here first; every write needs a reason. Here the party names and the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Three partners, one who left, two changes',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No partner recorded yet',
      render: card({ setApprovalSettings: SAVED }, { now: EMPTY }),
    },
    {
      id: 'alloc',
      kind: 'other',
      label: 'How a year is split (its Settings row)',
      render: card({ setApprovalSettings: SAVED }, { part: 'alloc' }),
    },
    {
      id: 'alloc-open',
      kind: 'other',
      label: 'How a year is split: the form open',
      render: card(
        { setApprovalSettings: SAVED },
        { part: 'alloc', act: ['[data-test=partners-alloc-open]'] }
      ),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'Anyone but the owner: read only, no forms',
      render: card({ setApprovalSettings: SAVED }, { owner: false }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Record a change',
      focus: OPEN,
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Record a change: every partner, from a day',
      render: card({ setApprovalSettings: SAVED }, { act: [OPEN] }),
    },
    {
      id: 'editing',
      kind: 'other',
      label: 'One row being edited: the shares no longer add up to 100%',
      render: card(
        { setApprovalSettings: SAVED },
        {
          act: [
            OPEN,
            ['#partners-profit-1', '25'],
            '[data-test=partners-record-save]',
          ],
        }
      ),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Shares that add up, no reason: the reason is asked for',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [OPEN, ...EDIT, '[data-test=partners-record-save]'] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: the change and its record',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'withdraw',
      kind: 'other',
      label: 'Withdraw the latest change: its reason',
      render: card(
        { setApprovalSettings: SAVED },
        { act: ['[data-test=partners-withdraw]'] }
      ),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused: a partner who isn’t a party (in the session’s words)',
      render: card(
        {
          setApprovalSettings: refused(
            404,
            'NOT_FOUND',
            'No party named that.',
            { field: 'partnerShares.partners[1].party' }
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
      // G3 S10e item 1 (task set3 P3b): a name with one unbroken word wraps
      // in its cell; the table's box is named and takes focus if it scrolls.
      label: 'A partner with a long name and one unbroken word',
      render: card(
        { setApprovalSettings: SAVED },
        { now: partners(`${LONG_NAME} ${LONG_WORD}`) }
      ),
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
