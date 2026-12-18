/**
 * issue 111 (task vn11; Product/UX vn11 ask 2): what the Related parties
 * page and the owner's form share. The view is
 * `GET /api/view/related-parties`, the save `relatedParty` on
 * POST /api/approvals/settings (agent-tools/relatedPartyOwner.ts).
 */
import { ApiError } from './api';

export interface RelatedTerms {
  /** The point of Decree 255/2026 Art. 5(2); 'de' is an older record's. */
  relationship: string | null;
  /** The other points that also apply (issue 111 A); none when absent. */
  also?: string[];
  since: string | null;
  until: string | null;
}
/** Every relationship of a party, the stored main one first. */
export const lettersOf = (r: RelatedTerms): string[] => [
  ...(r.relationship ? [r.relationship] : []),
  ...(r.also ?? []),
];
export interface RelatedPartyRow extends RelatedTerms {
  party: string;
  lastChange: {
    on: string | null;
    by: string | null;
    reason: string | null;
  } | null;
}
export interface CitYear {
  year: string;
  from: string;
  to: string;
  /** Who was related in it: the cap shows for a year with one. */
  related: string[];
}
export interface RelatedParties {
  parties: RelatedPartyRow[];
  relationships: string[];
  citYears: CitYear[];
}

/** Product/UX S3-1: the 12 under four headings, each keeping its letter. */
export const RELATION_GROUPS = [
  ['ownership', ['a', 'b', 'c']],
  ['money', ['d', 'l']],
  ['people', ['dd', 'e', 'g', 'i', 'k']],
  ['branches', ['h', 'm']],
] as const;
/** The 12 in the decree's order, as the server lists them. */
const RELATION_ORDER = 'a b c d dd e g h i k l m'.split(' ');
/** An older record's "(đ) or (e)": shown, never offered. */
export const UNCHOSEN = 'de';

export const NOT_RELATED: RelatedTerms = {
  relationship: null,
  since: null,
  until: null,
};

export interface RelatedPicks {
  party: string;
  /** Every one that applies, ticked alike (Product/UX ask 12). */
  letters: string[];
  since: string;
  until: string;
  why: string;
}
/** The form as it opens; an older "(đ) or (e)" has nothing chosen (S4-5). */
export const picksOf = (party: string, now: RelatedTerms): RelatedPicks => ({
  party,
  letters: lettersOf(now).filter((l) => l !== UNCHOSEN),
  since: now.since ?? '',
  until: now.until ?? '',
  why: '',
});

/** What's wrong before sending, as [field, i18n key], or null. */
export function picksProblem(p: RelatedPicks): [string, string] | null {
  if (!p.party.trim()) return ['party', 'related.r.party'];
  if (!p.letters.length) return ['relationship', 'related.r.relationship'];
  if (p.since && p.until && p.until < p.since)
    return ['until', 'related.r.until'];
  return null;
}

export interface RelatedBody {
  party: string;
  relationship?: string | null;
  also?: string[] | null;
  since?: string | null;
  until?: string | null;
  addParty?: boolean;
}
/** The save's body: only what changed, or null when nothing did. */
export function relatedBody(
  was: RelatedTerms,
  p: RelatedPicks,
  addParty = false
): RelatedBody | null {
  const out: RelatedBody = { party: p.party.trim() };
  // One is stored as the main one. That is the server's matter: it stays
  // the same while it is ticked, else it is the first ticked.
  const ticked = RELATION_ORDER.filter((l) => p.letters.includes(l));
  const main =
    was.relationship && p.letters.includes(was.relationship)
      ? was.relationship
      : ticked[0];
  if (main && main !== was.relationship) out.relationship = main;
  const also = ticked.filter((l) => l !== main);
  if (ticked.length && also.join() !== (was.also ?? []).join())
    out.also = also;
  if ((p.since || null) !== was.since) out.since = p.since || null;
  if ((p.until || null) !== was.until) out.until = p.until || null;
  if (Object.keys(out).length === 1) return null;
  if (addParty) out.addParty = true;
  return out;
}

const relatedIn = (r: RelatedTerms, y: CitYear) =>
  !!r.relationship &&
  !(r.since && r.since > y.to) &&
  !(r.until && r.until < y.from);

/**
 * The years whose CIT return starts, or stops, showing the interest cap
 * once `party` reads `after` (Product/UX S3-3): another party related in
 * the year keeps it there.
 */
export function yearsChanged(
  years: CitYear[],
  party: string,
  after: RelatedTerms
): { shows: string[]; hides: string[] } {
  const shows: string[] = [];
  const hides: string[] = [];
  for (const y of years) {
    const others = y.related.some((p) => p !== party);
    const before = y.related.length > 0;
    const now = others || relatedIn(after, y);
    if (now && !before) shows.push(y.year);
    if (!now && before) hides.push(y.year);
  }
  return { shows, hides };
}

/** Ended before today: listed last (S4-3). */
export const ended = (r: RelatedTerms, today: string) =>
  !!r.until && r.until < today;
export const listed = (rows: RelatedPartyRow[], today: string) => [
  ...rows.filter((r) => !ended(r, today)),
  ...rows.filter((r) => ended(r, today)),
];

/** The server's refusal, as [field, i18n key, who is there], or null. */
export function relatedRefusal(err: unknown): [string, string, string] | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as {
    field?: unknown;
    existing?: { name?: unknown; schemaName?: unknown };
  };
  const field = String(d.field ?? '').replace(/^relatedParty\.?/, '');
  if (field === 'party')
    return err.code === 'CONFLICT'
      ? [
          field,
          // An open lead isn't in the list of customers and suppliers.
          d.existing?.schemaName === 'Lead'
            ? 'related.r.lead'
            : 'related.r.similar',
          String(d.existing?.name ?? ''),
        ]
      : [field, 'related.r.noParty', ''];
  if (field === 'until') return [field, 'related.r.until', ''];
  if (field === 'relationship' || field === 'also')
    return ['relationship', 'related.r.relationship', ''];
  return null;
}

/** The read's refusal shown as a note: a company outside Vietnam. */
export const relatedRefusalKey = (err: unknown): string | null =>
  err instanceof ApiError && err.code === 'BUSINESS_RULE_VIOLATION'
    ? 'related.notVietnam'
    : null;

/* ---- the CIT return's link ---- */

/** The page with its form open, remembering the return for the way back. */
export const markLink = (year: string) => ({
  path: '/related-parties',
  query: { mark: '1', from: 'cit-return', year },
});
export function citReturnBack(
  query: Record<string, unknown>
): { path: string; query: Record<string, string> } | null {
  if (query.from !== 'cit-return') return null;
  const year = String(query.year ?? '');
  return { path: '/cit-return', query: /^\d{4}$/.test(year) ? { year } : {} };
}
