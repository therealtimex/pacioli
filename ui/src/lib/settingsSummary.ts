/**
 * Task set3 (issue 142; Product/UX's sketch answer Q1): what Settings'
 * Owners and members rows say is in force today, as one line each, never a
 * count: who holds the S corporation's shares, the partners' shares, the
 * cooperative charter's main terms. The register's forms sit under the row
 * (its body) until each has its own page.
 *
 * task set5 (issue 147): the shareholders and partners registers have their
 * pages now; the opening AAA and how a partnership's year is split keep
 * their rows, each saying what is stated.
 */
import type {
  CooperativeSettings,
  PartnersSettings,
  SCorpStatedFigures,
  ShareholdingSettings,
} from './api';
import { percentShown } from './cooperative';
import { allocationLine, percentNumber, recordedAllocations } from './partners';

type T = (key: string, params?: Record<string, string | number>) => string;
type Num = (v: unknown) => string;
/** A plural's words for `count` (session tn). */
type Tn = (
  key: string,
  count: number,
  params?: Record<string, string | number>
) => string;

/**
 * Product/UX set5 S3-3: a row sums up; its register is one Open away. The
 * first `keep` lines, then "and n more" (never a count of all: set3).
 */
export const SUMMARY_NAMES = 3;
export const SUMMARY_YEARS = 2;
export function capped(lines: string[], keep: number, tn: Tn): string {
  if (lines.length <= keep) return lines.join(' · ');
  const more = lines.length - keep;
  return `${lines.slice(0, keep).join(' · ')} ${tn(
    'settings.owners.andMore',
    more,
    { count: more }
  )}`;
}

/**
 * "Ann: 600 shares (60%) · Ben: 400 shares (40%)", the largest first, then
 * "and n more" past three (set5 S3-3); or none recorded.
 */
export function shareholdersLine(
  s: ShareholdingSettings | null | undefined,
  t: T,
  num: Num,
  tn: Tn
): string {
  const rows = s?.shareholders ?? [];
  if (!rows.length || !s?.totalShares)
    return t('settings.owners.noShareholders');
  const lines = [...rows]
    .sort((a, b) => b.shares - a.shares)
    .map((r) =>
      t('settings.owners.shareholder', {
        party: r.party,
        shares: num(r.shares),
        percent: num(Math.round((r.shares / s.totalShares) * 10000) / 100),
      })
    );
  return capped(lines, SUMMARY_NAMES, tn);
}

/**
 * "Ann: 60% · Ben: 40%" (profit; loss too when it differs), the largest
 * profit share first, then "and n more" past three (set5 S3-3); or none.
 */
export function partnersLine(
  p: PartnersSettings | null | undefined,
  t: T,
  num: Num,
  tn: Tn
): string {
  const rows = p?.partners ?? [];
  if (!rows.length) return t('settings.owners.noPartners');
  const shown = (v: string) => `${num(percentNumber(v))}%`;
  const lines = [...rows]
    .sort(
      (a, b) => percentNumber(b.profitPercent) - percentNumber(a.profitPercent)
    )
    .map((r) =>
      r.profitPercent === r.lossPercent
        ? t('settings.owners.partner', {
            party: r.party,
            percent: shown(r.profitPercent),
          })
        : t('settings.owners.partnerSplit', {
            party: r.party,
            profit: shown(r.profitPercent),
            loss: shown(r.lossPercent),
          })
    );
  return capped(lines, SUMMARY_NAMES, tn);
}

/** "In force from 2026-01-01: 70% of the surplus by use", or none. */
export function charterLine(
  c: CooperativeSettings | null | undefined,
  t: T,
  num: Num
): string {
  const f = c?.charter.inForce;
  if (!f) return t('settings.owners.noCharter');
  return t('settings.owners.charter', {
    date: f.effectiveFrom,
    use: percentShown(f.useSharePercent, num),
  });
}

type Day = (iso: string) => string;

/**
 * task set5: "Fiscal year from 1 Jan 2026: $12,000.00 · …" (each opening
 * AAA stated, as the form's list says it), the latest two, then "and n
 * more" (S3-3); or none stated.
 */
export function aaaLine(
  f: SCorpStatedFigures | null | undefined,
  t: T,
  day: Day,
  amt: (v: string) => string,
  tn: Tn
): string {
  const stated = (f?.openingAAA ?? []).filter((a) => a.amount !== '');
  if (!stated.length) return t('sCorp.aaa.none');
  const lines = [...stated]
    .sort((a, b) => b.fiscalYearStart.localeCompare(a.fiscalYearStart))
    .map((a) =>
      t('sCorp.aaa.stated', {
        date: day(a.fiscalYearStart),
        amount: amt(a.amount),
      })
    );
  return capped(lines, SUMMARY_YEARS, tn);
}

/**
 * task set5: how each recorded year is split (allocationLine), or "Every
 * year uses an interim closing of the books."
 */
export function allocationsLine(
  p: PartnersSettings | null | undefined,
  fiscalYearStart: string | null | undefined,
  t: T,
  day: Day
): string {
  const rows = recordedAllocations(p);
  if (!rows.length) return t('partners.alloc.none');
  return rows
    .map((a) => allocationLine(a, fiscalYearStart, t, day))
    .join(' · ');
}
