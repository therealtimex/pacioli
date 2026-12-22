import { defineComponent, h, ref, shallowRef } from 'vue';
import type { VNodeChild } from 'vue';
import AssetMatchSection from '../../src/components/AssetMatchSection.vue';
import { reviewKey, sectionId } from '../../src/lib/fixedAssetMatches';
import type { AccountMatchesView } from '../../src/lib/fixedAssetMatches';
import { as, SIGNED_IN, steps } from '../as';
import { answered, refused, WAITING } from '../sampleApi';
import type { Answers } from '../sampleApi';
import {
  A2142,
  FA_MATCHES,
  FA_REGISTER,
  faMatchOnly,
} from '../sample/fixedAssetMatches';
import { defineEntry } from '../types';

const ACCOUNT = '2141 - Hao mòn TSCĐ hữu hình';
const VIEW = FA_MATCHES.accounts.find((a) => a.account === ACCOUNT)!;
/** fa2b v2: 2142, which no asset in this register view uses now. */
const MATCH_ONLY = faMatchOnly();
const ONLY_VIEW = MATCH_ONLY.matches.accounts.find((a) => a.account === A2142)!;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const review = (entry: string) =>
  `[data-entry="${entry}"] [data-test=match-review]`;
const NOTE: [string, string] = [
  '[data-test=match-note]',
  'Bảng tính khấu hao 2026, dòng 18 (synthetic)',
];
const CONFIRM = '[data-test=match-confirm]';
const MATCHED: Answers = {
  fixedAssetMatch: { match: { id: 'sample-0001', action: 'matched' } },
};

/**
 * The section with the page's part played here: the review open on the
 * page, and a reread after a decision (`after`: the view as it reads then).
 */
const Section = defineComponent({
  props: {
    view: { type: Object as () => AccountMatchesView, required: true },
    after: { type: Object as () => AccountMatchesView, default: undefined },
    canDecide: { type: Boolean, default: true },
    matchOnly: { type: Boolean, default: false },
    stale: { type: Boolean, default: false },
  },
  setup(p) {
    const open = ref<string | null>(null);
    const view = shallowRef(p.view);
    const account = p.matchOnly ? A2142 : ACCOUNT;
    const line = p.matchOnly
      ? `No asset in this register view uses ${A2142}. The lapsed matches below no longer count in the books now. The owner or a named approver can take them back.`
      : '2141 - Hao mòn TSCĐ hữu hình: the register differs from the ledger by 4,250,000, exactly what posted entries naming no asset hold.';
    return () =>
      h(AssetMatchSection, {
        account,
        state: p.matchOnly ? null : 'unreconciled',
        stale: p.stale,
        view: view.value,
        register: p.matchOnly ? MATCH_ONLY.register : FA_REGISTER,
        asOf: '2026-12-21',
        sectionId: sectionId(account),
        line,
        why: null,
        canDecide: p.canDecide,
        lockDate: p.canDecide ? '2026-09-30' : null,
        open: open.value,
        'onUpdate:open': (k: string | null) => (open.value = k),
        reload: () => {
          if (p.after) view.value = p.after;
          return Promise.resolve();
        },
      });
  },
});

const section =
  (
    o: {
      answers?: Answers;
      act?: (string | [string, string])[];
      viewer?: boolean;
      after?: AccountMatchesView;
      matchOnly?: boolean;
      stale?: boolean;
    } = {}
  ) =>
  (): VNodeChild =>
    as(
      o.viewer
        ? {
            ...SIGNED_IN.vnOwner,
            name: 'Kế toán xem (synthetic)',
            role: 'viewer',
            credential: 'APC-0007',
            owner: false,
            lang: 'en',
          }
        : { ...SIGNED_IN.vnOwner, lang: 'en' },
      () =>
        answered(o.answers ?? MATCHED, () =>
          steps(o.act ?? [], () =>
            h(Section, {
              view: clone(o.matchOnly ? ONLY_VIEW : VIEW),
              after: o.after,
              canDecide: !o.viewer,
              matchOnly: !!o.matchOnly,
              stale: !!o.stale,
            })
          )
        )
    );

