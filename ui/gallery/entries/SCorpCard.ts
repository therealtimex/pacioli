import { h } from 'vue';
import SCorpCard from '../../src/components/SCorpCard.vue';
import type {
  SCorpStatedFigures,
  ShareholdingRowView,
  ShareholdingSettings,
} from '../../src/lib/api';
import { as, savedLine, SIGNED_IN, steps } from '../as';
import { LONG_WORD } from '../demo';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import { defineEntry } from '../types';

/** A real shareholder's name can be this long (made up). */
const LONG_NAME =
  'Harper Family Revocable Living Trust, Quinn and Avery Harper, trustees (sample)';

const HOLDER = 'Morgan Ellis (sample)';
const SECOND = 'Riley Chen (sample)';
const row = (o: Partial<ShareholdingRowView>): ShareholdingRowView => ({
  party: HOLDER,
  shares: 100,
  effectiveFrom: '2026-01-01',
  kind: 'issued',
  changeDate: '2026-01-01',
  approverId: 'Sam Rivera (sample owner)',
  reason: 'The election’s first day (sample)',
  actionId: 'APA-0001',
  ...o,
});
/** Morgan holds 100 from 01-01; 25 move to Riley on 06-30. */
const HISTORY = (other = SECOND): ShareholdingRowView[] => [
  row({}),
  row({
    shares: 75,
    effectiveFrom: '2026-07-01',
    kind: 'transferred',
    changeDate: '2026-06-30',
    actionId: 'APA-0002',
  }),
  row({
    party: other,
    shares: 25,
    effectiveFrom: '2026-07-01',
    kind: 'transferred',
    changeDate: '2026-06-30',
    actionId: 'APA-0002',
  }),
];
/** As the settings view gives them: the rows, and the changes in force. */
const holding = (other = SECOND): ShareholdingSettings => ({
  asOf: '2026-12-12',
  shareholders: [
    { party: HOLDER, shares: 75 },
    { party: other, shares: 25 },
  ],
  totalShares: 100,
  history: HISTORY(other),
  changes: [
    {
      change: 'APA-0002',
      kind: 'transferred',
      changeDate: '2026-06-30',
      effectiveFrom: '2026-07-01',
      parties: [HOLDER, other],
      words: `25 shares transferred from ${HOLDER} to ${other} on 2026-06-30.`,
      withdrawable: true,
    },
    {
      change: 'APA-0001',
      kind: 'issued',
      changeDate: '2026-01-01',
      effectiveFrom: '2026-01-01',
      parties: [HOLDER],
      words: `100 shares issued to ${HOLDER} on 2026-01-01.`,
      withdrawable: false,
    },
  ],
});
const FIGURES: SCorpStatedFigures = {
  openingAAA: [
    {
      fiscalYearStart: '2026-01-01',
      amount: '48200.00',
      approverId: 'Sam Rivera (sample owner)',
      actionId: 'APA-0003',
    },
  ],
  payrollCodes: [
    {
      party: HOLDER,
      payrollCode: 'EMP-01',
      approverId: 'Sam Rivera (sample owner)',
      actionId: 'APA-0004',
    },
  ],
};
const PARTIES = {
  settings: { requireSecondApprover: false },
  parties: { names: [HOLDER, SECOND, 'Avery Park (sample)'], truncated: false },
};
const SAVED = {
  settings: { requireSecondApprover: false },
  changed: true,
  actionId: 'APA-0005',
  shareholdingRequest: { changed: true, actionId: 'APA-0005' },
};
const OPEN = '[data-test=s-corp-open-record]';
/** Issue 10 shares to Avery from 2026-12-12. */
const FILL: [string, string][] = [
  ['[data-test=s-corp-party]', 'Avery Park (sample)'],
  ['[data-test=s-corp-shares]', '10'],
];
const REASON: [string, string] = [
  '[data-test=s-corp-reason]',
  'The board’s resolution of 2026-12-10 (sample)',
];
const SAVE: (string | [string, string])[] = [
  OPEN,
  ...FILL,
  REASON,
  '[data-test=s-corp-record-save]',
];

