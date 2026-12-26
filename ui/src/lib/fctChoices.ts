/**
 * issue 128 (task fc1): Vietnam's foreign contractor choices, saved by the
 * owner on the VAT return page (which contractors' VAT goes in [23]/[24])
 * and the CIT quarters page (which payments from 3334 pay a contractor's
 * CIT), through POST /api/approvals/settings `fctChoices`. The reads say
 * where each list came from (`choices`) and what could be chosen
 * (`fctCandidates`, `ledger.fct.candidates`). Pure logic, for the two
 * sections (FctContractorsSection.vue, FctPaymentsSection.vue).
 *
 * The VAT read includes every party marked as a foreign contractor once
 * any contractor is in use (as get_fct_return reads them), so the owner's
 * choice is on/off plus the other suppliers with VAT withheld.
 */

/** Where a list came from (get_vat_return / get_cit_quarters `choices`). */
export interface FctChoiceSource {
  value: string[] | null;
  from: 'argument' | 'saved' | 'none';
  /** The contractors: the year the list was saved for (carried forward). */
  savedFor?: string;
  savedOn?: string | null;
  actionId?: string | null;
  /** Saved names no longer there (left out). */
  gone?: string[];
}

/** One party the VAT section can show (get_vat_return `fctCandidates`). */
export interface FctCandidate {
  party: string;
  marked: boolean;
  terms: {
    vatGroup: string | null;
    vatPercent: number | null;
    citLine: string | null;
    citPercent: number | null;
    priceIncludesTax: boolean | null;
    treatyCitReliefPercent: number;
  } | null;
  /** The terms not decided yet, in the agent's words ('VAT rate' …). */
  notDecided: string[];
  withheldInPeriod: boolean;
  inUse: boolean;
}

/** The VAT return's part the section reads. */
export interface VatFctPart {
  choices?: { fctContractors?: FctChoiceSource };
  fctCandidates?: FctCandidate[];
}

/** A payment the CIT section can tick (`ledger.fct.candidates`). */
export interface FctPaymentCandidate {
  schemaName: string;
  name: string;
  date: string;
  amount: string;
  parties: string[];
  afterYearEnd: boolean;
  named: boolean;
}

/** The contractors' list in force is on: a non-empty list in use. */
export const fctOn = (r: VatFctPart) =>
  (r.choices?.fctContractors?.value ?? []).length > 0;

/**
 * Product/UX fc1 S3-1: the VAT section shows only when there is something
 * to choose: a marked contractor, a saved list, or VAT withheld on a
 * supplier's payable in the period (each is a candidate).
 */
export const vatFctShown = (r: VatFctPart) =>
  (r.fctCandidates ?? []).length > 0 ||
  r.choices?.fctContractors?.from === 'saved';

/**
 * Product/UX fc1 A1: the section opens when something needs the owner:
 * nothing saved while there's a candidate; an unmarked supplier with VAT
 * withheld in the period left out; a marked contractor with VAT withheld
 * whose terms aren't decided. Otherwise it is one line. Saved off (an
 * empty list): the owner said none, so it is settled too.
 */
export function vatFctNeedsOwner(r: VatFctPart): boolean {
  const c = r.fctCandidates ?? [];
  if (!c.length) return false;
  if ((r.choices?.fctContractors?.from ?? 'none') === 'none') return true;
  if (!fctOn(r)) return false;
  return c.some(
    (x) =>
      x.withheldInPeriod &&
      ((!x.marked && !x.inUse) || (x.marked && x.notDecided.length > 0))
  );
}

/** The marked contractors and the other suppliers, each in name order. */
export function splitCandidates(r: VatFctPart) {
  const c = [...(r.fctCandidates ?? [])].sort((a, b) =>
    a.party.localeCompare(b.party)
  );
  return {
    marked: c.filter((x) => x.marked),
    others: c.filter((x) => !x.marked),
  };
}

/** The other suppliers ticked in the list in force. */
export function tickedOthers(r: VatFctPart): string[] {
  const inForce = new Set(r.choices?.fctContractors?.value ?? []);
  return splitCandidates(r)
    .others.filter((x) => inForce.has(x.party))
    .map((x) => x.party);
}

/**
 * What saving sends: on, the marked contractors and the ticked others
 * (never empty while there's one of them); off, an empty list.
 */
export function contractorsToSave(
  r: VatFctPart,
  on: boolean,
  others: string[]
): string[] {
  if (!on) return [];
  const { marked, others: all } = splitCandidates(r);
  const keep = new Set(others);
  return [
    ...marked.map((x) => x.party),
    ...all.filter((x) => keep.has(x.party)).map((x) => x.party),
  ];
}

/** The list differs from the one in force (order aside). */
export function listChanged(
  before: string[] | null | undefined,
  next: string[]
) {
  const a = [...new Set(before ?? [])].sort();
  const b = [...new Set(next)].sort();
  return JSON.stringify(a) !== JSON.stringify(b);
}

/** The included names for the one line: up to three, then a count. */
export function shortNames(names: string[], max = 3) {
  return {
    names: names.slice(0, max).join(', '),
    more: Math.max(0, names.length - max),
  };
}

/** The parties the VAT read includes while on (the marked and the in-use). */
export const includedParties = (r: VatFctPart) =>
  (r.fctCandidates ?? []).filter((x) => x.inUse).map((x) => x.party);

/** A save's refusal at one of the lists: which list and which row. */
export function fctSaveField(
  err: unknown
): { choice: 'fctContractors' | 'fctPayments'; index: number | null } | null {
  const field = (err as { details?: { field?: unknown } })?.details?.field;
  if (typeof field !== 'string') return null;
  const m = /^fctChoices\.(fctContractors|fctPayments)(?:\[(\d+)\])?$/.exec(
    field
  );
  if (!m) return null;
  return {
    choice: m[1] as 'fctContractors' | 'fctPayments',
    index: m[2] === undefined ? null : Number(m[2]),
  };
}

/** The payments the CIT read used (named), in date order. */
export const namedPayments = (c: FctPaymentCandidate[]) =>
  c.filter((x) => x.named).map((x) => x.name);

/** Product/UX fc1 B: the CIT section shows when the year withholds, or a list is saved. */
export const citFctShown = (
  withheld: number,
  source: FctChoiceSource | undefined,
  /** Issue 400: what isn't counted, where one waits for the owner's answer. */
  notCounted: { reason?: string }[] = []
) =>
  withheld > 0 ||
  source?.from === 'saved' ||
  notCounted.some((d) => d.reason === 'contractors');

/** Focus a section's target and bring it into view (fc1 S3-2/S3-3). */
export function focusTarget(el: HTMLElement | null | undefined) {
  if (!el) return;
  el.scrollIntoView?.({ block: 'center' });
  el.focus({ preventScroll: true });
}
