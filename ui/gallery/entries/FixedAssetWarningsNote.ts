import { h } from 'vue';
import FixedAssetWarningsNote from '../../src/components/FixedAssetWarningsNote.vue';
import type {
  FixedAssetUnnamedEntry,
  FixedAssetWarning,
} from '../../src/lib/view';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

// Synthetic values only (rule 9): one VND company, asset TS-W.
const ACC = '2141 - Accumulated depreciation';
const CHECKED = '2026-05-01T03:00:00.000Z';
const words = { en: '', vi: '' };
const entry = (
  name: string,
  amount: string,
  o: Partial<FixedAssetUnnamedEntry> = {}
): FixedAssetUnnamedEntry => ({
  schemaName: 'JournalEntry',
  name,
  date: '2026-04-30',
  amount,
  posted: true,
  inBatch: false,
  ...o,
});
const unlinked = (
  entries: FixedAssetUnnamedEntry[],
  o: Partial<FixedAssetWarning> = {}
): FixedAssetWarning =>
  ({
    code: 'UNLINKED_DEPRECIATION',
    asset: 'TS-W',
    account: ACC,
    entries,
    amount: '2000000.00',
    postedAmount: '2000000.00',
    inBatchAmount: '0.00',
    secondTime: true,
    words,
    ...o,
  } as FixedAssetWarning);
const basis = (o: Record<string, unknown> = {}): FixedAssetWarning =>
  ({
    code: 'DEPRECIATION_BASIS_CHANGED',
    asset: 'TS-W',
    account: ACC,
    date: '2026-04-30',
    drafted: '2000000.00',
    schedule: '4000000.00',
    bookedOrDrafted: '4000000.00',
    due: '0.00',
    reason: null,
    unnamedAlso: true,
    words,
    ...o,
  } as FixedAssetWarning);
const later = (name: string, date: string) => ({
  schemaName: 'JournalEntry' as const,
  name,
  date,
  amount: '2000000.00',
});
const many = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    entry(`JV-${1001 + i}`, '200000.00', { date: `2026-04-${10 + i}` })
  );
const note = (
  warnings: FixedAssetWarning[],
  context: 'approval' | 'batch' | 'draft' = 'approval'
) =>
  h(FixedAssetWarningsNote, {
    warnings,
    checkedAt: CHECKED,
    currency: 'VND',
    context,
  });

