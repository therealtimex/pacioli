/**
 * Task hm6 (G3 area 6): Home's rules, with no Vue and no DOM (tested in
 * ui/tests/testHome.spec.ts). Product/UX's answers:
 * team/productux/PRODUCTUX-g3-home-area6.md.
 *
 * - **The first open month:** the month after the lock; with no lock, the
 *   month the books start (`booksStart`, the first posted day); nothing
 *   posted and no lock: none.
 * - **Behind** (§2): only when the first open month is the month before last
 *   or earlier. Closing a month takes the first weeks of the next, so a
 *   month that has just ended being open is normal.
 * - **Needs you's order and cap** (§4): approvals, close, the next return,
 *   the threshold, then overdue; NeedsYou shows four, so the last drops.
 * - **The bank fact**, the cash in bank, the overdue card's facts and the
 *   household's next return, from the views Home reads.
 */
import { closeDefault, monthEnd } from './periodClose';
import { sumUnits, toUnits, unitsToString } from './money';
import { bankState, bankAccountInUse } from './views';
import type { BankAccountView } from './views';
import { pack } from '../locales';
import type { RouteLocationRaw } from 'vue-router';
import type { IconName } from '../components/ui/types';
import type { OverdueView } from './statement';
import type { ReturnEntry, ReturnsCalendar } from './householdReturns';

/** A Needs you card (NeedsYou's NeedsYouItem, typed here for the page). */
export interface HomeCard {
  key: string;
  icon: IconName;
  title: string;
  figure?: string;
  unit?: string;
  detail: string;
  action: string;
  to: RouteLocationRaw;
  tone?: 'default' | 'attention';
}

/** A fact of the band (StatusBand's StatusItem, typed here for the page). */
export interface BandItem {
  key: string;
  icon: IconName;
  label: string;
  value: string;
  note?: string;
  warn?: boolean;
  to?: RouteLocationRaw;
  link?: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface Month {
  from: string;
  to: string;
}

/** The first day of the month `n` months before `date`'s. */
export function monthsBefore(date: string, n: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 - n;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 10);
}

/**
 * The first month the books leave open: the month after the lock, or with
 * no lock the month of the books' start; null with neither.
 */
export function firstOpenMonth(
  lockDate: string | null | undefined,
  booksStart: string | null | undefined,
  today: string
): Month | null {
  if (lockDate && ISO.test(lockDate)) return closeDefault(lockDate, today);
  if (booksStart && ISO.test(booksStart)) {
    const from = `${booksStart.slice(0, 8)}01`;
    return { from, to: monthEnd(from) };
  }
  return null;
}

/** "November 2026", in the page's language. */
export function monthWords(m: Month, lang: string): string {
  const [y, mo] = m.from.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleString(pack(lang).locale, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * The month's words opening a sentence: "wrzesień 2026" and "tháng 9 năm
 * 2026" start in lower case; a sentence doesn't (the language's own rules).
 */
export function monthLead(m: Month, lang: string): string {
  const w = monthWords(m, lang);
  return w.charAt(0).toLocaleUpperCase(pack(lang).locale) + w.slice(1);
}

/** The month has ended (today is after its last day). */
export const monthEnded = (m: Month, today: string): boolean => m.to < today;

/**
 * Behind: the first open day is before last month, so the month before
 * last is still open (part of it, after a lock mid-month: verdict v1 S3).
 */
export const isBehind = (m: Month, today: string): boolean =>
  m.from < monthsBefore(today, 1);

/** Whole days from `iso` (a moment) to `now` (ms); never below 0. */
export function daysSince(iso: string, now: number): number {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return 0;
  return Math.max(0, Math.floor((now - at) / 86_400_000));
}

/** Days from `today` to `due` (calendar dates). */
export function daysUntil(due: string, today: string): number {
  const a = Date.parse(`${today}T00:00:00Z`);
  const b = Date.parse(`${due}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** Needs you's cards, most urgent first (§4); NeedsYou keeps four. */
export const CARD_ORDER = [
  'agent',
  'approval',
  'asking',
  'close',
  'payByBank',
  'return',
  'threshold',
  'microSize',
  'overdue',
] as const;
export type CardKey = typeof CARD_ORDER[number];

/** `items` in CARD_ORDER, at most `cap`. */
export function orderCards<T extends { key: string }>(
  items: T[],
  cap = 4
): T[] {
  const rank = (k: string) => {
    const i = (CARD_ORDER as readonly string[]).indexOf(k);
    return i < 0 ? CARD_ORDER.length : i;
  };
  return [...items].sort((a, b) => rank(a.key) - rank(b.key)).slice(0, cap);
}

/** The band's bank fact. */
export interface BankFact {
  /** The oldest matching statement's day among the accounts in use; null: none. */
  to: string | null;
  /** Accounts in use. */
  accounts: number;
  /** The accounts whose latest statement differs from the books. */
  differs: string[];
  /** Bank lines not matched yet, in all. */
  linesOpen: number;
  /** Any account in use has a statement. */
  anyStatement: boolean;
}

export function bankFact(all: BankAccountView[]): BankFact {
  const used = all.filter(bankAccountInUse);
  const matched = used
    .filter((a) => bankState(a) === 'matches')
    .map((a) => a.latestStatement!.date)
    .sort();
  return {
    to: matched[0] ?? null,
    accounts: used.length,
    differs: used
      .filter((a) => bankState(a) === 'differs')
      .map((a) => a.account),
    linesOpen: used.reduce((n, a) => n + (a.unreconciledLines || 0), 0),
    anyStatement: used.some((a) => !!a.latestStatement),
  };
}

/** Cash in bank: the accounts in use, in the books, in the company currency. */
export function cashInBank(all: BankAccountView[]): {
  amount: string;
  accounts: number;
} {
  const used = all.filter(bankAccountInUse);
  return {
    amount: unitsToString(sumUnits(used.map((a) => a.baseLedgerBalance))),
    accounts: used.length,
  };
}

/** The overdue card's facts; null when no customer owes. */
export function overdueFacts(v: OverdueView | null | undefined): {
  customers: number;
  total: string;
  oldest: { name: string; days: number } | null;
} | null {
  const parties = (v?.parties ?? []).filter(
    (p) => (toUnits(p.total) ?? 0n) > 0n
  );
  if (!parties.length) return null;
  let oldest: { name: string; days: number } | null = null;
  for (const p of parties)
    for (const i of p.items)
      if (!oldest || i.daysOverdue > oldest.days)
        oldest = { name: i.name, days: i.daysOverdue };
  return {
    customers: parties.length,
    total: unitsToString(sumUnits(parties.map((p) => p.total))),
    oldest,
  };
}

/** The household's next return, and how many days until it's due. */
export function nextReturn(
  c: ReturnsCalendar | null | undefined,
  today: string
): { entry: ReturnEntry; days: number } | null {
  const entry = c?.entries.find((e) => e.when === 'next');
  return entry ? { entry, days: daysUntil(entry.due, today) } : null;
}

/** A return due within this many days gets its card (§4). */
export const RETURN_CARD_DAYS = 10;
