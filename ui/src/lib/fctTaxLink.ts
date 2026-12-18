/**
 * issue 109 (task vn11; Product/UX vn11 ask 16): the owner says which
 * payment a contractor's tax entry is for (POST /api/approvals/settings
 * `fctTaxForPayment`, agent-tools/fctTaxForPayment.ts). It posts nothing
 * and changes no entry; the contractor tax return then counts that tax as
 * the payment's.
 *
 * What a page asks comes from the server (`payment.linkQuestion`): only
 * entries and payments that saving accepts, so a refusal can only come
 * from a change made at the same moment.
 */
import { payKey } from './fctReturn';
import type {
  DocRef,
  FctLink,
  FctLinkEntry,
  FctReturn,
  FctStaleLink,
  FctUnlinked,
  FctWithholding,
} from './fctReturn';

/** The question's section: the box's step 2 leads here. */
export const LINK_QUESTION_ID = 'fct-link-question';

/** The radio value of "Neither / not sure": no link. */
export const NEITHER = '';

/** What a group says now: its saved payment, or neither. */
export const savedChoice = (e: FctLinkEntry): string =>
  e.linkedTo ? payKey(e.linkedTo) : NEITHER;

/** The entries whose choice differs from what is saved, with the new one. */
export function changedEntries(
  entries: FctLinkEntry[],
  chosen: Record<string, string>
): { entry: FctLinkEntry; payment: DocRef | null }[] {
  return entries
    .filter(
      (e) =>
        (chosen[payKey(e.withholding)] ?? savedChoice(e)) !== savedChoice(e)
    )
    .map((e) => {
      const key = chosen[payKey(e.withholding)];
      const to = e.choices.find((c) => payKey(c) === key);
      return {
        entry: e,
        payment: to ? { schemaName: to.schemaName, name: to.name } : null,
      };
    });
}

/** What one save did, for the words after it. */
export interface LinkOutcome {
  withholding: DocRef;
  /** here: to this payment; elsewhere: to another; removed: taken away. */
  kind: 'here' | 'elsewhere' | 'removed' | 'same';
  to: DocRef | null;
  /** The payment's date, for the way to its return. */
  toDate?: string;
  actionId: string | null;
}
export function outcomeOf(
  payment: DocRef,
  withholding: DocRef,
  r: { after: DocRef | null; changed: boolean; actionId: string | null }
): LinkOutcome {
  const kind = !r.changed
    ? 'same'
    : !r.after
    ? 'removed'
    : payKey(r.after) === payKey(payment)
    ? 'here'
    : 'elsewhere';
  return { withholding, kind, to: r.after, actionId: r.actionId };
}

/** The entries linked to this payment, from the payment's own answer. */
export const linkedHere = (r: FctReturn, party: string): FctLink[] =>
  (r.payment?.linkedTax ?? []).filter((l) => l.party === party);

/** The question's entries for a contractor, or none. */
export const questionFor = (r: FctReturn, party: string): FctLinkEntry[] =>
  r.payment?.linkQuestion?.find((q) => q.party === party)?.entries ?? [];

/**
 * Why a tax entry in the box can't be linked to this payment: it pays too,
 * it holds several contractors' tax, or it is dated before the payment.
 * The entries the question offers are left out.
 */
export function unlinkable(
  of: FctUnlinked,
  offered: FctLinkEntry[]
): { entry: FctWithholding; why: 'pays' | 'shared' | 'before' | 'elsewise' }[] {
  const asked = new Set(offered.map((e) => payKey(e.withholding)));
  const paying = new Set(of.payments.map(payKey));
  const first = of.payments.map((p) => p.date).sort()[0] ?? '';
  return of.withholdings
    .filter((d) => !asked.has(payKey(d)))
    .map((d) => ({
      entry: d,
      why: d.shared
        ? ('shared' as const)
        : paying.has(payKey(d))
        ? ('pays' as const)
        : d.date < first
        ? ('before' as const)
        : ('elsewise' as const),
    }));
}

/** Saved links to this payment that no longer hold. */
export const staleFor = (r: FctReturn, payment: DocRef): FctStaleLink[] =>
  (r.taxLinks?.stale ?? []).filter(
    (l) => payKey(l.payment) === payKey(payment)
  );

/** The links moved into or out of this month, by contractor. */
export function movedFor(r: FctReturn, party: string) {
  const of = (l: FctLink) => l.party === party;
  return {
    linkedIn: (r.taxLinks?.linkedIn ?? []).filter(of),
    linkedOut: (r.taxLinks?.linkedOut ?? []).filter(of),
  };
}
/** Contractors whose only news this month is an entry that moved out. */
export function onlyMovedOut(r: FctReturn, shown: string[]): string[] {
  const seen = new Set(shown);
  return [...new Set((r.taxLinks?.linkedOut ?? []).map((l) => l.party))].filter(
    (p) => !seen.has(p)
  );
}
/** For a payment line on the month: its linked entries, and links lost. */
export function paymentLinks(
  p: DocRef,
  withholdings: FctWithholding[],
  stale: FctStaleLink[]
) {
  return {
    linked: withholdings.filter(
      (w) => w.linkedTo && payKey(w.linkedTo) === payKey(p)
    ),
    lost: stale.filter((l) => payKey(l.payment) === payKey(p)),
  };
}

type Words = (key: string, p?: Record<string, string>) => string;
/**
 * A moved entry, on screen (that contractor's block) and on paper (under
 * the form): the day the link was saved, both documents, the month it
 * counts in, where 01/GTGT keeps its VAT, and the question to ask when
 * this month was filed before (C, D; the lead's L-4).
 */
export function movedWords(
  l: FctLink,
  way: 'in' | 'out',
  w: { t: Words; day: (d?: string) => string; month: (m: string) => string }
): string {
  const other =
    (way === 'in' ? l.withholding.date : l.payment.date)?.slice(0, 7) ?? '';
  return [
    w.t(`fctReturn.link.moved.${way}`, {
      date: l.savedOn ? w.day(l.savedOn) : w.t('fctReturn.link.someDay'),
      entry: l.withholding.name,
      posted: w.day(l.withholding.date),
      payment: l.payment.name,
      paid: w.day(l.payment.date),
      other: other ? w.month(other) : '',
    }),
    ...(l.vatStaysIn
      ? [w.t('fctReturn.link.vatStays', { month: w.month(l.vatStaysIn) })]
      : []),
    w.t('fctReturn.link.filedBefore'),
  ].join(' ');
}

/** The month a document's date is in, YYYY-MM, or null. */
export const monthOf = (date?: string) => (date ? date.slice(0, 7) : null);

/**
 * A sentence naming a tax entry, split around it so the page can link the
 * name (Product/UX ask 17 S4-3). Punctuation right after the name goes with
 * the link, so each side has a real space (testDesign: nothing glued).
 */
export function entryParts(
  words: (entry: string) => string,
  entry: string
): { before: string; link: string; after: string } {
  const MARK = '\u0001';
  const parts = words(MARK).split(MARK);
  if (parts.length !== 2) return { before: words(entry), link: '', after: '' };
  const glued = /^[^\s]*/.exec(parts[1])?.[0] ?? '';
  return {
    before: parts[0].trimEnd(),
    link: entry + glued,
    after: parts[1].slice(glued.length).trimStart(),
  };
}

/** The contractor's entries this payment's page offers that no payment has. */
export const stillOpen = (r: FctReturn, party: string): FctLinkEntry[] =>
  questionFor(r, party).filter((e) => !e.linkedTo);
