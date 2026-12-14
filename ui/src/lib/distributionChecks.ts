/**
 * issue 101 part 3 (agent r203b2, Product/UX r203b S3-2): a shareholder
 * distribution's checks, as `approval.distributionChecks` answers them
 * (stored at the request; display only, outside what is signed). Each
 * check is put into words here from its figures, so vi and pl read their
 * own words; a check or a shape this page doesn't know shows the tool's
 * `words` as they are.
 */
export interface DistributionCheck {
  check: string;
  status: string;
  words: string;
  source: string;
  details?: Record<string, unknown> | null;
}

/** One shareholder's figures in the proportion check. */
export interface ProportionRow {
  party: string;
  distributions: string;
  distributionPercent: string;
  sharePercent: string;
  difference: string;
}

type T = (key: string, params?: Record<string, string | number>) => string;

/** How the words show figures: the session's amount, day and percent. */
export interface Shown {
  amt: (v: string) => string;
  day: (iso: string) => string;
  lang: string;
}

export const STATUSES = ['listed', 'clear', 'unknown'] as const;
export type Status = typeof STATUSES[number];

/** A known status, or null (the badge is then left out). */
export function statusOf(c: DistributionCheck): Status | null {
  return (STATUSES as readonly string[]).includes(c.status)
    ? (c.status as Status)
    : null;
}

const str = (v: unknown): v is string => typeof v === 'string' && v !== '';
const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * A percentage the server gives to 4 places ("85.7143"), to 2, rounded half
 * up from the exact digits (no floating point): "85.71". null when it isn't
 * a plain decimal.
 */
export function percent2(p: string): string | null {
  const m = DECIMAL.exec(p.trim());
  if (!m) return null;
  const frac = (m[3] ?? '').padEnd(4, '0');
  if (frac.length > 4) return null;
  const tenThousandths = BigInt(`${m[2]}${frac}`);
  const hundredths = (tenThousandths + 50n) / 100n;
  const whole = hundredths / 100n;
  const cents = String(hundredths % 100n).padStart(2, '0');
  const negative = m[1] === '-' && hundredths !== 0n;
  return `${negative ? '-' : ''}${whole}.${cents}`;
}

/** The proportion check's rows, or null when its shape isn't the tool's. */
export function proportionRows(c: DistributionCheck): ProportionRow[] | null {
  if (c.check !== 'proportion') return null;
  const rows = c.details?.shareholders;
  if (!Array.isArray(rows) || !rows.length) return null;
  const ok = rows.every(
    (r: Record<string, unknown>) =>
      r &&
      str(r.party) &&
      str(r.distributions) &&
      str(r.distributionPercent) &&
      str(r.sharePercent) &&
      str(r.difference) &&
      percent2(r.distributionPercent as string) !== null &&
      percent2(r.sharePercent as string) !== null &&
      percent2(r.difference as string) !== null
  );
  return ok ? (rows as ProportionRow[]) : null;
}

/**
 * ui r156c (Product/UX r206 S3): the fiscal year's distributions that name
 * no shareholder (agent r206's `details.unattributed`), said when not
 * zero; '' when zero, missing or not a plain amount (an older request).
 */
export function unattributedWords(
  c: DistributionCheck,
  t: T,
  s: Shown
): string {
  const v = c.details?.unattributed;
  if (!str(v)) return '';
  const m = DECIMAL.exec(v.trim());
  if (!m || m[1] === '-' || !/[1-9]/.test(`${m[2]}${m[3] ?? ''}`)) return '';
  return t('distChecks.proportion.unattributed', { amount: s.amt(v.trim()) });
}

/**
 * The check in the session's words, or the tool's own `words` when the
 * check or its figures aren't what this page knows.
 */
export function checkWords(c: DistributionCheck, t: T, s: Shown): string {
  const d = c.details ?? {};
  const status = statusOf(c);
  if (!status) return c.words;
  if (c.check === 'proportion') {
    if (status === 'unknown' || !proportionRows(c)) return c.words;
    if (!str(d.fromDate) || !str(d.toDate)) return c.words;
    const head = t(`distChecks.proportion.${status}`, {
      from: s.day(d.fromDate),
      to: s.day(d.toDate),
    });
    const none = unattributedWords(c, t, s);
    return none ? `${head} ${none}` : head;
  }
  if (c.check === 'wages') {
    const year = d.year;
    const row = Array.isArray(d.shareholders)
      ? (d.shareholders[0] as Record<string, unknown> | undefined)
      : undefined;
    if (typeof year !== 'number' || !row || !str(row.party)) return c.words;
    const party = row.party;
    const code = str(row.payrollCode) ? row.payrollCode : null;
    if (status === 'listed' && d.noPayroll === true)
      return t('distChecks.wages.noPayroll', { year, party });
    if (status === 'unknown' && d.toState)
      // ui r185 (Product/UX r156b S4 2): where the code is stated is a
      // link (the component finds pageLink's words); task set5: the
      // Shareholders page, no longer Settings' card.
      return t('distChecks.wages.noCodeLinked', {
        year,
        party,
        card: t('distChecks.wages.pageLink'),
      });
    if (!code) return c.words;
    if (status === 'unknown')
      return t('distChecks.wages.unread', { year, party, code });
    if (!str(row.wages)) return c.words;
    if (status === 'listed')
      return t('distChecks.wages.none', { year, party, code });
    return t('distChecks.wages.paid', {
      year,
      party,
      code,
      wages: s.amt(row.wages),
    });
  }
  if (c.check === 'aaa') {
    if (!str(d.year)) return c.words;
    const from = s.day(d.year);
    if (status === 'unknown') {
      if (d.toState) return t('distChecks.aaa.noOpening', { from });
      // The tool's reason is in English only: en keeps the tool's words.
      return s.lang === 'en' ? c.words : t('distChecks.aaa.unknown', { from });
    }
    if (!str(d.aaa)) return c.words;
    if (status === 'listed') {
      if (!str(d.beyond)) return c.words;
      return t('distChecks.aaa.listed', {
        from,
        aaa: s.amt(d.aaa),
        beyond: s.amt(d.beyond),
      });
    }
    if (!str(d.after)) return c.words;
    return t('distChecks.aaa.clear', {
      from,
      aaa: s.amt(d.aaa),
      after: s.amt(d.after),
    });
  }
  return c.words;
}

/** A known check's rule in the session's words; else the tool's source. */
export function sourceWords(c: DistributionCheck, t: T): string {
  return ['proportion', 'wages', 'aaa'].includes(c.check)
    ? t(`distChecks.source.${c.check}`)
    : c.source;
}

/** The wages caution goes under a wages check that isn't clear. */
export function cautionFor(c: DistributionCheck): boolean {
  return c.check === 'wages' && statusOf(c) !== 'clear';
}

/**
 * ui r185: the receiving shareholder: the wages check's first shareholder
 * (the one this distribution goes to), null without one.
 */
export function receiverOf(
  checks: readonly DistributionCheck[]
): string | null {
  const w = checks.find((c) => c.check === 'wages');
  const d = (w?.details ?? {}) as Record<string, unknown>;
  const row = Array.isArray(d.shareholders)
    ? (d.shareholders[0] as Record<string, unknown> | undefined)
    : undefined;
  return typeof row?.party === 'string' && row.party ? row.party : null;
}