export default defineEntry({
  id: 'fixed-asset-warnings-note',
  title: 'Depreciation booked twice',
  group: 'Document',
  source: 'FixedAssetWarningsNote.vue',
  about:
    'Task fa3 (issue 246 round 3): beside a depreciation draft under review (its approval, its line in a batch, its own page), entries on the asset’s accumulated account that name no asset, which the draft would book a second time if they are its depreciation; or a draft whose amount no longer matches what drafting gives now. Read live, a warning only: Approve reads it again on every press. The first three entries, then Show more; past ten, the Fixed asset register. The way out: reject, discard the draft, match, draft the month again.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One entry naming no asset',
      render: () => note([unlinked([entry('JV-1001', '2000000.00')])]),
    },
    {
      id: 'disclosure',
      kind: 'other',
      label: 'Twelve entries: three, Show more, the register',
      render: () => note([unlinked(many(12))]),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Show more',
      focus: '[data-test="fa-show-more"]',
      render: () => note([unlinked(many(5))]),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'In a batch: a draft of the same batch, not posted yet',
      render: () =>
        note(
          [
            unlinked(
              [
                entry('JV-1001', '1000000.00'),
                entry('JV-4601', '1000000.00', {
                  posted: false,
                  inBatch: true,
                }),
              ],
              { postedAmount: '1000000.00', inBatchAmount: '1000000.00' }
            ),
          ],
          'batch'
        ),
    },
    {
      id: 'batch-drafts-only',
      kind: 'other',
      label:
        'In a batch: only drafts of the same batch, corrected or taken out, never matched',
      render: () =>
        note(
          [
            unlinked(
              [
                entry('JV-4601', '1000000.00', {
                  posted: false,
                  inBatch: true,
                }),
              ],
              {
                amount: '1000000.00',
                postedAmount: '0.00',
                inBatchAmount: '1000000.00',
              }
            ),
          ],
          'batch'
        ),
    },
    {
      id: 'partial',
      kind: 'other',
      label: 'Partly matched',
      render: () =>
        note([
          unlinked([
            entry('JV-1001', '1000000.00', {
              partial: { unnamed: '3000000.00', matched: '2000000.00' },
            }),
          ]),
        ]),
    },
    {
      id: 'basis',
      kind: 'other',
      label: 'The basis changed, with entries naming no asset',
      render: () =>
        note([
          basis({ due: '-2000000.00', bookedOrDrafted: '6000000.00' }),
          unlinked([entry('JV-1001', '2000000.00')], { secondTime: false }),
        ]),
    },
    {
      id: 'later-drafts',
      kind: 'other',
      label: 'Later months drafted: discard them too, in date order',
      render: () =>
        note([
          unlinked([entry('JV-1001', '2000000.00')], {
            laterDrafts: [
              later('JV-1105', '2026-04-30'),
              later('JV-1107', '2026-05-31'),
            ],
          }),
        ]),
    },
    {
      id: 'later-two-assets',
      kind: 'other',
      label: 'One later draft naming two warned assets: both named, one sum',
      render: () =>
        note([
          unlinked([entry('JV-1001', '2000000.00')], {
            asset: 'TS-A',
            laterDrafts: [later('JV-1107', '2026-05-31')],
          }),
          unlinked([entry('JV-1001', '2000000.00')], {
            asset: 'TS-B',
            laterDrafts: [
              { ...later('JV-1107', '2026-05-31'), amount: '1000000.00' },
            ],
          }),
        ]),
    },
    {
      id: 'later-posted',
      kind: 'other',
      label:
        'Later depreciation posted and drafted: named, counted when the month is drafted again',
      render: () =>
        note(
          [
            basis({
              due: '1700000.00',
              bookedOrDrafted: '300000.00',
              laterPosted: [
                later('JV-1106', '2026-04-30'),
                { ...later('JV-1104', '2026-04-30'), match: true },
              ],
              laterDrafts: [later('JV-1107', '2026-05-31')],
            }),
          ],
          'batch'
        ),
    },
    {
      id: 'later-over',
      kind: 'other',
      label: 'Later entries hold part of the month: checked first',
      render: () =>
        note([
          basis({
            due: '700000.00',
            bookedOrDrafted: '2000000.00',
            heldLater: '1300000.00',
            unnamedAlso: false,
            laterPosted: [
              { ...later('JV-1106', '2026-05-31'), amount: '3300000.00' },
            ],
          }),
        ]),
    },
    {
      id: 'basis-only',
      kind: 'other',
      label: 'The basis changed: disposed of',
      render: () =>
        note(
          [
            basis({
              due: '0',
              reason: 'disposed',
              disposal: { entry: 'JV-1090', date: '2026-04-10' },
              unnamedAlso: false,
            }),
          ],
          'draft'
        ),
    },
    {
      id: 'unavailable',
      kind: 'error',
      label: 'Couldn’t be checked',
      render: () =>
        h(FixedAssetWarningsNote, {
          unavailable: true,
          checkedAt: CHECKED,
          context: 'approval',
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names (wraps at 390)',
      render: () =>
        note([
          unlinked([entry(LONG_WORD, '2000000.00')], {
            asset: LONG_WORD,
            account: `2141 - ${LONG_WORD}`,
          }),
        ]),
    },
  ],
  notApplicable: {
    disabled: 'Nothing in it is ever disabled.',
    loading: 'Shown with the page’s data, never on its own.',
  },
});
