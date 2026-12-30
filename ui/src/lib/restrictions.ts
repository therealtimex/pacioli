/**
 * #90: donor restrictions, for a company on the US nonprofit pack
 * (`companyView.reportingPack` "us-nonprofit"). The shapes are core-dev-2's
 * "#90 contract" (team/core-dev-2/follow-ups.md, core2 r115):
 * - GET /api/view/donor-restrictions: each restriction with what came in,
 *   what was released and what is left;
 * - POST /api/ui/drafts/restriction-release: a release, as a draft that
 *   waits for approval like any other (never posted from here);
 * - the refusals' `details.reason` codes, in words at their field.
 * No Vue, no DOM.
 */
import { typedIssue, typedValue } from './typedNumber';
import { toUnits } from './money';

export type RestrictionStatus = 'open' | 'released' | 'all';
export const RESTRICTION_STATUSES: readonly RestrictionStatus[] = [
  'open',
  'released',
  'all',
];

export interface RestrictionEntry {
  entry: string;
  date: string;
  kind: 'contribution' | 'release' | 'opening' | 'other';
  amount: string;
}

export interface DonorRestriction {
  name: string;
  purpose: string;
  kind: 'Purpose' | 'Time';
  availableFrom: string | null;
  donor: string | null;
  /** #90 r117: restricted to long-lived assets (financing on the cash flow). */
  longLivedAssets?: boolean;
  disabled: boolean;
  contributed: string;
  released: string;
  other: string;
  left: string;
  due: boolean;
  pendingReleases: { count: number; amount: string };
  entries: RestrictionEntry[];
}

export interface RestrictionsView {
  asOf: string;
  status: RestrictionStatus;
  currency: string;
  restrictions: DonorRestriction[];
  totals: {
    contributed: string;
    released: string;
    other: string;
    left: string;
  };
}

/** Whether the company keeps donor restrictions (the nonprofit pack). */
export const keepsRestrictions = (
  view: { reportingPack?: string | null } | null | undefined
) => view?.reportingPack === 'us-nonprofit';

/**
 * The release form's field ids, and the card's Release button
 * (`releaseId(name, 'open')`), so focus can come back to it (ui r140).
 */
export const releaseId = (restriction: string, field: string) =>
  `rr-${field}-${restriction.replace(/[^\w-]+/g, '-')}`;

/** The status in the address, or `open` (the view's default). */
export const restrictionStatus = (v: unknown): RestrictionStatus =>
  (RESTRICTION_STATUSES as readonly unknown[]).includes(v)
    ? (v as RestrictionStatus)
    : 'open';

/**
 * Whether a release can be drafted from the page: something left. ui r171
 * (core2 r169d, Product/UX's PRODUCTUX-core2-r169b-retired.md): a retired
 * one too, since retiring stops new gifts only; what's left can still be
 * released.
 */
export const canRelease = (r: DonorRestriction) => (toUnits(r.left) ?? 0n) > 0n;

/**
 * A journal line may name a restriction on income, and on net assets with
 * donor restrictions (32xx), where the core requires one. The company view
 * gives each account's root type but not its number, so the picker shows on
 * Income and Equity lines; the core refuses a 3100 line with
 * RESTRICTION_NOT_ALLOWED, said at the picker.
 */
export const offersRestriction = (rootType: string | null | undefined) =>
  rootType === 'Income' || rootType === 'Equity';

/** The picker's options: every restriction not retired (a refund may name a released one). */
export const restrictionOptions = (v: RestrictionsView | null | undefined) =>
  (v?.restrictions ?? []).filter((r) => !r.disabled).map((r) => r.name);

/* ------------------------------------------------------------------ */
/* A release                                                            */
/* ------------------------------------------------------------------ */

export interface ReleaseForm {
  restriction: string;
  /** Required (contract correction, 12-08): no default, no prefill. */
  amount: string;
  date: string;
  /**
   * An optional note, sent as `userRemark`. No `reason`: the route sets it
   * (second contract correction, 2026-12-08).
   */
  remark: string;
}

export interface ReleaseIssue {
  field: 'amount' | 'date' | 'remark' | 'restriction' | 'form';
  key?: string;
  params?: Record<string, string | number>;
  message?: string;
}

/**
 * What the page checks before sending: a date and an amount,
 * which is required (contract correction, 2026-12-08: nothing that moves
 * money has a default), a positive figure within what's left.
 */
