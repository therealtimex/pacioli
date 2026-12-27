/**
 * Issue 403: the customs declarations of a company in Vietnam, for the page
 * Imports and one declaration's own page (GET /api/view/customs, as
 * list_customs_declarations gives them). A declaration can wait for several
 * things: it stands once in the list, under the first one that needs somebody.
 */
export interface ImportSlip {
  name: string;
  slipNo: string;
  date: string | null;
  vat: string;
  duty: string | null;
  otherTaxes: string | null;
  paidBy: string;
  status: 'approved' | 'draft';
}
/** Where the VAT of an approved slip is. */
export interface SlipOnReturn {
  slipNo: string;
  period: string;
  vat: string;
  /** What of it is on no return. */
  rest: string;
  state: 'on' | 'due' | 'left' | 'asks' | 'unsaid';
  onReturn?: string;
}
export interface ImportRow {
  name: string;
  declarationNo: string;
  date: string | null;
  party: string;
  status: 'approved' | 'draft' | 'cancelled';
  goods: {
    goods: string;
    customsValue: string;
    duty: string | null;
    otherTaxes: string | null;
    vat: string;
    bill: string | null;
    billShare: string | null;
  }[];
  booking: { name: string; entry: string; status: 'approved' | 'draft' } | null;
  slips: ImportSlip[];
  openApprovals: {
    id: string;
    schemaName: string;
    name: string;
    action: string;
  }[];
  returns: SlipOnReturn[];
  /** Codes of what is missing. */
  missing: string[];
}
export interface ImportsView {
  declarations: ImportRow[];
}

/** In the order in which they need somebody. */
export const IMPORT_STATES = [
  'review',
  'answer',
  'changed',
  'draft',
  'entry',
  'slip',
  'bill',
  'due',
  'left',
  'done',
  'cancelled',
] as const;
export type ImportState = typeof IMPORT_STATES[number];

const dong = (v: string | null) => BigInt(v || '0');
export const vatOf = (rows: { vat: string }[]) =>
  rows.reduce((n, r) => n + dong(r.vat), 0n);
const paid = (d: ImportRow) =>
  vatOf(d.slips.filter((s) => s.status === 'approved'));

export function importStates(d: ImportRow): ImportState[] {
  if (d.status === 'cancelled') return ['cancelled'];
  const has = new Set<ImportState>();
  if (d.openApprovals.length) has.add('review');
  const drafts =
    d.status === 'draft' ||
    d.booking?.status === 'draft' ||
    d.slips.some((s) => s.status === 'draft');
  if (drafts && !d.openApprovals.length) has.add('draft');
  if (d.status === 'approved') {
    if (d.missing.includes('IMPORT_NOT_APPROVED')) has.add('changed');
    if (!d.booking || d.missing.includes('IMPORT_WAITS_FOR_ENTRY'))
      has.add('entry');
    if (paid(d) < vatOf(d.goods)) has.add('slip');
    if (d.missing.includes('IMPORT_BILL_CANCELLED')) has.add('bill');
    for (const r of d.returns)
      if (r.state === 'asks' || r.state === 'unsaid') has.add('answer');
      else if (r.state !== 'on') has.add(r.state);
  }
  return has.size ? IMPORT_STATES.filter((s) => has.has(s)) : ['done'];
}

/** Each declaration once, under its first state. */
export function groupedImports(
  all: ImportRow[]
): { state: ImportState; rows: ImportRow[] }[] {
  return IMPORT_STATES.map((state) => ({
    state,
    rows: all.filter((d) => importStates(d)[0] === state),
  })).filter((g) => g.rows.length);
}

export type StepState = 'done' | 'waits' | 'you' | 'part';
/** Papers, entry, slips, return: each with its own state. */
export function importSteps(
  d: ImportRow
): { step: 'papers' | 'entry' | 'slips' | 'return'; state: StepState }[] {
  const is = new Set(importStates(d));
  const own = d.openApprovals.some(
    (a) => a.schemaName === 'CustomsDeclaration'
  );
  const approved = d.status === 'approved';
  const some = paid(d) > 0n;
  const on = d.returns.filter((r) => r.state === 'on').length;
  return [
    {
      step: 'papers',
      state: is.has('changed') || own ? 'you' : approved ? 'done' : 'waits',
    },
    {
      step: 'entry',
      state: approved && d.booking && !is.has('entry') ? 'done' : 'waits',
    },
    {
      step: 'slips',
      state: !approved
        ? 'waits'
        : is.has('slip')
        ? some
          ? 'part'
          : 'waits'
        : 'done',
    },
    {
      step: 'return',
      state: is.has('answer')
        ? 'you'
        : !on
        ? 'waits'
        : on < d.returns.length || is.has('slip')
        ? 'part'
        : 'done',
    },
  ];
}
