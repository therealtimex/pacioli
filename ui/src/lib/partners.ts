/**
 * ui r162 (issue 100 P5; words: team/ui-dev/words-r162.md with Product/UX's
 * notes): a partnership's partners card, its pure parts. The server (core
 * r115, agent-tools/partners.ts) records one change at a time: every
 * partner from a day, with their shares of profit and of losses and their
 * type, the shares adding up to 100%. The card checks what it can before
 * sending, in the owner's language; the server judges.
 */
import { ApiError } from './api';
import type { PartnersSettings, PartnerType } from './api';

export const PARTNERSHIP = 'partnership';
export const PARTNER_TYPES: readonly PartnerType[] = [
  'general',
  'limited',
  'llc-member',
];
/** The locale key of a partner type ("llc-member" → llcMember). */
export const typeKey = (type: PartnerType) =>
  `partners.type.${type === 'llc-member' ? 'llcMember' : type}`;
/** ui r165: the type as it reads inside a change's line ("general"). */
export const typeInKey = (type: PartnerType) =>
  `partners.typeIn.${type === 'llc-member' ? 'llcMember' : type}`;

/** 100% in hundredths of a percent, as the server counts. */
export const WHOLE = 10000;

/**
 * A share as the owner typed it, in hundredths of a percent: 0 to 100 with
 * at most two decimals, a comma read as the decimal point (vi, pl); else
 * null. "33.33" is 3333 exactly, read by its digits.
 */
export function shareHundredths(text: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return h > WHOLE ? null : h;
}

/** The server's form of a share: "60", "33.33". */
export function shareText(h: number): string {
  const whole = Math.floor(h / 100);
  const cents = h % 100;
  return cents
    ? `${whole}.${String(cents).padStart(2, '0').replace(/0$/, '')}`
    : String(whole);
}

/** The server's "60%" / "33.33%" as a number, for the owner's language. */
export function percentNumber(server: string): number {
  return Number(server.replace('%', '').trim());
}

export interface PartnerRow {
  party: string;
  partnerType: PartnerType;
  profit: string;
  /** Empty: the same as profit. */
  losses: string;
}

/** The form's rows from today's partners; one empty row when none. */
export function rowsFrom(p: PartnersSettings | null): PartnerRow[] {
  const today = p?.partners ?? [];
  if (!today.length) return [emptyRow()];
  return today.map((x) => {
    const profit = x.profitPercent.replace('%', '');
    const losses = x.lossPercent.replace('%', '');
    return {
      party: x.party,
      partnerType: x.partnerType,
      profit,
      losses: losses === profit ? '' : losses,
    };
  });
}

export const emptyRow = (): PartnerRow => ({
  party: '',
  partnerType: 'general',
  profit: '',
  losses: '',
});

export interface RowIssues {
  party: 'missing' | 'twice' | null;
  profit: boolean;
  losses: boolean;
}

/** Each row's issues, before sending. */
export function rowIssues(rows: PartnerRow[]): RowIssues[] {
  const names = rows.map((r) => r.party.trim());
  return rows.map((r, i) => ({
    party: !names[i]
      ? 'missing'
      : names.indexOf(names[i]) !== i
      ? 'twice'
      : null,
    profit: shareHundredths(r.profit) === null,
    losses: r.losses.trim() !== '' && shareHundredths(r.losses) === null,
  }));
}

/**
 * The shares' totals, in hundredths, once every share reads; null while
 * one doesn't (its own field says so).
 */
export function totals(
  rows: PartnerRow[]
): { profit: number; losses: number } | null {
  let profit = 0;
  let losses = 0;
  for (const r of rows) {
    const p = shareHundredths(r.profit);
    const l = r.losses.trim() === '' ? p : shareHundredths(r.losses);
    if (p === null || l === null) return null;
    profit += p;
    losses += l;
  }
  return { profit, losses };
}

/** The write's partners, in the server's form. */
export function partnersWrite(rows: PartnerRow[]) {
  return rows.map((r) => {
    const profit = shareHundredths(r.profit)!;
    const losses = r.losses.trim() === '' ? null : shareHundredths(r.losses)!;
    return {
      party: r.party.trim(),
      partnerType: r.partnerType,
      profitPercent: shareText(profit),
      ...(losses === null ? {} : { lossPercent: shareText(losses) }),
    };
  });
}

/** The latest change's first day, else null (changes come latest first). */
export const latestFrom = (p: PartnersSettings | null): string | null =>
  p?.changes[0]?.effectiveFrom ?? null;

/** Every name on the card, for the partner field's suggestions. */
export function namesOf(p: PartnersSettings | null): string[] {
  return [
    ...new Set([
      ...(p?.partners ?? []).map((x) => x.party),
      ...(p?.left ?? []).map((x) => x.party),
    ]),
  ];
}

/**
 * Product/UX words-r162 Q2: a name that isn't a party is worded (the
 * refusal an owner meets first); the closed year and "not a partnership on
 * that day" stay the server's English. Null: not this one.
 */
export function partnersRefusal(
  err: unknown,
  t: (key: string, params?: Record<string, string>) => string,
  rows: PartnerRow[]
): string | null {
  if (!(err instanceof ApiError) || err.code !== 'NOT_FOUND') return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const m = /^partnerShares\.partners\[(\d+)\]\.party$/.exec(
    typeof d.field === 'string' ? d.field : ''
  );
  if (!m) return null;
  return t('partners.refused.noParty', {
    party: rows[Number(m[1])]?.party.trim() ?? '',
  });
}

/**
 * The server's own sentence for a refusal it explains (the closed year,
 * not a partnership on that day), without its code; null for any other
 * error (a refused sign-in, no server), which handleError words.
 */
export function serverSentence(err: unknown): string | null {
  return err instanceof ApiError &&
    (err.code === 'BUSINESS_RULE_VIOLATION' || err.code === 'VALIDATION_ERROR')
    ? err.message
    : null;
}
