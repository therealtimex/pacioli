/**
 * ui r156 (issue 101 part 4a; plan team/tools-dev/plan-101-scorp.md §2): an
 * S corporation's card in Settings, its pure parts.
 * - Who holds what on a day, read from the settings' history the way the
 *   server reads it (models/sCorp/shareholding.ts holdingsOn): for each
 *   party, the last row in force on the day (the history comes sorted by
 *   the day it counts from, then as recorded), withdrawn rows skipped, a
 *   count of 0 meaning none. Today's list is the server's own
 *   (`shareholders`); another day's is read from the same rows.
 * - A change in words, in the session's language (the server's `words`
 *   are English).
 * - A refusal in words by `details.reason`; null for one the page doesn't
 *   know (the caller shows the server's own words then).
 */
import { ApiError } from './api';
import type { ShareholdingRowView, ShareholdingSettings } from './api';

type T = (key: string, params?: Record<string, string>) => string;

export const S_CORP = 's-corp';

/** A whole number of shares, 1 or more (the server's bound). */
export const MAX_SHARES = 1_000_000_000;
export function sharesIssue(v: string): boolean {
  const n = Number(v.trim());
  return !/^\d+$/.test(v.trim()) || n < 1 || n > MAX_SHARES;
}
/** The payroll sheet's anonymous code (agent-tools/sCorpFigures.ts CODE). */
export const PAYROLL_CODE = /^[A-Za-z0-9_-]{1,40}$/;
/** Dollars and cents, maybe negative (agent-tools/sCorpFigures.ts AMOUNT). */
export const AAA_AMOUNT = /^-?\d{1,13}(\.\d{1,2})?$/;

export interface Holding {
  party: string;
  shares: number;
  /** Of the day's total, two decimals, "33.33"; '' when the total is 0. */
  percent: string;
}

/** Each party's count on `day`, by name, with its share of the total. */
export function holdingsOn(
  history: ShareholdingRowView[],
  day: string
): { holders: Holding[]; total: number } {
  const last = new Map<string, number>();
  for (const r of history) {
    if (r.withdrawn || r.effectiveFrom > day) continue;
    last.set(r.party, r.shares);
  }
  const held = [...last]
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  const total = held.reduce((s, [, n]) => s + n, 0);
  return {
    total,
    holders: held.map(([party, shares]) => ({
      party,
      shares,
      percent: total ? percentOf(shares, total) : '',
    })),
  };
}

/** n of total as a percentage with two decimals, rounded half up. */
export function percentOf(n: number, total: number): string {
  const hundredths = Math.floor((n * 10000 * 2 + total) / (2 * total));
  return `${Math.floor(hundredths / 100)}.${String(hundredths % 100).padStart(
    2,
    '0'
  )}`;
}

/** The parties named anywhere in the history (for the name suggestions). */
export function partiesOf(sh: ShareholdingSettings | null): string[] {
  return [...new Set((sh?.history ?? []).map((r) => r.party))].sort((a, b) =>
    a.localeCompare(b)
  );
}

/**
 * A change in words: the server's facts (kind, days, parties seller first)
 * and the count from its own rows. A sale is said on its day with the day
 * it counts from (Product/UX r152 S4-1).
 */
export function changeWords(
  c: ShareholdingSettings['changes'][number],
  history: ShareholdingRowView[],
  t: T,
  day: (iso: string) => string
): string {
  const own = history.filter((r) => r.actionId === c.change && !r.withdrawn);
  const sharesOf = (party: string) =>
    String(own.find((r) => r.party === party)?.shares ?? '');
  if (c.kind === 'transferred')
    return t('sCorp.change.transferred', {
      date: day(c.changeDate),
      from: c.parties[0] ?? '',
      to: c.parties[1] ?? '',
      counts: day(c.effectiveFrom),
    });
  if (c.kind === 'issued')
    return t('sCorp.change.issued', {
      date: day(c.changeDate),
      party: c.parties[0] ?? '',
      shares: sharesOf(c.parties[0] ?? ''),
    });
  return t('sCorp.change.correction', {
    date: day(c.changeDate),
    party: c.parties[0] ?? '',
    shares: sharesOf(c.parties[0] ?? ''),
  });
}

/**
 * r156 S4-2: words that follow a colon start lowercase ("Withdrawn: the
 * transfer …"). A change's words always open with the kind, never a name.
 */