export function releaseIssues(
  form: ReleaseForm,
  left: string,
  decimals = 2
): ReleaseIssue[] {
  const out: ReleaseIssue[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date))
    out.push({ field: 'date', key: 'restrictions.release.needDate' });
  const a = typedValue(form.amount, decimals);
  if (!form.amount.trim())
    out.push({ field: 'amount', key: 'restrictions.release.needAmount' });
  else {
    const issue = typedIssue(form.amount, decimals);
    const units = toUnits(a) ?? 0n;
    if (issue) out.push({ field: 'amount', ...issue });
    else if (units <= 0n)
      out.push({ field: 'amount', key: 'restrictions.release.badAmount' });
    else if (units > (toUnits(left) ?? 0n))
      out.push({
        field: 'amount',
        key: 'restrictions.refusal.RESTRICTION_EXCEEDED',
        params: {
          amount: a,
          restriction: form.restriction,
          date: form.date,
          left,
        },
      });
  }
  return out;
}

/**
 * The body for POST /api/ui/drafts/restriction-release: the amount as
 * read (required; releaseIssues refuses a blank one before this), the
 * note as `userRemark` when there is one, and never a `reason` (the route
 * sets it and refuses one sent).
 */
export function releaseBody(
  form: ReleaseForm,
  draftedBy: string,
  idempotencyKey: string,
  decimals: number
): Record<string, unknown> {
  const remark = form.remark.trim();
  return {
    restriction: form.restriction,
    amount: typedValue(form.amount, decimals),
    date: form.date,
    ...(remark ? { userRemark: remark } : {}),
    draftedBy,
    idempotencyKey,
  };
}

/* ------------------------------------------------------------------ */
/* Refusals                                                             */
/* ------------------------------------------------------------------ */

export const RESTRICTION_REFUSALS = [
  'RESTRICTION_EXCEEDED',
  'RESTRICTION_NOT_YET_AVAILABLE',
  'RESTRICTION_NOT_ALLOWED',
  'RESTRICTION_REQUIRED',
  'RESTRICTION_DISABLED',
  'RESTRICTION_NOT_FOUND',
  'PACK_REQUIRED',
] as const;

/** Each code's words need these parameters; without one, the server's text is shown. */
const PARAMS: Record<string, string[]> = {
  RESTRICTION_EXCEEDED: ['amount', 'restriction', 'date', 'left'],
  RESTRICTION_NOT_YET_AVAILABLE: ['restriction', 'availableFrom'],
  RESTRICTION_DISABLED: ['restriction'],
  RESTRICTION_NOT_FOUND: ['restriction'],
};

/** The words key for a restriction refusal code, or null for any other code. */
export function restrictionRefusalKey(code: unknown): string | null {
  return typeof code === 'string' &&
    (RESTRICTION_REFUSALS as readonly string[]).includes(code)
    ? `restrictions.refusal.${code}`
    : null;
}

/**
 * A refusal's words and their parameters: the server's `details` first
 * (`restriction`, `left`, `amount`, `date`, `availableFrom`), then what the
 * page sent (`known`). Null when the code isn't a restriction one, or a
 * parameter its words need is missing (then the server's message stands).
 */
export function restrictionRefusal(
  details: unknown,
  known: Record<string, string | undefined> = {}
): { key: string; params: Record<string, string> } | null {
  const d = (details ?? {}) as Record<string, unknown>;
  const key = restrictionRefusalKey(d.reason);
  if (!key) return null;
  const params: Record<string, string> = {};
  for (const p of PARAMS[String(d.reason)] ?? []) {
    const v = d[p] ?? known[p];
    if (v === undefined || v === null || v === '') return null;
    params[p] = String(v);
  }
  return { key, params };
}

/**
 * ui r174 (#90, core2 r169b via agent r219; Product/UX words-r174): a sales
 * invoice line's restriction refusal, said at the line's picker
 * (`items[i].donorRestriction`) in the invoice's words. The form has no
 * discount field, so a restricted line's own discount (a pricing rule's,
 * `items[i].itemDiscountPercent` / `itemDiscountAmount`) is said there too.
 * Null for anything else (the server's words stand where it said them).
 */
/**
 * ui r179 (core2 r172; Product/UX words-r179 Q1): an account as the owner
 * reads it. Pacioli's charts store the number in the name ("2400 - Deferred
 * revenue"): such a name is shown as it is. A name without its number gets
 * "{number} - {name}"; no number, the name alone. Empty with no name.
 */
