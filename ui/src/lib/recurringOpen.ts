/** Issue 308: the words of the page Recurring documents that weren't entered. */
import type {
  RecurringOpenPeriod,
  RecurringOpenTemplate,
} from '../../../agent-tools/viewTypes';

type Say = (key: string, values?: Record<string, string>) => string;
type Day = (iso: string) => string;
export const MIN_WHY = 10;

const KIND = {
  SalesInvoice: 'sale',
  PurchaseInvoice: 'purchase',
  JournalEntry: 'entry',
} as const;

/** "A, B or C": each period is one's, not everybody's. */
const orList = (names: string[], or: string) =>
  names.length < 2
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} ${or} ${names[names.length - 1]}`;

/** One line for a template: how many periods, and the oldest. */
export function templateLine(
  o: RecurringOpenTemplate,
  t: Say,
  day: Day,
  num: (n: number) => string
): string {
  if (!o.open.length) return t('recurringOpen.ended', { template: o.template });
  const many = o.open.length > 1 ? 'Many' : 'One';
  return t(`recurringOpen.${KIND[o.documentType]}${many}`, {
    n: num(o.open.length),
    party: orList(o.parties, t('recurringOpen.or')),
    template: o.template,
    day: day(o.open[0].period),
  });
}

/**
 * The template got another customer or supplier since: a draft from it now
 * would go to that one, so whose the period is comes before what to do.
 */
function wasWords(
  o: RecurringOpenTemplate,
  p: RecurringOpenPeriod,
  t: Say
): string {
  const hasDraft = p.document && p.why !== 'discarded';
  if (!p.party || !o.party || p.party === o.party || hasDraft) return '';
  // What a closed period says after it holds for both.
  const key =
    p.cause?.is === 'closed'
      ? 'wasClosed'
      : o.documentType === 'SalesInvoice'
      ? 'wasSale'
      : 'wasPurchase';
  return t(`recurringOpen.${key}`, { was: p.party, now: o.party });
}

/** A sale by hand that may be this one: with its customer where two may be. */
export const maybeWords = (
  o: RecurringOpenTemplate,
  p: RecurringOpenPeriod,
  m: RecurringOpenPeriod['maybe'][number],
  t: Say,
  day: Day
): string =>
  t(p.party === o.party ? 'recurringOpen.maybe' : 'recurringOpen.maybeTo', {
    doc: m.name,
    date: day(m.date),
    customer: m.party,
  });

/** Why a period is open, and what to do. */
export function whyWords(
  o: RecurringOpenTemplate,
  p: RecurringOpenPeriod,
  t: Say,
  day: Day
): string {
  if (p.why !== 'skipped' || !p.cause) return t(`recurringOpen.${p.why}`);
  const { is, about } = p.cause;
  if (is === 'closed') {
    const kind = { sale: 'Sale', purchase: 'Purchase', entry: 'Entry' }[
      KIND[o.documentType]
    ];
    return [
      t('recurringOpen.closed', { lock: day(about ?? '') }),
      t(`recurringOpen.closed${kind}`),
    ].join(' ');
  }
  const said = about ?? '';
  // Not ".other": that would name a plural form.
  return t(`recurringOpen.${is === 'other' ? 'refused' : is}`, {
    account: said,
    party: said,
    reason: said,
    through: is === 'vatCut' ? day(said) : '',
  });
}

export interface WhyGroup {
  key: string;
  words: string;
  periods: RecurringOpenPeriod[];
}
/** The periods with the same words together, each reason said once. */
export function byWhy(o: RecurringOpenTemplate, t: Say, day: Day): WhyGroup[] {
  const groups = new Map<string, WhyGroup>();
  for (const p of o.open) {
    const words = [wasWords(o, p, t), whyWords(o, p, t, day)]
      .filter(Boolean)
      .join(' ');
    const g = groups.get(words) ?? { key: p.period, words, periods: [] };
    g.periods.push(p);
    groups.set(words, g);
  }
  return [...groups.values()];
}

/** Invoices of an earlier month: a tax return for it may be filed already. */
export const mayBeFiled = (o: RecurringOpenTemplate, today: string): boolean =>
  o.documentType !== 'JournalEntry' &&
  o.open.some((p) => p.period.slice(0, 7) < today.slice(0, 7));
