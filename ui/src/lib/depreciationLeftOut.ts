import { amt, day, periodText } from './format';
import type { DepreciationLeftOut } from './view';

type T = (key: string, params?: Record<string, string>) => string;
type Asset = DepreciationLeftOut['assets'][number];
const KINDS: Asset['kind'][] = [
  'missing',
  'soldLater',
  'disposalDrafted',
  'heldLater',
];

/** Issue 250: per month and reason, one sentence and its assets. */
export function depreciationLeftOutParts(
  months: DepreciationLeftOut[],
  currency: string | null,
  t: T
) {
  return months.flatMap((m) => {
    const month = periodText(m.month);
    const kinds = KINDS.filter((k) => m.assets.some((a) => a.kind === k));
    return kinds.map((kind, i) => ({
      words: t(`depreciationLeftOut.${kind}`, { month }),
      assets: m.assets
        .filter((a) => a.kind === kind)
        .map((a) => assetWords(a, currency, t)),
      /** Beyond the 100 that are sent. */
      more:
        i === kinds.length - 1 && m.count > m.assets.length
          ? t('depreciationLeftOut.beyond', {
              count: String(m.count - m.assets.length),
            })
          : null,
    }));
  });
}

function assetWords(a: Asset, currency: string | null, t: T) {
  const entries = a.disposal ? [a.disposal.entry] : a.entries ?? [];
  const label =
    a.name && a.name !== a.asset ? `${a.asset}, ${a.name}` : a.asset;
  return {
    words: [
      a.amount ? `${label}: ${amt(a.amount, currency)}` : label,
      a.disposal
        ? t('depreciationLeftOut.disposal', {
            entry: a.disposal.entry,
            day: day(a.disposal.date),
          })
        : entries.join(', '),
    ]
      .filter(Boolean)
      .join(' · '),
    documents: entries.map((name) => ({ schemaName: 'JournalEntry', name })),
  };
}
