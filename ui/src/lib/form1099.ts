/**
 * Task n99 (issue 172 follow-ups; Product/UX n99 ask 1): the Forms 1099 page.
 *
 * The totals are `GET /api/view/1099-totals?year=` (agent-tools
 * get_1099_totals): every supplier marked as needing a 1099, reportable or
 * below its box's threshold, and the suppliers paid but not marked. The
 * owner marks a supplier through `POST /api/approvals/settings`
 * `payee1099` (agent-tools/payee1099Owner.ts).
 *
 * The TIN is write-only (lead's Q1): the page reads its last four only,
 * and a typed one is sent once and never kept.
 */
import { ApiError } from './api';

export type Form1099Kind = 'NEC' | 'MISC';

/** Each form's boxes Pacioli totals, with the IRS's words (payee1099.ts). */
export const BOXES_1099: Record<Form1099Kind, Record<string, string>> = {
  NEC: { '1a': 'Nonemployee compensation' },
  MISC: {
    '1': 'Rents',
    '2': 'Royalties',
    '3': 'Other income',
    '6': 'Medical and health care payments',
    '10': 'Gross proceeds paid to an attorney',
  },
};
export const FORMS_1099: Form1099Kind[] = ['NEC', 'MISC'];

export interface Form1099Payee {
  party: string;
  form: Form1099Kind;
  box: string;
  boxLabel: string;
  tinLast4: string | null;
  missingTin: boolean;
  threshold: string;
  total: string;
  payments: number;
  refunds: string;
}
export interface Form1099Warning {
  code: 'TIN_MISSING' | 'CURRENCY_NOT_USD' | 'NEGATIVE_TOTAL';
  message: string;
  party?: string;
}
export interface Form1099Totals {
  year: number;
  currency: string;
  thresholds: Record<string, { amount: string; source: string }>;
  reportable: Form1099Payee[];
  belowThreshold: Form1099Payee[];
  nonPayeesPaid: string[];
  /** The same suppliers with what each was paid, refunds taken off. */
  nonPayeeTotals: { party: string; total: string }[];
  warnings: Form1099Warning[];
  note: string;
}

/** "1099-NEC box 1a, Nonemployee compensation" (the box's IRS words). */
export function formBoxVars(form: string, box: string, label?: string) {
  return {
    form,
    box,
    label: label ?? BOXES_1099[form as Form1099Kind]?.[box] ?? '',
  };
}

/** The thresholds in use, in the form order (NEC 1a, then MISC's boxes). */
export function thresholdRows(r: Form1099Totals) {
  const order = FORMS_1099.flatMap((f) =>
    Object.keys(BOXES_1099[f]).map((b) => `${f}-${b}`)
  );
  return Object.entries(r.thresholds)
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([key, v]) => {
      const [form, box] = key.split('-');
      return { key, form, box, amount: v.amount };
    });
}

/** Nothing to show at all: no payee marked, nobody paid. */
export const totalsEmpty = (r: Form1099Totals) =>
  !r.reportable.length && !r.belowThreshold.length && !r.nonPayeesPaid.length;

/** A refund larger than the year's payments (NEGATIVE_TOTAL). */
export const negativeOf = (r: Form1099Totals, party: string) =>
  r.warnings.some((w) => w.code === 'NEGATIVE_TOTAL' && w.party === party);

/**
 * What the read's refusal means on the page, or null (an error): a year
 * without the IRS table, or a company outside the US.
 */
export function totalsRefusalKey(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  if (err.code === 'VALIDATION_ERROR' && d.field === 'thresholds')
    return 'form1099.noTable';
  if (err.code === 'BUSINESS_RULE_VIOLATION') return 'form1099.notUs';
  return null;
}

/* ---- the owner's form ---- */

/** A supplier's 1099 fields as the page knows them (the TIN's last four). */
export interface PayeeNow {
  party: string;
  is1099Payee: boolean;
  form: Form1099Kind | null;
  box: string | null;
  tinLast4: string | null;
}
export const NOT_MARKED = (party: string): PayeeNow => ({
  party,
  is1099Payee: false,
  form: null,
  box: null,
  tinLast4: null,
});
export const payeeNowOf = (p: Form1099Payee): PayeeNow => ({
  party: p.party,
  is1099Payee: true,
  form: p.form,
  box: p.box,
  tinLast4: p.tinLast4,
});