export function refusedAccount(name: unknown, number: unknown): string {
  const n = typeof name === 'string' ? name.trim() : '';
  if (!n) return '';
  const no = typeof number === 'string' ? number.trim() : '';
  if (!no) return n;
  const own = n.startsWith(no) && !/^\d/.test(n.slice(no.length));
  return own ? n : `${no} - ${n}`;
}

export function invoiceRestrictionIssue(
  details: unknown,
  field: string,
  restriction?: string
): { field: string; key: string; params: Record<string, string> } | null {
  const d = (details ?? {}) as Record<string, unknown>;
  const at = /^items\[(\d+)\]\.(\w+)$/.exec(field);
  if (!at) return null;
  const picker = `items[${at[1]}].donorRestriction`;
  if (
    d.reason === 'RESTRICTION_NOT_ALLOWED' &&
    (at[2] === 'itemDiscountPercent' || at[2] === 'itemDiscountAmount')
  )
    return {
      field: picker,
      key: 'restrictions.invoice.discounted',
      params: {},
    };
  if (at[2] !== 'donorRestriction') return null;
  if (d.reason === 'RESTRICTION_NOT_ALLOWED') {
    // ui r179 (core2 r172; Product/UX words-r174 Q1, words-r179): name the
    // line's account when the refusal gives it; else today's words.
    const account = refusedAccount(d.account, d.accountNumber);
    return account
      ? {
          field: picker,
          key: 'restrictions.invoice.notIncomeAt',
          params: { account },
        }
      : { field: picker, key: 'restrictions.invoice.notIncome', params: {} };
  }
  if (d.reason === 'RESTRICTION_DISABLED') {
    const name = d.restriction ?? restriction;
    return name
      ? {
          field: picker,
          key: 'restrictions.refusal.RESTRICTION_DISABLED',
          params: { restriction: String(name) },
        }
      : null;
  }
  return null;
}

/**
 * The release form's field a refusal is about (`amount`, `date`, else the
 * restriction). The code first: the route names `amount` for "not yet
 * available" too (live run, v3), but it's the date that is early.
 */
export function releaseField(details: unknown): ReleaseIssue['field'] {
  const d = (details ?? {}) as { field?: unknown; reason?: unknown };
  if (d.reason === 'RESTRICTION_NOT_YET_AVAILABLE') return 'date';
  if (d.reason === 'RESTRICTION_EXCEEDED') return 'amount';
  if (d.field === 'amount') return 'amount';
  if (d.field === 'date') return 'date';
  if (d.field === 'userRemark') return 'remark';
  return 'restriction';
}

/**
 * The view's answer: the contract gives the fields at the top level; a
 * wrapper key (`donorRestrictions`, as other views have one) is read too.
 */
export function readRestrictions(out: unknown): RestrictionsView {
  const o = (out ?? {}) as Record<string, unknown>;
  const v = (
    o.donorRestrictions && typeof o.donorRestrictions === 'object'
      ? o.donorRestrictions
      : o
  ) as Partial<RestrictionsView>;
  return {
    asOf: String(v.asOf ?? ''),
    status: restrictionStatus(v.status),
    currency: String(v.currency ?? ''),
    restrictions: Array.isArray(v.restrictions) ? v.restrictions : [],
    totals: v.totals ?? {
      contributed: '0',
      released: '0',
      other: '0',
      left: '0',
    },
  };
}

/* ---- ui r172 (core2 r169; Product/UX words-core2-r169 W1/W2, words-r172) ---- */

/**
 * The restriction form (POST /api/approvals/donor-restrictions, owner
 * only): add one, or change one's purpose, release day, donor, the
 * long-lived mark, retire it or bring it back. Its kind and name stay once
 * saved (the server's update has neither).
 */
export interface RestrictionFormValues {
  name: string;
  purpose: string;
  kind: 'Purpose' | 'Time';
  availableFrom: string;
  donor: string;
  longLivedAssets: boolean;
  disabled: boolean;
}

/** The form's fields, for focus and for a refusal said at one. */
export type RestrictionFormField =
  | 'name'
  | 'purpose'
  | 'availableFrom'
  | 'donor';

/** The form for a new restriction, or for changing `r`. */
export function restrictionFormValues(
  r?: DonorRestriction | null
): RestrictionFormValues {
  return {
    name: r?.name ?? '',
    purpose: r?.purpose ?? '',
    kind: r?.kind ?? 'Purpose',
    availableFrom: r?.availableFrom ?? '',
    donor: r?.donor ?? '',
    longLivedAssets: !!r?.longLivedAssets,
    disabled: !!r?.disabled,
  };
}

