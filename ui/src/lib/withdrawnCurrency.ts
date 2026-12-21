/**
 * Issue 168 (task cur2, piece 2; Product/UX cur2 ask 2): a company kept in a
 * currency no longer in use (BGN since Bulgaria joined the euro on
 * 1 January 2026; HRK, MRO, …). Pacioli can't change a company's currency,
 * so the owner is told: an `attention` first in Home's Needs you, and a
 * `note` under Settings' Currency value. The server sends what it knows as
 * `currencyWithdrawn` on the company read and the company profile.
 */
import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router';
import { withdrawnCountry, withdrawnOf, withdrawnSince } from './setup';
import type { SetupForm, WithdrawnCurrency } from './setup';

export type { WithdrawnCurrency };

/** The server's `currencyWithdrawn`, checked; null for anything else. */
export function currencyWithdrawnOf(v: unknown): WithdrawnCurrency | null {
  return withdrawnOf({ withdrawn: v });
}

/**
 * Whether the replacement came in Pacioli's time (2026 on), so this
 * company's current books belong in it: the owner is offered a company in
 * it at once. An older one (HRK 2023, MRO 2017, …) was withdrawn before
 * Pacioli existed: the company was set up in the wrong currency, and only
 * the owner's accountant can say how to carry its books.
 */
export function offersNewCompany(w: WithdrawnCurrency): boolean {
  return w.euro && w.since >= '2026-01';
}

/** The note's words, in the page's language. */
export function withdrawnCurrencyWords(
  w: WithdrawnCurrency,
  lang: string,
  t: (key: string, params?: Record<string, string>) => string
): string {
  const year = w.since.slice(0, 4);
  if (offersNewCompany(w))
    return t('currencyWithdrawn.euroNow', {
      code: w.code,
      country: withdrawnCountry(w, lang),
      year,
    });
  // Every euro changeover was on 1 January: the year says it.
  if (w.euro)
    return t('currencyWithdrawn.euro', {
      code: w.code,
      country: withdrawnCountry(w, lang),
      year,
    });
  return t('currencyWithdrawn.replaced', {
    code: w.code,
    country: withdrawnCountry(w, lang),
    replacement: w.replacedBy,
    since: withdrawnSince(w.since, lang),
  });
}

/* ------------------------------------------------------------------ */
/* The new company, filled in (Product/UX ask 2, Q2)                   */
/* ------------------------------------------------------------------ */

/** What Home knows of this company that the new one takes. */
export interface FromCompany {
  companyName: string;
  country: string;
  fiscalYearStart?: string;
  fiscalYearEnd?: string;
  organizationType?: string | null;
  chartOfAccounts?: string | null;
}

/**
 * Companies' New company form, filled in from this company: the same name
 * with the new code after it, the same country, fiscal year and type
 * (the type brings its chart; otherwise the chart this company chose at
 * setup, falling back to the country's default for older companies), in the replacement. The owner checks it
 * and presses Create: a link, never a company made from here.
 */
export function newCompanyLink(
  c: FromCompany,
  w: WithdrawnCurrency
): RouteLocationRaw {
  const query: LocationQueryRaw = {
    new: 'withdrawn',
    name: `${c.companyName} (${w.replacedBy})`,
    country: c.country,
    currency: w.replacedBy,
  };
  if (c.fiscalYearStart) query.fyStart = c.fiscalYearStart;
  if (c.fiscalYearEnd) query.fyEnd = c.fiscalYearEnd;
  if (c.organizationType) query.type = c.organizationType;
  if (c.chartOfAccounts) query.chart = c.chartOfAccounts;
  return { name: 'companies', query };
}

const one = (v: unknown): string =>
  typeof v === 'string'
    ? v
    : Array.isArray(v) && typeof v[0] === 'string'
    ? v[0]
    : '';
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The fields `newCompanyLink` put in the address, or null when it isn't
 * one of its links. Only what was given; the page applies the country
 * first (its defaults), then these over them.
 */
