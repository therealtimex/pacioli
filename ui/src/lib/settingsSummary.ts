/**
 * Task set3 (issue 142; Product/UX's sketch answer Q1): what Settings'
 * Owners and members rows say is in force today, as one line each, never a
 * count: who holds the S corporation's shares, the partners' shares, the
 * cooperative charter's main terms. The register's forms sit under the row
 * (its body) until each has its own page.
 */
import type {
  CooperativeSettings,
  PartnersSettings,
  ShareholdingSettings,
} from './api';
import { percentShown } from './cooperative';
import { percentNumber } from './partners';

type T = (key: string, params?: Record<string, string | number>) => string;
type Num = (v: unknown) => string;

/** "Ann: 600 shares (60%) · Ben: 400 shares (40%)", or none recorded. */
export function shareholdersLine(
  s: ShareholdingSettings | null | undefined,
  t: T,
  num: Num
): string {
  const rows = s?.shareholders ?? [];
  if (!rows.length || !s?.totalShares)
    return t('settings.owners.noShareholders');
  return rows
    .map((r) =>
      t('settings.owners.shareholder', {
        party: r.party,
        shares: num(r.shares),
        percent: num(Math.round((r.shares / s.totalShares) * 10000) / 100),
      })
    )
    .join(' · ');
}

/** "Ann: 60% · Ben: 40%" (profit; loss too when it differs), or none. */
export function partnersLine(
  p: PartnersSettings | null | undefined,
  t: T,
  num: Num
): string {
  const rows = p?.partners ?? [];
  if (!rows.length) return t('settings.owners.noPartners');
  const shown = (v: string) => `${num(percentNumber(v))}%`;
  return rows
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
    )
    .join(' · ');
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