/**
 * What the page checks before sending (the words are keys): a name and a
 * purpose for a new one, and a time restriction's day (the server's own
 * refusal, said here first).
 */
export function restrictionFormIssue(
  v: RestrictionFormValues,
  creating: boolean
): { field: RestrictionFormField; key: string } | null {
  return restrictionFormIssues(v, creating)[0] ?? null;
}

/**
 * ui r171 (Product/UX r172 S4): every field that's missing, in the form's
 * order, so an empty Save says each at its field at once (the first gets
 * focus).
 */
export function restrictionFormIssues(
  v: RestrictionFormValues,
  creating: boolean
): { field: RestrictionFormField; key: string }[] {
  const out: { field: RestrictionFormField; key: string }[] = [];
  if (creating && !v.name.trim())
    out.push({ field: 'name', key: 'restrictions.form.needName' });
  if (!v.purpose.trim())
    out.push({ field: 'purpose', key: 'restrictions.form.needPurpose' });
  if (v.kind === 'Time' && !v.availableFrom)
    out.push({
      field: 'availableFrom',
      key: 'restrictions.form.refusal.needDay',
    });
  return out;
}

/**
 * The body (without who and why): a new one says everything; a change
 * only what differs from `before` (the server then answers changed: false
 * when nothing does). An empty donor on a change clears it ("").
 */
export function restrictionFormBody(
  v: RestrictionFormValues,
  before?: DonorRestriction | null
): Record<string, unknown> {
  if (!before)
    return {
      action: 'create',
      name: v.name.trim(),
      purpose: v.purpose.trim(),
      kind: v.kind,
      ...(v.kind === 'Time' ? { availableFrom: v.availableFrom } : {}),
      ...(v.donor.trim() ? { donor: v.donor.trim() } : {}),
      longLivedAssets: v.longLivedAssets,
    };
  const b: Record<string, unknown> = { action: 'update', name: before.name };
  if (v.purpose.trim() !== before.purpose) b.purpose = v.purpose.trim();
  if (
    before.kind === 'Time' &&
    v.availableFrom !== (before.availableFrom ?? '')
  )
    b.availableFrom = v.availableFrom;
  if (v.donor.trim() !== (before.donor ?? '')) b.donor = v.donor.trim();
  if (v.longLivedAssets !== !!before.longLivedAssets)
    b.longLivedAssets = v.longLivedAssets;
  if (v.disabled !== !!before.disabled) b.disabled = v.disabled;
  return b;
}

/**
 * The saved line's key: added, retired, brought back, or changed (a
 * change that also retires says retired).
 */
export function restrictionSavedKey(body: Record<string, unknown>): string {
  if (body.action === 'create') return 'restrictions.form.saved.added';
  if (body.disabled === true) return 'restrictions.form.saved.retired';
  if (body.disabled === false) return 'restrictions.form.saved.back';
  return 'restrictions.form.saved.changed';
}

/**
 * A refusal at its field, in the page's words (the server's text is the
 * field error's title): the name taken (CONFLICT; the name as kept, letter
 * case and all, from the server's sentence), a time restriction without
 * its day, a donor that doesn't exist. Anything else: null (said above
 * the form as the server words it).
 */
export function restrictionFormRefusal(
  err: { code?: string; message?: string; details?: unknown },
  v: RestrictionFormValues
): {
  field: RestrictionFormField;
  key: string;
  params: Record<string, string>;
} | null {
  const field = (err.details as { field?: string } | undefined)?.field;
  if (err.code === 'CONFLICT' && field === 'name') {
    const kept = /"([^"]+)"/.exec(err.message ?? '')?.[1];
    return {
      field: 'name',
      key: 'restrictions.form.refusal.taken',
      params: { name: kept ?? v.name.trim() },
    };
  }
  if (field === 'availableFrom')
    return {
      field: 'availableFrom',
      key: 'restrictions.form.refusal.needDay',
      params: {},
    };
  if (field === 'donor')
    return {
      field: 'donor',
      key: 'restrictions.form.refusal.noDonor',
      params: { name: v.donor.trim() },
    };
  return null;
}

/**
 * core2 r169 (#90 P5): a release's page, what it does, read live (GET
 * /api/approvals/:id, a release's page only).
 */
export interface RestrictionReleaseFacts {
  restriction: string;
  amount: string;
  date: string;
  leftNow: string;
  leftAfter: string;
  otherPending: { count: number; amount: string; moreThanLeftAfter: boolean };
}