export function lowerFirst(text: string): string {
  return text ? `${text.charAt(0).toLowerCase()}${text.slice(1)}` : text;
}

/** The day after an ISO day (a transfer counts from it), no zone. */
export function dayAfter(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * An S corporation write's refusal in the session's words, by
 * `details.reason` (or a party the company doesn't have); null for one the
 * page doesn't know.
 */
export function sCorpRefusal(
  err: unknown,
  t: T,
  day: (iso: string) => string,
  typeWords: (type: string | null) => string,
  changeById: (id: string) => string,
  asked: {
    party?: string;
    from?: string;
    to?: string;
    shares?: string;
    date?: string;
    year?: string;
  }
): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof d[k] === 'string' ? (d[k] as string) : '');
  const reason = str('reason');
  if (reason === 'NOT_AN_S_CORP') {
    const from = str('sCorporationFrom');
    return t(from ? 'sCorp.refused.notYet' : 'sCorp.refused.notAnSCorp', {
      day: day(str('day')),
      type: typeWords(
        typeof d.organizationType === 'string' ? d.organizationType : null
      ),
      from: day(from),
    });
  }
  if (reason === 'SHAREHOLDING_OUT_OF_ORDER') {
    const first = Array.isArray(d.withdrawFirst)
      ? (d.withdrawFirst as string[])
      : [];
    return t('sCorp.refused.outOfOrder', {
      party: str('party'),
      later: first.map(changeById).join('; '),
      date: day(asked.date ?? ''),
    });
  }
  if (reason === 'SHARES_NOT_HELD')
    return t('sCorp.refused.notHeld', {
      party: str('party'),
      held: String(d.held ?? 0),
      shares: String(d.shares ?? asked.shares ?? ''),
      date: day(str('date')),
    });
  if (reason === 'SHAREHOLDING_NOT_LATEST') {
    const first = Array.isArray(d.withdrawFirst)
      ? (d.withdrawFirst as string[])
      : [];
    return t('sCorp.refused.notLatest', {
      later: first.map(changeById).join('; '),
    });
  }
  if (reason === 'OPENING_AAA_BEFORE_THE_BOOKS') {
    const books = str('booksFrom');
    const first = books.slice(0, 4);
    return t('sCorp.refused.aaaBeforeBooks', {
      year: asked.year ?? '',
      books: day(books),
      first,
      previous: first ? String(Number(first) - 1) : '',
    });
  }
  if (reason === 'PAYROLL_CODE_TAKEN')
    return t('sCorp.refused.codeTaken', { party: str('party') });
  // A name the company doesn't have as a party (the server's NOT_FOUND).
  const which = /\.(party|from|to)$/.exec(str('field'));
  if (err.code === 'NOT_FOUND' && which)
    return t('sCorp.refused.noParty', {
      party: asked[which[1] as 'party' | 'from' | 'to'] ?? '',
    });
  return null;
}

/**
 * task set5 (issue 147): what decides whether the company keeps a
 * shareholders register, read from GET /api/approvals/settings, for
 * Settings' rows and the Shareholders page alike (once Settings' own
 * computeds): an S corporation, one with an S election held (from its
 * day), or one with shareholder rows or stated figures.
 */
export interface SCorpSettingsPart {
  organizationType?: string | null;
  organizationTypeChange?: { value: string; effectiveFrom: string } | null;
  shareholding?: ShareholdingSettings | null;
  sCorpStatedFigures?: unknown;
}
export function keepsShareholders(s: SCorpSettingsPart | null): boolean {
  if (!s) return false;
  return (
    s.organizationType === S_CORP ||
    s.organizationTypeChange?.value === S_CORP ||
    (s.shareholding ?? null) !== null ||
    (s.sCorpStatedFigures ?? null) !== null
  );
}
/** The day the shareholders list opens on: today, or a held election's day. */
export function shareholdersFirstDay(
  s: SCorpSettingsPart | null,
  today: string
): string {
  return s?.organizationType !== S_CORP &&
    s?.organizationTypeChange?.value === S_CORP
    ? s.organizationTypeChange.effectiveFrom
    : today;
}
/**
 * The year the opening AAA form starts on: the first year a shareholder
 * counts in, else the held election's, else this one; the owner can type
 * another.
 */
export function aaaFirstYear(
  s: SCorpSettingsPart | null,
  today: string
): string {
  return (
    s?.shareholding?.history[0]?.effectiveFrom ?? shareholdersFirstDay(s, today)
  ).slice(0, 4);
}