/** What the owner chose in the form. `tin` is typed text ("" keeps). */
export interface PayeePicks {
  party: string;
  is1099Payee: boolean;
  form: Form1099Kind | null;
  box: string | null;
  tin: string;
  removeTin: boolean;
}
/** The form opens on Yes: it's opened to mark a supplier, or to change one. */
export const picksOf = (p: PayeeNow): PayeePicks => ({
  party: p.party,
  is1099Payee: true,
  // A supplier not marked yet opens on 1099-NEC box 1a, the usual one
  // (n99 sketch, Product/UX OK); the owner changes it before saving.
  form: p.form ?? 'NEC',
  box: p.box ?? ((p.form ?? 'NEC') === 'NEC' ? '1a' : null),
  tin: '',
  removeTin: false,
});

/** The TIN as the server stores it: 9 digits, dashes and spaces dropped. */
export const tinDigits = (text: string) => text.replace(/[\s-]/g, '');

/** What's wrong before sending, as [field, i18n key], or null. */
export function picksProblem(p: PayeePicks): [string, string] | null {
  if (!p.party.trim()) return ['party', 'form1099.r.party'];
  if (!p.is1099Payee) return null;
  if (!p.form) return ['form', 'form1099.r.form'];
  if (!p.box || !(p.box in BOXES_1099[p.form]))
    return ['box', 'form1099.r.box'];
  if (p.tin.trim() && !/^\d{9}$/.test(tinDigits(p.tin)))
    return ['tin', 'form1099.r.tin'];
  return null;
}

export interface Payee1099Body {
  party: string;
  is1099Payee: boolean;
  form?: Form1099Kind;
  box?: string;
  tin?: string | null;
}

/**
 * The POST's `payee1099`: only what changed (the party and the mark always
 * go, the server needs them), or null when nothing did. With No, form, box
 * and TIN aren't sent: the server keeps them.
 */
export function payee1099Body(
  was: PayeeNow,
  now: PayeePicks
): Payee1099Body | null {
  const body: Payee1099Body = {
    party: now.party.trim(),
    is1099Payee: now.is1099Payee,
  };
  let changed = now.is1099Payee !== was.is1099Payee;
  if (now.is1099Payee) {
    const formChanged = !!now.form && now.form !== was.form;
    if (formChanged) body.form = now.form!;
    // A new form sends its box too: the server drops the old one.
    if (now.box && (now.box !== was.box || formChanged)) body.box = now.box;
    if (formChanged || body.box !== undefined) changed = true;
    const typed = tinDigits(now.tin);
    if (typed) {
      body.tin = typed;
      changed = true;
    } else if (now.removeTin && was.tinLast4) {
      body.tin = null;
      changed = true;
    }
  }
  return changed ? body : null;
}

/** The server's refusal of a save, as [field, i18n key]. */
export function payeeRefusal(err: unknown): [string, string] | null {
  if (!(err instanceof ApiError)) return null;
  const d = (err.details ?? {}) as Record<string, unknown>;
  const field = typeof d.field === 'string' ? d.field : '';
  if (d.reason === 'PAYEE_1099_NOT_SAVED')
    return ['party', 'form1099.r.notSaved'];
  if (err.code === 'NOT_FOUND') return ['party', 'form1099.r.noParty'];
  if (err.code === 'BUSINESS_RULE_VIOLATION')
    return ['party', 'form1099.notUs'];
  if (field === 'is1099Payee') return ['party', 'form1099.r.notSupplier'];
  if (field === 'tin') return ['tin', 'form1099.r.tin'];
  if (field === 'form') return ['form', 'form1099.r.form'];
  if (field === 'box') return ['box', 'form1099.r.box'];
  return null;
}

/** The CSV's file name. */
export const form1099FileName = (year: number | string) =>
  `forms-1099-${year}.csv`;
