/**
 * task g113 (k113 follow-ups 2 and 8): a cooperative page's business-rule
 * refusals (agent-tools/cooperative.ts, by `details.reason`) in the page's
 * language, from the facts the server sends with them. A reason this file
 * doesn't word, or one whose facts are missing, returns null: the caller
 * shows the server's English, marked lang="en", as before.
 */
import { ApiError } from './api';
import { memberKindKey } from './cooperative';
import { serverSentence } from './partners';

type T = (key: string, params?: Record<string, string | number>) => string;
type Fmt = {
  /** A calendar date in the page's format. */
  day: (iso: string) => string;
  /** A number in the page's format. */
  num: (v: unknown) => string;
};

/** Hundredths of a percent (5100) as the page writes it ("51%"). */
const pct = (h: unknown, num: Fmt['num']) => `${num(Number(h) / 100)}%`;

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v : null;
const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** The refusal's words without "Nothing was saved.", or null. */
function body(
  reason: string,
  d: Record<string, unknown>,
  t: T,
  { day, num }: Fmt
): string | null {
  const key = `coop.refusal.${reason}`;
  const party = str(d.party);
  switch (reason) {
    case 'NOT_A_COOPERATIVE':
      // Only a Vietnamese company is told to change its type here.
      return d.vn === true && str(d.day)
        ? t(key, { date: day(String(d.day)) })
        : null;
    case 'CHARTER_PERCENT_INVALID':
    case 'CHARTER_CHANGE_UNKNOWN':
    case 'MEMBER_CHANGE_UNKNOWN':
      return t(key);
    case 'CHARTER_FUND_TWICE':
      return str(d.name) ? t(key, { name: String(d.name) }) : null;
    case 'CHARTER_FUNDS_OVER':
      return isNum(d.percent) && (d.side === 'members' || d.side === 'others')
        ? t(`${key}.${d.side}`, { percent: pct(d.percent, num) })
        : null;
    case 'CHARTER_INDIVISIBLE_LOW':
      return isNum(d.percent) &&
        isNum(d.floor) &&
        (d.coopKind === 'cooperative' || d.coopKind === 'union')
        ? t(key, {
            floor: pct(d.floor, num),
            percent: pct(d.percent, num),
            kind: t(`coop.kindIn.${d.coopKind}`),
          })
        : null;
    case 'CHARTER_USE_SHARE_LOW':
      return isNum(d.percent) && isNum(d.floor)
        ? t(key, { floor: pct(d.floor, num), percent: pct(d.percent, num) })
        : null;
    case 'CHARTER_DATE_TAKEN':
      return str(d.date)
        ? t(d.latest ? `${key}Latest` : key, { date: day(String(d.date)) })
        : null;
    case 'CHARTER_NOT_LATEST':
      return str(d.latestFrom) && str(d.from)
        ? t(key, {
            latest: day(String(d.latestFrom)),
            from: day(String(d.from)),
          })
        : null;
    case 'MEMBER_ALREADY': {
      const k = memberKindKey(String(d.memberKind ?? ''));
      return party && k && str(d.since)
        ? t(key, { party, kind: t(k), date: day(String(d.since)) })
        : null;
    }
    case 'MEMBER_NOT_ADMITTED':
      return party && (d.action === 'change' || d.action === 'leave')
        ? t(`${key}.${d.action}`, { party })
        : null;
    case 'MEMBER_DATES_ORDER':
      return party && str(d.latest)
        ? t(key, { party, date: day(String(d.latest)) })
        : null;
    case 'MEMBER_CHANGE_NOT_LATEST':
      return party && str(d.latestFrom) && str(d.from)
        ? t(key, {
            party,
            latest: day(String(d.latestFrom)),
            from: day(String(d.from)),
          })
        : null;
    case 'MEMBER_CHANGE_UNDER_CAPITAL':
      return underCapital(d, t, { day, num });
    // Issue 265: which entry was the year's distribution.
    case 'DISTRIBUTION_ENTRY_UNFIT':
      return str(d.entry) && str(d.yearEnd)
        ? t(key, { entry: String(d.entry), date: day(String(d.yearEnd)) })
        : null;
    case 'DISTRIBUTION_ENTRY_OTHER_YEAR':
      return str(d.entry) && str(d.fiscalYear)
        ? t(key, { entry: String(d.entry), year: String(d.fiscalYear) })
        : null;
    case 'DISTRIBUTION_POSTED':
      if (Array.isArray(d.posted) && d.posted.length)
        return t(key, { entries: d.posted.map(String).join(', ') });
      // An answer about the year itself: it can't change any more.
      return str(d.entry) && str(d.fiscalYear)
        ? t('dist.q.closed.posted', {
            entry: String(d.entry),
            year: String(d.fiscalYear),
          })
        : null;
    case 'DISTRIBUTION_NAMED':
      return str(d.entry) && str(d.fiscalYear)
        ? t('dist.q.closed.named', {
            entry: String(d.entry),
            year: String(d.fiscalYear),
          })
        : null;
    case 'ACCOUNT_CLOSED':
      return str(d.account) ? t(key, { account: String(d.account) }) : null;
    case 'CHART_UNKNOWN':
      return str(d.leaf) ? t(key, { leaf: String(d.leaf) }) : null;
    default:
      return null;
  }
}

/** Posted capital rows a change would leave naming a non-holder. */
function underCapital(
  d: Record<string, unknown>,
  t: T,
  { day }: Fmt
): string | null {
  const party = str(d.party);
  const first = str(d.first);
  const last = str(d.last);
  const date = str(d.date);
  const action = d.action;
  const entries = Array.isArray(d.entries) ? d.entries.map(String) : [];
  if (
    !party ||
    !first ||
    !last ||
    !date ||
    !entries.length ||
    (action !== 'leave' && action !== 'change' && action !== 'withdraw')
  )
    return null;
  const shown = entries.slice(0, 3).join(', ');
  const k = 'coop.refusal.MEMBER_CHANGE_UNDER_CAPITAL';
  return t(k, {
    party,
    when:
      first === last
        ? t(`${k}.on`, { date: day(first) })
        : t(`${k}.fromTo`, { from: day(first), to: day(last) }),
    entries:
      entries.length > 3
        ? t(`${k}.more`, { entries: shown, count: entries.length - 3 })
        : shown,
    what: t(`${k}.what.${action}`, { date: day(date) }),
    way: t(`${k}.way.${action}`, { last: day(last) }),
  });
}

/**
 * A cooperative page's refusal in the page's language, with "Nothing was
 * saved.", or null (not a business-rule or validation refusal this file
 * words: the caller shows the server's English).
 */
export function coopRefusalWords(err: unknown, t: T, fmt: Fmt): string | null {
  if (
    !(err instanceof ApiError) ||
    (err.code !== 'BUSINESS_RULE_VIOLATION' && err.code !== 'VALIDATION_ERROR')
  )
    return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const reason = str(d.reason);
  if (!reason) return null;
  const text = body(reason, d, t, fmt);
  return text ? `${text} ${t('coop.refusal.nothingSaved')}` : null;
}

/**
 * What a cooperative page shows for a failed write: its words in the
 * page's language (en false), else the server's own sentence (en true: a
 * business rule this file doesn't word), else null (the caller's usual
 * error).
 */
export function coopRefusal(
  err: unknown,
  t: T,
  fmt: Fmt
): { text: string; en: boolean } | null {
  const words = coopRefusalWords(err, t, fmt);
  if (words) return { text: words, en: false };
  const en = serverSentence(err);
  return en === null ? null : { text: en, en: true };
}
