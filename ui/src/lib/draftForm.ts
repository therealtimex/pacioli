/**
 * Drafts a person makes in the UI (#11), a journal entry or an invoice: the
 * form's state, the checks the page makes before sending, and the body it
 * sends to POST /api/ui/drafts/<kind>. No Vue, no DOM.
 *
 * The page's checks mirror the core's so the Human hears about a problem at
 * the field before saving: two lines at least, one account per line, one
 * side per line, amounts plain and within the currency's decimals, and
 * debits equal to credits. Accounts and parties are the core's to judge
 * (it knows the chart and the party roles): its field errors come back
 * from the route and are shown at the same fields (serverIssues).
 *
 * Invoices: the party, the items and their tax are the core's to judge as
 * well; the page checks that each line has an item, a quantity above zero
 * and a rate. Taxes and totals are the core's: the confirm step shows the
 * request's stored content, never a sum made here.
 */
import { toUnits, unitsToString } from './money';

export interface JournalLineForm {
  account: string;
  party: string;
  debit: string;
  credit: string;
}

export interface JournalForm {
  date: string;
  userRemark: string;
  referenceNumber: string;
  lines: JournalLineForm[];
}

export function emptyLine(): JournalLineForm {
  return { account: '', party: '', debit: '', credit: '' };
}

export function newJournalForm(today: string): JournalForm {
  return {
    date: today,
    userRemark: '',
    referenceNumber: '',
    lines: [emptyLine(), emptyLine()],
  };
}

/** A plain non-negative amount within `decimals` places; '' is "none". */
export function amountIssue(value: string, decimals: number): string | null {
  const v = value.trim();
  if (!v) return null;
  if (!/^\d+(\.\d+)?$/.test(v)) return 'draft.issue.amountFormat';
  const frac = v.split('.')[1] ?? '';
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals)))
    return decimals === 0
      ? 'draft.issue.amountWhole'
      : 'draft.issue.amountDecimals';
  return null;
}

/** Totals as exact decimals, and whether they balance. */
export function journalTotals(lines: JournalLineForm[]): {
  debit: string;
  credit: string;
  difference: string;
  balanced: boolean;
} {
  let debit = 0n;
  let credit = 0n;
  for (const l of lines) {
    debit += toUnits(l.debit.trim()) ?? 0n;
    credit += toUnits(l.credit.trim()) ?? 0n;
  }
  return {
    debit: unitsToString(debit),
    credit: unitsToString(credit),
    difference: unitsToString(debit - credit),
    balanced: debit === credit && debit > 0n,
  };
}

export interface FormIssue {
  /** "date", "lines", or "lines[2].debit" (the route's own field paths). */
  field: string;
  /** An i18n key, or the core's own message when it came from the server. */
  key?: string;
  message?: string;
  params?: Record<string, string | number>;
}

/** Problems the page can see before saving; empty when it may be sent. */
export function journalIssues(
  form: JournalForm,
  decimals: number
): FormIssue[] {
  const out: FormIssue[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date))
    out.push({ field: 'date', key: 'draft.issue.date' });
  const used = form.lines.filter(
    (l) =>
      l.account.trim() || l.debit.trim() || l.credit.trim() || l.party.trim()
  );
  if (used.length < 2)
    out.push({ field: 'lines', key: 'draft.issue.twoLines' });
  form.lines.forEach((l, i) => {
    const blank = !(
      l.account.trim() ||
      l.debit.trim() ||
      l.credit.trim() ||
      l.party.trim()
    );
    if (blank) return;
    const at = `lines[${i}]`;
    if (!l.account.trim())
      out.push({ field: `${at}.account`, key: 'draft.issue.account' });
    for (const side of ['debit', 'credit'] as const) {
      const issue = amountIssue(l[side], decimals);
      if (issue)
        out.push({ field: `${at}.${side}`, key: issue, params: { decimals } });
    }
    const d = toUnits(l.debit.trim()) ?? 0n;
    const c = toUnits(l.credit.trim()) ?? 0n;
    if (d > 0n && c > 0n)
      out.push({ field: `${at}.credit`, key: 'draft.issue.oneSide' });
    else if (
      d === 0n &&
      c === 0n &&
      !amountIssue(l.debit, decimals) &&
      !amountIssue(l.credit, decimals)
    )
      out.push({ field: `${at}.debit`, key: 'draft.issue.amount' });
  });
  const totals = journalTotals(used);
  if (
    used.length >= 2 &&
    !totals.balanced &&
    !out.some((o) => o.field.startsWith('lines['))
  )
    out.push({
      field: 'lines',
      key: 'draft.issue.balance',
      params: {
        debit: totals.debit,
        credit: totals.credit,
        difference: totals.difference,
      },
    });
  return out;
}

/** The body for POST /api/ui/drafts/journal-entry (blank lines left out). */
export function journalBody(
  form: JournalForm,
  draftedBy: string,
  idempotencyKey: string
): Record<string, unknown> {
  const lines = form.lines
    .filter((l) => l.account.trim() || l.debit.trim() || l.credit.trim())
    .map((l) => {
      const d = toUnits(l.debit.trim()) ?? 0n;
      return {
        account: l.account.trim(),
        ...(d > 0n ? { debit: l.debit.trim() } : { credit: l.credit.trim() }),
        ...(l.party.trim() ? { party: l.party.trim() } : {}),
      };
    });
  return {
    draftedBy,
    idempotencyKey,
    date: form.date,
    ...(form.userRemark.trim() ? { userRemark: form.userRemark.trim() } : {}),
    ...(form.referenceNumber.trim()
      ? { referenceNumber: form.referenceNumber.trim() }
      : {}),
    lines,
  };
}