const card =
  (
    a: Answers,
    o: {
      shareholding?: ShareholdingSettings | null;
      figures?: SCorpStatedFigures | null;
      owner?: boolean;
      act?: (string | [string, string])[];
      lang?: 'vi';
      /** task set5: the register (its page, h2) or the AAA (Settings, h4). */
      part?: 'register' | 'aaa';
    } = {}
  ) =>
  () =>
    as({ ...SIGNED_IN.owner, lang: o.lang }, () =>
      answered({ partyNames: PARTIES, ...a }, () =>
        steps(o.act ?? [], () =>
          savedLine((onSaved) =>
            h(SCorpCard, {
              part: o.part ?? 'register',
              level: (o.part ?? 'register') === 'register' ? 2 : 4,
              shareholding:
                o.shareholding === undefined ? holding() : o.shareholding,
              figures: o.figures === undefined ? FIGURES : o.figures,
              owner: o.owner ?? true,
              firstDay: '2026-12-12',
              firstYear: '2026',
              onSaved,
            })
          )
        )
      )
    );

export default defineEntry({
  id: 's-corp-card',
  title: 'S corporation: shareholders and stated figures',
  group: 'Setup',
  source: 'SCorpCard.vue',
  about:
    'An S corporation’s card in two parts (task set5). The register, on the Shareholders page under Lists (its headings h2): the shareholders on a chosen day and the changes in force, latest first; the owner records an issue or a transfer and withdraws the latest change; and which payroll code is which shareholder, for the no-wages check. The opening AAA for a fiscal year, in its Settings row (h4, under the row’s h3). Every write is the owner’s, with a reason. Here the party names and the saves are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two shareholders, two changes, the stated figures',
      render: card({ setApprovalSettings: SAVED }),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'The first S year: no shareholder, no figure yet',
      render: card(
        { setApprovalSettings: SAVED },
        { shareholding: null, figures: null }
      ),
    },
    {
      id: 'aaa-stated',
      kind: 'other',
      label: 'The opening AAA (its Settings row): what is stated',
      render: card({ setApprovalSettings: SAVED }, { part: 'aaa' }),
    },
    {
      id: 'read',
      kind: 'other',
      label: 'A named approver on the page: read only, no forms',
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
      label: 'Record a change: an issue, the form open',
      render: card({ setApprovalSettings: SAVED }, { act: [OPEN] }),
    },
    {
      id: 'transfer',
      kind: 'other',
      label: 'Record a change: a transfer, from and to',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [OPEN, '#s-corp-kind-transferred'] }
      ),
    },
    {
      id: 'reason',
      kind: 'other',
      label: 'Save with no reason: the reason is asked for',
      render: card(
        { setApprovalSettings: SAVED },
        { act: [OPEN, ...FILL, '[data-test=s-corp-record-save]'] }
      ),
    },
    {
      id: 'saved',
      kind: 'other',
      label: 'Saved: the issue said, with its record',
      render: card({ setApprovalSettings: SAVED }, { act: SAVE }),
    },
    {
      id: 'withdraw',
      kind: 'other',
      label: 'Withdraw the latest change: its reason',
      render: card(
        { setApprovalSettings: SAVED },
        { act: ['[data-test=s-corp-withdraw]'] }
      ),
    },
    {
      id: 'aaa',
      kind: 'other',
      label: 'The opening AAA (its Settings row): the form open',
      render: card(
        { setApprovalSettings: SAVED },
        { part: 'aaa', act: ['[data-test=s-corp-open-aaa]'] }
      ),
    },
    {
      id: 'refused',
      kind: 'other',
      label:
        'Refused: not an S corporation on that day (in the session’s words)',
      render: card(
        {
          setApprovalSettings: refused(
            422,
            'BUSINESS_RULE_VIOLATION',
            'The company is not an S corporation on that day.',
            {
              reason: 'NOT_AN_S_CORP',
              organizationType: 'c-corp',
              day: '2026-12-12',
              sCorporationFrom: '2027-01-01',
            }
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
      label: 'A shareholder with a long name and one unbroken word',
      render: card(
        { setApprovalSettings: SAVED },
        { shareholding: holding(`${LONG_NAME} ${LONG_WORD}`) }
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
