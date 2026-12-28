/**
 * Issue 236 round 3: the Collections page's reads and words (GET
 * /api/view/collections and /api/view/collections-party, from
 * get_chase_list and get_payment_behaviour). Read-only: who to call this
 * week, and why; how one customer pays.
 *
 * Each item is said in one sentence built from its fields (Product/UX
 * sketch answer): days overdue (or its due date), the usual delay and its
 * basis (the customer's own from 3 invoices, else the company's; nothing
 * when there is none yet), and the expected date when there is one.
 */
import type {
  NotesInDoubt,
  OpenAmountsInDoubt,
} from '../../../agent-tools/viewTypes';
import { t, tn } from './session';
import { day, num } from './format';

export type ChaseGroup = 'A' | 'B' | 'C';
export const GROUPS: readonly ChaseGroup[] = ['A', 'B', 'C'];

export interface DelayUsed {
  days: number;
  basis: 'customer' | 'company' | 'none';
  n: number;
}

export interface ChaseItem {
  party: string;
  invoice: string;
  date: string;
  dueDate: string;
  noDueDate?: boolean;
  daysOverdue: number;
  outstanding: string;
  foreign?: { currency: string; amount: string };
  delay: DelayUsed;
  expected: string | null;
  laterThanUsual: boolean;
  group: ChaseGroup;
  /** The credit on account still unused after the walk (spec 03 M3). */
  creditLeft?: string;
}

export interface StretchWarning {
  party: string;
  status: 'warn';
  recent: { paidLateDays: string | null; n: number };
  prior: { paidLateDays: string | null; n: number };
  difference: string | null;
  open: string;
  overdue: string;
}

export interface Contact {
  phone: string | null;
  email: string | null;
}

export interface ChaseView {
  /** Issue 413: notes that make a balance here doubtful. */
  notesInDoubt?: NotesInDoubt;
  openAmountsInDoubt?: OpenAmountsInDoubt;
  asOf: string;
  currency: string;
  horizon: { days: number; fromDate: string; toDate: string };
  list: ChaseItem[];
  more: number;
  groups: Record<ChaseGroup, { count: number; outstanding: string }>;
  apart: {
    beingRecorded: {
      count: number;
      total: string;
      items: (ChaseItem & { by: { schemaName: string; name: string }[] })[];
    };
    useCreditFirst: {
      count: number;
      total: string;
      items: (ChaseItem & { creditUsed: string })[];
    };
  };
  stretch: { warnings: StretchWarning[]; notEnoughHistory: string[] };
  company: { paidLateDays: string | null; n: number; delayUsed: DelayUsed };
  defaults: { lookbackDays: number };
}

export interface CollectionsView {
  collections: ChaseView;
  contacts: Record<string, Contact>;
}

export interface BehaviourEvent {
  date: string;
  invoice: string;
  schemaName: string;
  document: string;
  dueDate: string;
  days: number;
  amount: string;
  weight: string;
  noCash?: string;
}

export interface CustomerPay {
  party: string;
  paidLateDays: string | null;
  n: number;
  onTimeShare: { percent: string } | null;
  latestEvent: string | null;
  settledWithoutCash: { invoices: number; amount: string };
  delayUsed: DelayUsed;
  stretch: Omit<StretchWarning, 'party' | 'open' | 'overdue' | 'status'> & {
    status: 'warn' | 'noWarning' | 'notEnoughHistory';
  };
  open: { total: string; overdue: string; invoices: ChaseItem[] };
  creditOnAccount: string;
}

export interface PartyView {
  behaviour: {
    notesInDoubt?: NotesInDoubt;
    openAmountsInDoubt?: OpenAmountsInDoubt;
    asOf: string;
    currency: string;
    window: { fromDate: string; toDate: string };
    company: { delayUsed: DelayUsed };
    customers: CustomerPay[];
    events: BehaviourEvent[];
    defaults: { lookbackDays: number };
  };
  contact: Contact | null;
}

/** "19 days late", "on time", "3 days early". */
export function delayWords(days: number): string {
  if (days === 0) return t('collections.onTime');
  return days > 0
    ? tn('collections.daysLate', days)
    : tn('collections.daysEarly', -days);
}

/** How this customer usually pays, or '' when there is no usual delay. */
export function usualWords(d: DelayUsed): string {
  if (d.basis === 'customer')
    return tn('collections.usual.customer', d.n, { delay: delayWords(d.days) });
  if (d.basis === 'company')
    return t('collections.usual.company', { delay: delayWords(d.days) });
  return '';
}

/** The item's one sentence. */
export function itemWords(it: ChaseItem): string {
  const parts = [
    it.daysOverdue > 0
      ? tn('collections.overdueDays', it.daysOverdue)
      : t('collections.dueOn', { date: day(it.dueDate) }),
    usualWords(it.delay),
    it.expected && !it.laterThanUsual
      ? t('collections.expect', { date: day(it.expected) })
      : '',
  ];
  return parts.filter(Boolean).join(' ');
}

/** A stretch warning's line: the recent figure against the prior one. */
export function stretchWords(w: {
  party: string;
  recent: { paidLateDays: string | null };
  prior: { paidLateDays: string | null };
  difference: string | null;
}): string {
  return t('collections.stretch.line', {
    party: w.party,
    recent: num(w.recent.paidLateDays ?? ''),
    prior: num(w.prior.paidLateDays ?? ''),
    difference: num(w.difference ?? ''),
  });
}

/** The badge for a group: colour and words, never colour alone. */
export const GROUP_BADGE: Record<ChaseGroup, 'danger' | 'warning' | 'info'> = {
  A: 'danger',
  B: 'warning',
  C: 'info',
};

/** The list's own state in the address (Product/UX S3-2). */
export function listQuery(q: {
  asOf?: string;
  within?: string;
  all?: boolean;
}) {
  return {
    ...(q.asOf ? { asOf: q.asOf } : {}),
    ...(q.within && q.within !== '7' ? { within: q.within } : {}),
    ...(q.all ? { all: '1' } : {}),
  };
}