/** The page's line index of each line sent (blank lines are not sent). */
export function sentLines(form: JournalForm): number[] {
  return form.lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => l.account.trim() || l.debit.trim() || l.credit.trim())
    .map(({ i }) => i);
}

/**
 * The route's field issues, mapped onto the form's fields: the core says
 * which line and which field ("lines[1].party", "items[0].tax"), in its own
 * words. Lines left blank on the page are not sent, so the route's line
 * index is mapped back to the page's (`sent`: the page index of each line
 * sent, in order).
 */
export function serverIssues(
  details: unknown,
  sent: number[],
  list: 'lines' | 'items' = 'lines'
): FormIssue[] {
  const issues =
    details &&
    typeof details === 'object' &&
    Array.isArray((details as { issues?: unknown }).issues)
      ? (details as { issues: { field?: unknown; message?: unknown }[] }).issues
      : [];
  const at = new RegExp(`^${list}\\[(\\d+)\\](.*)$`);
  return issues.map((x) => {
    const field = String(x.field ?? '');
    const m = at.exec(field);
    const mapped =
      m && sent[Number(m[1])] !== undefined
        ? `${list}[${sent[Number(m[1])]}]${m[2]}`
        : field;
    return { field: mapped || 'form', message: String(x.message ?? '') };
  });
}

/* ------------------------------------------------------------------ */
/* Invoices                                                            */
/* ------------------------------------------------------------------ */

export type InvoiceSide = 'sales' | 'purchase';

export interface InvoiceLineForm {
  item: string;
  quantity: string;
  rate: string;
  /** A tax template's name, or '' for no tax. */
  tax: string;
  description: string;
}

export interface InvoiceForm {
  party: string;
  date: string;
  /**
   * The receivable (sales) or payable (purchase) account; '' for the
   * party's default. A party with no default needs one.
   */
  account: string;
  terms: string;
  items: InvoiceLineForm[];
}

/** The tool's own name for the invoice's account field. */
export function accountField(
  side: InvoiceSide
): 'receivableAccount' | 'payableAccount' {
  return side === 'sales' ? 'receivableAccount' : 'payableAccount';
}

export function emptyInvoiceLine(): InvoiceLineForm {
  return { item: '', quantity: '1', rate: '', tax: '', description: '' };
}

export function newInvoiceForm(today: string): InvoiceForm {
  return {
    party: '',
    date: today,
    account: '',
    terms: '',
    items: [emptyInvoiceLine()],
  };
}

const used = (l: InvoiceLineForm) =>
  Boolean(l.item.trim() || l.rate.trim() || l.description.trim());

/** The core's quantity: above zero, at most 6 decimals. */
export function quantityIssue(value: string): string | null {
  const v = value.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(v)) return 'draft.issue.quantity';
  return /^0+(\.0+)?$/.test(v) ? 'draft.issue.quantity' : null;
}

/** Problems the page can see before saving; empty when it may be sent. */
export function invoiceIssues(form: InvoiceForm): FormIssue[] {
  const out: FormIssue[] = [];
  if (!form.party.trim())
    out.push({ field: 'party', key: 'draft.issue.party' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date))
    out.push({ field: 'date', key: 'draft.issue.date' });
  if (!form.items.some(used))
    out.push({ field: 'items', key: 'draft.issue.oneItem' });
  form.items.forEach((l, i) => {
    if (!used(l)) return;
    const at = `items[${i}]`;
    if (!l.item.trim())
      out.push({ field: `${at}.item`, key: 'draft.issue.item' });
    const q = quantityIssue(l.quantity);
    if (q) out.push({ field: `${at}.quantity`, key: q });
    // A unit price may have more places than the currency (up to 6).
    const r = l.rate.trim() ? amountIssue(l.rate, 6) : 'draft.issue.rate';
    if (r) out.push({ field: `${at}.rate`, key: r, params: { decimals: 6 } });
  });
  return out;
}

/** The page index of each invoice line sent. */
export function sentItems(form: InvoiceForm): number[] {
  return form.items
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => used(l))
    .map(({ i }) => i);
}

/**
 * Quantity × rate for each line sent, before tax, exact (units of 10^-12),
 * so the form can show what you typed; the totals that post are the
 * core's.
 */
export function invoiceSubtotal(form: InvoiceForm): string {
  let sum = 0n;
  for (const l of form.items.filter(used)) {
    const q = toUnits(l.quantity.trim());
    const r = toUnits(l.rate.trim());
    if (q === null || r === null) continue;
    sum += (q * r) / 10n ** 12n;
  }
  return unitsToString(sum);
}

/** The body for POST /api/ui/drafts/sales-invoice or purchase-invoice. */
export function invoiceBody(
  form: InvoiceForm,
  side: InvoiceSide,
  draftedBy: string,
  idempotencyKey: string
): Record<string, unknown> {
  return {
    draftedBy,
    idempotencyKey,
    party: form.party.trim(),
    date: form.date,
    items: form.items.filter(used).map((l) => ({
      item: l.item.trim(),
      quantity: l.quantity.trim(),
      rate: l.rate.trim(),
      tax: l.tax.trim() || null,
      ...(l.description.trim() ? { description: l.description.trim() } : {}),
    })),
    ...(form.account.trim()
      ? { [accountField(side)]: form.account.trim() }
      : {}),
    ...(form.terms.trim() ? { terms: form.terms.trim() } : {}),
  };
}

/** One key per Save, so a retried request never drafts twice. */
export function saveKey(
  now: number,
  random: () => number = Math.random,
  prefix = 'je'
): string {
  return `${prefix}-${now.toString(36)}-${Math.floor(random() * 36 ** 6)
    .toString(36)
    .padStart(6, '0')}`;
}