/** JV-1007 as reread after someone else's change to its posted record. */
const CHANGED = (() => {
  const v = clone(VIEW);
  const c = v.entries.find((e) => e.entry === 'JV-1007')!;
  c.content = { ...c.content!, fingerprint: 'e'.repeat(64) };
  return v;
})();

export default defineEntry({
  id: 'asset-match-section',
  title: 'Fixed assets: entries naming no asset, and matches',
  group: 'Statements',
  source: 'AssetMatchSection.vue',
  about:
    'Issue 246: on the Fixed asset register, below the tie to the ledger, one accumulated depreciation account’s section: its state; the matches that no longer count, said as current; the posted entries naming no asset with Pacioli’s suggestion; the review the owner or a named approver opens on one (the lines as posted, what the match is about, the asset rows with their impact, the duplicate month to tick, the closed period, a note, and whose decision it records); the matched entries with Take back; and every earlier decision, newest first. A viewer reads the same, with Details and no controls. Here the decisions are answered from sample data.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The owner: entries, suggestions, matches, a lapsed match',
      render: section(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on an entry’s Review',
      focus: `#${reviewKey(ACCOUNT, 'JV-1005')}-btn`,
      render: section(),
    },
    {
      id: 'review',
      kind: 'other',
      label:
        'A review with no fitting schedule: an asset chosen, the month already booked, a closed period',
      render: section({
        act: [
          review('JV-1014'),
          ['[data-test=match-asset]', 'TS-A'],
          ['[data-test=match-amount]', '2000000'],
        ],
      }),
    },
    {
      id: 'split',
      kind: 'other',
      label: 'A split suggestion, filled in to check',
      render: section({ act: [review('JV-1005')] }),
    },
    {
      id: 'reversal',
      kind: 'other',
      label: 'A reversal: negative amounts, no duplicate tick',
      render: section({ act: [review('JV-1015')] }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'Confirm with nothing chosen: what to fix, linked to each field',
      render: section({ act: [review('JV-1014'), CONFIRM] }),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Confirming',
      render: section({
        answers: { fixedAssetMatch: WAITING },
        act: [review('JV-1007'), NOTE, CONFIRM],
      }),
    },
    {
      id: 'name',
      kind: 'other',
      label: 'Refused: the owner’s sign-in decides under the owner’s name',
      render: section({
        answers: {
          fixedAssetMatch: refused(
            403,
            'APPROVER_NAME_MISMATCH',
            'Decide as the owner.',
            {
              field: 'approverId',
              ownerApproverName: 'Nguyễn Thị Lan (chủ, synthetic)',
            }
          ),
        },
        act: [review('JV-1007'), NOTE, CONFIRM],
      }),
    },
    {
      id: 'changed',
      kind: 'other',
      label:
        'The entry changed meanwhile: said, the note kept, a re-check asked',
      render: section({
        answers: {
          fixedAssetMatch: refused(409, 'CONFLICT', 'The entry changed.', {
            field: 'fingerprint',
            reason: 'ENTRY_CHANGED',
          }),
        },
        after: CHANGED,
        act: [review('JV-1007'), NOTE, CONFIRM],
      }),
    },
    {
      id: 'take-back',
      kind: 'other',
      label: 'Take back a partial match: the note asked for',
      render: section({
        act: [
          '[data-test=match-matched-item]:nth-of-type(2) [data-test=match-take-back]',
        ],
      }),
    },
    {
      id: 'match-only',
      kind: 'other',
      label:
        'An account no asset in this register view uses: its lapsed match, and Take back with the note asked for',
      render: section({
        matchOnly: true,
        act: ['[data-test=match-lapsed-item] [data-test=match-take-back]'],
      }),
    },
    {
      id: 'stale',
      kind: 'error',
      label:
        'fa2b v5: the matches read failed; the rows kept from the last read say they may be out of date, and Take back stays',
      render: section({ matchOnly: true, stale: true }),
    },
    {
      id: 'viewer',
      kind: 'disabled',
      label: 'A viewer: everything to read, Details, no controls',
      render: section({
        viewer: true,
        act: ['[data-entry="JV-1014"] [data-test=match-details]'],
      }),
    },
  ],
  notApplicable: {
    long: 'The sample’s asset names are long already (one is 87 characters) and show in every state.',
  },
});