export function newCompanyFill(
  query: Record<string, unknown>
): (Partial<SetupForm> & { country: string }) | null {
  if (one(query.new) !== 'withdrawn') return null;
  const country = one(query.country);
  if (!country) return null;
  const out: Partial<SetupForm> & { country: string } = { country };
  const name = one(query.name);
  if (name) out.companyName = name;
  const currency = one(query.currency);
  if (/^[A-Z]{3}$/.test(currency)) out.currency = currency;
  const start = one(query.fyStart);
  const end = one(query.fyEnd);
  if (ISO_DAY.test(start) && ISO_DAY.test(end)) {
    out.fiscalYearStart = start;
    out.fiscalYearEnd = end;
  }
  const type = one(query.type);
  if (type) out.organizationType = type;
  const chart = one(query.chart);
  if (chart) out.chartOfAccounts = chart;
  return out;
}

/* ------------------------------------------------------------------ */
/* Dismissed on Home, per signed-in person (Product/UX ask 2, Q3)      */
/* ------------------------------------------------------------------ */

export const WITHDRAWN_SEEN_KEY = 'pacioli.ui.currencyWithdrawnSeen';

type Store = Pick<Storage, 'getItem' | 'setItem'> | null;
/** Issue 247: what counting and clearing need besides. */
type ListStore = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'
> | null;

function browserStorage(): ListStore {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The company, the person signed in (their credential, else name), the code. */
export interface SeenBy {
  company: string | null | undefined;
  person: string | null | undefined;
  code: string;
}

/**
 * The person signed in, as Home keeps their dismissals: the company and
 * their credential (`owner`, a named approver's or viewer's id), else their
 * name (an older server). Issue 247: Settings counts and clears by the same.
 */
export function seenPerson(s: {
  company: { id: string } | null;
  credential: string | null;
  name: string;
}): Omit<SeenBy, 'code'> {
  return { company: s.company?.id, person: s.credential ?? s.name };
}

/** The key's start for this company and person: the code follows. */
const prefixOf = (s: Omit<SeenBy, 'code'>) =>
  `${WITHDRAWN_SEEN_KEY}.${s.company || 'company'}.${s.person || 'someone'}.`;
const keyOf = (s: SeenBy) => `${prefixOf(s)}${s.code}`;

/**
 * Issue 247 (Settings, This device): the keys this person dismissed on this
 * device for this company (Home's own keys: the company, the person signed
 * in, a three-letter code, "dismissed"). Another person's, another
 * company's and anything else are never among them.
 */
function dismissedKeys(s: Omit<SeenBy, 'code'>, storage: ListStore): string[] {
  if (!storage) return [];
  const prefix = prefixOf(s);
  const out: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (
        k &&
        k.startsWith(prefix) &&
        /^[A-Z]{3}$/.test(k.slice(prefix.length)) &&
        storage.getItem(k) === 'dismissed'
      )
        out.push(k);
    }
  } catch {
    return [];
  }
  return out;
}

/** How many notices this person dismissed here; 0 when unreadable. */
export function withdrawnDismissedCount(
  s: Omit<SeenBy, 'code'>,
  storage: ListStore = browserStorage()
): number {
  return dismissedKeys(s, storage).length;
}

/**
 * Show this person's dismissed notices again (they come back where they
 * apply). Whether every one was cleared.
 */
export function clearWithdrawnDismissed(
  s: Omit<SeenBy, 'code'>,
  storage: ListStore = browserStorage()
): boolean {
  if (!storage) return false;
  try {
    for (const k of dismissedKeys(s, storage)) storage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

/** Dismissed on this device by this person. Unreadable storage: shown. */
export function withdrawnDismissed(
  s: SeenBy,
  storage: Store = browserStorage()
): boolean {
  try {
    return storage?.getItem(keyOf(s)) === 'dismissed';
  } catch {
    return false;
  }
}

export function storeWithdrawnDismissed(
  s: SeenBy,
  storage: Store = browserStorage()
): void {
  try {
    storage?.setItem(keyOf(s), 'dismissed');
  } catch {
    /* not remembered; hidden on this page */
  }
}
